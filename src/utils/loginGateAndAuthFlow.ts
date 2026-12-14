import { isPlaceholderIdentityEmail } from './cloudDatabaseSync';
import { parseTimestampMs } from './workoutSyncEngine';

export const GUEST_ACCEPTED_STORAGE_KEY = 'budget_gym_guest_accepted';
export const PLEASE_LOG_IN_HEADING = 'Please Log In';
export const PLEASE_LOG_IN_SUBTITLE =
  'Sign in to sync your workouts and nutrition across devices.';
export const CONTINUE_WITH_GOOGLE_LABEL = 'Continue with Google';
export const AUTH_EMAIL_DIVIDER_LABEL = 'or with email';
export const MAGIC_LINK_SECONDARY_LABEL = 'Email me a sign-in link instead';
export const CONTINUE_AS_GUEST_BUTTON_LABEL =
  'Continue as Guest (This device only — not synced)';
export const GUEST_MODE_BANNER_LABEL = 'Guest Mode (Local Only — Not Synced)';
export const GUEST_MODE_LOGIN_TO_SYNC_LABEL = 'Log In to Sync';
export const AUTHENTICATED_DISPLAY_NAME_FALLBACK = 'Account';
export const UNAUTHENTICATED_HEADER_LABEL = 'Log In';

const BLOCKED_DISPLAY_NAME_TOKENS = new Set([
  '',
  'account',
  'sign in',
  'log in',
  'login',
  'signin',
  'profile',
  'google',
  'apple',
  'google athlete',
  'apple athlete',
  'google user',
  'apple user',
  'google_oauth',
  'apple_oauth',
  'oauth',
  'guest',
  'anonymous',
  'member',
  'user',
  'default',
  'checking',
  'checking...'
]);

export interface DisplayNameProfileLike {
  displayName?: string | null;
  name?: string | null;
  email?: string | null;
  isGuest?: boolean | null;
}

export interface DisplayNameSessionUserLike {
  id?: string | null;
  email?: string | null;
  user_metadata?: {
    given_name?: string | null;
    full_name?: string | null;
    name?: string | null;
    avatar_url?: string | null;
    picture?: string | null;
    [key: string]: unknown;
  } | null;
  app_metadata?: {
    provider?: string | null;
    [key: string]: unknown;
  } | null;
}

function isUsableCustomDisplayName(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (!trimmed) return false;
  if (trimmed.includes('@')) return false;
  if (isPlaceholderIdentityEmail(trimmed)) return false;
  if (BLOCKED_DISPLAY_NAME_TOKENS.has(trimmed.toLowerCase())) return false;
  return true;
}

function extractCleanFirstWord(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (!trimmed || trimmed.includes('@')) return '';
  if (BLOCKED_DISPLAY_NAME_TOKENS.has(trimmed.toLowerCase())) return '';
  const firstWord = trimmed.split(' ')[0]?.trim() || '';
  if (!firstWord || firstWord.includes('@')) return '';
  if (BLOCKED_DISPLAY_NAME_TOKENS.has(firstWord.toLowerCase())) return '';
  return firstWord;
}

/**
 * Resolves the authenticated user's display name in strict priority order:
 * 1) User-saved custom `profile.displayName` stored in synced cloud state.
 * 2) Google/OAuth metadata: `user.user_metadata.given_name`, or first word of
 *    `user.user_metadata.full_name` / `user.user_metadata.name`.
 * 3) Fallback label `"Account"`.
 *
 * NEVER extracts or displays a raw email prefix or surname (e.g. "Bergeretforestier").
 */
export function resolveAuthenticatedDisplayName(options: {
  profile?: DisplayNameProfileLike | null;
  user?: DisplayNameSessionUserLike | null;
}): string {
  const profile = options.profile ?? null;
  const user = options.user ?? null;

  // Priority 1: User-saved custom `profile.displayName` from synced cloud state
  if (profile && !profile.isGuest && isUsableCustomDisplayName(profile.displayName)) {
    return profile.displayName.trim().replace(/\s+/g, ' ');
  }

  // Priority 2: Google / OAuth metadata (`given_name`, or first word of `full_name` / `name`)
  const meta = user?.user_metadata ?? null;
  if (meta) {
    const given = extractCleanFirstWord(meta.given_name);
    if (given) return given;

    const fromFullName = extractCleanFirstWord(meta.full_name);
    if (fromFullName) return fromFullName;

    const fromName = extractCleanFirstWord(meta.name);
    if (fromName) return fromName;
  }

  // Priority 3: Fallback label "Account"
  return AUTHENTICATED_DISPLAY_NAME_FALLBACK;
}

export interface CustomDisplayNameUpdateResult {
  valid: boolean;
  error: string | null;
  savedDisplayName: string;
  resolvedDisplayName: string;
  updatedAt: string;
}

/**
 * Validates and saves a custom `profile.displayName` into `gym_state` so it can be
 * persisted immediately to Supabase `/api/state` and synced across devices.
 */
export function applyCustomDisplayNameUpdate(
  stateObj: Record<string, any>,
  rawDisplayName: string,
  sessionUser?: DisplayNameSessionUserLike | null,
  nowIso?: string
): CustomDisplayNameUpdateResult {
  const cleaned = String(rawDisplayName ?? '')
    .trim()
    .replace(/\s+/g, ' ');

  if (cleaned.includes('@')) {
    return {
      valid: false,
      error: 'Please enter a display name rather than an email address.',
      savedDisplayName: String(stateObj?.userProfile?.displayName || ''),
      resolvedDisplayName: resolveAuthenticatedDisplayName({
        profile: stateObj?.userProfile,
        user: sessionUser
      }),
      updatedAt: String(stateObj?.updatedAt || stateObj?.last_updated || '')
    };
  }

  if (cleaned.length > 40) {
    return {
      valid: false,
      error: 'Display name must be 40 characters or fewer.',
      savedDisplayName: String(stateObj?.userProfile?.displayName || ''),
      resolvedDisplayName: resolveAuthenticatedDisplayName({
        profile: stateObj?.userProfile,
        user: sessionUser
      }),
      updatedAt: String(stateObj?.updatedAt || stateObj?.last_updated || '')
    };
  }

  const ts = nowIso || new Date().toISOString();
  if (!stateObj.userProfile || typeof stateObj.userProfile !== 'object') {
    stateObj.userProfile = {};
  }

  stateObj.userProfile.displayName = cleaned;
  const resolvedDisplayName = resolveAuthenticatedDisplayName({
    profile: stateObj.userProfile,
    user: sessionUser
  });
  stateObj.userProfile.name = resolvedDisplayName;
  stateObj.updatedAt = ts;
  stateObj.last_updated = ts;

  const activeEmail = String(
    sessionUser?.email || stateObj.userProfile.email || ''
  )
    .trim()
    .toLowerCase();
  if (
    activeEmail &&
    stateObj.accountsByEmail &&
    typeof stateObj.accountsByEmail === 'object' &&
    stateObj.accountsByEmail[activeEmail] &&
    typeof stateObj.accountsByEmail[activeEmail].profile === 'object'
  ) {
    stateObj.accountsByEmail[activeEmail].profile.displayName = cleaned;
    stateObj.accountsByEmail[activeEmail].profile.name = resolvedDisplayName;
  }

  return {
    valid: true,
    error: null,
    savedDisplayName: cleaned,
    resolvedDisplayName,
    updatedAt: ts
  };
}

/**
 * Checks whether the user has explicitly clicked "Continue as Guest" on this device.
 */
export function hasAcceptedGuestMode(
  storage?: Pick<Storage, 'getItem'> | null
): boolean {
  const store =
    storage !== undefined
      ? storage
      : typeof localStorage !== 'undefined'
        ? localStorage
        : null;
  if (!store) return false;
  try {
    return store.getItem(GUEST_ACCEPTED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Records explicit user opt-in to local-only Guest Mode (`budget_gym_guest_accepted = "1"`).
 */
export function acceptGuestMode(
  storage?: Pick<Storage, 'setItem'> | null
): boolean {
  const store =
    storage !== undefined
      ? storage
      : typeof localStorage !== 'undefined'
        ? localStorage
        : null;
  if (!store) return false;
  try {
    store.setItem(GUEST_ACCEPTED_STORAGE_KEY, '1');
    return true;
  } catch {
    return false;
  }
}

/**
 * Clears explicit Guest Mode opt-in (called on logout and on authenticated sign-in).
 */
export function clearGuestModeAcceptance(
  storage?: Pick<Storage, 'removeItem'> | null
): boolean {
  const store =
    storage !== undefined
      ? storage
      : typeof localStorage !== 'undefined'
        ? localStorage
        : null;
  if (!store) return false;
  try {
    store.removeItem(GUEST_ACCEPTED_STORAGE_KEY);
    return true;
  } catch {
    return false;
  }
}

/**
 * Detects whether the current URL carries an active Supabase OAuth / Magic Link redirect callback
 * (`#access_token=...`, `#refresh_token=...`, or `?code=...`).
 */
export function isOAuthRedirectCallbackUrl(
  locationLike?: { hash?: string | null; search?: string | null } | null
): boolean {
  const loc =
    locationLike !== undefined
      ? locationLike
      : typeof window !== 'undefined'
        ? window.location
        : null;
  if (!loc) return false;
  const hash = String(loc.hash || '');
  const search = String(loc.search || '');
  if (/(?:^|[#&])(access_token|refresh_token|provider_token|id_token)=/i.test(hash)) {
    return true;
  }
  if (/(?:^|[?&])code=[^&\s]+/i.test(search)) {
    return true;
  }
  return false;
}

/**
 * Strips stale `#state=...` URL hashes from `window.location` via
 * `history.replaceState(null, '', window.location.pathname)` (preserving safe query params if present)
 * while NEVER touching OAuth redirect hashes (`#access_token=...`).
 */
export function stripStaleStateUrlHash(
  win?: {
    location?: { hash?: string; pathname?: string; search?: string } | null;
    history?: {
      replaceState?: (data: any, unused: string, url?: string | URL | null) => void;
    } | null;
  } | null
): { stripped: boolean; nextUrl: string | null } {
  const targetWin =
    win !== undefined ? win : typeof window !== 'undefined' ? window : null;
  if (!targetWin?.location) {
    return { stripped: false, nextUrl: null };
  }
  const currentHash = String(targetWin.location.hash || '');
  if (!/^#state=/i.test(currentHash)) {
    return { stripped: false, nextUrl: null };
  }
  const pathname = targetWin.location.pathname || '/';
  const search = targetWin.location.search || '';
  const cleanUrl = `${pathname}${search}`;
  try {
    if (targetWin.history && typeof targetWin.history.replaceState === 'function') {
      targetWin.history.replaceState(null, '', cleanUrl);
    }
    try {
      (targetWin.location as { hash?: string }).hash = '';
    } catch {
      // Ignore read-only real browser Location.hash assignment when replaceState already updated it
    }
  } catch {
    return { stripped: false, nextUrl: null };
  }
  return { stripped: true, nextUrl: cleanUrl };
}

export interface LoginGateEvaluation {
  shouldBlockDashboard: boolean;
  isGuestModeActive: boolean;
  isOAuthCallbackPending: boolean;
  showCloseButton: boolean;
  heading: string;
  subtitle: string;
  headerButtonLabel: string;
  guestBannerText: string;
  guestBannerActionLabel: string;
}

/**
 * Evaluates whether the full-screen "Please Log In" gate must block the main dashboard.
 */
export function evaluateLoginGateState(options: {
  isAuthenticated: boolean;
  isAuthLoading?: boolean;
  isGuestAccepted?: boolean;
  storage?: Pick<Storage, 'getItem'> | null;
  locationLike?: { hash?: string | null; search?: string | null } | null;
}): LoginGateEvaluation {
  const isAuthenticated = Boolean(options.isAuthenticated);
  const guestAccepted =
    typeof options.isGuestAccepted === 'boolean'
      ? options.isGuestAccepted
      : hasAcceptedGuestMode(options.storage);
  const oauthPending = isOAuthRedirectCallbackUrl(options.locationLike);
  const isLoadingWithOAuth = Boolean(options.isAuthLoading && oauthPending);

  const shouldBlockDashboard =
    !isAuthenticated && !guestAccepted && !isLoadingWithOAuth;
  const isGuestModeActive = !isAuthenticated && guestAccepted;

  return {
    shouldBlockDashboard,
    isGuestModeActive,
    isOAuthCallbackPending: oauthPending,
    showCloseButton: isAuthenticated,
    heading: PLEASE_LOG_IN_HEADING,
    subtitle: PLEASE_LOG_IN_SUBTITLE,
    headerButtonLabel: UNAUTHENTICATED_HEADER_LABEL,
    guestBannerText: GUEST_MODE_BANNER_LABEL,
    guestBannerActionLabel: GUEST_MODE_LOGIN_TO_SYNC_LABEL
  };
}

/**
 * Synchronizes the live DOM to enforce the full-screen "Please Log In" gate when unauthenticated
 * without explicit Guest Mode opt-in, hiding personal dashboard content behind it and removing
 * the top-right `✕` dismiss button.
 */
export function syncFullScreenLoginGateDom(options: {
  doc?: Document | null;
  isAuthenticated: boolean;
  isGuestAccepted: boolean;
  isOAuthCallbackPending?: boolean;
  isAuthLoading?: boolean;
  keepModalOpenForVoluntaryLogin?: boolean;
}): {
  gateBlocking: boolean;
  workspaceHidden: boolean;
  closeButtonHidden: boolean;
} {
  const doc =
    options.doc !== undefined
      ? options.doc
      : typeof document !== 'undefined'
        ? document
        : null;
  const gate = evaluateLoginGateState({
    isAuthenticated: options.isAuthenticated,
    isGuestAccepted: options.isGuestAccepted,
    isAuthLoading: options.isAuthLoading,
    locationLike: options.isOAuthCallbackPending
      ? { hash: '#access_token=pending', search: '' }
      : { hash: '', search: '' }
  });

  if (!doc) {
    return {
      gateBlocking: gate.shouldBlockDashboard,
      workspaceHidden: gate.shouldBlockDashboard,
      closeButtonHidden: !gate.showCloseButton
    };
  }

  const loginModal = doc.getElementById('smart-login-modal');
  const closeBtn = doc.getElementById('close-smart-login-btn');
  const mainContainer = doc.getElementById('main-content-container');
  const appHeader = doc.getElementById('sticky-app-header') || doc.querySelector('header');
  const wizardModal = doc.getElementById('program-setup-wizard-modal');
  const tabsBar = doc.getElementById('athlete-hub-tabs-bar');
  const activeAcctBox = doc.getElementById('active-account-status-box');
  const newAcctForm = doc.getElementById('new-account-form-wrap');
  const acctWrap = doc.getElementById('profile-account-section-wrap');
  const dashWrap = doc.getElementById('profile-dashboard-section-wrap');
  const bodyWrap = doc.getElementById('profile-body-photos-section-wrap');
  const gearWrap = doc.getElementById('profile-gear-section-wrap');
  const modalTitle = doc.getElementById('smart-login-modal-title');
  const modalSub = doc.getElementById('smart-login-modal-sub');
  const modalBadge = doc.getElementById('smart-login-badge');
  const guestBtn = doc.getElementById('continue-as-guest-login-btn');
  const guestSyncCtaBtn = doc.getElementById('guest-sync-login-cta-btn');
  const syncAcctPill = doc.getElementById('cloud-sync-account-pill');
  const syncStatusText = doc.getElementById('cloud-sync-status-text');
  const headerLoginLabel = doc.getElementById('header-login-label');

  if (gate.shouldBlockDashboard) {
    if (wizardModal) wizardModal.classList.add('hidden');
    if (mainContainer) {
      mainContainer.classList.add('hidden');
      mainContainer.setAttribute('aria-hidden', 'true');
    }
    if (appHeader && (appHeader as HTMLElement).classList) {
      (appHeader as HTMLElement).classList.add('hidden');
      (appHeader as HTMLElement).setAttribute('aria-hidden', 'true');
    }
    if (loginModal) {
      loginModal.classList.remove('hidden');
      loginModal.setAttribute('data-login-gate', 'blocking');
    }
    if (closeBtn) closeBtn.classList.add('hidden');
    if (tabsBar) tabsBar.classList.add('hidden');
    if (dashWrap) dashWrap.classList.add('hidden');
    if (bodyWrap) bodyWrap.classList.add('hidden');
    if (gearWrap) gearWrap.classList.add('hidden');
    if (acctWrap) acctWrap.classList.remove('hidden');
    if (activeAcctBox) activeAcctBox.classList.add('hidden');
    if (newAcctForm) newAcctForm.classList.remove('hidden');
    if (guestBtn) guestBtn.classList.remove('hidden');
    if (modalBadge) modalBadge.classList.add('hidden');
    if (modalTitle) modalTitle.textContent = PLEASE_LOG_IN_HEADING;
    if (modalSub) modalSub.textContent = PLEASE_LOG_IN_SUBTITLE;
    if (headerLoginLabel) headerLoginLabel.textContent = UNAUTHENTICATED_HEADER_LABEL;

    return {
      gateBlocking: true,
      workspaceHidden: true,
      closeButtonHidden: true
    };
  }

  // Dashboard unlocked (either authenticated or explicit Guest Mode)
  if (mainContainer) {
    mainContainer.classList.remove('hidden');
    mainContainer.removeAttribute('aria-hidden');
  }
  if (appHeader && (appHeader as HTMLElement).classList) {
    (appHeader as HTMLElement).classList.remove('hidden');
    (appHeader as HTMLElement).removeAttribute('aria-hidden');
  }
  if (loginModal) {
    loginModal.removeAttribute('data-login-gate');
    if (!options.keepModalOpenForVoluntaryLogin) {
      loginModal.classList.add('hidden');
    }
  }

  if (!options.isAuthenticated) {
    // Explicit Guest Mode
    if (closeBtn) closeBtn.classList.add('hidden');
    if (tabsBar) tabsBar.classList.add('hidden');
    if (modalBadge) modalBadge.classList.add('hidden');
    if (modalTitle) modalTitle.textContent = PLEASE_LOG_IN_HEADING;
    if (modalSub) modalSub.textContent = PLEASE_LOG_IN_SUBTITLE;
    if (headerLoginLabel) headerLoginLabel.textContent = UNAUTHENTICATED_HEADER_LABEL;
    if (syncStatusText) syncStatusText.textContent = GUEST_MODE_BANNER_LABEL;
    if (guestSyncCtaBtn) guestSyncCtaBtn.classList.remove('hidden');
    if (syncAcctPill) syncAcctPill.classList.add('hidden');

    return {
      gateBlocking: false,
      workspaceHidden: false,
      closeButtonHidden: true
    };
  }

  // Authenticated mode
  if (closeBtn) closeBtn.classList.remove('hidden');
  if (tabsBar) tabsBar.classList.remove('hidden');
  if (modalBadge) modalBadge.classList.remove('hidden');
  if (guestBtn) guestBtn.classList.add('hidden');
  if (guestSyncCtaBtn) guestSyncCtaBtn.classList.add('hidden');
  if (syncAcctPill) syncAcctPill.classList.remove('hidden');

  return {
    gateBlocking: false,
    workspaceHidden: false,
    closeButtonHidden: false
  };
}

export interface SupabaseGoogleOAuthClientLike {
  auth?: {
    signInWithOAuth?: (params: {
      provider: 'google';
      options?: { redirectTo?: string };
    }) => Promise<{
      data?: { url?: string | null; provider?: string } | null;
      error?: { message?: string } | null;
    }>;
    signInWithPassword?: (params: {
      email: string;
      password: string;
    }) => Promise<{
      data?: { session?: any; user?: any } | null;
      error?: { message?: string } | null;
    }>;
    signUp?: (params: {
      email: string;
      password: string;
    }) => Promise<{
      data?: { session?: any; user?: any } | null;
      error?: { message?: string } | null;
    }>;
  } | null;
}

export interface GoogleOAuthTriggerResult {
  ok: boolean;
  provider: 'google';
  redirectTo: string;
  error: string | null;
}

/**
 * Sanitizes an OAuth redirect URL so it never contains a `#state=...` or other hash fragment.
 */
export function sanitizeOAuthRedirectUrl(rawRedirectTo?: string | null): string {
  const fallback =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://7am-gym-app.vercel.app';
  const candidate = String(rawRedirectTo || fallback).trim();
  const withoutHash = candidate.split('#')[0]?.trim() || fallback;
  return withoutHash;
}

/**
 * Triggers real Supabase Google OAuth (`await auth.signInWithOAuth({ provider: 'google', options: { redirectTo } })`)
 * directly on `supabaseClient.auth` so `GoTrueClient` `this` binding (`this._handleProviderSignIn`) is always preserved.
 */
export async function triggerRealGoogleOAuth(options: {
  supabaseClient?: SupabaseGoogleOAuthClientLike | null;
  redirectTo?: string;
}): Promise<GoogleOAuthTriggerResult> {
  const redirectTo = sanitizeOAuthRedirectUrl(options.redirectTo);

  const auth = options.supabaseClient?.auth;
  if (!auth || typeof auth.signInWithOAuth !== 'function') {
    return {
      ok: false,
      provider: 'google',
      redirectTo,
      error:
        'Google Sign-In is unavailable because Supabase Auth is not configured in this environment.'
    };
  }

  try {
    // CRITICAL: Invoke directly on `auth` (`auth.signInWithOAuth(...)`) — never detach into a local variable!
    const result = await auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo }
    });
    if (result?.error) {
      return {
        ok: false,
        provider: 'google',
        redirectTo,
        error:
          String(result.error.message || '').trim() ||
          'Unable to start Google Sign-In. Please try again.'
      };
    }
    return {
      ok: true,
      provider: 'google',
      redirectTo,
      error: null
    };
  } catch (err) {
    return {
      ok: false,
      provider: 'google',
      redirectTo,
      error:
        err instanceof Error && err.message
          ? err.message
          : 'Unable to start Google Sign-In. Please try again.'
    };
  }
}

export interface EmailPasswordAuthTriggerResult {
  ok: boolean;
  mode: 'login' | 'signup';
  session: any | null;
  user: any | null;
  error: string | null;
}

/**
 * Invokes `auth.signInWithPassword(...)` or `auth.signUp(...)` directly on `supabaseClient.auth`
 * so `GoTrueClient` `this` binding is strictly preserved.
 */
export async function triggerSupabaseEmailPasswordAuth(options: {
  supabaseClient?: SupabaseGoogleOAuthClientLike | null;
  mode: 'login' | 'signup';
  email: string;
  password: string;
}): Promise<EmailPasswordAuthTriggerResult> {
  const auth = options.supabaseClient?.auth;
  const cleanEmail = String(options.email || '').trim().toLowerCase();
  const mode = options.mode === 'signup' ? 'signup' : 'login';

  if (mode === 'signup') {
    if (!auth || typeof auth.signUp !== 'function') {
      return {
        ok: false,
        mode,
        session: null,
        user: null,
        error: 'Sign Up is unavailable because Supabase Auth is not configured.'
      };
    }
    const res = await auth.signUp({
      email: cleanEmail,
      password: options.password
    });
    if (res?.error) {
      return {
        ok: false,
        mode,
        session: null,
        user: null,
        error: String(res.error.message || 'Unable to create account.')
      };
    }
    return {
      ok: true,
      mode,
      session: res?.data?.session ?? null,
      user: res?.data?.user ?? null,
      error: null
    };
  }

  if (!auth || typeof auth.signInWithPassword !== 'function') {
    return {
      ok: false,
      mode,
      session: null,
      user: null,
      error: 'Sign In is unavailable because Supabase Auth is not configured.'
    };
  }
  const res = await auth.signInWithPassword({
    email: cleanEmail,
    password: options.password
  });
  if (res?.error) {
    return {
      ok: false,
      mode,
      session: null,
      user: null,
      error: String(res.error.message || 'Incorrect email or password.')
    };
  }
  return {
    ok: true,
    mode,
    session: res?.data?.session ?? null,
    user: res?.data?.user ?? null,
    error: null
  };
}

function hasAnyTrackedUserActivity(stateObj?: Record<string, any> | null): boolean {
  if (!stateObj || typeof stateObj !== 'object') return false;
  const mapKeys = [
    'workoutLogs',
    'pullupLogs',
    'cardioLogs',
    'warmupLogs',
    'checkedMeals',
    'fuelLogs'
  ] as const;
  for (const key of mapKeys) {
    const bucket = stateObj[key];
    if (bucket && typeof bucket === 'object' && Object.keys(bucket).length > 0) {
      return true;
    }
  }
  return false;
}

export interface ReconcileSignInResult {
  winner: 'cloud' | 'local_guest_merged' | 'clean_new_account';
  shouldPushToCloud: boolean;
  reconciledState: Record<string, any>;
  resolvedDisplayName: string;
  resolvedEmail: string;
  authoritativeUpdatedAt: string;
}

/**
 * Reconciles local guest workout changes with the authenticated `user_<email>` cloud row
 * strictly by newest `updated_at` (`updatedAt` / `last_updated`) timestamp.
 */
export function reconcileGuestAndCloudStateByUpdatedAt(options: {
  localState?: Record<string, any> | null;
  cloudPayload?: Record<string, any> | null;
  sessionUser: DisplayNameSessionUserLike;
  wasGuestSession?: boolean;
  nowIso?: string;
}): ReconcileSignInResult {
  const nowIso = options.nowIso || new Date().toISOString();
  const cleanEmail = String(options.sessionUser?.email || '')
    .trim()
    .toLowerCase();
  const local = options.localState && typeof options.localState === 'object'
    ? JSON.parse(JSON.stringify(options.localState))
    : {};

  const envelope = options.cloudPayload;
  const cloudData =
    envelope && typeof envelope === 'object' && envelope.data && typeof envelope.data === 'object'
      ? JSON.parse(JSON.stringify(envelope.data))
      : envelope &&
          typeof envelope === 'object' &&
          !('configured' in envelope) &&
          (envelope.workoutLogs || envelope.currentWeek !== undefined || envelope.userProfile)
        ? JSON.parse(JSON.stringify(envelope))
        : null;

  const hasValidCloud = Boolean(
    cloudData &&
      typeof cloudData === 'object' &&
      (cloudData.workoutLogs ||
        cloudData.pullupLogs ||
        cloudData.selectedDayIndex !== undefined ||
        cloudData.currentWeek !== undefined ||
        cloudData.userProfile)
  );

  const cloudIso =
    (envelope && typeof envelope.updatedAt === 'string' && envelope.updatedAt) ||
    (envelope && typeof envelope.last_updated === 'string' && envelope.last_updated) ||
    (cloudData && typeof cloudData.updatedAt === 'string' && cloudData.updatedAt) ||
    (cloudData && typeof cloudData.last_updated === 'string' && cloudData.last_updated) ||
    '';
  const cloudMs = parseTimestampMs(cloudIso);

  const localIso =
    (typeof local.updatedAt === 'string' && local.updatedAt) ||
    (typeof local.last_updated === 'string' && local.last_updated) ||
    '';
  const localMs = parseTimestampMs(localIso);
  const localHasGuestEdits =
    Boolean(options.wasGuestSession !== false) &&
    hasAnyTrackedUserActivity(local) &&
    localMs > 0;

  let winner: ReconcileSignInResult['winner'] = 'clean_new_account';
  let shouldPushToCloud = false;
  let mergedState: Record<string, any>;
  let authoritativeUpdatedAt = nowIso;

  if (hasValidCloud && (!localHasGuestEdits || cloudMs >= localMs)) {
    // Cloud row is newer (or local guest workspace had no newer logged edits) -> Cloud wins
    winner = 'cloud';
    shouldPushToCloud = false;
    mergedState = cloudData;
    authoritativeUpdatedAt = cloudIso || nowIso;
  } else if (localHasGuestEdits && (!hasValidCloud || localMs > cloudMs)) {
    // Local guest workout changes have a newer `updated_at` -> Merge onto cloud base & push
    winner = 'local_guest_merged';
    shouldPushToCloud = true;
    const baseCloud = hasValidCloud ? cloudData : {};
    const cloudProf =
      baseCloud.userProfile && typeof baseCloud.userProfile === 'object'
        ? baseCloud.userProfile
        : {};
    const localProf =
      local.userProfile && typeof local.userProfile === 'object'
        ? local.userProfile
        : {};

    mergedState = {
      ...baseCloud,
      ...local,
      workoutLogs: { ...(baseCloud.workoutLogs || {}), ...(local.workoutLogs || {}) },
      pullupLogs: { ...(baseCloud.pullupLogs || {}), ...(local.pullupLogs || {}) },
      cardioLogs: { ...(baseCloud.cardioLogs || {}), ...(local.cardioLogs || {}) },
      warmupLogs: { ...(baseCloud.warmupLogs || {}), ...(local.warmupLogs || {}) },
      checkedMeals: { ...(baseCloud.checkedMeals || {}), ...(local.checkedMeals || {}) },
      fuelLogs: { ...(baseCloud.fuelLogs || {}), ...(local.fuelLogs || {}) },
      completedWeeks: {
        ...(baseCloud.completedWeeks || {}),
        ...(local.completedWeeks || {})
      },
      maxUnlockedWeek: Math.max(
        Number(baseCloud.maxUnlockedWeek) || 1,
        Number(local.maxUnlockedWeek) || 1,
        Number(local.selectedWeek) || 1,
        Number(local.currentWeek) || 1
      ),
      userProfile: {
        ...cloudProf,
        ...localProf,
        displayName:
          (isUsableCustomDisplayName(localProf.displayName) && localProf.displayName) ||
          (isUsableCustomDisplayName(cloudProf.displayName) && cloudProf.displayName) ||
          ''
      }
    };
    authoritativeUpdatedAt = localIso || nowIso;
  } else {
    winner = 'clean_new_account';
    shouldPushToCloud = false;
    mergedState = hasValidCloud ? cloudData : local;
    authoritativeUpdatedAt = cloudIso || localIso || nowIso;
  }

  const existingProfile =
    mergedState.userProfile && typeof mergedState.userProfile === 'object'
      ? mergedState.userProfile
      : {};
  const preservedDisplayName = isUsableCustomDisplayName(existingProfile.displayName)
    ? existingProfile.displayName.trim()
    : '';

  const resolvedDisplayName = resolveAuthenticatedDisplayName({
    profile: {
      ...existingProfile,
      displayName: preservedDisplayName,
      isGuest: false
    },
    user: options.sessionUser
  });

  const meta = options.sessionUser?.user_metadata ?? null;
  const avatarUrl =
    (typeof meta?.avatar_url === 'string' && meta.avatar_url.trim()) ||
    (typeof meta?.picture === 'string' && meta.picture.trim()) ||
    existingProfile.avatarUrl ||
    null;

  mergedState.userProfile = {
    ...existingProfile,
    displayName: preservedDisplayName,
    name: resolvedDisplayName,
    email: cleanEmail,
    supabaseUserId: options.sessionUser?.id || existingProfile.supabaseUserId || null,
    avatarUrl,
    authProvider:
      options.sessionUser?.app_metadata?.provider ||
      existingProfile.authProvider ||
      'supabase_auth',
    oauthVerified: true,
    isGuest: false,
    explicitLoggedOut: false
  };
  mergedState.isGuestMode = false;
  mergedState.isExplicitLoggedOutGuest = false;
  mergedState.onboardingComplete = true;
  mergedState.userHasCompletedOnboarding = true;
  mergedState.hasCompletedFirstSetup = true;
  mergedState.updatedAt = authoritativeUpdatedAt;
  mergedState.last_updated = authoritativeUpdatedAt;

  return {
    winner,
    shouldPushToCloud,
    reconciledState: mergedState,
    resolvedDisplayName,
    resolvedEmail: cleanEmail,
    authoritativeUpdatedAt
  };
}
