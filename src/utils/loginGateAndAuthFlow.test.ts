import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  AUTHENTICATED_DISPLAY_NAME_FALLBACK,
  AUTH_EMAIL_DIVIDER_LABEL,
  CONTINUE_AS_GUEST_BUTTON_LABEL,
  CONTINUE_WITH_GOOGLE_LABEL,
  GUEST_ACCEPTED_STORAGE_KEY,
  GUEST_MODE_BANNER_LABEL,
  GUEST_MODE_LOGIN_TO_SYNC_LABEL,
  MAGIC_LINK_SECONDARY_LABEL,
  PLEASE_LOG_IN_HEADING,
  PLEASE_LOG_IN_SUBTITLE,
  SIGNING_YOU_IN_HEADING,
  SIGNING_YOU_IN_SUBTITLE,
  acceptGuestMode,
  applyCustomDisplayNameUpdate,
  cleanOAuthCallbackUrlAfterSession,
  completeSupabaseOAuthRedirectExchange,
  evaluateLoginGateState,
  extractOAuthCallbackError,
  hasAcceptedGuestMode,
  hasOAuthUrlParameters,
  hasStoredSupabaseSessionHint,
  isOAuthRedirectCallbackUrl,
  reconcileGuestAndCloudStateByUpdatedAt,
  resolveAuthenticatedDisplayName,
  sanitizeOAuthRedirectUrl,
  stripStaleStateUrlHash,
  syncFullScreenLoginGateDom,
  triggerRealGoogleOAuth,
  triggerSupabaseEmailPasswordAuth
} from './loginGateAndAuthFlow';
import {
  resolveHeaderAuthState,
  subscribeGlobalHeaderAuthState
} from './headerAuthSync';
import { executeLogoutSessionTermination } from './logoutFlow';
import { sendSupabaseMagicLink, verifySupabaseMagicLinkOtp } from './passwordlessAuth';

const ROOT_DIR = process.cwd();
const indexHtml = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
const loginModalTsx = fs.readFileSync(
  path.join(ROOT_DIR, 'src/components/AccountLoginModal.tsx'),
  'utf8'
);

function createInMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
    removeItem(key: string) {
      map.delete(key);
    },
    clear() {
      map.clear();
    }
  };
}

function createMockGateDom() {
  const makeClassList = (initial: string[] = []) => {
    const set = new Set<string>(initial);
    return {
      add: (...cls: string[]) => cls.forEach((c) => set.add(c)),
      remove: (...cls: string[]) => cls.forEach((c) => set.delete(c)),
      contains: (c: string) => set.has(c),
      toggle: (c: string, force?: boolean) => {
        if (force === undefined) {
          if (set.has(c)) {
            set.delete(c);
            return false;
          }
          set.add(c);
          return true;
        }
        if (force) set.add(c);
        else set.delete(c);
        return force;
      }
    };
  };

  const makeEl = (initialClasses: string[] = [], text = '') => {
    const attrs: Record<string, string> = {};
    return {
      className: initialClasses.join(' '),
      textContent: text,
      innerHTML: '',
      classList: makeClassList(initialClasses),
      setAttribute: (k: string, v: string) => {
        attrs[k] = v;
      },
      getAttribute: (k: string) => (k in attrs ? attrs[k] : null),
      removeAttribute: (k: string) => {
        delete attrs[k];
      }
    };
  };

  const elements: Record<string, ReturnType<typeof makeEl>> = {
    'smart-login-modal': makeEl(['hidden']),
    'close-smart-login-btn': makeEl(['hidden']),
    'main-content-container': makeEl([]),
    'sticky-app-header': makeEl([]),
    'program-setup-wizard-modal': makeEl(['hidden']),
    'athlete-hub-tabs-bar': makeEl(['hidden']),
    'active-account-status-box': makeEl(['hidden']),
    'new-account-form-wrap': makeEl([]),
    'profile-account-section-wrap': makeEl([]),
    'profile-dashboard-section-wrap': makeEl(['hidden']),
    'profile-body-photos-section-wrap': makeEl(['hidden']),
    'profile-gear-section-wrap': makeEl(['hidden']),
    'smart-login-modal-title': makeEl([], ''),
    'smart-login-modal-sub': makeEl([], ''),
    'smart-login-badge': makeEl(['hidden'], ''),
    'continue-as-guest-login-btn': makeEl([]),
    'guest-sync-login-cta-btn': makeEl([]),
    'cloud-sync-account-pill': makeEl(['hidden'], 'Guest'),
    'cloud-sync-status-text': makeEl([], ''),
    'header-login-label': makeEl([], 'Log In'),
    'lead-auth-error-msg': makeEl(['hidden'], '')
  };

  const doc = {
    getElementById: (id: string) => elements[id] || null,
    querySelector: (sel: string) =>
      sel === 'header' ? elements['sticky-app-header'] : null
  } as unknown as Document;

  return { elements, doc };
}

test('(a) Booting with no session and no guest opt-in renders full-screen "Please Log In" gate, hides close X button, and blocks silent workspace access', () => {
  const storage = createInMemoryStorage();
  assert.equal(hasAcceptedGuestMode(storage), false);

  const gate = evaluateLoginGateState({
    isAuthenticated: false,
    isAuthLoading: false,
    storage,
    locationLike: { hash: '', search: '' }
  });
  assert.equal(gate.shouldBlockDashboard, true);
  assert.equal(gate.isGuestModeActive, false);
  assert.equal(gate.showCloseButton, false);
  assert.equal(gate.heading, PLEASE_LOG_IN_HEADING);
  assert.equal(gate.subtitle, PLEASE_LOG_IN_SUBTITLE);

  const { elements, doc } = createMockGateDom();
  const domState = syncFullScreenLoginGateDom({
    doc,
    isAuthenticated: false,
    isGuestAccepted: false
  });

  assert.equal(domState.gateBlocking, true);
  assert.equal(domState.workspaceHidden, true);
  assert.equal(domState.closeButtonHidden, true);
  assert.equal(elements['smart-login-modal'].classList.contains('hidden'), false);
  assert.equal(elements['smart-login-modal'].getAttribute('data-login-gate'), 'blocking');
  assert.equal(elements['close-smart-login-btn'].classList.contains('hidden'), true);
  assert.equal(elements['main-content-container'].classList.contains('hidden'), true);
  assert.equal(elements['main-content-container'].getAttribute('aria-hidden'), 'true');
  assert.equal(elements['smart-login-modal-title'].textContent, 'Please Log In');
  assert.equal(
    elements['smart-login-modal-sub'].textContent,
    'Sign in to sync your workouts and nutrition across devices.'
  );
});

test('(b) Explicitly clicking "Continue as Guest" stores budget_gym_guest_accepted="1" and unlocks local-only Guest Mode with "Log In" in header and "Log In to Sync" banner', () => {
  const storage = createInMemoryStorage();
  const { elements, doc } = createMockGateDom();

  acceptGuestMode(storage);
  assert.equal(storage.getItem(GUEST_ACCEPTED_STORAGE_KEY), '1');
  assert.equal(hasAcceptedGuestMode(storage), true);

  const gate = evaluateLoginGateState({
    isAuthenticated: false,
    storage
  });
  assert.equal(gate.shouldBlockDashboard, false);
  assert.equal(gate.isGuestModeActive, true);
  assert.equal(gate.headerButtonLabel, 'Log In');
  assert.equal(gate.guestBannerText, GUEST_MODE_BANNER_LABEL);
  assert.equal(gate.guestBannerActionLabel, GUEST_MODE_LOGIN_TO_SYNC_LABEL);

  const domState = syncFullScreenLoginGateDom({
    doc,
    isAuthenticated: false,
    isGuestAccepted: true
  });
  assert.equal(domState.gateBlocking, false);
  assert.equal(domState.workspaceHidden, false);
  assert.equal(elements['smart-login-modal'].classList.contains('hidden'), true);
  assert.equal(elements['main-content-container'].classList.contains('hidden'), false);
  assert.equal(elements['header-login-label'].textContent, 'Log In');
  assert.equal(
    elements['cloud-sync-status-text'].textContent,
    'Guest Mode (Local Only — Not Synced)'
  );
  assert.equal(elements['guest-sync-login-cta-btn'].classList.contains('hidden'), false);
});

test('(c) Logging out revokes session, clears budget_gym_guest_accepted, wipes active user state, and returns directly to the "Please Log In" gate', async () => {
  const storage = createInMemoryStorage({
    [GUEST_ACCEPTED_STORAGE_KEY]: '1',
    'sb-proj-auth-token': '{"access_token":"jwt"}'
  });
  let signOutCalls = 0;
  const activeState: Record<string, any> = {
    isGuestMode: false,
    currentWeek: 3,
    selectedWeek: 3,
    workoutLogs: {
      w3_0_mon_bench_1: { weight: '185', reps: '8', done: true }
    },
    userProfile: {
      displayName: 'François',
      name: 'François',
      email: 'bergeretforestier.francois@gmail.com',
      isGuest: false
    }
  };

  const logoutRes = await executeLogoutSessionTermination({
    stateObj: activeState,
    liveSessionEmail: 'bergeretforestier.francois@gmail.com',
    liveSessionName: 'François',
    localStorageImpl: storage,
    attemptPreLogoutSync: false,
    supabaseClient: {
      auth: {
        signOut: async () => {
          signOutCalls += 1;
          return { error: null };
        }
      }
    }
  });

  assert.equal(logoutRes.loggedOut, true);
  assert.equal(signOutCalls, 1);
  assert.equal(storage.getItem(GUEST_ACCEPTED_STORAGE_KEY), null);
  assert.equal(hasAcceptedGuestMode(storage), false);
  assert.deepEqual(activeState.workoutLogs, {});
  assert.equal(activeState.userProfile.email, '');

  const { elements, doc } = createMockGateDom();
  const postLogoutDom = syncFullScreenLoginGateDom({
    doc,
    isAuthenticated: false,
    isGuestAccepted: hasAcceptedGuestMode(storage)
  });

  assert.equal(postLogoutDom.gateBlocking, true);
  assert.equal(postLogoutDom.workspaceHidden, true);
  assert.equal(elements['smart-login-modal'].classList.contains('hidden'), false);
  assert.equal(elements['close-smart-login-btn'].classList.contains('hidden'), true);
  assert.equal(elements['main-content-container'].classList.contains('hidden'), true);
});

test('(d) Google button invokes real supabase.auth.signInWithOAuth({ provider: "google" }) with no fake email-prompt fallback or Apple login button', async () => {
  const oauthCalls: Array<{ provider: string; redirectTo?: string }> = [];
  const mockSupabase = {
    auth: {
      signInWithOAuth: async (params: {
        provider: 'google';
        options?: { redirectTo?: string };
      }) => {
        oauthCalls.push({
          provider: params.provider,
          redirectTo: params.options?.redirectTo
        });
        return { data: { provider: 'google', url: 'https://accounts.google.com/o/oauth2' }, error: null };
      }
    }
  };

  const res = await triggerRealGoogleOAuth({
    supabaseClient: mockSupabase,
    redirectTo: 'https://7am-gym-app.vercel.app'
  });

  assert.equal(res.ok, true);
  assert.equal(oauthCalls.length, 1);
  assert.equal(oauthCalls[0].provider, 'google');
  assert.equal(oauthCalls[0].redirectTo, 'https://7am-gym-app.vercel.app');

  // Verify fake fallback message and unconfigured Apple button are completely gone from login UI
  assert.doesNotMatch(indexHtml, /Enter your \$\{providerLabel\} email address below to sign in/);
  assert.doesNotMatch(indexHtml, /Enter your Google email address below to sign in/);
  assert.doesNotMatch(loginModalTsx, /Enter your Google email address below to sign in/);
  assert.doesNotMatch(indexHtml, /id="apple-oauth-btn"/);
  assert.doesNotMatch(loginModalTsx, /Continue with Apple/);
  assert.doesNotMatch(indexHtml, /id="passwordless-email-input"/);

  // Verify Hevy/Fitbod simplified login tokens & authenticated-only Passkey placement
  for (const token of [
    PLEASE_LOG_IN_HEADING,
    PLEASE_LOG_IN_SUBTITLE,
    CONTINUE_WITH_GOOGLE_LABEL,
    AUTH_EMAIL_DIVIDER_LABEL,
    MAGIC_LINK_SECONDARY_LABEL,
    CONTINUE_AS_GUEST_BUTTON_LABEL,
    'autocomplete="email webauthn"'
  ]) {
    assert.ok(indexHtml.includes(token), `Expected index.html to include "${token}"`);
  }

  for (const token of [
    'PLEASE_LOG_IN_HEADING',
    'CONTINUE_WITH_GOOGLE_LABEL',
    'AUTH_EMAIL_DIVIDER_LABEL',
    'MAGIC_LINK_SECONDARY_LABEL',
    'CONTINUE_AS_GUEST_BUTTON_LABEL',
    'autoComplete="email webauthn"'
  ]) {
    assert.ok(loginModalTsx.includes(token), `Expected AccountLoginModal.tsx to include "${token}"`);
  }

  // Verify Set Up FaceID / Fingerprint is strictly inside #active-account-status-box (before #new-account-form-wrap)
  const activeBoxPos = indexHtml.indexOf('id="active-account-status-box"');
  const setupPasskeyPos = indexHtml.indexOf('id="setup-passkey-btn"');
  const newFormPos = indexHtml.indexOf('id="new-account-form-wrap"');
  assert.ok(activeBoxPos > 0 && setupPasskeyPos > activeBoxPos && setupPasskeyPos < newFormPos);
});

test('(e) Display Name resolves strictly from profile.displayName -> Google given_name / full_name -> "Account" (never email prefix or "Bergeretforestier")', () => {
  const email = 'bergeretforestier.francois@gmail.com';

  // 1. Custom profile.displayName wins over Google metadata
  assert.equal(
    resolveAuthenticatedDisplayName({
      profile: { displayName: 'Coach François', name: 'Bergeretforestier', email },
      user: {
        email,
        user_metadata: { given_name: 'François', full_name: 'François Bergeret' }
      }
    }),
    'Coach François'
  );

  // 2. Google given_name wins when profile.displayName is unset (ignores polluted legacy profile.name = "Bergeretforestier")
  assert.equal(
    resolveAuthenticatedDisplayName({
      profile: { name: 'Bergeretforestier', email },
      user: {
        email,
        user_metadata: { given_name: 'François', full_name: 'François Bergeret-Forestier' }
      }
    }),
    'François'
  );

  // 3. First word of Google full_name / name wins when given_name is absent
  assert.equal(
    resolveAuthenticatedDisplayName({
      profile: { name: 'Bergeretforestier', email },
      user: {
        email,
        user_metadata: { full_name: 'François Bergeret' }
      }
    }),
    'François'
  );

  // 4. Falls back strictly to "Account" when neither displayName nor Google metadata name exists (never extracts email prefix!)
  assert.equal(
    resolveAuthenticatedDisplayName({
      profile: { name: 'Bergeretforestier', email },
      user: {
        email,
        user_metadata: {}
      }
    }),
    AUTHENTICATED_DISPLAY_NAME_FALLBACK
  );
  assert.equal(
    resolveHeaderAuthState({
      session: { user: { id: 'u-1', email, user_metadata: {} } },
      localProfile: { name: 'Bergeretforestier', email },
      isAuthLoading: false
    }).displayName,
    'Account'
  );

  // 5. While unauthenticated (session: null), header strictly shows "Log In" even if localStorage has cached profile
  const unauthedHeader = resolveHeaderAuthState({
    session: null,
    localProfile: { displayName: 'François', name: 'Bergeretforestier', email, isGuest: false },
    isAuthLoading: false
  });
  assert.equal(unauthedHeader.status, 'signed-out');
  assert.equal(unauthedHeader.displayName, 'Log In');

  // 6. Editable Display Name save updates profile.displayName and stamps updatedAt
  const stateObj: Record<string, any> = {
    userProfile: { email, isGuest: false },
    updatedAt: '2026-12-10T07:00:00.000Z'
  };
  const rejectedEmail = applyCustomDisplayNameUpdate(stateObj, 'someone@gmail.com');
  assert.equal(rejectedEmail.valid, false);

  const saved = applyCustomDisplayNameUpdate(
    stateObj,
    'François',
    { email, user_metadata: {} },
    '2026-12-14T08:30:00.000Z'
  );
  assert.equal(saved.valid, true);
  assert.equal(stateObj.userProfile.displayName, 'François');
  assert.equal(saved.resolvedDisplayName, 'François');
  assert.equal(stateObj.updatedAt, '2026-12-14T08:30:00.000Z');
});

test('(f) #state= URL hashes are stripped via history.replaceState, preserve OAuth callbacks, and Guest->Sign-In reconciles by newest updated_at', () => {
  const replaceCalls: string[] = [];
  const fakeDesktopWin = {
    location: {
      pathname: '/',
      search: '',
      hash: '#state=eyJjdXJyZW50V2VlayI6MX0='
    },
    history: {
      replaceState: (_data: any, _unused: string, url?: string | URL | null) => {
        replaceCalls.push(String(url));
      }
    }
  };

  const stripped = stripStaleStateUrlHash(fakeDesktopWin);
  assert.equal(stripped.stripped, true);
  assert.equal(stripped.nextUrl, '/');
  assert.deepEqual(replaceCalls, ['/']);
  assert.equal(fakeDesktopWin.location.hash, '');

  // OAuth callback hashes (#access_token=...) and PKCE codes (?code=...) must NOT be stripped before session exchange
  const oauthWin = {
    location: {
      pathname: '/',
      search: '',
      hash: '#access_token=eyJhbGciOi&refresh_token=abc'
    },
    history: {
      replaceState: () => {
        throw new Error('Must not strip active #access_token= OAuth redirect hash');
      }
    }
  };
  assert.equal(isOAuthRedirectCallbackUrl(oauthWin.location), true);
  assert.equal(stripStaleStateUrlHash(oauthWin).stripped, false);
  assert.equal(isOAuthRedirectCallbackUrl({ hash: '', search: '?code=pkce_code_123' }), true);

  // saveState() in index.html must never write '#state=' hashes again
  assert.doesNotMatch(indexHtml, /replaceState\(null,\s*'',\s*'#state='/);

  // Cloud row (Week 3, newer updated_at) wins over stale desktop Week 1-2 local state
  const sessionUser = {
    id: 'supa-u1',
    email: 'bergeretforestier.francois@gmail.com',
    user_metadata: { given_name: 'François' }
  };
  const cloudWins = reconcileGuestAndCloudStateByUpdatedAt({
    localState: {
      currentWeek: 1,
      selectedWeek: 1,
      updatedAt: '2026-12-01T07:00:00.000Z',
      workoutLogs: { w1_0_mon_bench_1: { weight: '135', reps: '8', done: true } }
    },
    cloudPayload: {
      configured: true,
      updatedAt: '2026-12-14T07:00:00.000Z',
      data: {
        currentWeek: 3,
        selectedWeek: 3,
        maxUnlockedWeek: 3,
        updatedAt: '2026-12-14T07:00:00.000Z',
        userProfile: {
          displayName: 'François',
          email: 'bergeretforestier.francois@gmail.com'
        },
        workoutLogs: { w3_0_mon_bench_1: { weight: '155', reps: '8', done: true } }
      }
    },
    sessionUser,
    wasGuestSession: true
  });

  assert.equal(cloudWins.winner, 'cloud');
  assert.equal(cloudWins.shouldPushToCloud, false);
  assert.equal(cloudWins.reconciledState.currentWeek, 3);
  assert.equal(cloudWins.reconciledState.workoutLogs.w3_0_mon_bench_1.weight, '155');
  assert.equal(cloudWins.resolvedDisplayName, 'François');

  // Guest user with newer local workout changes (newer updated_at) merges onto cloud row & flags push
  const guestNewer = reconcileGuestAndCloudStateByUpdatedAt({
    localState: {
      currentWeek: 3,
      selectedWeek: 3,
      updatedAt: '2026-12-14T09:00:00.000Z',
      workoutLogs: { w3_1_tue_squat_1: { weight: '205', reps: '8', done: true } }
    },
    cloudPayload: {
      configured: true,
      updatedAt: '2026-12-13T07:00:00.000Z',
      data: {
        currentWeek: 3,
        selectedWeek: 3,
        updatedAt: '2026-12-13T07:00:00.000Z',
        userProfile: {
          displayName: 'François',
          email: 'bergeretforestier.francois@gmail.com'
        },
        workoutLogs: { w3_0_mon_bench_1: { weight: '155', reps: '8', done: true } }
      }
    },
    sessionUser,
    wasGuestSession: true
  });

  assert.equal(guestNewer.winner, 'local_guest_merged');
  assert.equal(guestNewer.shouldPushToCloud, true);
  assert.equal(guestNewer.reconciledState.workoutLogs.w3_0_mon_bench_1.weight, '155');
  assert.equal(guestNewer.reconciledState.workoutLogs.w3_1_tue_squat_1.weight, '205');
  assert.equal(guestNewer.reconciledState.userProfile.displayName, 'François');
});

test('(g) Strict GoTrueClient ES6 class `this`-binding regression: Google OAuth, email/password, magic link, session check, and logout preserve `this._handleProviderSignIn`', async () => {
  class StrictGoTrueSubscriptionMock {
    public unsubscribedCount = 0;

    private _assertSubscriptionThis() {
      if (!(this instanceof StrictGoTrueSubscriptionMock)) {
        throw new TypeError('Detached subscription.unsubscribe call lost `this`');
      }
    }

    unsubscribe() {
      this._assertSubscriptionThis();
      this.unsubscribedCount += 1;
    }
  }

  class StrictGoTrueClientMock {
    public calls: Array<{ method: string; args: any }> = [];
    public subscription = new StrictGoTrueSubscriptionMock();

    // Mirrors @supabase/auth-js GoTrueClient.prototype._handleProviderSignIn
    _handleProviderSignIn(provider: string, options?: { redirectTo?: string }) {
      if (!(this instanceof StrictGoTrueClientMock)) {
        throw new TypeError("Invalid `this` receiver on '_handleProviderSignIn'");
      }
      this.calls.push({ method: 'signInWithOAuth', args: { provider, options } });
      return {
        data: {
          provider,
          url: `https://example.supabase.co/auth/v1/authorize?provider=${provider}`
        },
        error: null
      };
    }

    private _assertBoundThis(methodName: string) {
      if (!this || !(this instanceof StrictGoTrueClientMock)) {
        throw new TypeError(
          `Detached GoTrueClient.${methodName} call: \`this\` is undefined`
        );
      }
    }

    async signInWithOAuth(params: { provider: 'google'; options?: { redirectTo?: string } }) {
      // Exact pattern inside @supabase/auth-js that threw when invoked detached!
      return this._handleProviderSignIn(params.provider, params.options);
    }

    async signInWithPassword(params: { email: string; password: string }) {
      this._assertBoundThis('signInWithPassword');
      this.calls.push({ method: 'signInWithPassword', args: params });
      return {
        data: {
          session: {
            access_token: 'jwt-pw',
            user: { id: 'u-pw', email: params.email, user_metadata: { given_name: 'François' } }
          },
          user: { id: 'u-pw', email: params.email }
        },
        error: null
      };
    }

    async signUp(params: { email: string; password: string }) {
      this._assertBoundThis('signUp');
      this.calls.push({ method: 'signUp', args: params });
      return {
        data: {
          session: {
            access_token: 'jwt-signup',
            user: { id: 'u-signup', email: params.email, user_metadata: {} }
          },
          user: { id: 'u-signup', email: params.email }
        },
        error: null
      };
    }

    async signInWithOtp(params: { email: string; options?: Record<string, any> }) {
      this._assertBoundThis('signInWithOtp');
      this.calls.push({ method: 'signInWithOtp', args: params });
      return { data: {}, error: null };
    }

    async verifyOtp(params: { email: string; token: string; type: 'email' | 'magiclink' }) {
      this._assertBoundThis('verifyOtp');
      this.calls.push({ method: 'verifyOtp', args: params });
      return {
        data: {
          user: { id: 'u-otp', email: params.email, user_metadata: { display_name: 'François' } }
        },
        error: null
      };
    }

    async getSession() {
      this._assertBoundThis('getSession');
      this.calls.push({ method: 'getSession', args: null });
      return { data: { session: null }, error: null };
    }

    onAuthStateChange(_cb: (event: string, session: any) => void) {
      this._assertBoundThis('onAuthStateChange');
      this.calls.push({ method: 'onAuthStateChange', args: null });
      return { data: { subscription: this.subscription } };
    }

    async signOut(options?: { scope?: 'global' | 'local' | 'others' }) {
      this._assertBoundThis('signOut');
      this.calls.push({ method: 'signOut', args: options ?? null });
      return { error: null };
    }
  }

  const strictAuth = new StrictGoTrueClientMock();
  const strictSupabaseClient = { auth: strictAuth };

  // Sanity check: calling `signInWithOAuth` detached genuinely throws `_handleProviderSignIn` TypeError
  const detachedSignIn = strictSupabaseClient.auth.signInWithOAuth;
  await assert.rejects(
    async () => detachedSignIn({ provider: 'google', options: { redirectTo: 'https://7am-gym-app.vercel.app' } }),
    (err: unknown) =>
      err instanceof TypeError && /_handleProviderSignIn/.test(err.message)
  );

  // 1. Google OAuth preserves `this` AND strips any `#state=...` hash from `redirectTo`
  assert.equal(
    sanitizeOAuthRedirectUrl('https://7am-gym-app.vercel.app/#state=eyJ3ZWVrIjoxfQ=='),
    'https://7am-gym-app.vercel.app/'
  );
  const googleRes = await triggerRealGoogleOAuth({
    supabaseClient: strictSupabaseClient,
    redirectTo: 'https://7am-gym-app.vercel.app#state=stale_snapshot'
  });
  assert.equal(googleRes.ok, true);
  assert.equal(googleRes.error, null);
  assert.equal(googleRes.redirectTo, 'https://7am-gym-app.vercel.app');
  assert.doesNotMatch(googleRes.redirectTo, /#state=/);

  // 2. Email/password Log In and Sign Up preserve `this`
  const loginRes = await triggerSupabaseEmailPasswordAuth({
    supabaseClient: strictSupabaseClient,
    mode: 'login',
    email: 'bergeretforestier.francois@gmail.com',
    password: 'securePassword123'
  });
  assert.equal(loginRes.ok, true);
  assert.equal(loginRes.error, null);
  assert.equal(loginRes.session?.access_token, 'jwt-pw');

  const signupRes = await triggerSupabaseEmailPasswordAuth({
    supabaseClient: strictSupabaseClient,
    mode: 'signup',
    email: 'newathlete@example.com',
    password: 'securePassword123'
  });
  assert.equal(signupRes.ok, true);
  assert.equal(signupRes.session?.access_token, 'jwt-signup');

  // 3. Magic Link send & OTP verify preserve `this`
  const magicRes = await sendSupabaseMagicLink({
    email: 'bergeretforestier.francois@gmail.com',
    redirectTo: 'https://7am-gym-app.vercel.app',
    currentOrigin: 'https://7am-gym-app.vercel.app',
    supabaseClient: strictSupabaseClient
  });
  assert.equal(magicRes.ok, true);

  const otpRes = await verifySupabaseMagicLinkOtp({
    email: 'bergeretforestier.francois@gmail.com',
    token: '123456',
    supabaseClient: strictSupabaseClient
  });
  assert.equal(otpRes.ok, true);

  // 4. Header auth session subscription (`getSession`, `onAuthStateChange`, `subscription.unsubscribe`) preserves `this`
  const subHandle = subscribeGlobalHeaderAuthState({
    supabaseClient: strictSupabaseClient,
    onAuthStateChange: () => {}
  });
  await subHandle.refreshSession();
  subHandle.unsubscribe();
  assert.equal(strictAuth.subscription.unsubscribedCount, 1);

  // 5. Logout (`signOut`) preserves `this`
  const storage = createInMemoryStorage();
  const logoutRes = await executeLogoutSessionTermination({
    stateObj: { userProfile: { email: 'bergeretforestier.francois@gmail.com' } },
    localStorageImpl: storage,
    attemptPreLogoutSync: false,
    supabaseClient: strictSupabaseClient
  });
  assert.equal(logoutRes.loggedOut, true);
  assert.equal(logoutRes.supabaseSignedOut, true);

  // Confirm all expected auth methods executed directly against the bound instance
  const calledMethods = strictAuth.calls.map((c) => c.method);
  for (const expectedMethod of [
    'signInWithOAuth',
    'signInWithPassword',
    'signUp',
    'signInWithOtp',
    'verifyOtp',
    'getSession',
    'onAuthStateChange',
    'signOut'
  ]) {
    assert.ok(
      calledMethods.includes(expectedMethod),
      `Expected bound GoTrueClient.${expectedMethod} call to succeed`
    );
  }
});

test('(h) OAuth redirect boot protection: #access_token=... and ?code=... are NEVER stripped before session exchange, and show "Signing you in..." mid-handshake', () => {
  const implicitWin = {
    location: {
      pathname: '/',
      search: '',
      hash: '#access_token=eyJhbGciOi&refresh_token=rt_123&expires_in=3600&token_type=bearer'
    },
    history: {
      replaceState: () => {
        throw new Error('Boot must NOT strip #access_token=... before Supabase exchanges session');
      }
    }
  };
  assert.equal(hasOAuthUrlParameters(implicitWin.location), true);
  assert.equal(isOAuthRedirectCallbackUrl(implicitWin.location), true);
  assert.deepEqual(stripStaleStateUrlHash(implicitWin), { stripped: false, nextUrl: null });

  const pkceWin = {
    location: {
      pathname: '/',
      search: '?code=pkce_oauth_code_987',
      hash: '#state=legacy_stale_snapshot'
    },
    history: {
      replaceState: () => {
        throw new Error('Boot must NOT call replaceState while ?code=... OAuth param is present');
      }
    }
  };
  assert.equal(hasOAuthUrlParameters(pkceWin.location), true);
  assert.equal(isOAuthRedirectCallbackUrl(pkceWin.location), true);
  assert.deepEqual(stripStaleStateUrlHash(pkceWin), { stripped: false, nextUrl: null });

  // While OAuth redirect exchange is in flight, gate shows "Signing you in..." instead of locking onto "Please Log In"
  const { elements, doc } = createMockGateDom();
  const handshakeDom = syncFullScreenLoginGateDom({
    doc,
    isAuthenticated: false,
    isGuestAccepted: false,
    isOAuthCallbackPending: true,
    isAuthLoading: true
  });

  assert.equal(handshakeDom.gateBlocking, true);
  assert.equal(handshakeDom.isSigningInHandshake, true);
  assert.equal(elements['smart-login-modal'].getAttribute('data-login-gate'), 'signing-in');
  assert.equal(elements['smart-login-modal-title'].textContent, SIGNING_YOU_IN_HEADING);
  assert.equal(elements['smart-login-modal-sub'].textContent, SIGNING_YOU_IN_SUBTITLE);
  assert.equal(elements['new-account-form-wrap'].classList.contains('hidden'), true);
  assert.equal(elements['continue-as-guest-login-btn'].classList.contains('hidden'), true);

  // Verify boot-self-heal in index.html snapshots OAuth params and triggers ensureSupabaseClientAsync on redirect
  assert.match(indexHtml, /__initialBootOAuthSnapshot/);
  assert.match(indexHtml, /ensureSupabaseClientAsync/);
});

test('(i) Stale #state=... hash is safely stripped on normal boot, and OAuth params are cleaned ONLY after session completion', () => {
  const bootReplaceCalls: string[] = [];
  const staleStateWin = {
    location: {
      pathname: '/',
      search: '?autostart=1',
      hash: '#state=eyJjdXJyZW50V2VlayI6Mn0='
    },
    history: {
      replaceState: (_d: any, _u: string, url?: string | URL | null) => {
        bootReplaceCalls.push(String(url));
      }
    }
  };

  const stateRes = stripStaleStateUrlHash(staleStateWin);
  assert.equal(stateRes.stripped, true);
  assert.equal(stateRes.nextUrl, '/?autostart=1');
  assert.deepEqual(bootReplaceCalls, ['/?autostart=1']);

  // Post-session cleanup removes ?code= and #access_token= while preserving unrelated query params (?autostart=1)
  const postSessionCalls: string[] = [];
  const completedPkceWin = {
    location: {
      pathname: '/',
      search: '?code=pkce_done_123&autostart=1',
      hash: '#access_token=jwt_done&refresh_token=rt_done'
    },
    history: {
      replaceState: (_d: any, _u: string, url?: string | URL | null) => {
        postSessionCalls.push(String(url));
      }
    }
  };
  const cleaned = cleanOAuthCallbackUrlAfterSession(completedPkceWin);
  assert.equal(cleaned.cleaned, true);
  assert.equal(cleaned.nextUrl, '/?autostart=1');
  assert.deepEqual(postSessionCalls, ['/?autostart=1']);

  //Stored session hint detects sb-*-auth-token keys in localStorage
  const sessionStore = createInMemoryStorage({
    'sb-xyz123-auth-token': '{"access_token":"jwt"}'
  });
  assert.equal(hasStoredSupabaseSessionHint(sessionStore), true);
  assert.equal(hasStoredSupabaseSessionHint(createInMemoryStorage()), false);
});

test('(j) Completing ?code= / #access_token= OAuth exchange and receiving SIGNED_IN session unlocks "Please Log In" gate and loads user state', async () => {
  class StrictPkceAuthMock {
    public exchangedCode: string | null = null;
    public setSessionTokens: { access_token: string; refresh_token: string } | null = null;

    private _assertThis(method: string) {
      if (!(this instanceof StrictPkceAuthMock)) {
        throw new TypeError(`Detached GoTrueClient.${method} call`);
      }
    }

    async getSession() {
      this._assertThis('getSession');
      return { data: { session: null }, error: null };
    }

    async exchangeCodeForSession(code: string) {
      this._assertThis('exchangeCodeForSession');
      this.exchangedCode = code;
      return {
        data: {
          session: {
            access_token: 'pkce-jwt-1',
            user: {
              id: 'supa-google-1',
              email: 'bergeretforestier.francois@gmail.com',
              user_metadata: { given_name: 'François', full_name: 'François Bergeret' },
              app_metadata: { provider: 'google' }
            }
          }
        },
        error: null
      };
    }

    async setSession(tokens: { access_token: string; refresh_token: string }) {
      this._assertThis('setSession');
      this.setSessionTokens = tokens;
      return {
        data: {
          session: {
            access_token: tokens.access_token,
            user: {
              id: 'supa-google-2',
              email: 'bergeretforestier.francois@gmail.com',
              user_metadata: { given_name: 'François' },
              app_metadata: { provider: 'google' }
            }
          }
        },
        error: null
      };
    }
  }

  const pkceAuth = new StrictPkceAuthMock();
  const pkceExchange = await completeSupabaseOAuthRedirectExchange({
    supabaseClient: { auth: pkceAuth },
    locationLike: { search: '?code=google_oauth_code_abc', hash: '' }
  });
  assert.equal(pkceExchange.status, 'authenticated');
  assert.equal(pkceExchange.errorMessage, null);
  assert.equal(pkceAuth.exchangedCode, 'google_oauth_code_abc');
  assert.equal(pkceExchange.session?.user?.email, 'bergeretforestier.francois@gmail.com');

  const implicitAuth = new StrictPkceAuthMock();
  const implicitExchange = await completeSupabaseOAuthRedirectExchange({
    supabaseClient: { auth: implicitAuth },
    locationLike: {
      search: '',
      hash: '#access_token=imp_jwt_99&refresh_token=imp_rt_99&token_type=bearer'
    }
  });
  assert.equal(implicitExchange.status, 'authenticated');
  assert.deepEqual(implicitAuth.setSessionTokens, {
    access_token: 'imp_jwt_99',
    refresh_token: 'imp_rt_99'
  });

  // Transition from "Signing you in..." -> SIGNED_IN unlocks the gate and reveals main workspace
  const { elements, doc } = createMockGateDom();
  syncFullScreenLoginGateDom({
    doc,
    isAuthenticated: false,
    isGuestAccepted: false,
    isOAuthCallbackPending: true,
    isAuthLoading: true
  });
  assert.equal(elements['smart-login-modal'].classList.contains('hidden'), false);
  assert.equal(elements['main-content-container'].classList.contains('hidden'), true);

  const unlockedDom = syncFullScreenLoginGateDom({
    doc,
    isAuthenticated: true,
    isGuestAccepted: false,
    isOAuthCallbackPending: false,
    isAuthLoading: false
  });
  assert.equal(unlockedDom.gateBlocking, false);
  assert.equal(unlockedDom.isSigningInHandshake, false);
  assert.equal(unlockedDom.workspaceHidden, false);
  assert.equal(elements['smart-login-modal'].classList.contains('hidden'), true);
  assert.equal(elements['smart-login-modal'].getAttribute('data-login-gate'), null);
  assert.equal(elements['main-content-container'].classList.contains('hidden'), false);

  // Authoritative user_<email> state reconciles and resolves Google display name ("François")
  const syncResult = reconcileGuestAndCloudStateByUpdatedAt({
    localState: { currentWeek: 1, workoutLogs: {} },
    cloudPayload: {
      configured: true,
      updatedAt: '2026-12-14T15:00:00.000Z',
      data: {
        currentWeek: 3,
        selectedWeek: 3,
        workoutLogs: { w3_0_mon_bench_1: { weight: '165', reps: '8', done: true } }
      }
    },
    sessionUser: pkceExchange.session.user,
    wasGuestSession: false
  });
  assert.equal(syncResult.winner, 'cloud');
  assert.equal(syncResult.resolvedDisplayName, 'François');
  assert.equal(syncResult.reconciledState.currentWeek, 3);
});

test('(k) OAuth callback errors (#error_description=... and ?error_description=...) decode and display visibly in the login error banner', async () => {
  const hashErrLoc = {
    search: '',
    hash: '#error=access_denied&error_code=otp_expired&error_description=Google+account+access+was+denied+by+user'
  };
  const queryErrLoc = {
    search: '?error=server_error&error_description=Database%20error%20saving%20new%20user',
    hash: ''
  };

  assert.equal(hasOAuthUrlParameters(hashErrLoc), true);
  assert.equal(isOAuthRedirectCallbackUrl(hashErrLoc), false);
  assert.equal(
    extractOAuthCallbackError(hashErrLoc),
    'Google account access was denied by user'
  );
  assert.equal(
    extractOAuthCallbackError(queryErrLoc),
    'Database error saving new user'
  );

  // Boot URL cleanup must NOT strip ?error_description=... or #error_description=... before error extraction
  assert.equal(
    stripStaleStateUrlHash({
      location: { pathname: '/', ...queryErrLoc },
      history: {
        replaceState: () => {
          throw new Error('Must not strip OAuth error URL before extracting error');
        }
      }
    }).stripped,
    false
  );

  const exchangeErr = await completeSupabaseOAuthRedirectExchange({
    supabaseClient: { auth: {} },
    locationLike: queryErrLoc
  });
  assert.equal(exchangeErr.status, 'oauth_error');
  assert.equal(exchangeErr.errorMessage, 'Database error saving new user');

  const { elements, doc } = createMockGateDom();
  const gateWithErr = syncFullScreenLoginGateDom({
    doc,
    isAuthenticated: false,
    isGuestAccepted: false,
    oauthErrorMessage: exchangeErr.errorMessage
  });
  assert.equal(gateWithErr.gateBlocking, true);
  assert.equal(elements['smart-login-modal'].classList.contains('hidden'), false);
  assert.equal(elements['lead-auth-error-msg'].classList.contains('hidden'), false);
  assert.equal(
    elements['lead-auth-error-msg'].textContent,
    'Database error saving new user'
  );
});
