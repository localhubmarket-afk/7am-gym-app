/**
 * Authoritative Cross-Device Cloud Database Sync Engine (`/api/state` & Supabase)
 *
 * Implements:
 * 1. Consistent cross-device `accountKey` & `/api/state` URL resolution (never disabled by stale guest flags).
 * 2. Strictly monotonic ISO `updatedAt` + `last_updated` timestamp stamping on every state mutation.
 * 3. Deterministic timestamped conflict resolution (`newer updatedAt wins on load` over stale localStorage).
 * 4. Debounced POST sync on every state mutation with safe payload slimming (no 64 KiB foreground keepalive crash).
 * 5. Explicit sync status indicator states (`Synced`, `Syncing`, or exact error reason — zero silent catches).
 */

import { getStateLastUpdatedIso, parseTimestampMs, type GymStateTimestamped } from './workoutSyncEngine';
import {
  STARTUP_SYNC_TIMEOUT_MS,
  StartupTimeoutError,
  fetchWithHardTimeout
} from './startupBootResilience';

export const DEFAULT_CLOUD_SYNC_DEBOUNCE_MS = 1200;
export const MAX_UNLOAD_KEEPALIVE_BYTES = 60000;
export const MAX_SYNC_STATUS_ERROR_CHARS = 120;
export const DEFAULT_SYNC_API_ENDPOINT = '/api/state';
export const CUSTOM_SYNC_URL_VALIDATION_ERROR =
  'Enter a valid https:// URL or leave blank for built-in cloud sync';

const INTERNAL_RELATIVE_URL_BASE = 'https://sync-validator.internal';
const FORBIDDEN_URL_CODE_CHARS_REGEX = /[{}<>`\\;]/;
const FORBIDDEN_JS_SNIPPET_REGEX =
  /\b(function\b|doGet\b|doPost\b|PropertiesService\b|ContentService\b|SpreadsheetApp\b|var\s+|const\s+|let\s+|return\s+)\b|=>|\/\*|\*\//;

/**
 * URL parser check using `URL.canParse()` when available with a standard
 * `try { new URL(...) }` fallback for older mobile WebViews.
 */
export function canParseUrlWithFallback(rawUrl: string, base?: string): boolean {
  if (typeof rawUrl !== 'string' || !rawUrl) return false;
  if (typeof URL !== 'undefined' && typeof (URL as any).canParse === 'function') {
    try {
      return base !== undefined
        ? Boolean((URL as any).canParse(rawUrl, base))
        : Boolean((URL as any).canParse(rawUrl));
    } catch {
      // Fall through to constructor check
    }
  }
  try {
    if (base !== undefined) {
      new URL(rawUrl, base);
    } else {
      new URL(rawUrl);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Strict boolean Sync URL check:
 * - Uses `URL.canParse()` (with `try { new URL(...) }` fallback)
 * - Allows ONLY relative `/api/...` paths or valid `https://` URLs
 * - Rejects empty strings, whitespace, newlines, protocol-relative or inline `//`,
 *   non-HTTPS schemes (`http:`, `javascript:`, `data:`, `file:`), and JS syntax (`function`, `{`, `}`).
 */
export function isValidSyncUrl(rawUrl: unknown): boolean {
  if (typeof rawUrl !== 'string') return false;
  if (rawUrl.length === 0 || rawUrl.length > 2048) return false;

  // Reject any leading, trailing, or internal whitespace, tabs, or newlines
  if (/\s/.test(rawUrl)) return false;

  // Reject protocol-relative URLs & JS single-line comments (`//...`), or `//` anywhere after `https://`
  if (rawUrl.startsWith('//')) return false;
  const withoutHttpsPrefix = rawUrl.replace(/^https:\/\//i, '');
  if (withoutHttpsPrefix.includes('//')) return false;

  // Reject raw code characters (`{`, `}`, etc.) or pasted JS / Google Apps Script tokens
  if (FORBIDDEN_URL_CODE_CHARS_REGEX.test(rawUrl) || FORBIDDEN_JS_SNIPPET_REGEX.test(rawUrl)) {
    return false;
  }

  // Case 1: Relative `/api/...` endpoint path (e.g., `/api/state` or `/api/state?account_key=...`)
  if (rawUrl.startsWith('/')) {
    if (rawUrl !== DEFAULT_SYNC_API_ENDPOINT && !rawUrl.startsWith('/api/')) return false;
    if (!canParseUrlWithFallback(rawUrl, INTERNAL_RELATIVE_URL_BASE)) return false;
    try {
      const parsedRel = new URL(rawUrl, INTERNAL_RELATIVE_URL_BASE);
      return (
        parsedRel.origin === INTERNAL_RELATIVE_URL_BASE &&
        parsedRel.pathname.startsWith('/api/')
      );
    } catch {
      return false;
    }
  }

  // Case 2: Absolute `https://` URL only
  if (!/^https:\/\//i.test(rawUrl)) return false;
  if (!canParseUrlWithFallback(rawUrl)) return false;

  try {
    const parsedAbs = new URL(rawUrl);
    if (parsedAbs.protocol !== 'https:') return false;
    if (!parsedAbs.hostname) return false;
    if (parsedAbs.username || parsedAbs.password) return false;
    const host = parsedAbs.hostname;
    const isValidHost =
      host === 'localhost' ||
      /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) ||
      /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i.test(host);
    return isValidHost;
  } catch {
    return false;
  }
}

/**
 * Centralized Sync URL Sanitizer (`sanitizeSyncUrl`):
 * - Uses `URL.canParse()` (with `try { new URL(...) }` fallback).
 * - Allows ONLY empty strings (meaning default `/api/state`), relative `/api/...` paths,
 *   or valid `https://` URLs with no whitespace, newlines, or JS syntax (`//`, `function`, `{`, `}`).
 * - Returns `'/api/state'` for ANY empty or invalid value so `fetch()` can never crash.
 */
export function sanitizeSyncUrl(rawUrl: unknown): string {
  if (typeof rawUrl !== 'string') return DEFAULT_SYNC_API_ENDPOINT;
  if (rawUrl.length === 0) return DEFAULT_SYNC_API_ENDPOINT;
  return isValidSyncUrl(rawUrl) ? rawUrl : DEFAULT_SYNC_API_ENDPOINT;
}

/**
 * Determines whether a sync queue failure is transient (offline, network glitch, HTTP 408/429, or 5xx)
 * vs. a permanent client / URL validation error (HTTP 4xx other than 408/429, URL parse error, or invalid JSON).
 * Permanent client/URL errors must NEVER trap the offline queue in an infinite retry loop.
 */
export function isTransientRetryableSyncFailure(options: {
  httpStatus?: number | null;
  error?: unknown;
  online?: boolean;
}): boolean {
  if (options.online === false) return true;

  if (typeof options.httpStatus === 'number' && Number.isFinite(options.httpStatus)) {
    const code = options.httpStatus;
    if (code === 408 || code === 429 || code >= 500) return true;
    if (code >= 400 && code < 500) return false;
  }

  if (options.error !== undefined && options.error !== null) {
    const msg =
      options.error instanceof Error
        ? `${options.error.name}: ${options.error.message}`
        : String(options.error);
    if (
      /Failed to parse URL|Invalid URL|SyntaxError|Unexpected token|URIError/i.test(msg)
    ) {
      return false;
    }
  }

  return true;
}

export interface CustomSyncUrlValidationResult {
  valid: boolean;
  isClear: boolean;
  normalizedUrl: string;
  errorMessage: string | null;
}

/**
 * Validates user input inside the Sync Settings custom URL field (`#cloud-db-url-input`).
 * Empty input is allowed (clears custom URL so built-in `/api/state` sync is used);
 * any non-empty invalid text or pasted code snippet is blocked with a concise inline message.
 */
export function validateCustomSyncUrlInput(rawInput: unknown): CustomSyncUrlValidationResult {
  const rawStr = typeof rawInput === 'string' ? rawInput : String(rawInput ?? '');
  const trimmed = rawStr.trim();

  if (!trimmed) {
    return {
      valid: true,
      isClear: true,
      normalizedUrl: '',
      errorMessage: null
    };
  }

  // Reject if original input contained newlines or if trimmed value fails strict URL validation
  if (/[\r\n]/.test(rawStr) || !isValidSyncUrl(trimmed)) {
    return {
      valid: false,
      isClear: false,
      normalizedUrl: '',
      errorMessage: CUSTOM_SYNC_URL_VALIDATION_ERROR
    };
  }

  return {
    valid: true,
    isClear: false,
    normalizedUrl: trimmed,
    errorMessage: null
  };
}

/**
 * Sanitizes and clamps error text for `#cloud-sync-status-indicator` (max 120 chars),
 * stripping newlines, raw URLs, JS code snippets, and stack traces so errors stay
 * compact on 375px mobile screens.
 */
export function formatConciseSyncErrorText(
  rawError: unknown,
  maxChars: number = MAX_SYNC_STATUS_ERROR_CHARS
): string {
  const safeLimit = Math.min(
    MAX_SYNC_STATUS_ERROR_CHARS,
    Math.max(32, Math.floor(Number(maxChars) || MAX_SYNC_STATUS_ERROR_CHARS))
  );
  let text = String(rawError ?? '').trim();
  if (!text) return 'Sync Error: Unable to reach cloud database';

  // Collapse all newlines, tabs, and repeated whitespace into single spaces
  text = text.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();

  // Replace browser fetch URL-parse dumps or leaked JS/Apps Script snippets with concise diagnosis
  if (
    /Failed to parse URL/i.test(text) ||
    /Invalid URL/i.test(text) ||
    FORBIDDEN_JS_SNIPPET_REGEX.test(text) ||
    /\/\/\s*Paste in Google Sheets/i.test(text)
  ) {
    text = 'Sync Error: Invalid custom sync URL cleared — using /api/state';
  }

  // Strip stack-trace frames if present
  text = text.replace(/\s+at\s+\S+\s*\([^)]*\)/g, '').trim();

  // Strip raw http(s):// URLs and code braces from visible banner text
  text = text
    .replace(/https?:\/\/\S+/gi, 'cloud endpoint')
    .replace(/\{[^}]*\}/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!text) {
    text = 'Sync Error: Unable to reach cloud database';
  }

  if (text.length <= safeLimit) {
    return text;
  }
  return `${text.slice(0, safeLimit - 1).trimEnd()}…`;
}

/**
 * Deeply cleans any corrupted custom sync URL fields (`cloudDbUrl`, `customSyncUrl`, `syncUrl`,
 * plus nested `undoBackup` / `fullStateUndoBackup` / `accountsByEmail` snapshots) on a state object
 * while preserving 100% of workout and nutrition logs untouched.
 */
export function sanitizeStateSyncUrlFields(stateObj?: Record<string, any> | null): {
  wasInvalid: boolean;
  clearedUrl: string | null;
  activeCustomUrl: string;
} {
  if (!stateObj || typeof stateObj !== 'object') {
    return { wasInvalid: false, clearedUrl: null, activeCustomUrl: '' };
  }

  let wasInvalid = false;
  let clearedUrl: string | null = null;
  let activeCustomUrl = '';

  const scrubObjUrlField = (obj: Record<string, any>, field: string, isPrimary = false) => {
    if (!Object.prototype.hasOwnProperty.call(obj, field)) return;
    const rawVal = obj[field];
    if (rawVal === undefined || rawVal === null || rawVal === '') {
      if (rawVal !== '' && isPrimary) obj[field] = '';
      return;
    }
    if (typeof rawVal !== 'string') {
      obj[field] = '';
      wasInvalid = true;
      return;
    }
    const trimmed = rawVal.trim();
    if (!trimmed) {
      obj[field] = '';
      return;
    }
    if (!/[\r\n]/.test(rawVal) && isValidSyncUrl(trimmed)) {
      obj[field] = trimmed;
      if (isPrimary) activeCustomUrl = trimmed;
      return;
    }
    if (isPrimary && clearedUrl === null) {
      clearedUrl = rawVal;
    }
    obj[field] = '';
    wasInvalid = true;
  };

  scrubObjUrlField(stateObj, 'cloudDbUrl', true);
  scrubObjUrlField(stateObj, 'customSyncUrl', false);
  scrubObjUrlField(stateObj, 'syncUrl', false);

  if (stateObj.undoBackup && typeof stateObj.undoBackup === 'object') {
    scrubObjUrlField(stateObj.undoBackup, 'cloudDbUrl', false);
  }
  if (stateObj.fullStateUndoBackup && typeof stateObj.fullStateUndoBackup === 'object') {
    scrubObjUrlField(stateObj.fullStateUndoBackup, 'cloudDbUrl', false);
  }
  if (stateObj.accountsByEmail && typeof stateObj.accountsByEmail === 'object') {
    for (const acct of Object.values(stateObj.accountsByEmail)) {
      if (acct && typeof acct === 'object') {
        const acctRec = acct as Record<string, any>;
        scrubObjUrlField(acctRec, 'cloudDbUrl', false);
        if (acctRec.snapshot && typeof acctRec.snapshot === 'object') {
          scrubObjUrlField(acctRec.snapshot, 'cloudDbUrl', false);
        }
      }
    }
  }

  return { wasInvalid, clearedUrl, activeCustomUrl };
}

const KNOWN_STATE_STORAGE_KEYS = ['bws_vegan_7am_app_v1', 'bws_5day_gym_state_v1'] as const;
const KNOWN_QUEUE_STORAGE_KEYS = ['sync_outbox', 'budget_gym_offline_sync_queue_v1'] as const;
const KNOWN_STANDALONE_URL_KEYS = [
  'cloudDbUrl',
  'customSyncUrl',
  'budget_gym_cloud_db_url',
  'budget_gym_custom_sync_url'
] as const;

/**
 * Self-Healing Boot, Import & Pre-Fetch Scanner:
 * - Scans `stateObj`, all sync-related `localStorage` state keys, standalone URL keys,
 *   and pending offline queue entries (`sync_outbox`, `budget_gym_offline_sync_queue_v1`).
 * - Silently erases any corrupted custom sync URL field while keeping all workout & nutrition logs intact.
 * - Reroutes any queued offline update with an invalid endpoint to `fallbackEndpoint` (`/api/state`).
 */
export function sanitizeStoredCustomSyncUrl(
  stateObj?: Record<string, any> | null,
  options?: {
    storage?: (Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem' | 'key' | 'length'>>) | null;
    storageKey?: string;
    outboxStorageKey?: string;
    fallbackEndpoint?: string;
  }
): {
  wasInvalid: boolean;
  clearedUrl: string | null;
  activeCustomUrl: string;
  reroutedQueueItems: number;
} {
  const fallbackEndpoint = sanitizeSyncUrl(options?.fallbackEndpoint || DEFAULT_SYNC_API_ENDPOINT);
  const stateResult = sanitizeStateSyncUrlFields(stateObj);
  let wasInvalid = stateResult.wasInvalid;
  let clearedUrl = stateResult.clearedUrl;
  let reroutedQueueItems = 0;

  const store = options?.storage;
  if (!store) {
    return {
      wasInvalid,
      clearedUrl,
      activeCustomUrl: stateResult.activeCustomUrl,
      reroutedQueueItems
    };
  }

  // 1. Erase any corrupted standalone custom URL keys in localStorage
  const standaloneKeys = new Set<string>(KNOWN_STANDALONE_URL_KEYS);
  if (typeof store.length === 'number' && typeof store.key === 'function') {
    for (let i = 0; i < store.length; i += 1) {
      const k = store.key(i);
      if (k && /(cloud_?db_?url|custom_?sync_?url|apps_?script_?url)/i.test(k)) {
        standaloneKeys.add(k);
      }
    }
  }
  for (const urlKey of standaloneKeys) {
    try {
      const rawVal = store.getItem(urlKey);
      if (rawVal !== null && rawVal !== '') {
        if (!isValidSyncUrl(rawVal.trim()) || /[\r\n]/.test(rawVal)) {
          if (clearedUrl === null) clearedUrl = rawVal;
          wasInvalid = true;
          if (typeof store.removeItem === 'function') {
            store.removeItem(urlKey);
          } else {
            store.setItem(urlKey, '');
          }
        }
      }
    } catch {
      // Ignore storage access errors
    }
  }

  // 2. Scan persisted gym state JSON records and erase corrupted cloudDbUrl without touching logs
  const stateKeys = new Set<string>(KNOWN_STATE_STORAGE_KEYS);
  if (options?.storageKey) stateKeys.add(options.storageKey);
  for (const stateKey of stateKeys) {
    try {
      const existingRaw = store.getItem(stateKey);
      if (!existingRaw) continue;
      const parsed = JSON.parse(existingRaw);
      if (parsed && typeof parsed === 'object') {
        const sub = sanitizeStateSyncUrlFields(parsed);
        if (sub.wasInvalid) {
          wasInvalid = true;
          if (clearedUrl === null) clearedUrl = sub.clearedUrl;
          store.setItem(stateKey, JSON.stringify(parsed));
        }
      }
    } catch {
      // Ignore unparseable/unrelated keys
    }
  }

  // 3. Scan pending offline sync queues and reroute invalid endpoints to `/api/state`
  const queueKeys = new Set<string>(KNOWN_QUEUE_STORAGE_KEYS);
  if (options?.outboxStorageKey) queueKeys.add(options.outboxStorageKey);
  for (const qKey of queueKeys) {
    try {
      const outboxRaw = store.getItem(qKey);
      if (!outboxRaw) continue;
      const list = JSON.parse(outboxRaw);
      if (!Array.isArray(list)) continue;
      let mutated = false;
      const cleaned = list
        .filter((entry) => {
          if (!entry || typeof entry !== 'object') return true;
          const ep = typeof entry.endpoint === 'string' ? entry.endpoint : '';
          if (
            /account_key=(?:default|guest_local)(?:&|$)/i.test(ep) ||
            /(?:@|%40)7amgym\.app/i.test(ep)
          ) {
            mutated = true;
            return false;
          }
          return true;
        })
        .map((entry) => {
        if (!entry || typeof entry !== 'object') return entry;
        const nextEntry = { ...entry };
        if (
          typeof nextEntry.endpoint === 'string' &&
          nextEntry.endpoint !== 'pending_endpoint'
        ) {
          const rawEp = nextEntry.endpoint;
          if (!rawEp || !isValidSyncUrl(rawEp)) {
            if (rawEp) {
              wasInvalid = true;
              if (clearedUrl === null) clearedUrl = rawEp;
            }
            nextEntry.endpoint = fallbackEndpoint;
            reroutedQueueItems += 1;
            mutated = true;
          }
        }
        if (typeof nextEntry.payloadJson === 'string' && nextEntry.payloadJson.includes('cloudDbUrl')) {
          try {
            const p = JSON.parse(nextEntry.payloadJson);
            if (p && typeof p === 'object') {
              const pSub = sanitizeStateSyncUrlFields(p);
              if (pSub.wasInvalid) {
                nextEntry.payloadJson = JSON.stringify(p);
                wasInvalid = true;
                mutated = true;
              }
            }
          } catch {
            // Leave payloadJson untouched if unparseable
          }
        }
        return nextEntry;
      });
      if (mutated) {
        store.setItem(qKey, JSON.stringify(cleaned));
      }
    } catch {
      // Ignore queue cleanup errors
    }
  }

  return {
    wasInvalid,
    clearedUrl,
    activeCustomUrl: stateResult.activeCustomUrl,
    reroutedQueueItems
  };
}

export type CloudSyncIndicatorPhase = 'synced' | 'syncing' | 'error' | 'guest';

export const GUEST_LOCAL_ACCOUNT_KEY = 'guest_local';
export const GUEST_LOCAL_SYNC_LABEL = 'Guest Mode (Local Only — Not Synced)';

/**
 * Legacy placeholder / demo identities are NEVER a real authenticated account
 * and must never become a `gym_state` row key.
 */
export function isPlaceholderIdentityEmail(raw: unknown): boolean {
  return /@7amgym\.app$/i.test(String(raw || '').trim());
}

/**
 * Strips any legacy placeholder identity (`*@7amgym.app`) from `userProfile`, `accountsByEmail`,
 * `capturedLeads`, `undoBackup`, and `fullStateUndoBackup` without erasing workout or nutrition logs.
 */
export function sanitizeLegacyPlaceholderState(stateObj?: Record<string, any> | null): boolean {
  if (!stateObj || typeof stateObj !== 'object' || Array.isArray(stateObj)) return false;
  let changed = false;

  if (stateObj.userProfile && typeof stateObj.userProfile === 'object') {
    if (isPlaceholderIdentityEmail(stateObj.userProfile.email)) {
      stateObj.userProfile = {
        ...stateObj.userProfile,
        name: '',
        email: '',
        isGuest: true,
        authProvider: 'guest_local'
      };
      stateObj.isGuestMode = true;
      changed = true;
    }
  }

  if (stateObj.accountsByEmail && typeof stateObj.accountsByEmail === 'object') {
    for (const key of Object.keys(stateObj.accountsByEmail)) {
      const entry = stateObj.accountsByEmail[key];
      if (
        isPlaceholderIdentityEmail(key) ||
        (entry &&
          typeof entry === 'object' &&
          entry.profile &&
          isPlaceholderIdentityEmail(entry.profile.email))
      ) {
        delete stateObj.accountsByEmail[key];
        changed = true;
      } else if (entry && typeof entry === 'object' && entry.snapshot) {
        if (sanitizeLegacyPlaceholderState(entry.snapshot)) {
          changed = true;
        }
      }
    }
  }

  if (Array.isArray(stateObj.capturedLeads)) {
    const filtered = stateObj.capturedLeads.filter(
      (lead: any) => !(lead && isPlaceholderIdentityEmail(lead.email))
    );
    if (filtered.length !== stateObj.capturedLeads.length) {
      stateObj.capturedLeads = filtered;
      changed = true;
    }
  }

  if (stateObj.undoBackup && typeof stateObj.undoBackup === 'object') {
    if (sanitizeLegacyPlaceholderState(stateObj.undoBackup)) {
      changed = true;
    }
  }
  if (stateObj.fullStateUndoBackup && typeof stateObj.fullStateUndoBackup === 'object') {
    if (sanitizeLegacyPlaceholderState(stateObj.fullStateUndoBackup)) {
      changed = true;
    }
  }

  return changed;
}

export interface CloudSyncStatusSnapshot {
  phase: CloudSyncIndicatorPhase;
  label: string;
  detail: string;
  updatedAt: string | null;
  accountKey: string;
  email?: string | null;
  httpStatus?: number | null;
}

export interface LiveAuthSessionLike {
  user?: {
    id?: string | null;
    email?: string | null;
  } | null;
}

export function normalizeSyncEmail(raw: unknown): string {
  const clean = String(raw || '').trim().toLowerCase();
  if (
    !clean ||
    clean === 'default' ||
    clean === 'guest' ||
    clean === 'guest_local' ||
    clean === 'anonymous'
  ) {
    return '';
  }
  if (clean.startsWith('user_')) {
    const inner = clean.slice(5).trim();
    return inner.includes('@') && !isPlaceholderIdentityEmail(inner) ? inner : '';
  }
  return clean.includes('@') && !isPlaceholderIdentityEmail(clean) ? clean : '';
}

/**
 * Resolves the canonical Supabase `gym_state.id` (`accountKey`) and `/api/state` URL
 * identically across Phone and Desktop browsers.
 */
export function resolveSyncAccountEndpoint(options: {
  state?: Record<string, any> | null;
  liveSession?: LiveAuthSessionLike | null;
  origin?: string | null;
  prodFallbackOrigin?: string;
  isNativePlatform?: boolean;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  storageKey?: string;
}): {
  accountKey: string;
  email: string;
  endpoint: string;
  clearedInvalidCustomUrl?: boolean;
} {
  const sanitizedCustom = sanitizeStoredCustomSyncUrl(options.state || null, {
    storage: options.storage,
    storageKey: options.storageKey
  });

  // The ONLY identity allowed to sync is the email of the active authenticated session (`user.email`).
  // Never a fallback constant, saved profile label, or stale cached account: without a live session the app is
  // strictly local-only (Local Guest Mode) and NEVER touches `/api/state` or the shared `default` row.
  const email = normalizeSyncEmail(options.liveSession?.user?.email);
  if (!email) {
    return {
      accountKey: GUEST_LOCAL_ACCOUNT_KEY,
      email: '',
      endpoint: '',
      clearedInvalidCustomUrl: sanitizedCustom.wasInvalid
    };
  }

  if (sanitizedCustom.activeCustomUrl) {
    return {
      accountKey: `user_${email}`,
      email,
      endpoint: sanitizedCustom.activeCustomUrl,
      clearedInvalidCustomUrl: false
    };
  }

  const accountKey = `user_${email}`;

  const prodOrigin = (options.prodFallbackOrigin || 'https://7am-gym-app.vercel.app').replace(/\/+$/, '');
  const rawOrigin = String(options.origin || '').trim().replace(/\/+$/, '');
  const params = new URLSearchParams();
  params.set('account_key', accountKey);
  if (email) {
    params.set('email', email);
  }

  // On local `http://` dev servers, return relative `/api/state?...` so `isValidSyncUrl` (strictly `https://` or `/api/...`) passes 100%
  if (!options.isNativePlatform && /^http:\/\//i.test(rawOrigin)) {
    return {
      accountKey,
      email,
      endpoint: `/api/state?${params.toString()}`,
      clearedInvalidCustomUrl: sanitizedCustom.wasInvalid
    };
  }

  const baseOrigin =
    options.isNativePlatform || !/^https:\/\//i.test(rawOrigin) ? prodOrigin : rawOrigin;

  return {
    accountKey,
    email,
    endpoint: `${baseOrigin}/api/state?${params.toString()}`,
    clearedInvalidCustomUrl: sanitizedCustom.wasInvalid
  };
}

/**
 * Generates a strictly monotonic ISO-8601 `updatedAt` timestamp so sequential
 * mutations within the same millisecond still sort deterministically.
 */
export function nextMonotonicUpdatedAtIso(
  previousStateOrIso?: GymStateTimestamped | string | null,
  nowMs: number = Date.now()
): string {
  const prevIso =
    typeof previousStateOrIso === 'string'
      ? previousStateOrIso
      : getStateLastUpdatedIso(previousStateOrIso || null);
  const prevMs = parseTimestampMs(prevIso);
  const effectiveMs = prevMs >= nowMs ? prevMs + 1 : nowMs;
  return new Date(effectiveMs).toISOString();
}

export function stampMonotonicStateUpdatedAt<T extends GymStateTimestamped>(
  stateObj: T,
  nowMs: number = Date.now()
): string {
  const nextIso = nextMonotonicUpdatedAtIso(stateObj, nowMs);
  if (stateObj && typeof stateObj === 'object') {
    stateObj.updatedAt = nextIso;
    stateObj.last_updated = nextIso;
  }
  return nextIso;
}

/**
 * Prepares a compact, JSON-serialized payload for `POST /api/state`, removing
 * transient UI backups and redundant duplicate log mirrors inside `accountsByEmail`
 * so mobile payloads stay small and fast without losing a single logged set or meal.
 */
export function prepareCloudSyncJsonPayload(stateObj: Record<string, any>): {
  json: string;
  byteLength: number;
} {
  const clean: Record<string, any> = {};
  for (const key of Object.keys(stateObj || {})) {
    if (key === 'undoBackup' || key === 'pendingMachineSwapPreviews') continue;
    if (key === 'userProfile' && stateObj.userProfile && typeof stateObj.userProfile === 'object') {
      const cleanProfile = { ...stateObj.userProfile };
      delete cleanProfile.passwordHash;
      clean.userProfile = cleanProfile;
      continue;
    }
    if (
      key === 'accountsByEmail' &&
      stateObj.accountsByEmail &&
      typeof stateObj.accountsByEmail === 'object'
    ) {
      // Preserve account profile metadata without triplicating the full top-level workoutLogs dictionary
      const slimAccounts: Record<string, any> = {};
      for (const [acctEmail, acctVal] of Object.entries(stateObj.accountsByEmail)) {
        if (acctVal && typeof acctVal === 'object') {
          const entry = acctVal as Record<string, any>;
          const slimProfile =
            entry.profile && typeof entry.profile === 'object' ? { ...entry.profile } : null;
          if (slimProfile) delete slimProfile.passwordHash;
          slimAccounts[acctEmail] = {
            profile: slimProfile,
            currentWeek: entry.currentWeek || stateObj.currentWeek || 1,
            completedWeeks: entry.completedWeeks || {}
          };
        }
      }
      clean.accountsByEmail = slimAccounts;
      continue;
    }
    clean[key] = stateObj[key];
  }

  const json = JSON.stringify(clean);
  const byteLength =
    typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(json).byteLength : json.length;
  return { json, byteLength };
}

export interface CloudEnvelopeOrState<T extends GymStateTimestamped = GymStateTimestamped> {
  configured?: boolean;
  ok?: boolean;
  accountId?: string;
  updatedAt?: string | null;
  last_updated?: string | null;
  data?: T | null;
  error?: string | null;
  [key: string]: any;
}

export interface TimestampedConflictResolution<T extends GymStateTimestamped = GymStateTimestamped> {
  winner: 'remote' | 'local' | 'equal';
  shouldHydrateRemote: boolean;
  shouldPushLocal: boolean;
  localUpdatedAt: string | null;
  remoteUpdatedAt: string | null;
  localMs: number;
  remoteMs: number;
  authoritativeState: T | null;
}

function isValidHydratableRemoteState(candidate: unknown): candidate is Record<string, any> {
  if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) return false;
  const obj = candidate as Record<string, any>;
  return Boolean(
    obj.workoutLogs ||
      obj.fuelLogs ||
      obj.checkedMeals ||
      obj.selectedDayIndex !== undefined ||
      obj.currentWeek !== undefined ||
      obj.userProfile
  );
}

/**
 * Strict Timestamped Conflict Resolution (`newer updatedAt wins on load`):
 * - When remote state exists and `remoteMs > localMs` (or local has no `updatedAt` yet, `localMs === 0`),
 *   remote wins and hydrates over stale `localStorage`.
 * - When `localMs > remoteMs` (or remote is empty while local has `localMs > 0`),
 *   local wins and triggers a cloud POST so Supabase receives the newer local state.
 * - When `localMs === remoteMs`, both sides are already synchronized.
 */
export function resolveTimestampedCloudConflict<T extends GymStateTimestamped = GymStateTimestamped>(
  localState: T | null | undefined,
  remoteEnvelopeOrState: CloudEnvelopeOrState<T> | T | null | undefined
): TimestampedConflictResolution<T> {
  const localIso = getStateLastUpdatedIso(localState || null);
  const localMs = parseTimestampMs(localIso);

  let remoteData: T | null = null;
  let envelopeIso: string | null = null;

  if (remoteEnvelopeOrState && typeof remoteEnvelopeOrState === 'object') {
    const env = remoteEnvelopeOrState as CloudEnvelopeOrState<T>;
    if ('data' in env || 'configured' in env) {
      remoteData = isValidHydratableRemoteState(env.data) ? (env.data as T) : null;
      const envTsCandidates = [env.updatedAt, env.last_updated];
      for (const raw of envTsCandidates) {
        if (typeof raw === 'string' && raw.trim() && parseTimestampMs(raw) > parseTimestampMs(envelopeIso)) {
          envelopeIso = raw.trim();
        }
      }
    } else if (isValidHydratableRemoteState(env)) {
      remoteData = env as T;
    }
  }

  if (!remoteData) {
    const hasLocalTimestampedMutations = Boolean(localState && localMs > 0);
    return {
      winner: hasLocalTimestampedMutations ? 'local' : 'equal',
      shouldHydrateRemote: false,
      shouldPushLocal: hasLocalTimestampedMutations,
      localUpdatedAt: localIso,
      remoteUpdatedAt: null,
      localMs,
      remoteMs: 0,
      authoritativeState: localState ? (JSON.parse(JSON.stringify(localState)) as T) : null
    };
  }

  const dataIso = getStateLastUpdatedIso(remoteData);
  const envMs = parseTimestampMs(envelopeIso);
  const dataMs = parseTimestampMs(dataIso);
  const remoteMs = Math.max(envMs, dataMs);
  const remoteIso =
    envMs >= dataMs ? envelopeIso || dataIso : dataIso || envelopeIso;

  const remoteIsNewer = remoteMs > localMs;
  const localIsUntimestampedSeed = localMs === 0;

  if (remoteIsNewer || localIsUntimestampedSeed) {
    const clonedRemote = JSON.parse(JSON.stringify(remoteData)) as T;
    const effectiveRemoteIso = remoteIso || new Date().toISOString();
    clonedRemote.updatedAt = effectiveRemoteIso;
    clonedRemote.last_updated = effectiveRemoteIso;
    return {
      winner: 'remote',
      shouldHydrateRemote: true,
      shouldPushLocal: false,
      localUpdatedAt: localIso,
      remoteUpdatedAt: effectiveRemoteIso,
      localMs,
      remoteMs,
      authoritativeState: clonedRemote
    };
  }

  if (localMs > remoteMs) {
    const clonedLocal = JSON.parse(JSON.stringify(localState)) as T;
    if (localIso) {
      clonedLocal.updatedAt = localIso;
      clonedLocal.last_updated = localIso;
    }
    return {
      winner: 'local',
      shouldHydrateRemote: false,
      shouldPushLocal: true,
      localUpdatedAt: localIso,
      remoteUpdatedAt: remoteIso,
      localMs,
      remoteMs,
      authoritativeState: clonedLocal
    };
  }

  return {
    winner: 'equal',
    shouldHydrateRemote: false,
    shouldPushLocal: false,
    localUpdatedAt: localIso,
    remoteUpdatedAt: remoteIso,
    localMs,
    remoteMs,
    authoritativeState: localState ? (JSON.parse(JSON.stringify(localState)) as T) : null
  };
}

function summarizeSyncErrorLabel(rawReason: string): string {
  const clean = formatConciseSyncErrorText(rawReason, MAX_SYNC_STATUS_ERROR_CHARS);
  if (!clean) return 'Sync Error: Unable to reach cloud database';
  if (/not configured|missing SUPABASE/i.test(clean)) {
    return 'Sync Error: Cloud DB not configured';
  }
  if (/offline|failed to fetch|networkerror/i.test(clean)) {
    return 'Offline: Saved locally (sync queued)';
  }
  return clean.startsWith('Sync Error') ? clean : formatConciseSyncErrorText(`Sync Error: ${clean}`, MAX_SYNC_STATUS_ERROR_CHARS);
}

export interface CloudStateSyncClientOptions<T extends GymStateTimestamped = GymStateTimestamped> {
  getState: () => T;
  resolveAccountEndpoint: () => { accountKey: string; email: string; endpoint: string };
  onApplyRemoteState: (remoteState: T, updatedAtIso: string) => void;
  onStatusChange?: (status: CloudSyncStatusSnapshot) => void;
  persistLocalState?: (state: T) => void;
  fetchImpl?: typeof fetch;
  isOnlineFn?: () => boolean;
  debounceMs?: number;
  /** Hard timeout (ms) per `/api/state` request so sync never hangs indefinitely on "Syncing" (default 4500ms). */
  requestTimeoutMs?: number;
  setTimer?: (cb: () => void, ms: number) => any;
  clearTimer?: (handle: any) => void;
}

export interface CloudStateSyncClient<T extends GymStateTimestamped = GymStateTimestamped> {
  getStatus: () => CloudSyncStatusSnapshot;
  scheduleMutationPush: (reason?: string) => void;
  flushPendingPush: (opts?: { unload?: boolean }) => Promise<{ saved: boolean; updatedAt: string | null; error: string | null } | null>;
  cancelPendingPush: () => void;
  pushToCloudNow: (opts?: { reason?: string; unload?: boolean; forceOverwrite?: boolean }) => Promise<{ saved: boolean; updatedAt: string | null; error: string | null; appliedRemoteConflict?: boolean }>;
  hydrateFromCloud: (opts?: { forceRemote?: boolean }) => Promise<{ ok: boolean; winner: 'remote' | 'local' | 'equal' | 'error'; updatedAt: string | null; error: string | null }>;
}

export function createCloudStateSyncClient<T extends GymStateTimestamped = GymStateTimestamped>(
  options: CloudStateSyncClientOptions<T>
): CloudStateSyncClient<T> {
  const fetchFn =
    options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  const isOnline =
    options.isOnlineFn ||
    (() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
  const setTimerFn = options.setTimer || ((cb: () => void, ms: number) => setTimeout(cb, ms));
  const clearTimerFn = options.clearTimer || ((handle: any) => clearTimeout(handle));
  const debounceMs = Math.max(0, options.debounceMs ?? DEFAULT_CLOUD_SYNC_DEBOUNCE_MS);
  const requestTimeoutMs = Math.max(
    50,
    Math.floor(Number(options.requestTimeoutMs) || STARTUP_SYNC_TIMEOUT_MS)
  );

  let pendingTimer: any = null;
  let pendingReason: string | null = null;
  let isHydratingRemote = false;

  const initialAcct = options.resolveAccountEndpoint();
  const isGuestAccount = (acct: { accountKey: string; email?: string; endpoint: string }) => {
    if (!acct.endpoint || !acct.accountKey) return true;
    if (acct.accountKey === GUEST_LOCAL_ACCOUNT_KEY || acct.accountKey === 'default') return true;
    if (!acct.accountKey.startsWith('user_')) return true;
    const keyEmail = acct.accountKey.slice(5).trim();
    if (!keyEmail || isPlaceholderIdentityEmail(keyEmail)) return true;
    if (acct.email !== undefined && (!acct.email || isPlaceholderIdentityEmail(acct.email))) {
      return true;
    }
    return false;
  };
  const guestStatus = (updatedAt: string | null): CloudSyncStatusSnapshot => ({
    phase: 'guest',
    label: GUEST_LOCAL_SYNC_LABEL,
    detail: GUEST_LOCAL_SYNC_LABEL,
    updatedAt,
    accountKey: GUEST_LOCAL_ACCOUNT_KEY,
    email: null,
    httpStatus: null
  });
  const initialIsGuest = isGuestAccount(initialAcct);
  let currentStatus: CloudSyncStatusSnapshot = initialIsGuest
    ? guestStatus(getStateLastUpdatedIso(options.getState()))
    : {
    phase: 'syncing',
    label: 'Syncing',
    detail: 'Checking cloud database...',
    updatedAt: getStateLastUpdatedIso(options.getState()),
    accountKey: initialAcct.accountKey,
    email: normalizeSyncEmail(initialAcct.email) || null,
    httpStatus: null
  };

  function emitStatus(next: CloudSyncStatusSnapshot) {
    if (next.phase !== 'guest' && next.email === undefined) {
      const latestAcct = options.resolveAccountEndpoint();
      next = {
        ...next,
        email: normalizeSyncEmail(latestAcct?.email) || null
      };
    }
    currentStatus = next;
    options.onStatusChange?.(next);
  }

  function cancelPendingPush() {
    if (pendingTimer !== null) {
      clearTimerFn(pendingTimer);
      pendingTimer = null;
    }
    pendingReason = null;
  }

  async function pushToCloudNow(opts?: {
    reason?: string;
    unload?: boolean;
    forceOverwrite?: boolean;
  }): Promise<{
    saved: boolean;
    updatedAt: string | null;
    error: string | null;
    appliedRemoteConflict?: boolean;
  }> {
    cancelPendingPush();
    const state = options.getState();
    sanitizeStateSyncUrlFields(state as Record<string, any>);
    const resolvedAcct = options.resolveAccountEndpoint();
    const { accountKey, endpoint: resolvedEndpoint } = resolvedAcct;
    const endpoint = sanitizeSyncUrl(resolvedEndpoint);

    const existingIso = getStateLastUpdatedIso(state);
    const effectiveIso = existingIso || stampMonotonicStateUpdatedAt(state);
    state.updatedAt = effectiveIso;
    state.last_updated = effectiveIso;
    options.persistLocalState?.(state);

    // Guest mode: persist strictly in local storage, never call `/api/state` or write the shared `default` row.
    if (isGuestAccount(resolvedAcct)) {
      emitStatus(guestStatus(effectiveIso));
      return { saved: false, updatedAt: effectiveIso, error: null };
    }

    if (!isOnline()) {
      const errMsg = 'Device is offline — saved locally and queued for cloud sync.';
      emitStatus({
        phase: 'error',
        label: summarizeSyncErrorLabel(errMsg),
        detail: errMsg,
        updatedAt: effectiveIso,
        accountKey,
        httpStatus: null
      });
      return { saved: false, updatedAt: effectiveIso, error: errMsg };
    }

    if (!fetchFn) {
      const concise = formatConciseSyncErrorText('Browser fetch API is unavailable.');
      emitStatus({
        phase: 'error',
        label: summarizeSyncErrorLabel(concise),
        detail: concise,
        updatedAt: effectiveIso,
        accountKey,
        httpStatus: null
      });
      return { saved: false, updatedAt: effectiveIso, error: concise };
    }

    emitStatus({
      phase: 'syncing',
      label: 'Syncing',
      detail: 'Saving changes to cloud database...',
      updatedAt: effectiveIso,
      accountKey,
      httpStatus: null
    });

    const stateToSend = opts?.forceOverwrite
      ? ({ ...state, forceOverwrite: true, resetReason: opts.reason || 'manual_reset' } as Record<string, any>)
      : (state as Record<string, any>);
    const { json, byteLength } = prepareCloudSyncJsonPayload(stateToSend);
    const useKeepalive = Boolean(opts?.unload && byteLength < MAX_UNLOAD_KEEPALIVE_BYTES);

    try {
      const resp = await fetchWithHardTimeout(
        endpoint,
        {
          method: 'POST',
          cache: 'no-store',
          keepalive: useKeepalive,
          headers: {
            'Content-Type': 'application/json',
            'X-Account-Key': accountKey
          },
          body: json
        },
        requestTimeoutMs,
        fetchFn
      );

      const rawText = await resp.text();
      let payload: Record<string, any> = {};
      if (rawText) {
        try {
          payload = JSON.parse(rawText);
        } catch {
          payload = { error: rawText.slice(0, 200) };
        }
      }

      // Server detected strictly newer cloud state (`409 remote_newer`) -> hydrate remote instead of clobbering!
      if (
        resp.status === 409 &&
        payload &&
        payload.conflict === 'remote_newer' &&
        isValidHydratableRemoteState(payload.data)
      ) {
        const remoteIso =
          (typeof payload.updatedAt === 'string' && payload.updatedAt) ||
          (typeof payload.last_updated === 'string' && payload.last_updated) ||
          new Date().toISOString();
        isHydratingRemote = true;
        try {
          options.onApplyRemoteState(payload.data as T, remoteIso);
        } finally {
          isHydratingRemote = false;
        }
        emitStatus({
          phase: 'synced',
          label: 'Synced',
          detail: 'Loaded newer cloud progress from another device.',
          updatedAt: remoteIso,
          accountKey,
          httpStatus: 200
        });
        return {
          saved: true,
          updatedAt: remoteIso,
          error: null,
          appliedRemoteConflict: true
        };
      }

      if (!resp.ok || payload.configured === false || payload.saved === false) {
        const rawReason =
          (typeof payload.error === 'string' && payload.error.trim()) ||
          (payload.configured === false
            ? 'Cloud sync not configured on server (missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY).'
            : `POST /api/state failed with HTTP ${resp.status}.`);
        const conciseReason = formatConciseSyncErrorText(rawReason);
        emitStatus({
          phase: 'error',
          label: summarizeSyncErrorLabel(conciseReason),
          detail: conciseReason,
          updatedAt: effectiveIso,
          accountKey,
          httpStatus: resp.status
        });
        return { saved: false, updatedAt: effectiveIso, error: conciseReason };
      }

      const confirmedIso =
        (typeof payload.updatedAt === 'string' && payload.updatedAt) ||
        (typeof payload.last_updated === 'string' && payload.last_updated) ||
        effectiveIso;
      state.updatedAt = confirmedIso;
      state.last_updated = confirmedIso;
      options.persistLocalState?.(state);

      emitStatus({
        phase: 'synced',
        label: 'Synced',
        detail: `Synced to cloud (${accountKey})`,
        updatedAt: confirmedIso,
        accountKey,
        httpStatus: resp.status
      });
      return { saved: true, updatedAt: confirmedIso, error: null };
    } catch (err) {
      const isTimeout = err instanceof StartupTimeoutError || /timed out|AbortError/i.test(String(err));
      const netMsg = formatConciseSyncErrorText(
        isTimeout
          ? 'Sync timeout — saved locally on this device.'
          : err instanceof Error && err.message
            ? `Network error pushing to /api/state: ${err.message}`
            : 'Network error pushing to /api/state.'
      );
      emitStatus({
        phase: 'error',
        label: summarizeSyncErrorLabel(netMsg),
        detail: netMsg,
        updatedAt: effectiveIso,
        accountKey,
        httpStatus: null
      });
      return { saved: false, updatedAt: effectiveIso, error: netMsg };
    } finally {
      if (currentStatus.phase === 'syncing') {
        const fallbackMsg = 'Sync interrupted — progress is saved locally.';
        emitStatus({
          phase: 'error',
          label: summarizeSyncErrorLabel(fallbackMsg),
          detail: fallbackMsg,
          updatedAt: effectiveIso,
          accountKey,
          httpStatus: null
        });
      }
    }
  }

  function scheduleMutationPush(reason = 'state_mutation') {
    if (isHydratingRemote) return;
    const state = options.getState();
    const nextIso = stampMonotonicStateUpdatedAt(state);
    options.persistLocalState?.(state);

    const scheduledAcct = options.resolveAccountEndpoint();
    const { accountKey } = scheduledAcct;
    if (isGuestAccount(scheduledAcct)) {
      emitStatus(guestStatus(nextIso));
      return;
    }
    if (!isOnline()) {
      const errMsg = 'Device is offline — saved locally and queued for cloud sync.';
      emitStatus({
        phase: 'error',
        label: summarizeSyncErrorLabel(errMsg),
        detail: errMsg,
        updatedAt: nextIso,
        accountKey,
        httpStatus: null
      });
      return;
    }

    emitStatus({
      phase: 'syncing',
      label: 'Syncing',
      detail: 'Changes queued — syncing to cloud...',
      updatedAt: nextIso,
      accountKey,
      httpStatus: null
    });

    if (pendingTimer !== null) {
      clearTimerFn(pendingTimer);
      pendingTimer = null;
    }
    pendingReason = reason;

    if (debounceMs === 0) {
      const r = pendingReason;
      pendingReason = null;
      void pushToCloudNow({ reason: r });
      return;
    }

    pendingTimer = setTimerFn(() => {
      const r = pendingReason || reason;
      pendingTimer = null;
      pendingReason = null;
      void pushToCloudNow({ reason: r });
    }, debounceMs);
  }

  async function flushPendingPush(opts?: { unload?: boolean }) {
    if (pendingTimer === null && !pendingReason) return null;
    const r = pendingReason || 'flush';
    cancelPendingPush();
    return pushToCloudNow({ reason: r, unload: opts?.unload });
  }

  async function hydrateFromCloud(opts?: { forceRemote?: boolean }): Promise<{
    ok: boolean;
    winner: 'remote' | 'local' | 'equal' | 'error';
    updatedAt: string | null;
    error: string | null;
  }> {
    const localState = options.getState();
    sanitizeStateSyncUrlFields(localState as Record<string, any>);
    const hydrateAcct = options.resolveAccountEndpoint();
    const { accountKey, endpoint: resolvedEndpoint } = hydrateAcct;
    const endpoint = sanitizeSyncUrl(resolvedEndpoint);
    const localIso = getStateLastUpdatedIso(localState);

    // Guest mode never pulls from the cloud: no authenticated identity means no `/api/state` request at all.
    if (isGuestAccount(hydrateAcct)) {
      emitStatus(guestStatus(localIso));
      return { ok: true, winner: 'local', updatedAt: localIso, error: null };
    }

    if (!isOnline()) {
      const errMsg = 'Device is offline — displaying saved local data.';
      emitStatus({
        phase: 'error',
        label: summarizeSyncErrorLabel(errMsg),
        detail: errMsg,
        updatedAt: localIso,
        accountKey,
        httpStatus: null
      });
      return { ok: false, winner: 'error', updatedAt: localIso, error: errMsg };
    }

    if (!fetchFn) {
      const errMsg = formatConciseSyncErrorText('Browser fetch API is unavailable.');
      emitStatus({
        phase: 'error',
        label: summarizeSyncErrorLabel(errMsg),
        detail: errMsg,
        updatedAt: localIso,
        accountKey,
        httpStatus: null
      });
      return { ok: false, winner: 'error', updatedAt: localIso, error: errMsg };
    }

    emitStatus({
      phase: 'syncing',
      label: 'Syncing',
      detail: 'Checking cloud for newer workouts & nutrition logs...',
      updatedAt: localIso,
      accountKey,
      httpStatus: null
    });

    const sep = endpoint.includes('?') ? '&' : '?';
    const getUrl = `${endpoint}${sep}t=${Date.now()}`;

    try {
      const resp = await fetchWithHardTimeout(
        getUrl,
        {
          method: 'GET',
          cache: 'no-store',
          headers: {
            'Cache-Control': 'no-cache, no-store, must-revalidate',
            Pragma: 'no-cache',
            'X-Account-Key': accountKey
          }
        },
        requestTimeoutMs,
        fetchFn
      );

      const rawText = await resp.text();
      let payload: CloudEnvelopeOrState<T> = {};
      if (rawText) {
        try {
          payload = JSON.parse(rawText);
        } catch {
          payload = { ok: false, error: rawText.slice(0, 200) };
        }
      }

      if (!resp.ok || payload.configured === false || payload.ok === false) {
        const rawReason =
          (typeof payload.error === 'string' && payload.error.trim()) ||
          (payload.configured === false
            ? 'Cloud sync not configured on server (missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY).'
            : `GET /api/state failed with HTTP ${resp.status}.`);
        const conciseReason = formatConciseSyncErrorText(rawReason);
        emitStatus({
          phase: 'error',
          label: summarizeSyncErrorLabel(conciseReason),
          detail: conciseReason,
          updatedAt: localIso,
          accountKey,
          httpStatus: resp.status
        });
        return { ok: false, winner: 'error', updatedAt: localIso, error: conciseReason };
      }

      if (opts?.forceRemote && isValidHydratableRemoteState(payload.data)) {
        cancelPendingPush();
        const forcedIso =
          (typeof payload.updatedAt === 'string' && payload.updatedAt) ||
          (typeof payload.last_updated === 'string' && payload.last_updated) ||
          getStateLastUpdatedIso(payload.data) ||
          new Date().toISOString();
        const cloned = JSON.parse(JSON.stringify(payload.data)) as T;
        cloned.updatedAt = forcedIso;
        cloned.last_updated = forcedIso;
        isHydratingRemote = true;
        try {
          options.onApplyRemoteState(cloned, forcedIso);
        } finally {
          isHydratingRemote = false;
        }
        emitStatus({
          phase: 'synced',
          label: 'Synced',
          detail: 'Downloaded latest cloud backup.',
          updatedAt: forcedIso,
          accountKey,
          httpStatus: resp.status
        });
        return { ok: true, winner: 'remote', updatedAt: forcedIso, error: null };
      }

      const resolution = resolveTimestampedCloudConflict<T>(localState, payload);

      if (resolution.shouldHydrateRemote && resolution.authoritativeState) {
        cancelPendingPush();
        const remoteIso = resolution.remoteUpdatedAt || new Date().toISOString();
        isHydratingRemote = true;
        try {
          options.onApplyRemoteState(resolution.authoritativeState, remoteIso);
        } finally {
          isHydratingRemote = false;
        }
        emitStatus({
          phase: 'synced',
          label: 'Synced',
          detail: 'Hydrated newer cloud state.',
          updatedAt: remoteIso,
          accountKey,
          httpStatus: resp.status
        });
        return { ok: true, winner: 'remote', updatedAt: remoteIso, error: null };
      }

      if (resolution.shouldPushLocal) {
        const pushRes = await pushToCloudNow({ reason: 'local_newer_on_load' });
        return {
          ok: pushRes.saved,
          winner: pushRes.saved ? 'local' : 'error',
          updatedAt: pushRes.updatedAt,
          error: pushRes.error
        };
      }

      emitStatus({
        phase: 'synced',
        label: 'Synced',
        detail: 'Up to date with cloud.',
        updatedAt: resolution.remoteUpdatedAt || localIso,
        accountKey,
        httpStatus: resp.status
      });
      return {
        ok: true,
        winner: 'equal',
        updatedAt: resolution.remoteUpdatedAt || localIso,
        error: null
      };
    } catch (err) {
      const isTimeout = err instanceof StartupTimeoutError || /timed out|AbortError/i.test(String(err));
      const netMsg = formatConciseSyncErrorText(
        isTimeout
          ? 'Sync timeout — displaying saved local data.'
          : err instanceof Error && err.message
            ? `Network error reading /api/state: ${err.message}`
            : 'Network error reading /api/state.'
      );
      emitStatus({
        phase: 'error',
        label: summarizeSyncErrorLabel(netMsg),
        detail: netMsg,
        updatedAt: localIso,
        accountKey,
        httpStatus: null
      });
      return { ok: false, winner: 'error', updatedAt: localIso, error: netMsg };
    } finally {
      if (currentStatus.phase === 'syncing') {
        const fallbackMsg = 'Sync interrupted — displaying saved local data.';
        emitStatus({
          phase: 'error',
          label: summarizeSyncErrorLabel(fallbackMsg),
          detail: fallbackMsg,
          updatedAt: localIso,
          accountKey,
          httpStatus: null
        });
      }
    }
  }

  return {
    getStatus: () => currentStatus,
    scheduleMutationPush,
    flushPendingPush,
    cancelPendingPush,
    pushToCloudNow,
    hydrateFromCloud
  };
}
