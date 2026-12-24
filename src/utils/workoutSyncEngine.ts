import {
  SYNC_SUPABASE_DELAY_MS,
  createDelayedCloudPushController,
  serializeStateForPersistence,
  type DelayedCloudPushController
} from './workoutLogic';
import {
  isPlaceholderIdentityEmail,
  normalizeSyncEmail,
  sanitizeStateSyncUrlFields,
  sanitizeSyncUrl
} from './cloudDatabaseSync';

export const GUEST_GYM_STATE_STORAGE_KEY = 'gym_state_guest';
export const USER_GYM_STATE_STORAGE_KEY_PREFIX = 'gym_state_';
export const LAST_SIGNED_IN_EMAIL_STORAGE_KEY = 'gym_last_signed_in_email';
export const FIRST_UNSYNCED_AT_STORAGE_KEY = 'gym_first_unsynced_at';
export const LAST_SYNCED_AT_STORAGE_KEY = 'gym_last_synced_at';
export const STALE_UNSYNCED_WARNING_MS = 24 * 60 * 60 * 1000;
export const STALE_UNSYNCED_HEADER_BANNER_TEXT =
  "Changes from over 24h ago haven't synced yet — connect to back up";
export const AUTH_EXPIRED_HEADER_BANNER_TEXT =
  'Session expired — sign in again to sync to the cloud.';
export const LEGACY_GLOBAL_GYM_STATE_STORAGE_KEYS = [
  'bws_vegan_7am_app_v1',
  'bws_5day_gym_state_v1'
] as const;

export type OfflineFirstSyncSeverity =
  | 'synced'
  | 'syncing'
  | 'guest'
  | 'neutral'
  | 'amber'
  | 'red';

export type OfflineFirstSyncPhase =
  | 'synced'
  | 'syncing'
  | 'guest'
  | 'saved_on_device'
  | 'stale_unsynced'
  | 'error';

export type SyncFailureKind = 'none' | 'offline' | 'network' | 'timeout' | 'server_rejection';

export type HeaderSyncBannerKind = 'none' | 'stale_24h' | 'auth_expired';

export interface OfflineFirstSyncBannerState {
  severity: OfflineFirstSyncSeverity;
  phase: OfflineFirstSyncPhase;
  label: string;
  detail: string;
  isStaleOver24h: boolean;
  firstUnsyncedAtMs: number | null;
  showHeaderBanner: boolean;
  headerBannerKind: HeaderSyncBannerKind;
  headerBannerText: string;
  profileStatusLabel: string;
}

export function readLastSyncedAtIso(
  storage?: Pick<Storage, 'getItem'> | null
): string | null {
  if (!storage || typeof storage.getItem !== 'function') return null;
  try {
    const raw = storage.getItem(LAST_SYNCED_AT_STORAGE_KEY);
    if (!raw || !raw.trim()) return null;
    const ms = Date.parse(raw.trim());
    return Number.isFinite(ms) && ms > 0 ? raw.trim() : null;
  } catch {
    return null;
  }
}

export function writeLastSyncedAtIso(
  storage?: Pick<Storage, 'setItem'> | null,
  iso: string = new Date().toISOString()
): string {
  const safeIso = typeof iso === 'string' && iso.trim() ? iso.trim() : new Date().toISOString();
  if (storage && typeof storage.setItem === 'function') {
    try {
      storage.setItem(LAST_SYNCED_AT_STORAGE_KEY, safeIso);
    } catch {
      // Ignore storage quota errors
    }
  }
  return safeIso;
}

export function formatLastSyncedDisplay(
  lastSyncedIso?: string | null,
  nowMs: number = Date.now()
): string {
  if (!lastSyncedIso || !String(lastSyncedIso).trim()) return 'Not synced yet';
  const ts = Date.parse(String(lastSyncedIso).trim());
  if (!Number.isFinite(ts) || ts <= 0) return 'Not synced yet';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  try {
    return new Date(ts).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    });
  } catch {
    return String(lastSyncedIso).slice(0, 16).replace('T', ' ');
  }
}

export function readFirstUnsyncedAtMs(
  storage?: Pick<Storage, 'getItem'> | null
): number | null {
  if (!storage || typeof storage.getItem !== 'function') return null;
  try {
    const raw = storage.getItem(FIRST_UNSYNCED_AT_STORAGE_KEY);
    if (!raw) return null;
    const num = Number(raw);
    if (Number.isFinite(num) && num > 0) return num;
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export function markLocalWriteUnsynced(
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null,
  nowMs: number = Date.now()
): number {
  const safeNow = Number.isFinite(nowMs) && nowMs > 0 ? Math.floor(nowMs) : Date.now();
  const existing = readFirstUnsyncedAtMs(storage);
  if (existing !== null) return existing;
  if (storage && typeof storage.setItem === 'function') {
    try {
      storage.setItem(FIRST_UNSYNCED_AT_STORAGE_KEY, String(safeNow));
    } catch {
      // Ignore storage quota errors
    }
  }
  return safeNow;
}

export function clearUnsyncedTimestamp(
  storage?: Partial<Pick<Storage, 'removeItem' | 'setItem'>> | null
): void {
  if (!storage) return;
  try {
    if (typeof storage.removeItem === 'function') {
      storage.removeItem(FIRST_UNSYNCED_AT_STORAGE_KEY);
    } else if (typeof storage.setItem === 'function') {
      storage.setItem(FIRST_UNSYNCED_AT_STORAGE_KEY, '');
    }
  } catch {
    // Ignore storage errors
  }
}

export function formatActionableSyncError(
  httpStatus?: number | null,
  rawError?: unknown
): string {
  const status = typeof httpStatus === 'number' && Number.isFinite(httpStatus) ? httpStatus : null;
  const raw = String(rawError || '').trim();
  if (status === 401 || status === 403) {
    return 'Session expired — sign in again to sync to the cloud.';
  }
  if (status === 400 || status === 413 || status === 422) {
    return 'Cloud save rejected this update — refresh the page and try again.';
  }
  if (status !== null && status >= 500) {
    return 'Cloud server could not save right now — your workout is safe on this device.';
  }
  if (/not configured|missing SUPABASE/i.test(raw)) {
    return 'Cloud sync is not configured on this server — saved on device.';
  }
  if (raw) {
    return raw.length > 120 ? `${raw.slice(0, 119).trimEnd()}…` : raw;
  }
  return 'Could not save to cloud — your workout is safe on this device.';
}

export function classifyOfflineFirstSyncBannerState(input: {
  isGuest?: boolean;
  isSyncing?: boolean;
  isOnline?: boolean;
  failureKind?: SyncFailureKind;
  httpStatus?: number | null;
  errorMessage?: string | null;
  firstUnsyncedAtMs?: number | null;
  nowMs?: number;
}): OfflineFirstSyncBannerState {
  const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
  const firstUnsyncedAtMs =
    typeof input.firstUnsyncedAtMs === 'number' && Number.isFinite(input.firstUnsyncedAtMs) && input.firstUnsyncedAtMs > 0
      ? input.firstUnsyncedAtMs
      : null;

  if (input.isGuest) {
    return {
      severity: 'guest',
      phase: 'guest',
      label: 'Guest Mode (Local Only — Not Synced)',
      detail: 'Guest Mode (Local Only — Not Synced)',
      isStaleOver24h: false,
      firstUnsyncedAtMs: null,
      showHeaderBanner: false,
      headerBannerKind: 'none',
      headerBannerText: '',
      profileStatusLabel: 'Guest Mode (Local Only)'
    };
  }

  if (input.isSyncing) {
    return {
      severity: 'syncing',
      phase: 'syncing',
      label: 'Syncing',
      detail: 'Saving changes to cloud...',
      isStaleOver24h: false,
      firstUnsyncedAtMs,
      showHeaderBanner: false,
      headerBannerKind: 'none',
      headerBannerText: '',
      profileStatusLabel: 'Syncing...'
    };
  }

  const failureKind: SyncFailureKind =
    input.failureKind || (input.isOnline === false ? 'offline' : 'none');

  if (failureKind === 'server_rejection') {
    const actionable = formatActionableSyncError(input.httpStatus, input.errorMessage);
    const isAuthExpired = input.httpStatus === 401 || input.httpStatus === 403;
    const isStaleOver24h = Boolean(
      firstUnsyncedAtMs && nowMs - firstUnsyncedAtMs >= STALE_UNSYNCED_WARNING_MS
    );
    const showHeaderBanner = isAuthExpired || isStaleOver24h;
    const headerBannerKind: HeaderSyncBannerKind = isAuthExpired
      ? 'auth_expired'
      : isStaleOver24h
        ? 'stale_24h'
        : 'none';
    const headerBannerText = isAuthExpired
      ? AUTH_EXPIRED_HEADER_BANNER_TEXT
      : isStaleOver24h
        ? STALE_UNSYNCED_HEADER_BANNER_TEXT
        : '';
    return {
      severity: 'red',
      phase: 'error',
      label: actionable,
      detail: actionable,
      isStaleOver24h,
      firstUnsyncedAtMs,
      showHeaderBanner,
      headerBannerKind,
      headerBannerText,
      profileStatusLabel: isAuthExpired ? 'Session expired — sign in again' : 'Pending local changes'
    };
  }

  const isTransientOfflineOrPending =
    failureKind === 'offline' ||
    failureKind === 'network' ||
    failureKind === 'timeout' ||
    input.isOnline === false ||
    firstUnsyncedAtMs !== null;

  if (isTransientOfflineOrPending) {
    const elapsedMs = firstUnsyncedAtMs !== null ? Math.max(0, nowMs - firstUnsyncedAtMs) : 0;
    const isStaleOver24h = firstUnsyncedAtMs !== null && elapsedMs >= STALE_UNSYNCED_WARNING_MS;
    if (isStaleOver24h) {
      return {
        severity: 'amber',
        phase: 'stale_unsynced',
        label: 'Unsynced changes from 24h+ ago — connect to sync',
        detail: STALE_UNSYNCED_HEADER_BANNER_TEXT,
        isStaleOver24h: true,
        firstUnsyncedAtMs,
        showHeaderBanner: true,
        headerBannerKind: 'stale_24h',
        headerBannerText: STALE_UNSYNCED_HEADER_BANNER_TEXT,
        profileStatusLabel: 'Pending local changes'
      };
    }
    return {
      severity: 'neutral',
      phase: 'saved_on_device',
      label: 'Saved on device',
      detail: 'Saved on device — will sync automatically when connected.',
      isStaleOver24h: false,
      firstUnsyncedAtMs,
      showHeaderBanner: false,
      headerBannerKind: 'none',
      headerBannerText: '',
      profileStatusLabel: firstUnsyncedAtMs !== null ? 'Pending local changes' : 'Saved on device'
    };
  }

  return {
    severity: 'synced',
    phase: 'synced',
    label: 'Synced',
    detail: 'All workout & nutrition data synced to cloud.',
    isStaleOver24h: false,
    firstUnsyncedAtMs: null,
    showHeaderBanner: false,
    headerBannerKind: 'none',
    headerBannerText: '',
    profileStatusLabel: 'Synced'
  };
}

/**
 * Extracts the signed-in user's email synchronously from a persisted Supabase Auth token
 * in `localStorage` (`sb-*-auth-token` or `supabase.auth.token`) without network I/O.
 */
export function extractEmailFromStoredSupabaseToken(
  storage?: (Pick<Storage, 'getItem'> & Partial<Pick<Storage, 'length' | 'key'>>) | null
): string {
  if (!storage || typeof storage.getItem !== 'function') return '';
  try {
    const len = typeof storage.length === 'number' ? storage.length : 0;
    const candidateKeys: string[] = [];
    if (typeof storage.key === 'function') {
      for (let i = 0; i < len; i += 1) {
        const k = storage.key(i);
        if (
          typeof k === 'string' &&
          (/^sb-[a-z0-9_-]+-auth-token$/i.test(k) || k === 'supabase.auth.token')
        ) {
          candidateKeys.push(k);
        }
      }
    }
    for (const k of candidateKeys) {
      const raw = storage.getItem(k);
      if (!raw || !raw.trim()) continue;
      try {
        const parsed = JSON.parse(raw);
        const candidates = [
          parsed?.user?.email,
          parsed?.currentSession?.user?.email,
          parsed?.session?.user?.email,
          Array.isArray(parsed) ? parsed[0]?.user?.email : null
        ];
        for (const c of candidates) {
          const clean = normalizeSyncEmail(c);
          if (clean) return clean;
        }
      } catch {
        // Ignore malformed token payload
      }
    }
  } catch {
    return '';
  }
  return '';
}

export function readLastSignedInEmailFromStorage(
  storage?: (Pick<Storage, 'getItem'> & Partial<Pick<Storage, 'length' | 'key'>>) | null
): string {
  if (!storage || typeof storage.getItem !== 'function') return '';
  try {
    const direct = normalizeSyncEmail(storage.getItem(LAST_SIGNED_IN_EMAIL_STORAGE_KEY));
    if (direct) return direct;
  } catch {
    // Fall through to Supabase token lookup
  }
  return extractEmailFromStoredSupabaseToken(storage);
}

export function writeLastSignedInEmailToStorage(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  email?: string | null
): string {
  const clean = normalizeSyncEmail(email);
  if (!clean || !storage || typeof storage.setItem !== 'function') return '';
  try {
    storage.setItem(LAST_SIGNED_IN_EMAIL_STORAGE_KEY, clean);
  } catch {
    // Ignore storage quota errors
  }
  return clean;
}

export function clearLastSignedInEmailFromStorage(
  storage?: Partial<Pick<Storage, 'removeItem' | 'setItem'>> | null
): void {
  if (!storage) return;
  try {
    if (typeof storage.removeItem === 'function') {
      storage.removeItem(LAST_SIGNED_IN_EMAIL_STORAGE_KEY);
    } else if (typeof storage.setItem === 'function') {
      storage.setItem(LAST_SIGNED_IN_EMAIL_STORAGE_KEY, '');
    }
  } catch {
    // Ignore storage errors
  }
}

export interface CachedBootHydrationResult {
  hasCachedSnapshot: boolean;
  cachedEmail: string;
  storageKey: string | null;
  state: Record<string, any> | null;
}

/**
 * Synchronously hydrates the last known signed-in user's cached `gym_state_<email>`
 * from `localStorage` BEFORE first render so returning users immediately see their
 * current week and plan (e.g., Week 6) with zero Login or Week 1 flash while auth resolves.
 */
export function hydrateCachedBootStateFromStorage(
  storage?: (Pick<Storage, 'getItem'> & Partial<Pick<Storage, 'length' | 'key'>>) | null
): CachedBootHydrationResult {
  if (!storage || typeof storage.getItem !== 'function') {
    return { hasCachedSnapshot: false, cachedEmail: '', storageKey: null, state: null };
  }
  const cachedEmail = readLastSignedInEmailFromStorage(storage);
  if (!cachedEmail) {
    return { hasCachedSnapshot: false, cachedEmail: '', storageKey: null, state: null };
  }
  const cachedState = readScopedGymStateFromStorage(storage, cachedEmail);
  if (!cachedState) {
    return {
      hasCachedSnapshot: false,
      cachedEmail,
      storageKey: resolveScopedGymStateStorageKey(cachedEmail),
      state: null
    };
  }
  return {
    hasCachedSnapshot: true,
    cachedEmail,
    storageKey: resolveScopedGymStateStorageKey(cachedEmail),
    state: cachedState
  };
}

/**
 * Resolves the strictly isolated `localStorage` key for the active user:
 * - Authenticated user -> `gym_state_<email>` (e.g. `gym_state_localhubmarket@gmail.com`)
 * - Guest Mode / unauthenticated -> `gym_state_guest`
 */
export function resolveScopedGymStateStorageKey(email?: string | null): string {
  const cleanEmail = normalizeSyncEmail(email);
  if (!cleanEmail) {
    return GUEST_GYM_STATE_STORAGE_KEY;
  }
  return `${USER_GYM_STATE_STORAGE_KEY_PREFIX}${cleanEmail}`;
}

/**
 * Creates a clean, neutral user profile with zero hardcoded personal stats, diet, or shoes.
 */
export function createNeutralUserProfile(email?: string | null): Record<string, any> {
  const cleanEmail = normalizeSyncEmail(email);
  const isGuest = !cleanEmail;
  return {
    name: '',
    displayName: '',
    email: cleanEmail,
    phone: '',
    avatarUrl: '',
    supabaseUserId: '',
    goal: '',
    goalType: '',
    diet: '',
    gymTime: '07:00',
    height: null,
    heightCm: null,
    heightUnit: 'cm',
    startWeightLbs: null,
    currentWeightLbs: null,
    targetWeightLbs: null,
    unitPreference: 'lbs',
    isHsaFsaEligible: false,
    isCorporateWellnessSponsored: false,
    billingRouteStub: 'free_beta_direct',
    isGuest,
    explicitLoggedOut: isGuest,
    oauthVerified: !isGuest,
    authProvider: isGuest ? 'guest_local' : 'supabase_auth',
    signedInAt: null
  };
}

/**
 * Creates a clean, neutral empty default `gym_state` for brand-new accounts or guest resets.
 * Never pre-populates personal diet ("Vegan"), personal shoes ("Nike Metcon 9"),
 * personal height/weight, or personal preset workout plans.
 */
export function createNeutralDefaultGymState(email?: string | null): Record<string, any> {
  const cleanEmail = normalizeSyncEmail(email);
  const isGuest = !cleanEmail;
  return {
    isGuestMode: isGuest,
    isExplicitLoggedOutGuest: isGuest,
    onboardingCompleted: false,
    onboardingComplete: false,
    userHasCompletedOnboarding: false,
    hasCompletedFirstSetup: false,
    selectedDayIndex: 0,
    currentWeek: 1,
    selectedWeek: 1,
    maxUnlockedWeek: 1,
    weightUnit: 'lbs',
    diet: '',
    baseDiet: '',
    selectedDiet: '',
    dietPreference: '',
    intolerances: [],
    gymShoe: null,
    shoeTracker: null,
    workoutPlan: null,
    programWizardConfig: null,
    completedWeeks: {},
    clearedDaysMap: {},
    workoutLogs: {},
    pullupLogs: {},
    cardioLogs: {},
    mobilityRoutines: [],
    cardioUiModeByEx: {},
    warmupLogs: {},
    exerciseHistory: {},
    exerciseNotes: {},
    exerciseUnitPrefs: {},
    barbellConfig: {},
    exerciseSwaps: {},
    swappedExercises: {},
    sharedMachineDatabase: {},
    revertedMachineSwaps: {},
    historyExerciseSwaps: {},
    checkedMeals: {},
    checkedMealIngredients: {},
    checkedEssentials: {},
    checkedGroceries: {},
    customShoppingItems: [],
    shopBrandOverrides: {},
    fuelLogs: {},
    fuelDaySnapshots: {},
    loggedMealSnapshots: {},
    fuelCustomizations: {},
    prepNotes: {},
    sideSaladsByDay: {},
    sideSaladRebalanceMode: 'auto_adjust',
    sideSaladMealAdjustmentsByDay: {},
    openSaladRecipeDrawers: {},
    waterIntakeLogs: {},
    waterLogsMl: {},
    flexMealOverridesByDay: {},
    quickAddCaloriesByDay: {},
    bodyWeightLogs: [],
    progressPhotos: [],
    biometricsSnapshot: null,
    biometricsHistory: [],
    geminiChatHistory: [],
    gymLocker: { pin: '', photoDataUrl: '', updatedAt: null },
    accountsByEmail: {},
    capturedLeads: [],
    undoBackup: null,
    fullStateUndoBackup: null,
    pendingMachineSwapPreviews: {},
    openImagePanels: {},
    cardCollapsedState: {},
    weeklyRestDays: { default: [5, 6] },
    customDayExercises: {},
    customDayScheduleByWeek: {},
    manualScheduleOverrideByWeek: {},
    userProfile: createNeutralUserProfile(cleanEmail),
    cloudDbUrl: '',
    updatedAt: null,
    last_updated: null
  };
}

function hasNonEmptyRecord(val: unknown): boolean {
  return Boolean(val && typeof val === 'object' && !Array.isArray(val) && Object.keys(val as Record<string, unknown>).length > 0);
}

/**
 * Infers whether an existing Supabase cloud `gym_state` row has already completed onboarding.
 * Preserves 100% backward compatibility for legacy accounts (e.g. `user_bergeret.francois@gmail.com`)
 * whose saved Supabase row predates the explicit `onboardingCompleted` boolean flag.
 */
export function inferOnboardingCompletedFromCloudState(
  remoteData?: Record<string, any> | null
): boolean {
  if (!remoteData || typeof remoteData !== 'object' || Array.isArray(remoteData)) {
    return false;
  }

  // If explicitly marked false on an un-onboarded state and no legacy flag is true, require onboarding
  if (
    remoteData.onboardingCompleted === false &&
    remoteData.onboardingComplete !== true &&
    remoteData.userHasCompletedOnboarding !== true &&
    remoteData.hasCompletedFirstSetup !== true
  ) {
    return false;
  }

  if (
    remoteData.onboardingCompleted === true ||
    remoteData.onboardingComplete === true ||
    remoteData.userHasCompletedOnboarding === true ||
    remoteData.hasCompletedFirstSetup === true
  ) {
    return true;
  }

  // Legacy populated Supabase row detection: infer `onboardingCompleted: true` when real user data exists
  if (
    hasNonEmptyRecord(remoteData.workoutLogs) ||
    hasNonEmptyRecord(remoteData.pullupLogs) ||
    hasNonEmptyRecord(remoteData.cardioLogs) ||
    hasNonEmptyRecord(remoteData.warmupLogs) ||
    hasNonEmptyRecord(remoteData.exerciseHistory) ||
    hasNonEmptyRecord(remoteData.checkedMeals) ||
    hasNonEmptyRecord(remoteData.fuelLogs) ||
    hasNonEmptyRecord(remoteData.checkedGroceries) ||
    hasNonEmptyRecord(remoteData.customDayScheduleByWeek)
  ) {
    return true;
  }

  if (
    (Array.isArray(remoteData.bodyWeightLogs) && remoteData.bodyWeightLogs.length > 0) ||
    (Array.isArray(remoteData.progressPhotos) && remoteData.progressPhotos.length > 0)
  ) {
    return true;
  }

  if (
    Number(remoteData.currentWeek) > 1 ||
    Number(remoteData.selectedWeek) > 1 ||
    Number(remoteData.maxUnlockedWeek) > 1
  ) {
    return true;
  }

  if (
    (typeof remoteData.diet === 'string' && remoteData.diet.trim() !== '') ||
    (typeof remoteData.baseDiet === 'string' && remoteData.baseDiet.trim() !== '') ||
    (typeof remoteData.selectedDiet === 'string' && remoteData.selectedDiet.trim() !== '') ||
    (remoteData.workoutPlan && typeof remoteData.workoutPlan === 'object') ||
    (remoteData.programWizardConfig && typeof remoteData.programWizardConfig === 'object') ||
    (remoteData.gymShoe && typeof remoteData.gymShoe === 'object') ||
    (remoteData.shoeTracker && typeof remoteData.shoeTracker === 'object')
  ) {
    return true;
  }

  const prof = remoteData.userProfile;
  if (prof && typeof prof === 'object') {
    if (
      (typeof prof.displayName === 'string' && prof.displayName.trim() !== '') ||
      (typeof prof.heightCm === 'number' && Number.isFinite(prof.heightCm) && prof.heightCm > 0) ||
      (typeof prof.height === 'number' && Number.isFinite(prof.height) && prof.height > 0) ||
      (typeof prof.currentWeightLbs === 'number' && Number.isFinite(prof.currentWeightLbs) && prof.currentWeightLbs > 0)
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Determines whether a signed-in user must complete the first-time onboarding flow
 * before accessing the main workout dashboard.
 */
export function shouldTriggerNewUserOnboarding(
  stateObj?: Record<string, any> | null,
  isAuthenticated: boolean = false
): boolean {
  if (!isAuthenticated) return false;
  if (!stateObj || typeof stateObj !== 'object') return true;
  if (stateObj.onboardingCompleted === false) return true;
  if (
    stateObj.onboardingCompleted === true ||
    stateObj.onboardingComplete === true ||
    stateObj.userHasCompletedOnboarding === true ||
    stateObj.hasCompletedFirstSetup === true
  ) {
    return false;
  }
  return true;
}

/**
 * Reads ONLY the scoped `localStorage` entry for `email` (`gym_state_<email>`) or Guest (`gym_state_guest`).
 * Never reads legacy global keys or another user's cached `localStorage` entry.
 */
export function readScopedGymStateFromStorage(
  storage?: Pick<Storage, 'getItem'> | null,
  email?: string | null
): Record<string, any> | null {
  if (!storage || typeof storage.getItem !== 'function') return null;
  const cleanEmail = normalizeSyncEmail(email);
  const key = resolveScopedGymStateStorageKey(cleanEmail);
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const storedEmail = normalizeSyncEmail(parsed?.userProfile?.email);
    if (cleanEmail && storedEmail && storedEmail !== cleanEmail) {
      return null;
    }
    if (!cleanEmail && storedEmail && !isPlaceholderIdentityEmail(storedEmail)) {
      return null;
    }
    return parsed as Record<string, any>;
  } catch {
    return null;
  }
}

/**
 * Writes `stateObj` strictly into the active user's scoped `localStorage` key
 * (`gym_state_<email>` for authenticated users, `gym_state_guest` for Guest Mode).
 */
export function writeScopedGymStateToStorage(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  stateObj: Record<string, any>,
  email?: string | null
): string {
  const cleanEmail = normalizeSyncEmail(email);
  const key = resolveScopedGymStateStorageKey(cleanEmail);
  if (!storage || typeof storage.setItem !== 'function') return key;
  try {
    storage.setItem(key, serializeStateForPersistence(stateObj));
  } catch {
    // Ignore storage quota errors
  }
  return key;
}

/**
 * Immediately clears all keys on the in-memory `targetState` object and replaces it with
 * a fresh clean neutral default state for `nextEmail` (or Guest when signing out),
 * preventing any cross-account in-memory or `localStorage` leakage.
 */
export function resetInMemoryStateForAccountTransition(
  targetState: Record<string, any>,
  nextEmail?: string | null
): Record<string, any> {
  const cleanNext = createNeutralDefaultGymState(nextEmail);
  if (!targetState || typeof targetState !== 'object') {
    return cleanNext;
  }
  for (const key of Object.keys(targetState)) {
    delete targetState[key];
  }
  Object.assign(targetState, cleanNext);
  return targetState;
}

export interface OnboardingSubmissionInput {
  stateObj: Record<string, any>;
  email?: string | null;
  name?: string | null;
  heightCm?: number | null;
  heightUnit?: 'cm' | 'ft_in';
  weightLbs?: number | null;
  weightUnit?: 'lbs' | 'kg';
  diet: string;
  intolerances?: string[];
  gymShoe?: {
    brand?: string | null;
    model?: string | null;
    category?: string | null;
    purchaseDate?: string | null;
    photoDataUrl?: string | null;
    aiNote?: string | null;
  } | null;
  workoutPlan?: any;
  programWizardConfig?: Record<string, any> | null;
  customDaySchedule?: any[];
  weeklyWorkoutTarget?: number;
  adhdFriendlyView?: boolean;
  dyslexiaFriendlyView?: boolean;
  storage?: Pick<Storage, 'setItem'> | null;
  nowIso?: string;
}

/**
 * Applies a user's completed first-time onboarding answers onto their state object
 * and marks `onboardingCompleted: true` so it can be persisted to `user_<email>` in Supabase.
 */
export function applyOnboardingSubmissionToState(
  input: OnboardingSubmissionInput
): Record<string, any> {
  const nowIso = input.nowIso || new Date().toISOString();
  const stateObj =
    input.stateObj && typeof input.stateObj === 'object'
      ? input.stateObj
      : createNeutralDefaultGymState(input.email);

  const cleanEmail = normalizeSyncEmail(input.email || stateObj?.userProfile?.email);
  const isGuest = !cleanEmail;
  const cleanName = String(input.name ?? '')
    .trim()
    .replace(/\s+/g, ' ');
  const cleanDiet = String(input.diet ?? '').trim();
  const dietLower = cleanDiet.toLowerCase();
  const dietId = dietLower.includes('keto')
    ? 'keto'
    : dietLower.includes('vegetarian')
      ? 'vegetarian'
      : dietLower.includes('omnivore') || dietLower === 'any'
        ? 'any'
        : dietLower.includes('vegan')
          ? 'vegan'
          : cleanDiet.toLowerCase();

  const validHeight =
    typeof input.heightCm === 'number' && Number.isFinite(input.heightCm) && input.heightCm > 0
      ? Math.round(input.heightCm * 10) / 10
      : null;
  const validWeight =
    typeof input.weightLbs === 'number' && Number.isFinite(input.weightLbs) && input.weightLbs > 0
      ? Math.round(input.weightLbs * 10) / 10
      : null;

  if (!stateObj.userProfile || typeof stateObj.userProfile !== 'object') {
    stateObj.userProfile = createNeutralUserProfile(cleanEmail);
  }

  stateObj.userProfile = {
    ...stateObj.userProfile,
    displayName: cleanName || stateObj.userProfile.displayName || '',
    name: cleanName || stateObj.userProfile.displayName || (isGuest ? 'Guest' : 'Account'),
    email: cleanEmail,
    diet: cleanDiet,
    height: validHeight,
    heightCm: validHeight,
    heightUnit: input.heightUnit || stateObj.userProfile.heightUnit || 'cm',
    currentWeightLbs: validWeight,
    startWeightLbs: stateObj.userProfile.startWeightLbs ?? validWeight,
    unitPreference: input.weightUnit === 'kg' ? 'kg' : 'lbs',
    isGuest,
    explicitLoggedOut: false,
    authProvider: isGuest
      ? 'guest_local'
      : stateObj.userProfile.authProvider && stateObj.userProfile.authProvider !== 'guest_local'
        ? stateObj.userProfile.authProvider
        : 'supabase_auth'
  };

  if (validWeight !== null && (!Array.isArray(stateObj.bodyWeightLogs) || stateObj.bodyWeightLogs.length === 0)) {
    stateObj.bodyWeightLogs = [
      {
        date: nowIso.slice(0, 10),
        weight: validWeight,
        unit: input.weightUnit === 'kg' ? 'kg' : 'lbs',
        note: 'Onboarding weigh-in'
      }
    ];
  }

  stateObj.isGuestMode = isGuest;
  stateObj.isExplicitLoggedOutGuest = false;
  stateObj.diet = cleanDiet;
  stateObj.baseDiet = cleanDiet;
  stateObj.selectedDiet = cleanDiet;
  stateObj.dietPreference = dietId;
  stateObj.intolerances = Array.isArray(input.intolerances) ? [...input.intolerances] : [];

  const shoeBrand = String(input.gymShoe?.brand ?? '').trim();
  const shoeModel = String(input.gymShoe?.model ?? '').trim();
  const shoePhoto = String(input.gymShoe?.photoDataUrl ?? '').trim();
  if (input.gymShoe && (shoeBrand || shoeModel || shoePhoto)) {
    stateObj.gymShoe = {
      brand: shoeBrand,
      model: shoeModel,
      category: String(input.gymShoe.category || 'cross_trainer'),
      purchaseDate: String(input.gymShoe.purchaseDate || nowIso.slice(0, 10)),
      photoDataUrl: shoePhoto,
      aiNote: String(input.gymShoe.aiNote || '')
    };
  } else if (input.gymShoe === null || !stateObj.gymShoe) {
    stateObj.gymShoe = null;
  }

  if (input.programWizardConfig) {
    stateObj.programWizardConfig = { ...input.programWizardConfig, updatedAt: nowIso };
  }
  if (input.workoutPlan !== undefined) {
    stateObj.workoutPlan = input.workoutPlan;
  }
  if (Array.isArray(input.customDaySchedule) && input.customDaySchedule.length > 0) {
    const wKey = String(stateObj.selectedWeek || stateObj.currentWeek || 1);
    stateObj.customDayScheduleByWeek = {
      ...(stateObj.customDayScheduleByWeek || {}),
      [wKey]: input.customDaySchedule
    };
    stateObj.manualScheduleOverrideByWeek = {
      ...(stateObj.manualScheduleOverrideByWeek || {}),
      [wKey]: true
    };
    if (input.workoutPlan === undefined) {
      stateObj.workoutPlan = input.customDaySchedule;
    }
  }
  if (typeof input.weeklyWorkoutTarget === 'number' && input.weeklyWorkoutTarget > 0) {
    stateObj.weeklyWorkoutTarget = input.weeklyWorkoutTarget;
  }

  if (typeof input.adhdFriendlyView === 'boolean') {
    stateObj.adhdFriendlyView = input.adhdFriendlyView;
  }
  if (typeof input.dyslexiaFriendlyView === 'boolean') {
    stateObj.dyslexiaFriendlyView = input.dyslexiaFriendlyView;
  }

  stateObj.onboardingCompleted = true;
  stateObj.onboardingComplete = true;
  stateObj.userHasCompletedOnboarding = true;
  stateObj.hasCompletedFirstSetup = true;
  stateObj.updatedAt = nowIso;
  stateObj.last_updated = nowIso;

  if (input.storage) {
    writeScopedGymStateToStorage(input.storage, stateObj, cleanEmail);
  }

  return stateObj;
}

export type AutoSyncTriggerReason =
  | 'set_logged'
  | 'checkbox_toggled'
  | 'fuel_checked'
  | 'timer_adjusted'
  | 'timer_completed'
  | 'pullup_logged'
  | 'cardio_logged'
  | 'workout_finished'
  | 'day_reset'
  | 'fuel_reset'
  | 'delete_all_weeks'
  | 'start_fresh_reset'
  | 'local_newer_sync'
  | 'delayed_sync'
  | 'undo_restore'
  | 'background_input';

export interface GymStateTimestamped extends Record<string, any> {
  last_updated?: string | null;
  updatedAt?: string | null;
}

export interface AutoSyncResult {
  synced: boolean;
  blockedByUndoGuard: boolean;
  blockedByEmptyStateGuard: boolean;
  aborted?: boolean;
  reason: AutoSyncTriggerReason;
  endpoint: string;
  lastUpdated: string | null;
}

/**
 * Detects intentional fetch cancellations (AbortController abort from a newer
 * debounced sync or page visibility/navigation lifecycle) so they are silently
 * ignored rather than showing a false red "Sync Error: signal is aborted without reason" banner.
 * Genuine timeouts (`StartupTimeoutError`) and real network/HTTP failures return false.
 */
export function isIntentionalSyncAbortError(
  err: unknown,
  signal?: { aborted?: boolean } | null
): boolean {
  const errName =
    err && typeof err === 'object' && 'name' in err ? String((err as { name?: unknown }).name || '') : '';
  if (errName === 'StartupTimeoutError') {
    return false;
  }
  if (signal && signal.aborted === true) {
    return true;
  }
  if (errName === 'AbortError') {
    return true;
  }
  const errCode =
    err && typeof err === 'object' && 'code' in err ? Number((err as { code?: unknown }).code) : 0;
  if (errCode === 20) {
    return true;
  }
  const errMsg =
    err && typeof err === 'object' && 'message' in err
      ? String((err as { message?: unknown }).message || '')
      : String(err || '');
  return /signal is aborted|aborted without reason|the operation was aborted|user aborted a request|fetch is aborted|\bAbortError\b/i.test(
    errMsg
  );
}

export interface AutoSyncEngineOptions {
  getState: () => GymStateTimestamped;
  getEndpoint: () => string;
  fetchImpl?: typeof fetch;
  storage?: (Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem'>>) | null;
  nowFn?: () => number;
  getAccessToken?: () => string | null | undefined;
  refreshAuthSession?: () => Promise<boolean | string | null | undefined>;
  onApplyRemoteConflict?: (remoteState: Record<string, any>, updatedAtIso: string) => void;
  onStatusChange?: (status: {
    phase: 'syncing' | 'paused_undo' | 'saved' | 'saved_on_device' | 'stale_unsynced' | 'local_only' | 'error';
    message: string;
    reason: AutoSyncTriggerReason;
    httpStatus?: number | null;
  }) => void;
  delayMs?: number;
  backgroundDebounceMs?: number;
  setTimer?: (fn: () => void, ms: number) => any;
  clearTimer?: (handle: any) => void;
}

export interface AutoSupabaseSyncEngine {
  autoSyncWorkoutToSupabase: (reason: AutoSyncTriggerReason) => Promise<AutoSyncResult>;
  pushGymStateInBackground: (reason: AutoSyncTriggerReason, immediate?: boolean) => Promise<AutoSyncResult> | void;
  flushPendingBackgroundPush: () => Promise<AutoSyncResult | null>;
  cancelPendingBackgroundPush: () => void;
  scheduleDestructiveOverwritePush: (delayOverrideMs?: number) => void;
  flushUndoRestorePush: () => Promise<AutoSyncResult>;
  cancelPendingDestructivePush: () => void;
  isUndoProtectionWindowActive: () => boolean;
  getLastSyncedLoggedSetCount: () => number;
  recordKnownCloudLoggedSetCount: (count: number) => void;
}

export type TruthSourceWinner = 'cloud' | 'local' | 'equal';

export interface SingleSourceOfTruthResult<T extends GymStateTimestamped = GymStateTimestamped> {
  winner: TruthSourceWinner;
  appliedRemote: boolean;
  shouldPushLocalToCloud: boolean;
  remoteLastUpdated: string | null;
  localLastUpdated: string | null;
  // Backwards-compatible aliases
  remoteUpdatedAt: string | null;
  localUpdatedAt: string | null;
  state: T | null;
}

export function countTotalLoggedSetsInState(stateObj: Record<string, any> | null | undefined): number {
  if (!stateObj || typeof stateObj !== 'object') return 0;
  let total = 0;
  const workoutLogs = stateObj.workoutLogs || {};
  Object.keys(workoutLogs).forEach((k) => {
    const entry = workoutLogs[k];
    if (entry && (entry.done === true || entry.isLogged === true)) {
      total += 1;
    }
  });
  const pullupLogs = stateObj.pullupLogs || {};
  Object.keys(pullupLogs).forEach((k) => {
    const entry = pullupLogs[k];
    if (entry && (entry.done === true || entry.isLogged === true)) {
      total += 1;
    }
  });
  return total;
}

export function parseTimestampMs(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

export function getStateLastUpdatedIso(stateObj: GymStateTimestamped | null | undefined): string | null {
  if (!stateObj || typeof stateObj !== 'object') return null;
  const candidates = [stateObj.last_updated, stateObj.updatedAt, stateObj.updated_at];
  let bestIso: string | null = null;
  let bestMs = 0;
  candidates.forEach((raw) => {
    if (typeof raw === 'string' && raw.trim()) {
      const ms = parseTimestampMs(raw);
      if (ms >= bestMs) {
        bestMs = ms;
        bestIso = raw;
      }
    }
  });
  return bestIso;
}

export function stampGymStateLastUpdated<T extends GymStateTimestamped>(
  stateObj: T,
  nowIso: string = new Date().toISOString()
): T {
  if (stateObj && typeof stateObj === 'object') {
    stateObj.last_updated = nowIso;
    stateObj.updatedAt = nowIso;
  }
  return stateObj;
}

/**
 * Task 1: The "Most Advanced" Truth Engine
 * Compares cloud `last_updated` vs local `last_updated` and designates the newest timestamp
 * as the strict Single Source of Truth.
 */
export function resolveSingleSourceOfTruthState<T extends GymStateTimestamped = GymStateTimestamped>(
  localState: T | null | undefined,
  remoteState: T | null | undefined,
  options?: {
    forceRemoteOnInit?: boolean;
    remoteLastUpdated?: string | null;
    remoteUpdatedAt?: string | null;
  }
): SingleSourceOfTruthResult<T> {
  const localIso = getStateLastUpdatedIso(localState);
  const localTs = parseTimestampMs(localIso);

  const remoteStateIso = getStateLastUpdatedIso(remoteState);
  const explicitRemoteIso =
    (typeof options?.remoteLastUpdated === 'string' && options.remoteLastUpdated.trim() && options.remoteLastUpdated) ||
    (typeof options?.remoteUpdatedAt === 'string' && options.remoteUpdatedAt.trim() && options.remoteUpdatedAt) ||
    null;

  const explicitRemoteMs = parseTimestampMs(explicitRemoteIso);
  const remoteStateMs = parseTimestampMs(remoteStateIso);
  const remoteTs = Math.max(explicitRemoteMs, remoteStateMs);
  const remoteIso = explicitRemoteMs >= remoteStateMs ? (explicitRemoteIso || remoteStateIso) : (remoteStateIso || explicitRemoteIso);

  if (!remoteState || typeof remoteState !== 'object') {
    return {
      winner: localState ? 'local' : 'equal',
      appliedRemote: false,
      shouldPushLocalToCloud: Boolean(localState && localTs > 0),
      remoteLastUpdated: null,
      localLastUpdated: localIso,
      remoteUpdatedAt: null,
      localUpdatedAt: localIso,
      state: localState ? ({ ...localState } as T) : null
    };
  }

  // Cloud wins when:
  // 1. Explicit returning-user login override (`forceRemoteOnInit: true`), OR
  // 2. Local device has no state / no `last_updated` timestamp (`localTs === 0`), OR
  // 3. Cloud `last_updated` is strictly newer than Local `last_updated` (`remoteTs > localTs`).
  const cloudIsNewer = remoteTs > localTs;
  const localHasNoTimestamp = !localState || localTs === 0;
  const shouldAdoptRemote = Boolean(options?.forceRemoteOnInit) || cloudIsNewer || (localHasNoTimestamp && remoteTs >= 0);

  if (shouldAdoptRemote) {
    const authoritative = JSON.parse(JSON.stringify(remoteState)) as T;
    const effectiveIso = remoteIso || new Date().toISOString();
    authoritative.last_updated = effectiveIso;
    authoritative.updatedAt = effectiveIso;
    return {
      winner: 'cloud',
      appliedRemote: true,
      shouldPushLocalToCloud: false,
      remoteLastUpdated: effectiveIso,
      localLastUpdated: localIso,
      remoteUpdatedAt: effectiveIso,
      localUpdatedAt: localIso,
      state: authoritative
    };
  }

  if (localTs > remoteTs) {
    const localCopy = JSON.parse(JSON.stringify(localState)) as T;
    if (localIso) {
      localCopy.last_updated = localIso;
      localCopy.updatedAt = localIso;
    }
    return {
      winner: 'local',
      appliedRemote: false,
      shouldPushLocalToCloud: true,
      remoteLastUpdated: remoteIso,
      localLastUpdated: localIso,
      remoteUpdatedAt: remoteIso,
      localUpdatedAt: localIso,
      state: localCopy
    };
  }

  return {
    winner: 'equal',
    appliedRemote: false,
    shouldPushLocalToCloud: false,
    remoteLastUpdated: remoteIso,
    localLastUpdated: localIso,
    remoteUpdatedAt: remoteIso,
    localUpdatedAt: localIso,
    state: localState ? ({ ...localState } as T) : null
  };
}

export async function fetchLatestCloudStateAsSingleSourceOfTruth<T extends GymStateTimestamped = GymStateTimestamped>(options: {
  endpoint: string;
  localState: T | null;
  storageKey?: string;
  storage?: Pick<Storage, 'setItem'> | null;
  fetchImpl?: typeof fetch;
  forceRemoteOnInit?: boolean;
  pushLocalIfNewer?: boolean;
}): Promise<SingleSourceOfTruthResult<T>> {
  const rawEndpoint = String(options.endpoint || '').trim();
  const fetchFn = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  if (!rawEndpoint || !fetchFn) {
    return resolveSingleSourceOfTruthState(options.localState, null);
  }
  const endpoint = sanitizeSyncUrl(rawEndpoint);

  const sep = endpoint.includes('?') ? '&' : '?';
  const cacheBustedUrl = `${endpoint}${sep}t=${Date.now()}`;

  try {
    const response = await fetchFn(cacheBustedUrl, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache'
      }
    });
    if (!response.ok) {
      return resolveSingleSourceOfTruthState(options.localState, null);
    }
    const payload = await response.json().catch(() => null);
    const remoteState = (payload && payload.configured && payload.data ? payload.data : payload?.data || payload) as T | null;
    const remoteLastUpdated =
      (payload && typeof payload.last_updated === 'string' && payload.last_updated) ||
      (payload && typeof payload.updatedAt === 'string' && payload.updatedAt) ||
      getStateLastUpdatedIso(remoteState);

    if (!remoteState || typeof remoteState !== 'object' || (!remoteState.workoutLogs && remoteState.selectedDayIndex === undefined)) {
      return resolveSingleSourceOfTruthState(options.localState, null);
    }

    // Strict timestamp comparison by default (unless caller explicitly passes forceRemoteOnInit: true)
    const resolved = resolveSingleSourceOfTruthState(options.localState, remoteState, {
      forceRemoteOnInit: Boolean(options.forceRemoteOnInit),
      remoteLastUpdated
    });

    if (resolved.appliedRemote && resolved.state && options.storageKey && options.storage) {
      try {
        options.storage.setItem(options.storageKey, serializeStateForPersistence(resolved.state));
      } catch {
        // Ignore storage quota issues in restricted environments
      }
    }

    // If local storage holds a strictly newer `last_updated` timestamp (e.g., offline edits), sync local up to Supabase
    if (options.pushLocalIfNewer && resolved.shouldPushLocalToCloud && resolved.state) {
      try {
        const isSupabaseApi = endpoint.includes('/api/state');
        const localPayload = serializeStateForPersistence(resolved.state);
        await fetchFn(endpoint, {
          method: 'POST',
          cache: 'no-store',
          keepalive: localPayload.length < 60000,
          headers: {
            'Content-Type': isSupabaseApi ? 'application/json' : 'text/plain;charset=utf-8'
          },
          body: localPayload
        });
      } catch {
        // Best-effort silent background push
      }
    }

    return resolved;
  } catch {
    return resolveSingleSourceOfTruthState(options.localState, null);
  }
}

export function createAutoSupabaseSyncEngine(options: AutoSyncEngineOptions): AutoSupabaseSyncEngine {
  const fetchFn = options.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  const setTimerFn = options.setTimer || ((fn: () => void, ms: number) => setTimeout(fn, ms));
  const clearTimerFn = options.clearTimer || ((handle: any) => clearTimeout(handle));
  const nowFn = options.nowFn || (() => Date.now());
  const storageRef =
    options.storage !== undefined
      ? options.storage
      : typeof localStorage !== 'undefined'
        ? localStorage
        : null;
  const backgroundDebounceMs = Math.max(0, options.backgroundDebounceMs ?? 300);
  let lastKnownCloudLoggedSets = 0;
  let pendingBgHandle: any = null;
  let pendingBgReason: AutoSyncTriggerReason | null = null;
  let activePushController: AbortController | null = null;
  let inMemoryFirstUnsyncedAtMs: number | null = readFirstUnsyncedAtMs(storageRef);

  function recordUnsyncedTimestampNow(): number {
    const nowMs = nowFn();
    const persisted = markLocalWriteUnsynced(storageRef, nowMs);
    inMemoryFirstUnsyncedAtMs = inMemoryFirstUnsyncedAtMs ?? persisted;
    return inMemoryFirstUnsyncedAtMs;
  }

  function clearUnsyncedTimestampNow(): void {
    inMemoryFirstUnsyncedAtMs = null;
    clearUnsyncedTimestamp(storageRef);
  }

  async function executePushNow(reason: AutoSyncTriggerReason): Promise<AutoSyncResult> {
    const rawEndpoint = String(options.getEndpoint() || '').trim();
    if (!rawEndpoint || !fetchFn) {
      return {
        synced: false,
        blockedByUndoGuard: false,
        blockedByEmptyStateGuard: false,
        reason,
        endpoint: rawEndpoint,
        lastUpdated: null
      };
    }
    const endpoint = sanitizeSyncUrl(rawEndpoint);

    const currentState = options.getState() || {};
    sanitizeStateSyncUrlFields(currentState);
    const localLoggedCount = countTotalLoggedSetsInState(currentState);

    // Prevent an unexpected blank local state from wiping populated cloud data during passive auto-sync.
    // Deliberate user-confirmed day_reset / delayed_sync / undo_restore / local_newer_sync pushes are always allowed through.
    const isPassiveAutoSync =
      reason === 'set_logged' ||
      reason === 'checkbox_toggled' ||
      reason === 'fuel_checked' ||
      reason === 'timer_adjusted' ||
      reason === 'timer_completed' ||
      reason === 'pullup_logged' ||
      reason === 'cardio_logged' ||
      reason === 'workout_finished' ||
      reason === 'background_input';

    if (isPassiveAutoSync && lastKnownCloudLoggedSets > 0 && localLoggedCount === 0) {
      options.onStatusChange?.({
        phase: 'error',
        message: 'Auto-sync paused to protect saved Supabase sets.',
        reason
      });
      return {
        synced: false,
        blockedByUndoGuard: false,
        blockedByEmptyStateGuard: true,
        reason,
        endpoint,
        lastUpdated: getStateLastUpdatedIso(currentState)
      };
    }

    options.onStatusChange?.({
      phase: 'syncing',
      message:
        reason === 'undo_restore'
          ? 'Restoring...'
          : reason === 'start_fresh_reset' || reason === 'delete_all_weeks'
            ? 'Saving fresh start...'
            : reason === 'day_reset' || reason === 'fuel_reset'
              ? 'Saving cleared day...'
              : 'Saving changes...',
      reason
    });

    // Stamp monotonic ISO `last_updated` + `updatedAt` timestamp so the Truth Engine always knows which device is newest
    const nowIso = new Date().toISOString();
    if (reason !== 'local_newer_sync' || !getStateLastUpdatedIso(currentState)) {
      stampGymStateLastUpdated(currentState, nowIso);
    } else {
      const existingIso = getStateLastUpdatedIso(currentState) || nowIso;
      stampGymStateLastUpdated(currentState, existingIso);
    }

    const isFirebase = endpoint.includes('firebaseio.com') || endpoint.endsWith('.json');
    const isSupabaseApi = endpoint.includes('/api/state');
    const isFullResetOverwrite = reason === 'start_fresh_reset' || reason === 'delete_all_weeks';
    const stateToPersist = isFullResetOverwrite
      ? { ...currentState, forceOverwrite: true, resetReason: reason }
      : currentState;
    const payload = serializeStateForPersistence(stateToPersist);

    // Cancel any stale in-flight push superseded by this newer sync
    if (activePushController) {
      try {
        activePushController.abort();
      } catch {
        // Ignore abort cleanup error
      }
      activePushController = null;
    }
    const pushController = typeof AbortController !== 'undefined' ? new AbortController() : null;
    activePushController = pushController;

    try {
      const buildHeaders = (accessToken?: string | null): Record<string, string> => {
        const hdrs: Record<string, string> = {
          'Content-Type': isSupabaseApi ? 'application/json' : 'text/plain;charset=utf-8'
        };
        if (isSupabaseApi && accessToken && String(accessToken).trim()) {
          hdrs.Authorization = `Bearer ${String(accessToken).trim()}`;
        }
        return hdrs;
      };

      const sendRequest = async (accessToken?: string | null) => {
        const fetchInit: RequestInit = {
          method: isFirebase ? 'PUT' : 'POST',
          cache: 'no-store',
          keepalive: payload.length < 60000,
          headers: buildHeaders(accessToken),
          body: payload
        };
        if (pushController) {
          fetchInit.signal = pushController.signal;
        }
        return fetchFn(endpoint, fetchInit);
      };

      let token = options.getAccessToken ? options.getAccessToken() : null;
      let resp = await sendRequest(token);

      // Retry once after refreshing an expired auth session on 401 before surfacing an error
      if (resp.status === 401 && typeof options.refreshAuthSession === 'function') {
        try {
          const refreshed = await options.refreshAuthSession();
          if (refreshed) {
            token = typeof refreshed === 'string' ? refreshed : (options.getAccessToken ? options.getAccessToken() : token);
            resp = await sendRequest(token);
          }
        } catch {
          // Proceed to surface actionable 401 error below
        }
      }

      if (activePushController === pushController) {
        activePushController = null;
      }

      const json = await resp.json().catch(() => ({}));

      // Server detected strictly newer cloud state (`409 remote_newer`) -> hydrate remote cleanly instead of throwing a red error
      if (resp.status === 409 && json && json.conflict === 'remote_newer' && json.data && typeof json.data === 'object') {
        const remoteTs =
          (typeof json.updatedAt === 'string' && json.updatedAt) ||
          (typeof json.last_updated === 'string' && json.last_updated) ||
          new Date().toISOString();
        options.onApplyRemoteConflict?.(json.data, remoteTs);
        clearUnsyncedTimestampNow();
        writeLastSyncedAtIso(storageRef, remoteTs);
        options.onStatusChange?.({
          phase: 'saved',
          message: 'Loaded newer cloud progress',
          reason,
          httpStatus: 200
        });
        return {
          synced: true,
          blockedByUndoGuard: false,
          blockedByEmptyStateGuard: false,
          reason,
          endpoint,
          lastUpdated: remoteTs
        };
      }

      if (!resp.ok || (json && json.saved === false && json.configured !== false)) {
        const serverErrText =
          (json && typeof json.error === 'string' && json.error.trim()) ||
          `Sync Error (HTTP ${resp.status})`;
        const banner = classifyOfflineFirstSyncBannerState({
          failureKind: 'server_rejection',
          httpStatus: resp.status,
          errorMessage: serverErrText,
          firstUnsyncedAtMs: recordUnsyncedTimestampNow(),
          nowMs: nowFn()
        });
        options.onStatusChange?.({
          phase: 'error',
          message: banner.label,
          reason,
          httpStatus: resp.status
        });
        return {
          synced: false,
          blockedByUndoGuard: false,
          blockedByEmptyStateGuard: false,
          reason,
          endpoint,
          lastUpdated: getStateLastUpdatedIso(currentState)
        };
      }

      if (json && json.configured === false) {
        options.onStatusChange?.({
          phase: 'local_only',
          message: 'Saved on device',
          reason
        });
        return {
          synced: false,
          blockedByUndoGuard: false,
          blockedByEmptyStateGuard: false,
          reason,
          endpoint,
          lastUpdated: getStateLastUpdatedIso(currentState)
        };
      }
      const serverTs =
        (json && typeof json.last_updated === 'string' && json.last_updated) ||
        (json && typeof json.updatedAt === 'string' && json.updatedAt) ||
        getStateLastUpdatedIso(currentState);
      if (serverTs) {
        stampGymStateLastUpdated(currentState, serverTs);
      }
      lastKnownCloudLoggedSets = localLoggedCount;
      clearUnsyncedTimestampNow();
      writeLastSyncedAtIso(storageRef, serverTs || new Date(nowFn()).toISOString());
      options.onStatusChange?.({
        phase: 'saved',
        message:
          reason === 'undo_restore'
            ? 'Undo Restored'
            : reason === 'start_fresh_reset' || reason === 'delete_all_weeks'
              ? 'Complete Reset Saved'
              : reason === 'day_reset' || reason === 'fuel_reset'
                ? 'Day Reset Saved'
                : 'Changes Saved',
        reason,
        httpStatus: resp.status
      });
      return {
        synced: true,
        blockedByUndoGuard: false,
        blockedByEmptyStateGuard: false,
        reason,
        endpoint,
        lastUpdated: serverTs
      };
    } catch (err) {
      if (activePushController === pushController) {
        activePushController = null;
      }
      if (isIntentionalSyncAbortError(err, pushController ? pushController.signal : null)) {
        return {
          synced: false,
          blockedByUndoGuard: false,
          blockedByEmptyStateGuard: false,
          aborted: true,
          reason,
          endpoint,
          lastUpdated: getStateLastUpdatedIso(currentState)
        };
      }
      const firstUnsyncedMs = recordUnsyncedTimestampNow();
      const banner = classifyOfflineFirstSyncBannerState({
        failureKind: 'network',
        firstUnsyncedAtMs: firstUnsyncedMs,
        nowMs: nowFn()
      });
      options.onStatusChange?.({
        phase: banner.phase === 'stale_unsynced' ? 'stale_unsynced' : 'saved_on_device',
        message: banner.label,
        reason,
        httpStatus: null
      });
      return {
        synced: false,
        blockedByUndoGuard: false,
        blockedByEmptyStateGuard: false,
        reason,
        endpoint,
        lastUpdated: getStateLastUpdatedIso(currentState)
      };
    }
  }

  const delayController: DelayedCloudPushController = createDelayedCloudPushController({
    delayMs: options.delayMs ?? SYNC_SUPABASE_DELAY_MS,
    pushFn: (reason) => {
      void executePushNow(reason);
    },
    setTimer: setTimerFn,
    clearTimer: clearTimerFn
  });

  function cancelPendingBackgroundPush() {
    if (pendingBgHandle !== null) {
      clearTimerFn(pendingBgHandle);
      pendingBgHandle = null;
    }
    pendingBgReason = null;
  }

  async function autoSyncWorkoutToSupabase(reason: AutoSyncTriggerReason): Promise<AutoSyncResult> {
    // Respect the Data Protection & Undo Engine 5-second delay window so automatic syncs never push an unconfirmed week overwrite early.
    // Explicit undo_restore, confirmed day_reset, fuel_reset, delete_all_weeks, and start_fresh_reset pushes execute immediately.
    if (
      delayController.isWithinDelayWindow() &&
      reason !== 'undo_restore' &&
      reason !== 'day_reset' &&
      reason !== 'fuel_reset' &&
      reason !== 'delete_all_weeks' &&
      reason !== 'start_fresh_reset'
    ) {
      options.onStatusChange?.({
        phase: 'paused_undo',
        message: 'Cloud push paused (5s undo window)...',
        reason
      });
      return {
        synced: false,
        blockedByUndoGuard: true,
        blockedByEmptyStateGuard: false,
        reason,
        endpoint: options.getEndpoint(),
        lastUpdated: getStateLastUpdatedIso(options.getState())
      };
    }
    if (reason === 'start_fresh_reset' || reason === 'delete_all_weeks' || reason === 'day_reset' || reason === 'fuel_reset') {
      delayController.cancelDelayedPush();
    }
    cancelPendingBackgroundPush();
    return executePushNow(reason);
  }

  function pushGymStateInBackground(reason: AutoSyncTriggerReason, immediate = false): Promise<AutoSyncResult> | void {
    // Stamp `last_updated` immediately on the active state at the exact instant of user input
    const currentState = options.getState();
    if (currentState && typeof currentState === 'object') {
      stampGymStateLastUpdated(currentState, new Date().toISOString());
    }
    if (
      immediate ||
      backgroundDebounceMs === 0 ||
      reason === 'day_reset' ||
      reason === 'fuel_reset' ||
      reason === 'delete_all_weeks' ||
      reason === 'start_fresh_reset' ||
      reason === 'undo_restore'
    ) {
      return autoSyncWorkoutToSupabase(reason);
    }
    cancelPendingBackgroundPush();
    pendingBgReason = reason;
    pendingBgHandle = setTimerFn(() => {
      const nextReason = pendingBgReason || reason;
      pendingBgHandle = null;
      pendingBgReason = null;
      void autoSyncWorkoutToSupabase(nextReason);
    }, backgroundDebounceMs);
  }

  async function flushPendingBackgroundPush(): Promise<AutoSyncResult | null> {
    if (pendingBgHandle === null && !pendingBgReason) return null;
    const reason = pendingBgReason || 'background_input';
    cancelPendingBackgroundPush();
    return autoSyncWorkoutToSupabase(reason);
  }

  function scheduleDestructiveOverwritePush(delayOverrideMs?: number) {
    cancelPendingBackgroundPush();
    options.onStatusChange?.({
      phase: 'paused_undo',
      message: 'Cloud push paused (5s undo window)...',
      reason: 'delayed_sync'
    });
    delayController.scheduleDelayedPush(delayOverrideMs);
  }

  async function flushUndoRestorePush(): Promise<AutoSyncResult> {
    cancelPendingBackgroundPush();
    delayController.cancelDelayedPush();
    return executePushNow('undo_restore');
  }

  return {
    autoSyncWorkoutToSupabase,
    pushGymStateInBackground,
    flushPendingBackgroundPush,
    cancelPendingBackgroundPush,
    scheduleDestructiveOverwritePush,
    flushUndoRestorePush,
    cancelPendingDestructivePush: () => delayController.cancelDelayedPush(),
    isUndoProtectionWindowActive: () => delayController.isWithinDelayWindow(),
    getLastSyncedLoggedSetCount: () => lastKnownCloudLoggedSets,
    recordKnownCloudLoggedSetCount: (count: number) => {
      lastKnownCloudLoggedSets = Math.max(0, Math.floor(Number(count) || 0));
    }
  };
}
