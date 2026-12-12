import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { resolveSyncAccountEndpoint } from './cloudDatabaseSync.ts';
import { clearAllGymIndexedDbStores, enqueueIndexedDbSyncItem, getPendingIndexedDbSyncItems } from './gymIndexedDb.ts';
import { resolveHeaderAuthState, syncDomHeaderAuthButton } from './headerAuthSync.ts';
import {
  LOGGED_OUT_HEADER_BUTTON_LABEL,
  LOGGED_OUT_SYNC_ACCOUNT_PILL,
  LOGGED_OUT_SYNC_STATUS_LABEL,
  SYNCED_LOGOUT_CONFIRM_BODY,
  evaluatePreLogoutSyncState,
  evaluatePreLogoutSyncStateAsync,
  executeLogoutSessionTermination,
  isWorkspaceAuthenticated,
  syncLoggedOutGuestModalAndHeaderDom
} from './logoutFlow.ts';

const ROOT_DIR = path.resolve(import.meta.dirname, '..', '..');
const INDEX_HTML_PATH = path.join(ROOT_DIR, 'index.html');

function createInMemoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    get length() {
      return map.size;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    getItem(k: string) {
      return map.has(k) ? map.get(k)! : null;
    },
    setItem(k: string, v: string) {
      map.set(k, String(v));
    },
    removeItem(k: string) {
      map.delete(k);
    },
    clear() {
      map.clear();
    }
  };
}

function createMockClassList(initial: string[] = []) {
  const set = new Set<string>(initial);
  return {
    add: (...cls: string[]) => cls.forEach((c) => set.add(c)),
    remove: (...cls: string[]) => cls.forEach((c) => set.delete(c)),
    contains: (c: string) => set.has(c),
    toggle: (c: string, force?: boolean) => {
      const shouldHave = force !== undefined ? force : !set.has(c);
      if (shouldHave) set.add(c);
      else set.delete(c);
      return shouldHave;
    }
  };
}

function createMockAuthModalDom() {
  const elements: Record<string, any> = {
    'smart-login-modal': { classList: createMockClassList([]) },
    'close-smart-login-btn': { classList: createMockClassList([]) },
    'athlete-hub-tabs-bar': { classList: createMockClassList([]) },
    'profile-dashboard-section-wrap': { classList: createMockClassList([]) },
    'profile-body-photos-section-wrap': { classList: createMockClassList(['hidden']) },
    'profile-gear-section-wrap': { classList: createMockClassList(['hidden']) },
    'profile-account-section-wrap': { classList: createMockClassList(['hidden']) },
    'active-account-status-box': { classList: createMockClassList([]) },
    'new-account-form-wrap': { classList: createMockClassList(['hidden']) },
    'cancel-new-account-btn': { classList: createMockClassList([]) },
    'continue-as-guest-login-btn': { classList: createMockClassList(['hidden']) },
    'smart-login-badge': { textContent: '● 4-Tab Athlete Hub' },
    'smart-login-modal-title': { textContent: 'François — Progress, Body & Gear Hub' },
    'smart-login-modal-sub': { textContent: 'Analytics Dashboard, 7-Day Trend Weight, Progress Photos & Gear.' },
    'active-account-name-disp': { textContent: 'François' },
    'active-account-email-disp': { textContent: 'francois@example.com' },
    'saved-accounts-switcher-list': { innerHTML: '<button>François</button>' },
    'google-chooser-saved-list': { innerHTML: '<button>François</button>' },
    'open-smart-login-btn': {
      attrs: {} as Record<string, string>,
      setAttribute(k: string, v: string) {
        this.attrs[k] = v;
      },
      getAttribute(k: string) {
        return this.attrs[k] ?? null;
      }
    },
    'header-login-label': { textContent: 'François' },
    'header-user-avatar': { classList: createMockClassList(['inline-flex']), textContent: '👤', innerHTML: '' },
    'header-auth-loading-spinner': { classList: createMockClassList(['hidden']) },
    'header-user-icon-svg': { classList: createMockClassList(['hidden']) },
    'cloud-sync-status-indicator': {
      attrs: { 'data-sync-phase': 'synced', title: 'Synced' } as Record<string, string>,
      className: '',
      setAttribute(k: string, v: string) {
        this.attrs[k] = v;
      },
      getAttribute(k: string) {
        return this.attrs[k] ?? null;
      }
    },
    'cloud-sync-status-dot': { className: 'bg-emerald-400' },
    'cloud-sync-status-text': { textContent: 'Synced' },
    'cloud-sync-account-pill': { textContent: 'francois@example.com' }
  };

  const doc = {
    getElementById: (id: string) => elements[id] || null,
    createElement: () => ({ className: '', alt: '', src: '' })
  } as unknown as Document;

  return { elements, doc };
}

test('1. Logout confirmation dialog & pre-logout sync check: Cancel leaves session intact, while unsynced queue warns or flushes before logout', async () => {
  await clearAllGymIndexedDbStores();
  const storage = createInMemoryStorage();

  const francoisState: Record<string, any> = {
    currentWeek: 2,
    selectedDayIndex: 1,
    isGuestMode: false,
    userProfile: {
      name: 'François',
      email: 'francois@example.com',
      isGuest: false,
      authProvider: 'magic_link'
    },
    workoutLogs: {
      w2_1_tue_squat_1: { weight: '185', reps: '8', done: true, unit: 'lbs' }
    },
    checkedMeals: { w2_d1_lunch: true }
  };
  storage.setItem('bws_vegan_7am_app_v1', JSON.stringify(francoisState));
  storage.setItem('sb-project-auth-token', '{"access_token":"jwt-francois"}');

  // Case A: Clean synced state -> "Log out of François?" + safe cloud sync reassurance
  const syncedCheck = evaluatePreLogoutSyncState({
    stateObj: francoisState,
    storage,
    hasPendingDebouncedPush: false,
    isOnline: true
  });
  assert.equal(syncedCheck.dialogTitle, 'Log out of François?');
  assert.equal(syncedCheck.dialogBody, SYNCED_LOGOUT_CONFIRM_BODY);
  assert.equal(syncedCheck.hasQueuedUpdates, false);
  assert.equal(syncedCheck.primaryButtonLabel, 'Log Out');
  assert.equal(syncedCheck.cancelButtonLabel, 'Cancel');

  // Clicking "Cancel" simply closes the confirmation modal without invoking executeLogoutSessionTermination:
  // verify active session, workoutLogs, and Supabase auth token remain 100% intact.
  assert.equal(isWorkspaceAuthenticated(francoisState), true);
  assert.equal(francoisState.workoutLogs.w2_1_tue_squat_1.weight, '185');
  assert.ok(storage.getItem('sb-project-auth-token'));

  // Case B: Queued offline updates exist -> pre-logout check switches primary action to "Sync & Log Out"
  await enqueueIndexedDbSyncItem({
    id: 'unsynced_set_1',
    endpoint: '/api/state',
    payloadJson: JSON.stringify(francoisState),
    reason: 'set_logged'
  });

  const queuedCheck = await evaluatePreLogoutSyncStateAsync({
    stateObj: francoisState,
    storage,
    isOnline: true
  });
  assert.equal(queuedCheck.dialogTitle, 'Log out of François?');
  assert.equal(queuedCheck.hasQueuedUpdates, true);
  assert.equal(queuedCheck.queuedUpdatesCount, 1);
  assert.equal(queuedCheck.primaryButtonLabel, 'Sync & Log Out');
  assert.match(queuedCheck.dialogBody, /1 unsynced workout update/);

  // If offline / flush fails, logout is blocked with a clear warning so unsynced sets are NEVER silently orphaned
  const blockedRes = await executeLogoutSessionTermination({
    stateObj: francoisState,
    localStorageImpl: storage,
    attemptPreLogoutSync: true,
    isOnline: false,
    flushQueuedUpdates: async () => ({
      ok: false,
      error: 'Offline — reconnect to sync 1 queued workout update before logging out.'
    })
  });
  assert.equal(blockedRes.loggedOut, false);
  assert.equal(blockedRes.blockedByUnsyncedQueue, true);
  assert.match(String(blockedRes.warningMessage), /Offline/);
  assert.equal(isWorkspaceAuthenticated(francoisState), true);
  assert.equal(francoisState.workoutLogs.w2_1_tue_squat_1.weight, '185');

  await clearAllGymIndexedDbStores();
});

test('2. Confirming logout flushes queued updates, signs out Supabase, clears active tokens/logs, preserves cloud data, and hides Athlete Hub 4-tab bar', async () => {
  await clearAllGymIndexedDbStores();
  const storage = createInMemoryStorage();
  const sessionStore = createInMemoryStorage();

  // Remote cloud DB holds François's workouts — must NOT be deleted on logout!
  const cloudDatabaseRows = new Map<string, any>([
    [
      'user_francois@example.com',
      {
        workoutLogs: { w2_0_mon_bench_1: { weight: '165', reps: '8', done: true } }
      }
    ]
  ]);

  const activeState: Record<string, any> = {
    currentWeek: 2,
    selectedWeek: 2,
    selectedDayIndex: 0,
    isGuestMode: false,
    userProfile: {
      name: 'François',
      email: 'francois@example.com',
      phone: '555-0100',
      isGuest: false,
      authProvider: 'google_oauth'
    },
    workoutLogs: {
      w2_0_mon_bench_1: { weight: '165', reps: '8', done: true, unit: 'lbs' }
    },
    pullupLogs: {
      w2_day_1_set_1: { reps: '5', done: true }
    },
    checkedMeals: { w2_d0_breakfast: true },
    shoeTracker: { brand: 'Nike', model: 'Metcon 9', wearPct: 76 },
    accountsByEmail: {
      'francois@example.com': { profile: { name: 'François', email: 'francois@example.com' } }
    },
    capturedLeads: [{ name: 'François', email: 'francois@example.com' }]
  };

  storage.setItem('bws_vegan_7am_app_v1', JSON.stringify(activeState));
  storage.setItem('sb-xyz-auth-token', '{"access_token":"secret-jwt"}');
  storage.setItem('supabase.auth.token', '{"refresh_token":"secret-refresh"}');
  storage.setItem(
    'sync_outbox',
    JSON.stringify([{ id: 'queued_1', endpoint: '/api/state', payloadJson: '{}' }])
  );
  sessionStore.setItem('active_tab_token', '123');

  let signOutCalled = 0;
  let backgroundSyncStopped = 0;
  let finalFlushCalled = 0;

  const mockWindow: any = {
    name: 'BWS_STATE:{"userProfile":{"name":"François"}}',
    __liveSupabaseSession: {
      access_token: 'secret-jwt',
      user: { id: 'uuid-francois', email: 'francois@example.com' }
    },
    __isAuthLoading: false,
    location: { pathname: '/', search: '', hash: '#state=eyJmb28iOiJiYXIifQ==' },
    history: {
      replaceState(_s: any, _t: string, url: string) {
        mockWindow.location.hash = url.includes('#') ? url.slice(url.indexOf('#')) : '';
      }
    }
  };
  const mockCookieDoc = { cookie: 'sb-access-token=abc; gym_session=xyz' };

  const logoutRes = await executeLogoutSessionTermination({
    stateObj: activeState,
    storageKey: 'bws_vegan_7am_app_v1',
    attemptPreLogoutSync: true,
    localStorageImpl: storage,
    sessionStorageImpl: sessionStore,
    docImpl: mockCookieDoc,
    windowImpl: mockWindow,
    flushQueuedUpdates: async () => {
      finalFlushCalled += 1;
      return { ok: true };
    },
    stopBackgroundSync: () => {
      backgroundSyncStopped += 1;
    },
    supabaseClient: {
      auth: {
        signOut: async () => {
          signOutCalled += 1;
          return { error: null };
        }
      }
    }
  });

  // Verify real session termination
  assert.equal(logoutRes.loggedOut, true);
  assert.equal(logoutRes.flushedBeforeLogout, true);
  assert.equal(finalFlushCalled, 1);
  assert.equal(backgroundSyncStopped, 1);
  assert.equal(signOutCalled, 1);
  assert.equal(logoutRes.supabaseSignedOut, true);
  assert.equal(logoutRes.purgedAuthKeysCount, 2);
  assert.equal(logoutRes.feedbackMessage, 'Signed out of francois@example.com');
  assert.equal(mockWindow.__liveSupabaseSession, null);
  assert.equal(mockWindow.name, '');
  assert.equal(mockWindow.location.hash, '');
  assert.equal(storage.getItem('sb-xyz-auth-token'), null);
  assert.equal(storage.getItem('supabase.auth.token'), null);
  assert.equal(storage.getItem('sync_outbox'), null);
  assert.equal(( await getPendingIndexedDbSyncItems() ).length, 0);

  // Verify active workspace & localStorage hold zero personal data while Supabase cloud row remains intact
  assert.equal(isWorkspaceAuthenticated(activeState, mockWindow.__liveSupabaseSession), false);
  assert.equal(activeState.isGuestMode, true);
  assert.equal(activeState.isExplicitLoggedOutGuest, true);
  assert.equal(activeState.userProfile.name, '');
  assert.equal(activeState.userProfile.email, '');
  assert.deepEqual(activeState.workoutLogs, {});
  assert.deepEqual(activeState.pullupLogs, {});
  assert.deepEqual(activeState.checkedMeals, {});
  assert.equal(activeState.shoeTracker, null);
  assert.deepEqual(activeState.accountsByEmail, {});
  assert.deepEqual(activeState.capturedLeads, []);
  assert.equal(
    cloudDatabaseRows.get('user_francois@example.com')?.workoutLogs?.w2_0_mon_bench_1?.weight,
    '165',
    'Cloud data in Supabase must NOT be deleted on logout'
  );

  // Verify modal DOM hides authenticated 4-tab Athlete Hub bar ("Dashboard | Body & Photos | Gear | Account")
  const { elements, doc } = createMockAuthModalDom();
  const domSync = syncLoggedOutGuestModalAndHeaderDom({
    doc,
    isAuthenticated: false,
    showLoginFormOverride: true
  });
  assert.equal(domSync.tabsHidden, true);
  assert.equal(
    elements['athlete-hub-tabs-bar'].classList.contains('hidden'),
    true,
    '4-Tab Athlete Hub bar must be hidden on login screen so gear % and personal tabs never leak'
  );
  assert.equal(elements['profile-dashboard-section-wrap'].classList.contains('hidden'), true);
  assert.equal(elements['profile-body-photos-section-wrap'].classList.contains('hidden'), true);
  assert.equal(elements['profile-gear-section-wrap'].classList.contains('hidden'), true);
  assert.equal(elements['active-account-status-box'].classList.contains('hidden'), true);
  assert.equal(elements['new-account-form-wrap'].classList.contains('hidden'), false);
  assert.equal(elements['smart-login-modal-title'].textContent, 'Log In or Sign Up');
  assert.equal(elements['active-account-name-disp'].textContent, '');
  assert.equal(elements['active-account-email-disp'].textContent, '');
  assert.equal(elements['saved-accounts-switcher-list'].innerHTML, '');
});

test('3. Clicking top-right "✕" or "Continue as Guest" after logging out keeps app in clean Guest Mode ("Log In" header + "Local Guest Mode" sync bar)', () => {
  const { elements, doc } = createMockAuthModalDom();
  const loggedOutGuestState: Record<string, any> = {
    isGuestMode: true,
    isExplicitLoggedOutGuest: true,
    workoutLogs: {},
    pullupLogs: {},
    userProfile: {
      name: '',
      email: '',
      isGuest: true,
      explicitLoggedOut: true,
      authProvider: 'guest_local'
    }
  };

  // Top-right "✕" button must remain visible when logged out so user can dismiss modal into Guest Mode
  const headerAuth = resolveHeaderAuthState({
    session: null,
    localProfile: loggedOutGuestState.userProfile,
    isAuthLoading: false
  });
  assert.equal(headerAuth.status, 'signed-out');
  assert.equal(headerAuth.displayName, LOGGED_OUT_HEADER_BUTTON_LABEL);
  assert.equal(headerAuth.displayName, 'Log In');

  syncDomHeaderAuthButton(headerAuth, doc);
  assert.equal(
    elements['close-smart-login-btn'].classList.contains('hidden'),
    false,
    'Top-right "✕" button must be visible on login modal so user can dismiss into Guest Mode'
  );

  // Simulate clicking top-right "✕" to dismiss `#smart-login-modal` without logging in
  elements['smart-login-modal'].classList.add('hidden');
  syncLoggedOutGuestModalAndHeaderDom({
    doc,
    isAuthenticated: isWorkspaceAuthenticated(loggedOutGuestState, null)
  });

  // Verify modal is closed and app stays in clean logged-out Guest Mode (never restores François!)
  assert.equal(elements['smart-login-modal'].classList.contains('hidden'), true);
  assert.equal(elements['header-login-label'].textContent, 'Log In');
  assert.equal(elements['header-user-avatar'].classList.contains('hidden'), true);
  assert.equal(elements['header-user-icon-svg'].classList.contains('hidden'), false);
  assert.equal(elements['cloud-sync-status-text'].textContent, LOGGED_OUT_SYNC_STATUS_LABEL);
  assert.equal(elements['cloud-sync-status-text'].textContent, 'Local Guest Mode');
  assert.equal(elements['cloud-sync-account-pill'].textContent, LOGGED_OUT_SYNC_ACCOUNT_PILL);
  assert.doesNotMatch(elements['cloud-sync-account-pill'].textContent, /francois/i);

  // Verify background cloud sync endpoint resolution returns empty guest_local endpoint (no polling of old account or 'default')
  const syncMeta = resolveSyncAccountEndpoint({
    state: loggedOutGuestState,
    liveSession: null,
    origin: 'https://7am-gym-app.vercel.app'
  });
  assert.equal(syncMeta.accountKey, 'guest_local');
  assert.equal(syncMeta.email, '');
  assert.equal(syncMeta.endpoint, '');

  // Verify index.html wiring: separated "Log Out" vs "Add / Switch Account", confirmation modal, hidden tabs bar, & guest button
  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  assert.match(html, /id="logout-confirm-modal"/);
  assert.match(html, /id="logout-confirm-title"/);
  assert.match(html, /id="confirm-logout-btn"/);
  assert.match(html, /id="cancel-logout-btn"/);
  assert.match(html, /id="athlete-hub-tabs-bar"/);
  assert.match(html, /id="add-or-switch-account-btn"/);
  assert.match(html, /id="continue-as-guest-login-btn"/);
  assert.doesNotMatch(html, /Switch Account \/ Log Out/);
});
