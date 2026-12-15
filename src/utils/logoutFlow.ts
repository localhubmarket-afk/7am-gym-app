import { clearAllWebSessionCookies } from './deletionValidation';
import { clearAllGymIndexedDbStores, getPendingIndexedDbSyncItems } from './gymIndexedDb';
import { purgeSupabaseAuthStorageKeys, type SupabaseAuthDeleteClientLike } from './hardDeleteAccount';
import { isPlaceholderIdentityEmail, isValidSyncUrl } from './cloudDatabaseSync';
import {
  GUEST_ACCEPTED_STORAGE_KEY,
  GUEST_MODE_BANNER_LABEL,
  PLEASE_LOG_IN_HEADING,
  PLEASE_LOG_IN_SUBTITLE
} from './loginGateAndAuthFlow';
import {
  GUEST_GYM_STATE_STORAGE_KEY,
  LEGACY_GLOBAL_GYM_STATE_STORAGE_KEYS
} from './workoutSyncEngine';

export const DEFAULT_APP_STATE_STORAGE_KEY = GUEST_GYM_STATE_STORAGE_KEY;
export const LOGGED_OUT_HEADER_BUTTON_LABEL = 'Log In';
export const LOGGED_OUT_SYNC_STATUS_LABEL = GUEST_MODE_BANNER_LABEL;
export const LOGGED_OUT_SYNC_ACCOUNT_PILL = 'Guest';
export const SYNCED_LOGOUT_CONFIRM_BODY =
  'Your data is safely synced to the cloud. You can sign back in anytime.';

export interface PreLogoutSyncEvaluation {
  activeUserName: string;
  activeUserEmail: string;
  dialogTitle: string;
  dialogBody: string;
  hasQueuedUpdates: boolean;
  queuedUpdatesCount: number;
  isOnline: boolean;
  primaryButtonLabel: 'Log Out' | 'Sync & Log Out';
  cancelButtonLabel: 'Cancel';
}

export interface EvaluatePreLogoutSyncOptions {
  stateObj?: Record<string, any> | null;
  liveSessionEmail?: string | null;
  liveSessionName?: string | null;
  storage?: Pick<Storage, 'getItem'> | null;
  pendingIndexedDbCount?: number;
  hasPendingDebouncedPush?: boolean;
  isOnline?: boolean;
}

function readJsonArrayLength(storage: Pick<Storage, 'getItem'> | null | undefined, key: string): number {
  if (!storage) return 0;
  try {
    const raw = storage.getItem(key);
    if (!raw) return 0;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.length : 0;
  } catch {
    return 0;
  }
}

export function isWorkspaceAuthenticated(
  stateObj?: Record<string, any> | null,
  liveSession?: { user?: { id?: string | null; email?: string | null } | null } | null
): boolean {
  const sessUser = liveSession?.user ?? null;
  const sessEmail = String(sessUser?.email || '').trim().toLowerCase();
  if (
    sessUser &&
    !isPlaceholderIdentityEmail(sessEmail) &&
    (String(sessUser.id || '').trim() || sessEmail)
  ) {
    return true;
  }
  // When liveSession is explicitly passed as null (live runtime with no active session),
  // never treat a cached local userProfile as authenticated.
  if (liveSession === null) {
    return false;
  }
  if (!stateObj || typeof stateObj !== 'object') return false;
  if (stateObj.isExplicitLoggedOutGuest === true) return false;
  const prof = stateObj.userProfile;
  if (!prof || typeof prof !== 'object') return false;
  if (prof.explicitLoggedOut === true) return false;
  const email = String(prof.email || '').trim().toLowerCase();
  if (isPlaceholderIdentityEmail(email)) return false;
  const name = String(prof.name || '').trim();
  const isPlaceholderGuest =
    Boolean(prof.isGuest || stateObj.isGuestMode) &&
    (prof.authProvider === 'guest_local' || !email || /^(|guest|sign in|log in)$/i.test(name));
  if (isPlaceholderGuest) return false;
  return Boolean(email);
}

/**
 * Evaluates cloud sync queue state right before displaying the Logout Confirmation Dialog.
 */
export function evaluatePreLogoutSyncState(
  options: EvaluatePreLogoutSyncOptions = {}
): PreLogoutSyncEvaluation {
  const st = options.stateObj || {};
  const prof = st.userProfile && typeof st.userProfile === 'object' ? st.userProfile : {};
  const store =
    options.storage !== undefined
      ? options.storage
      : typeof localStorage !== 'undefined'
        ? localStorage
        : null;
  const isOnline =
    typeof options.isOnline === 'boolean'
      ? options.isOnline
      : typeof navigator !== 'undefined'
        ? navigator.onLine !== false
        : true;

  const activeUserEmail = String(
    options.liveSessionEmail || prof.email || ''
  )
    .trim()
    .toLowerCase();
  const rawName = String(
    prof.displayName || options.liveSessionName || prof.name || ''
  ).trim();
  const fallbackTarget = activeUserEmail || 'your account';
  const activeUserName =
    rawName && !/^(guest|sign in|log in)$/i.test(rawName) ? rawName : fallbackTarget;

  const outboxLen = readJsonArrayLength(store, 'sync_outbox');
  const offlineQueueLen = readJsonArrayLength(store, 'budget_gym_offline_sync_queue_v1');
  const idbCount = Math.max(0, Number(options.pendingIndexedDbCount) || 0);
  const debounceCount = options.hasPendingDebouncedPush ? 1 : 0;

  const queuedUpdatesCount = Math.max(outboxLen, idbCount) + offlineQueueLen + debounceCount;
  const hasQueuedUpdates = queuedUpdatesCount > 0;

  const dialogTitle = `Log out of ${activeUserName}?`;
  const dialogBody = !hasQueuedUpdates
    ? SYNCED_LOGOUT_CONFIRM_BODY
    : isOnline
      ? `You have ${queuedUpdatesCount} unsynced workout ${queuedUpdatesCount === 1 ? 'update' : 'updates'} queued on this device. Tap "Sync & Log Out" to save them to the cloud first.`
      : `You are offline with ${queuedUpdatesCount} unsynced workout ${queuedUpdatesCount === 1 ? 'update' : 'updates'}. Reconnect to sync before logging out so no sets are lost.`;

  return {
    activeUserName,
    activeUserEmail,
    dialogTitle,
    dialogBody,
    hasQueuedUpdates,
    queuedUpdatesCount,
    isOnline,
    primaryButtonLabel: hasQueuedUpdates ? 'Sync & Log Out' : 'Log Out',
    cancelButtonLabel: 'Cancel'
  };
}

/**
 * Async wrapper that also checks IndexedDB `sync_outbox` count automatically.
 */
export async function evaluatePreLogoutSyncStateAsync(
  options: EvaluatePreLogoutSyncOptions = {}
): Promise<PreLogoutSyncEvaluation> {
  let idbPendingCount = options.pendingIndexedDbCount ?? 0;
  if (options.pendingIndexedDbCount === undefined) {
    try {
      const idbItems = await getPendingIndexedDbSyncItems();
      idbPendingCount = idbItems.length;
    } catch {
      idbPendingCount = 0;
    }
  }
  return evaluatePreLogoutSyncState({
    ...options,
    pendingIndexedDbCount: idbPendingCount
  });
}

/**
 * Builds a completely clean logged-out Guest Mode state with zero personal workout logs,
 * zero profile name/email, zero gear/photo history, and cloud sync paused in Local Guest Mode.
 */
export function buildCleanLoggedOutGuestState(
  previousState?: Record<string, any> | null,
  nowIso: string = new Date().toISOString()
): Record<string, any> {
  const prev = previousState && typeof previousState === 'object' ? previousState : {};
  const safeCustomUrl =
    typeof prev.cloudDbUrl === 'string' && isValidSyncUrl(prev.cloudDbUrl.trim())
      ? prev.cloudDbUrl.trim()
      : '';

  return {
    isGuestMode: true,
    isExplicitLoggedOutGuest: true,
    loggedOutAt: nowIso,
    onboardingCompleted: false,
    onboardingComplete: false,
    userHasCompletedOnboarding: false,
    hasCompletedFirstSetup: false,
    cloudDbUrl: safeCustomUrl,
    selectedDayIndex: 0,
    currentWeek: 1,
    selectedWeek: 1,
    maxUnlockedWeek: 1,
    completedWeeks: {},
    clearedDaysMap: {},
    workoutLogs: {},
    pullupLogs: {},
    cardioLogs: {},
    cardioUiModeByEx: {},
    warmupLogs: {},
    exerciseHistory: {},
    exerciseNotes: {},
    exerciseUnitPrefs: {},
    barbellConfig: {},
    exerciseSwaps: {},
    swappedExercises: {},
    revertedMachineSwaps: {},
    historyExerciseSwaps: {},
    checkedMeals: {},
    checkedMealIngredients: {},
    checkedGroceries: {},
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
    bodyWeightLogs: [],
    progressPhotos: [],
    biometricsSnapshot: null,
    biometricsHistory: [],
    geminiChatHistory: [],
    gymLocker: { pin: '', photoDataUrl: '', updatedAt: null },
    gymShoe: null,
    shoeTracker: null,
    workoutPlan: null,
    programWizardConfig: null,
    accountsByEmail: {},
    capturedLeads: [],
    undoBackup: null,
    fullStateUndoBackup: null,
    pendingMachineSwapPreviews: {},
    openImagePanels: {},
    cardCollapsedState: {},
    fuelWeightUnit: prev.fuelWeightUnit === 'lb' ? 'lb' : 'g',
    audioMode: prev.audioMode || 'sound_vibe',
    timerTone: prev.timerTone || 'warm_marimba',
    timerVolume: typeof prev.timerVolume === 'number' ? prev.timerVolume : 0.55,
    baseDiet: '',
    diet: '',
    selectedDiet: '',
    dietPreference: '',
    intolerances: [],
    weeklyRestDays: { default: [5, 6] },
    customDayScheduleByWeek: {},
    userProfile: {
      name: '',
      displayName: '',
      email: '',
      phone: '',
      avatarUrl: '',
      supabaseUserId: '',
      goal: '',
      goalType: '',
      diet: '',
      height: null,
      heightCm: null,
      heightUnit: 'cm',
      startWeightLbs: null,
      currentWeightLbs: null,
      targetWeightLbs: null,
      unitPreference: 'lbs',
      gymTime: '07:00',
      authProvider: 'guest_local',
      isGuest: true,
      explicitLoggedOut: true,
      oauthVerified: false,
      signedInAt: null
    },
    updatedAt: null,
    last_updated: null
  };
}

export interface ExecuteLogoutOptions {
  stateObj: Record<string, any>;
  liveSessionEmail?: string | null;
  liveSessionName?: string | null;
  storageKey?: string;
  attemptPreLogoutSync?: boolean;
  forceLogoutWithoutSync?: boolean;
  hasPendingDebouncedPush?: boolean;
  isOnline?: boolean;
  flushQueuedUpdates?: () => Promise<{ ok: boolean; error?: string | null }>;
  stopBackgroundSync?: () => void;
  supabaseClient?: SupabaseAuthDeleteClientLike | null;
  localStorageImpl?: (Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> &
    Partial<Pick<Storage, 'length' | 'key'>>) | null;
  sessionStorageImpl?: Partial<Pick<Storage, 'clear'>> | null;
  docImpl?: { cookie: string; location?: { pathname?: string; hostname?: string } } | null;
  windowImpl?: {
    name?: string;
    __liveSupabaseSession?: unknown;
    __isAuthLoading?: boolean;
    location?: { hash?: string; pathname?: string; search?: string };
    history?: { replaceState?: (...args: any[]) => void };
  } | null;
}

export interface ExecuteLogoutResult {
  loggedOut: boolean;
  blockedByUnsyncedQueue: boolean;
  flushedBeforeLogout: boolean;
  signedOutEmail: string;
  signedOutName: string;
  feedbackMessage: string;
  warningMessage: string | null;
  supabaseSignedOut: boolean;
  purgedAuthKeysCount: number;
  headerButtonLabel: string;
  syncStatusLabel: string;
  nextState: Record<string, any>;
}

/**
 * Executes true session termination without deleting any remote cloud rows in Supabase:
 * 1. Flushes queued offline updates if requested (`Sync & Log Out`), halting safely with a warning if flush fails unless forced.
 * 2. Stops background cloud sync timers & Realtime subscriptions for the old account.
 * 3. Signs out of Supabase Auth, purges `sb-*` tokens, session storage, auth cookies, and local sync queues.
 * 4. Resets active in-memory `stateObj` and `localStorage` to a clean logged-out Guest Mode state.
 */
export async function executeLogoutSessionTermination(
  options: ExecuteLogoutOptions
): Promise<ExecuteLogoutResult> {
  const storageKey = options.storageKey || DEFAULT_APP_STATE_STORAGE_KEY;
  const ls =
    options.localStorageImpl !== undefined
      ? options.localStorageImpl
      : typeof localStorage !== 'undefined'
        ? localStorage
        : null;
  const ss =
    options.sessionStorageImpl !== undefined
      ? options.sessionStorageImpl
      : typeof sessionStorage !== 'undefined'
        ? sessionStorage
        : null;
  const win =
    options.windowImpl !== undefined
      ? options.windowImpl
      : typeof window !== 'undefined'
        ? (window as any)
        : null;

  const preCheck = await evaluatePreLogoutSyncStateAsync({
    stateObj: options.stateObj,
    liveSessionEmail: options.liveSessionEmail,
    liveSessionName: options.liveSessionName,
    storage: ls,
    hasPendingDebouncedPush: options.hasPendingDebouncedPush,
    isOnline: options.isOnline
  });

  const signedOutEmail = preCheck.activeUserEmail;
  const signedOutName = preCheck.activeUserName;

  // Step 1: Attempt final flush to `/api/state` if queued updates exist
  let flushedBeforeLogout = false;
  if (preCheck.hasQueuedUpdates && !options.forceLogoutWithoutSync) {
    if (options.attemptPreLogoutSync && typeof options.flushQueuedUpdates === 'function') {
      try {
        const flushRes = await options.flushQueuedUpdates();
        if (!flushRes || !flushRes.ok) {
          return {
            loggedOut: false,
            blockedByUnsyncedQueue: true,
            flushedBeforeLogout: false,
            signedOutEmail,
            signedOutName,
            feedbackMessage: '',
            warningMessage:
              (flushRes && flushRes.error) ||
              'Could not sync queued workout updates right now. Reconnect and try again, or choose Log Out Anyway.',
            supabaseSignedOut: false,
            purgedAuthKeysCount: 0,
            headerButtonLabel: signedOutName,
            syncStatusLabel: 'Sync Error',
            nextState: options.stateObj
          };
        }
        flushedBeforeLogout = true;
      } catch (err) {
        return {
          loggedOut: false,
          blockedByUnsyncedQueue: true,
          flushedBeforeLogout: false,
          signedOutEmail,
          signedOutName,
          feedbackMessage: '',
          warningMessage:
            err instanceof Error && err.message
              ? `Could not sync before logout: ${err.message}`
              : 'Could not sync queued workout updates right now.',
          supabaseSignedOut: false,
          purgedAuthKeysCount: 0,
          headerButtonLabel: signedOutName,
          syncStatusLabel: 'Sync Error',
          nextState: options.stateObj
        };
      }
    } else if (!options.attemptPreLogoutSync) {
      return {
        loggedOut: false,
        blockedByUnsyncedQueue: true,
        flushedBeforeLogout: false,
        signedOutEmail,
        signedOutName,
        feedbackMessage: '',
        warningMessage: preCheck.dialogBody,
        supabaseSignedOut: false,
        purgedAuthKeysCount: 0,
        headerButtonLabel: signedOutName,
        syncStatusLabel: 'Syncing',
        nextState: options.stateObj
      };
    }
  }

  // Step 2: Stop background cloud sync polling and Realtime subscriptions for the previous account
  options.stopBackgroundSync?.();

  // Step 3: Terminate Supabase Auth session & purge local auth tokens/cookies
  let supabaseSignedOut = false;
  if (options.supabaseClient?.auth && typeof options.supabaseClient.auth.signOut === 'function') {
    try {
      const res = await options.supabaseClient.auth.signOut({ scope: 'local' });
      supabaseSignedOut = !res || !res.error;
    } catch {
      try {
        await options.supabaseClient.auth.signOut();
        supabaseSignedOut = true;
      } catch {
        supabaseSignedOut = false;
      }
    }
  }

  if (win) {
    win.__liveSupabaseSession = null;
    win.__isAuthLoading = false;
    try {
      if (typeof win.name === 'string' && win.name.startsWith('BWS_STATE:')) {
        win.name = '';
      }
      if (
        win.location &&
        typeof win.location.hash === 'string' &&
        win.location.hash.startsWith('#state=') &&
        win.history &&
        typeof win.history.replaceState === 'function'
      ) {
        const cleanUrl = `${win.location.pathname || '/'}${win.location.search || ''}`;
        win.history.replaceState(null, '', cleanUrl);
      }
    } catch {
      // Ignore restricted window properties
    }
  }

  const purgedAuthKeysCount = ls
    ? purgeSupabaseAuthStorageKeys(ls as Pick<Storage, 'length' | 'key' | 'removeItem'>)
    : 0;

  try {
    ss?.clear?.();
  } catch {
    // Ignore sessionStorage restrictions
  }

  try {
    clearAllWebSessionCookies(
      options.docImpl !== undefined
        ? (options.docImpl as any)
        : typeof document !== 'undefined'
          ? document
          : null
    );
  } catch {
    // Ignore cookie clearing restrictions
  }

  // Clear local offline queues, active workout resume banner, Guest Mode opt-in flag, & legacy shared keys
  if (ls) {
    const keysToRemove = [
      'sync_outbox',
      'budget_gym_offline_sync_queue_v1',
      'budget_gym_active_session_v1',
      GUEST_ACCEPTED_STORAGE_KEY
    ];
    for (const legKey of LEGACY_GLOBAL_GYM_STATE_STORAGE_KEYS) {
      if (legKey !== options.storageKey) {
        keysToRemove.push(legKey);
      }
    }
    for (const qKey of keysToRemove) {
      try {
        ls.removeItem(qKey);
      } catch {
        // Ignore storage error
      }
    }
  }
  await clearAllGymIndexedDbStores().catch(() => {});

  // Step 4: Reset active in-memory workspace + Guest localStorage (`gym_state_guest`) to clean neutral state
  const cleanGuestState = buildCleanLoggedOutGuestState(options.stateObj);
  if (options.stateObj && typeof options.stateObj === 'object') {
    for (const existingKey of Object.keys(options.stateObj)) {
      if (!Object.prototype.hasOwnProperty.call(cleanGuestState, existingKey)) {
        delete options.stateObj[existingKey];
      }
    }
    Object.assign(options.stateObj, cleanGuestState);
  }

  if (ls) {
    const serializedGuest = JSON.stringify(cleanGuestState);
    try {
      ls.setItem(storageKey, serializedGuest);
      if (storageKey !== GUEST_GYM_STATE_STORAGE_KEY) {
        ls.setItem(GUEST_GYM_STATE_STORAGE_KEY, serializedGuest);
      }
    } catch {
      // Ignore quota errors
    }
  }

  const feedbackTarget = signedOutEmail || signedOutName || 'your account';
  return {
    loggedOut: true,
    blockedByUnsyncedQueue: false,
    flushedBeforeLogout,
    signedOutEmail,
    signedOutName,
    feedbackMessage: `Signed out of ${feedbackTarget}`,
    warningMessage: null,
    supabaseSignedOut,
    purgedAuthKeysCount,
    headerButtonLabel: LOGGED_OUT_HEADER_BUTTON_LABEL,
    syncStatusLabel: LOGGED_OUT_SYNC_STATUS_LABEL,
    nextState: cleanGuestState
  };
}

/**
 * Synchronizes `#smart-login-modal`, the 4-tab Athlete Hub bar, the header profile button,
 * and `#cloud-sync-status-indicator` so logged-out Guest Mode never leaks authenticated tabs,
 * gear wear %, profile names, or emails, and dismissing via "✕" or "Continue as Guest"
 * lands cleanly in Local Guest Mode.
 */
export function syncLoggedOutGuestModalAndHeaderDom(options: {
  doc?: Document | null;
  isAuthenticated: boolean;
  isGuestAccepted?: boolean;
  showLoginFormOverride?: boolean;
}): {
  tabsHidden: boolean;
  headerLabel: string;
  syncBannerText: string;
} {
  const doc = options.doc !== undefined ? options.doc : typeof document !== 'undefined' ? document : null;
  const isAuthed = Boolean(options.isAuthenticated);
  const isGuestAccepted = Boolean(options.isGuestAccepted);
  const showForm = Boolean(!isAuthed || options.showLoginFormOverride);

  if (!doc) {
    return {
      tabsHidden: !isAuthed,
      headerLabel: isAuthed ? '' : LOGGED_OUT_HEADER_BUTTON_LABEL,
      syncBannerText: isAuthed ? '' : LOGGED_OUT_SYNC_STATUS_LABEL
    };
  }

  const loginModal = doc.getElementById('smart-login-modal');
  const mainContainer = doc.getElementById('main-content-container');
  const tabsBar = doc.getElementById('athlete-hub-tabs-bar');
  const dashWrap = doc.getElementById('profile-dashboard-section-wrap');
  const bodyWrap = doc.getElementById('profile-body-photos-section-wrap');
  const gearWrap = doc.getElementById('profile-gear-section-wrap');
  const acctWrap = doc.getElementById('profile-account-section-wrap');
  const activeAcctBox = doc.getElementById('active-account-status-box');
  const newAcctForm = doc.getElementById('new-account-form-wrap');
  const cancelNewAcctBtn = doc.getElementById('cancel-new-account-btn');
  const guestContinueBtn = doc.getElementById('continue-as-guest-login-btn');
  const closeLoginBtn = doc.getElementById('close-smart-login-btn');
  const modalBadge = doc.getElementById('smart-login-badge');
  const modalTitle = doc.getElementById('smart-login-modal-title');
  const modalSub = doc.getElementById('smart-login-modal-sub');
  const activeNameDisp = doc.getElementById('active-account-name-disp');
  const activeEmailDisp = doc.getElementById('active-account-email-disp');
  const savedAcctsList = doc.getElementById('saved-accounts-switcher-list');
  const googleSavedList = doc.getElementById('google-chooser-saved-list');

  if (!isAuthed) {
    // No top-right "✕" button on the "Please Log In" screen — prevents silent dismissal into an ambiguous state
    if (closeLoginBtn) {
      closeLoginBtn.classList.add('hidden');
    }
    if (!isGuestAccepted) {
      if (loginModal) {
        loginModal.classList.remove('hidden');
        loginModal.setAttribute?.('data-login-gate', 'blocking');
      }
      if (mainContainer) {
        mainContainer.classList.add('hidden');
        mainContainer.setAttribute?.('aria-hidden', 'true');
      }
    } else {
      if (loginModal) {
        loginModal.removeAttribute?.('data-login-gate');
        if (!options.showLoginFormOverride) {
          loginModal.classList.add('hidden');
        }
      }
      if (mainContainer) {
        mainContainer.classList.remove('hidden');
        mainContainer.removeAttribute?.('aria-hidden');
      }
    }

    if (tabsBar) tabsBar.classList.add('hidden');
    if (dashWrap) dashWrap.classList.add('hidden');
    if (bodyWrap) bodyWrap.classList.add('hidden');
    if (gearWrap) gearWrap.classList.add('hidden');
    if (acctWrap) acctWrap.classList.remove('hidden');
    if (activeAcctBox) activeAcctBox.classList.add('hidden');
    if (newAcctForm) newAcctForm.classList.remove('hidden');
    if (cancelNewAcctBtn) cancelNewAcctBtn.classList.add('hidden');
    if (guestContinueBtn) guestContinueBtn.classList.remove('hidden');

    if (activeNameDisp) activeNameDisp.textContent = '';
    if (activeEmailDisp) activeEmailDisp.textContent = '';
    if (savedAcctsList) savedAcctsList.innerHTML = '';
    if (googleSavedList) googleSavedList.innerHTML = '';

    if (modalBadge) {
      modalBadge.textContent = 'Account Access';
      modalBadge.classList?.add('hidden');
    }
    if (modalTitle) modalTitle.textContent = PLEASE_LOG_IN_HEADING;
    if (modalSub) {
      modalSub.textContent = PLEASE_LOG_IN_SUBTITLE;
    }

    // Header profile button -> "Log In"
    const headerBtn = doc.getElementById('open-smart-login-btn');
    const headerLbl = doc.getElementById('header-login-label');
    const headerAvatar = doc.getElementById('header-user-avatar');
    const headerSpinner = doc.getElementById('header-auth-loading-spinner');
    const headerIcon = doc.getElementById('header-user-icon-svg');
    if (headerLbl) headerLbl.textContent = LOGGED_OUT_HEADER_BUTTON_LABEL;
    if (headerBtn) {
      headerBtn.setAttribute('data-auth-status', 'signed-out');
      headerBtn.setAttribute('aria-busy', 'false');
      headerBtn.setAttribute('aria-label', 'Log in to your account');
      headerBtn.setAttribute('title', 'Log In');
    }
    if (headerAvatar) {
      headerAvatar.classList.add('hidden');
      headerAvatar.classList.remove('inline-flex');
      headerAvatar.textContent = '';
    }
    if (headerSpinner) {
      headerSpinner.classList.add('hidden');
      headerSpinner.classList.remove('inline-block');
    }
    if (headerIcon) {
      headerIcon.classList.remove('hidden');
    }

    // Cloud sync status bar -> "Guest Mode (Local Only — Not Synced)" + "Log In to Sync" action
    const syncInd = doc.getElementById('cloud-sync-status-indicator');
    const syncDot = doc.getElementById('cloud-sync-status-dot');
    const syncTxt = doc.getElementById('cloud-sync-status-text');
    const syncPill = doc.getElementById('cloud-sync-account-pill');
    const guestSyncCta = doc.getElementById('guest-sync-login-cta-btn');
    if (syncInd) {
      syncInd.setAttribute('data-sync-phase', 'guest');
      syncInd.setAttribute('title', LOGGED_OUT_SYNC_STATUS_LABEL);
      syncInd.className =
        'w-full max-w-full overflow-hidden flex items-center justify-between gap-2 rounded-lg border border-amber-400/55 bg-slate-900/95 px-2.5 py-1 text-[0.6875rem] font-bold text-slate-100';
    }
    if (syncDot) {
      syncDot.className = 'w-2 h-2 rounded-full bg-amber-400 shrink-0';
    }
    if (syncTxt) {
      syncTxt.textContent = LOGGED_OUT_SYNC_STATUS_LABEL;
    }
    if (syncPill) {
      syncPill.textContent = LOGGED_OUT_SYNC_ACCOUNT_PILL;
      syncPill.classList?.add('hidden');
    }
    if (guestSyncCta) {
      guestSyncCta.classList?.remove('hidden');
    }

    return {
      tabsHidden: true,
      headerLabel: LOGGED_OUT_HEADER_BUTTON_LABEL,
      syncBannerText: LOGGED_OUT_SYNC_STATUS_LABEL
    };
  }

  // Authenticated user: keep 4-tab Athlete Hub bar & close button visible
  if (closeLoginBtn) closeLoginBtn.classList?.remove('hidden');
  if (loginModal) loginModal.removeAttribute?.('data-login-gate');
  if (mainContainer) {
    mainContainer.classList?.remove('hidden');
    mainContainer.removeAttribute?.('aria-hidden');
  }
  if (modalBadge) modalBadge.classList?.remove('hidden');
  if (tabsBar) tabsBar.classList?.remove('hidden');
  const guestSyncCta = doc.getElementById('guest-sync-login-cta-btn');
  const syncPill = doc.getElementById('cloud-sync-account-pill');
  if (guestSyncCta) guestSyncCta.classList?.add('hidden');
  if (syncPill) syncPill.classList?.remove('hidden');
  if (guestContinueBtn) {
    guestContinueBtn.classList.toggle('hidden', !showForm);
  }
  return {
    tabsHidden: false,
    headerLabel: doc.getElementById('header-login-label')?.textContent || '',
    syncBannerText: doc.getElementById('cloud-sync-status-text')?.textContent || ''
  };
}
