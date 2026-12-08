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

export const DEFAULT_CLOUD_SYNC_DEBOUNCE_MS = 1200;
export const MAX_UNLOAD_KEEPALIVE_BYTES = 60000;
export const MAX_SYNC_STATUS_ERROR_CHARS = 120;

const INTERNAL_RELATIVE_URL_BASE = 'https://sync-validator.internal';
const FORBIDDEN_URL_CODE_CHARS_REGEX = /[{}<>`\\;]/;
const FORBIDDEN_JS_SNIPPET_REGEX =
  /\b(function\s*[a-zA-Z0-9_$]*\s*\(|PropertiesService|ContentService|SpreadsheetApp|var\s+|const\s+|let\s+)\b|=>|\/\*|\*\//;

/**
 * Strict Sync URL Validator (`isValidSyncUrl`):
 * - Uses `new URL()`
 * - Allows ONLY `https://` absolute URLs or relative `/api/...` paths
 * - Strictly rejects any whitespace, newlines, protocol-relative `//...` comments,
 *   non-HTTPS schemes (`http:`, `javascript:`, `data:`, `file:`), or JS code snippets.
 */
export function isValidSyncUrl(rawUrl: unknown): boolean {
  if (typeof rawUrl !== 'string') return false;
  if (rawUrl.length === 0 || rawUrl.length > 2048) return false;

  // Reject any leading, trailing, or internal whitespace, tabs, or newlines
  if (/\s/.test(rawUrl)) return false;

  // Reject protocol-relative URLs & JS single-line comments (`//...`)
  if (rawUrl.startsWith('//')) return false;

  // Reject raw code characters or pasted JS / Google Apps Script tokens
  if (FORBIDDEN_URL_CODE_CHARS_REGEX.test(rawUrl) || FORBIDDEN_JS_SNIPPET_REGEX.test(rawUrl)) {
    return false;
  }

  // Case 1: Relative `/api/...` endpoint path
  if (rawUrl.startsWith('/')) {
    if (!rawUrl.startsWith('/api/')) return false;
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

export interface CustomSyncUrlValidationResult {
  valid: boolean;
  isClear: boolean;
  normalizedUrl: string;
  errorMessage: string | null;
}

/**
 * Validates user input inside the Sync Settings custom URL field (`#cloud-db-url-input`).
 * Empty input is allowed (clears custom URL so automatic `/api/state` sync is used);
 * any non-empty invalid text or pasted code snippet is blocked with a clear inline message.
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
    const looksLikeAppsScript =
      rawStr.trimStart().startsWith('//') ||
      FORBIDDEN_JS_SNIPPET_REGEX.test(rawStr) ||
      /\bdoGet\b|\bdoPost\b/.test(rawStr);

    return {
      valid: false,
      isClear: false,
      normalizedUrl: '',
      errorMessage: looksLikeAppsScript
        ? 'That is Google Apps Script code, not a URL. Deploy the script as a Web App first and paste its https://script.google.com/... URL, or leave blank for automatic cloud sync.'
        : 'Enter a valid https:// URL (or /api/... path) with no spaces, or leave blank to use automatic cloud sync.'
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
 * Sanitizes and truncates error text for `#cloud-sync-status-indicator` (max ~120 chars),
 * stripping newlines, raw long URLs, code snippets, and stack traces so errors never
 * expand the mobile header layout.
 */
export function formatConciseSyncErrorText(
  rawError: unknown,
  maxChars: number = MAX_SYNC_STATUS_ERROR_CHARS
): string {
  const safeLimit = Math.max(32, Math.floor(Number(maxChars) || MAX_SYNC_STATUS_ERROR_CHARS));
  let text = String(rawError ?? '').trim();
  if (!text) return 'Sync Error: Unable to reach cloud database';

  // Collapse all newlines, tabs, and repeated whitespace into single spaces
  text = text.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();

  // Replace browser fetch URL-parse dumps (which echo the entire corrupted string) with concise diagnosis
  if (/Failed to parse URL/i.test(text) || /Invalid URL/i.test(text)) {
    text = 'Sync Error: Invalid custom sync URL cleared — using /api/state';
  }

  // Strip stack-trace frames if present
  text = text.replace(/\s+at\s+\S+\s*\([^)]*\)/g, '').trim();

  // Shorten long raw URLs embedded in error messages so they cannot blow out mobile width
  text = text.replace(/https?:\/\/\S{40,}/gi, (match) => {
    try {
      const u = new URL(match);
      return `${u.origin}/…`;
    } catch {
      return `${match.slice(0, 32)}…`;
    }
  });

  if (text.length <= safeLimit) {
    return text;
  }
  return `${text.slice(0, safeLimit - 1).trimEnd()}…`;
}

/**
 * Inspects `stateObj.cloudDbUrl` (and optional `localStorage` state + `sync_outbox`).
 * If `cloudDbUrl` is corrupted / invalid, automatically clears it to `''` so sync
 * falls back cleanly to `/api/state` without throwing in `fetch()`.
 */
export function sanitizeStoredCustomSyncUrl(
  stateObj?: Record<string, any> | null,
  options?: {
    storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
    storageKey?: string;
    outboxStorageKey?: string;
  }
): {
  wasInvalid: boolean;
  clearedUrl: string | null;
  activeCustomUrl: string;
} {
  if (!stateObj || typeof stateObj !== 'object') {
    return { wasInvalid: false, clearedUrl: null, activeCustomUrl: '' };
  }

  const rawStored = typeof stateObj.cloudDbUrl === 'string' ? stateObj.cloudDbUrl : '';
  const trimmedStored = rawStored.trim();

  if (!trimmedStored) {
    if (rawStored !== '') stateObj.cloudDbUrl = '';
    return { wasInvalid: false, clearedUrl: null, activeCustomUrl: '' };
  }

  // Valid only if there were no newlines in rawStored AND trimmedStored passes isValidSyncUrl
  if (!/[\r\n]/.test(rawStored) && isValidSyncUrl(trimmedStored)) {
    if (stateObj.cloudDbUrl !== trimmedStored) {
      stateObj.cloudDbUrl = trimmedStored;
    }
    return { wasInvalid: false, clearedUrl: null, activeCustomUrl: trimmedStored };
  }

  // Corrupted custom URL detected -> auto-clear immediately
  const clearedUrl = rawStored;
  stateObj.cloudDbUrl = '';

  const store = options?.storage;
  const stateKey = options?.storageKey;
  if (store && stateKey) {
    try {
      const existingRaw = store.getItem(stateKey);
      if (existingRaw) {
        const parsed = JSON.parse(existingRaw);
        if (parsed && typeof parsed === 'object' && parsed.cloudDbUrl) {
          parsed.cloudDbUrl = '';
          store.setItem(stateKey, JSON.stringify(parsed));
        }
      }
    } catch {
      // Ignore storage parse/quota errors
    }
  }

  const outboxKey = options?.outboxStorageKey || 'sync_outbox';
  if (store) {
    try {
      const outboxRaw = store.getItem(outboxKey);
      if (outboxRaw) {
        const list = JSON.parse(outboxRaw);
        if (Array.isArray(list)) {
          let mutated = false;
          const cleaned = list.map((entry) => {
            if (!entry || typeof entry !== 'object') return entry;
            const nextEntry = { ...entry };
            if (
              typeof nextEntry.endpoint === 'string' &&
              nextEntry.endpoint &&
              nextEntry.endpoint !== 'pending_endpoint' &&
              !isValidSyncUrl(nextEntry.endpoint)
            ) {
              nextEntry.endpoint = '';
              mutated = true;
            }
            if (typeof nextEntry.payloadJson === 'string' && nextEntry.payloadJson.includes('cloudDbUrl')) {
              try {
                const p = JSON.parse(nextEntry.payloadJson);
                if (p && typeof p === 'object' && p.cloudDbUrl && !isValidSyncUrl(p.cloudDbUrl)) {
                  p.cloudDbUrl = '';
                  nextEntry.payloadJson = JSON.stringify(p);
                  mutated = true;
                }
              } catch {
                // Leave payloadJson untouched if unparseable
              }
            }
            return nextEntry;
          });
          if (mutated) {
            store.setItem(outboxKey, JSON.stringify(cleaned));
          }
        }
      }
    } catch {
      // Ignore outbox cleanup errors
    }
  }

  return { wasInvalid: true, clearedUrl, activeCustomUrl: '' };
}

export type CloudSyncIndicatorPhase = 'synced' | 'syncing' | 'error';

export interface CloudSyncStatusSnapshot {
  phase: CloudSyncIndicatorPhase;
  label: string;
  detail: string;
  updatedAt: string | null;
  accountKey: string;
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
  if (!clean || clean === 'default' || clean === 'guest' || clean === 'anonymous') return '';
  if (clean.startsWith('user_')) {
    const inner = clean.slice(5).trim();
    return inner.includes('@') ? inner : '';
  }
  return clean.includes('@') ? clean : '';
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
  const st = options.state || {};
  const sanitizedCustom = sanitizeStoredCustomSyncUrl(options.state || null, {
    storage: options.storage,
    storageKey: options.storageKey
  });

  if (sanitizedCustom.activeCustomUrl) {
    const sessionEmail = normalizeSyncEmail(options.liveSession?.user?.email);
    const profEmail = normalizeSyncEmail(st.userProfile?.email);
    const email = sessionEmail || profEmail;
    return {
      accountKey: email ? `user_${email}` : 'default',
      email,
      endpoint: sanitizedCustom.activeCustomUrl,
      clearedInvalidCustomUrl: false
    };
  }

  const sessionEmail = normalizeSyncEmail(options.liveSession?.user?.email);
  const profileObj = st.userProfile && typeof st.userProfile === 'object' ? st.userProfile : {};
  const isExplicitPlaceholderGuest =
    Boolean(profileObj.isGuest || st.isGuestMode) &&
    (profileObj.authProvider === 'guest_local' || !normalizeSyncEmail(profileObj.email));
  const profileEmail = isExplicitPlaceholderGuest ? '' : normalizeSyncEmail(profileObj.email);

  const email = sessionEmail || profileEmail;
  const accountKey = email ? `user_${email}` : 'default';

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
          slimAccounts[acctEmail] = {
            profile: entry.profile || null,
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

  let pendingTimer: any = null;
  let pendingReason: string | null = null;
  let isHydratingRemote = false;

  const initialAcct = options.resolveAccountEndpoint();
  let currentStatus: CloudSyncStatusSnapshot = {
    phase: 'syncing',
    label: 'Syncing',
    detail: 'Checking cloud database...',
    updatedAt: getStateLastUpdatedIso(options.getState()),
    accountKey: initialAcct.accountKey,
    httpStatus: null
  };

  function emitStatus(next: CloudSyncStatusSnapshot) {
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
    const { accountKey, endpoint } = options.resolveAccountEndpoint();

    const existingIso = getStateLastUpdatedIso(state);
    const effectiveIso = existingIso || stampMonotonicStateUpdatedAt(state);
    state.updatedAt = effectiveIso;
    state.last_updated = effectiveIso;
    options.persistLocalState?.(state);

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

    if (!endpoint || !isValidSyncUrl(endpoint) || !fetchFn) {
      const errMsg = !endpoint
        ? 'Cloud endpoint URL is empty.'
        : !isValidSyncUrl(endpoint)
          ? 'Invalid custom sync URL rejected before fetch.'
          : 'Browser fetch API is unavailable.';
      const concise = formatConciseSyncErrorText(errMsg);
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
      const resp = await fetchFn(endpoint, {
        method: 'POST',
        cache: 'no-store',
        keepalive: useKeepalive,
        headers: {
          'Content-Type': 'application/json',
          'X-Account-Key': accountKey
        },
        body: json
      });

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
      const netMsg = formatConciseSyncErrorText(
        err instanceof Error && err.message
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
    }
  }

  function scheduleMutationPush(reason = 'state_mutation') {
    if (isHydratingRemote) return;
    const state = options.getState();
    const nextIso = stampMonotonicStateUpdatedAt(state);
    options.persistLocalState?.(state);

    const { accountKey } = options.resolveAccountEndpoint();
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
    const { accountKey, endpoint } = options.resolveAccountEndpoint();
    const localIso = getStateLastUpdatedIso(localState);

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

    if (!endpoint || !isValidSyncUrl(endpoint) || !fetchFn) {
      const errMsg = formatConciseSyncErrorText(
        !endpoint
          ? 'Cloud endpoint URL is empty.'
          : !isValidSyncUrl(endpoint)
            ? 'Invalid custom sync URL rejected before fetch.'
            : 'Browser fetch API is unavailable.'
      );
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
      const resp = await fetchFn(getUrl, {
        method: 'GET',
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          Pragma: 'no-cache',
          'X-Account-Key': accountKey
        }
      });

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
      const netMsg = formatConciseSyncErrorText(
        err instanceof Error && err.message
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
