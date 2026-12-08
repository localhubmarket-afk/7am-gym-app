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
}): {
  accountKey: string;
  email: string;
  endpoint: string;
} {
  const st = options.state || {};
  if (typeof st.cloudDbUrl === 'string' && st.cloudDbUrl.trim()) {
    const sessionEmail = normalizeSyncEmail(options.liveSession?.user?.email);
    const profEmail = normalizeSyncEmail(st.userProfile?.email);
    const email = sessionEmail || profEmail;
    return {
      accountKey: email ? `user_${email}` : 'default',
      email,
      endpoint: st.cloudDbUrl.trim()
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
  const baseOrigin =
    options.isNativePlatform || !/^https?:\/\//i.test(rawOrigin) ? prodOrigin : rawOrigin;

  const params = new URLSearchParams();
  params.set('account_key', accountKey);
  if (email) {
    params.set('email', email);
  }

  return {
    accountKey,
    email,
    endpoint: `${baseOrigin}/api/state?${params.toString()}`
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
  const clean = String(rawReason || 'Sync failed').trim();
  if (!clean) return 'Sync error';
  if (/not configured|missing SUPABASE/i.test(clean)) {
    return 'Sync Error: Cloud DB not configured';
  }
  if (/offline|failed to fetch|networkerror/i.test(clean)) {
    return 'Offline: Saved locally (sync queued)';
  }
  if (clean.length <= 52) {
    return clean.startsWith('Sync Error') ? clean : `Sync Error: ${clean}`;
  }
  return `Sync Error: ${clean.slice(0, 49)}...`;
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

    if (!endpoint || !fetchFn) {
      const errMsg = !endpoint
        ? 'Cloud endpoint URL is empty.'
        : 'Browser fetch API is unavailable.';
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
        const exactReason =
          (typeof payload.error === 'string' && payload.error.trim()) ||
          (payload.configured === false
            ? 'Cloud sync not configured on server (missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY).'
            : `POST /api/state failed with HTTP ${resp.status}.`);
        emitStatus({
          phase: 'error',
          label: summarizeSyncErrorLabel(exactReason),
          detail: exactReason,
          updatedAt: effectiveIso,
          accountKey,
          httpStatus: resp.status
        });
        return { saved: false, updatedAt: effectiveIso, error: exactReason };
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
      const netMsg =
        err instanceof Error && err.message
          ? `Network error pushing to /api/state: ${err.message}`
          : 'Network error pushing to /api/state.';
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

    if (!endpoint || !fetchFn) {
      const errMsg = !endpoint
        ? 'Cloud endpoint URL is empty.'
        : 'Browser fetch API is unavailable.';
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
        const exactReason =
          (typeof payload.error === 'string' && payload.error.trim()) ||
          (payload.configured === false
            ? 'Cloud sync not configured on server (missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY).'
            : `GET /api/state failed with HTTP ${resp.status}.`);
        emitStatus({
          phase: 'error',
          label: summarizeSyncErrorLabel(exactReason),
          detail: exactReason,
          updatedAt: localIso,
          accountKey,
          httpStatus: resp.status
        });
        return { ok: false, winner: 'error', updatedAt: localIso, error: exactReason };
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
      const netMsg =
        err instanceof Error && err.message
          ? `Network error reading /api/state: ${err.message}`
          : 'Network error reading /api/state.';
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
