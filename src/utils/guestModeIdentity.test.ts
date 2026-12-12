import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

import { createStateApiHandler, resolveAccountRecordIdentity } from '../../api/state.js';
import {
  createCloudStateSyncClient,
  normalizeSyncEmail,
  resolveSyncAccountEndpoint
} from './cloudDatabaseSync.ts';
import { resolveHeaderAuthState } from './headerAuthSync.ts';
import {
  LOGGED_OUT_HEADER_BUTTON_LABEL,
  LOGGED_OUT_SYNC_STATUS_LABEL
} from './logoutFlow.ts';

const ROOT_DIR = path.resolve(import.meta.dirname, '..', '..');
const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
const PLACEHOLDER = 'francois@7amgym.app';
const REAL_EMAIL = 'athlete.test@example.com';

function extractGuestDefaultProfile(): Record<string, any> {
  const m = /const GUEST_DEFAULT_PROFILE = (\{[\s\S]*?\n    \});/.exec(html);
  assert.ok(m, 'index.html must define GUEST_DEFAULT_PROFILE');
  return vm.runInNewContext(`(${m![1]})`);
}

function extractBootSelfHealScript(): string {
  const m = /<script id="boot-self-heal">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(m);
  return m![1];
}

// ---------------------------------------------------------------------------------------------
// (a) Clean boot: "Log In" + "Local Guest Mode", zero placeholder identities
// ---------------------------------------------------------------------------------------------

test('(a) source has no hardcoded owner/demo identity (francois@7amgym.app / François / seeded accounts)', () => {
  assert.doesNotMatch(html, /francois@7amgym\.app/i);
  assert.doesNotMatch(html, /Fran[cç]ois/);
  assert.doesNotMatch(html, /FRANCOIS_/);
  // The only remaining `7amgym.app` references are the boot self-heal cleanup regexes.
  const withoutHeal = html.replace(/<script id="boot-self-heal">[\s\S]*?<\/script>/, '');
  assert.doesNotMatch(withoutHeal, /7amgym\.app/i);

  for (const rel of ['api/state.js', 'src/utils/cloudDatabaseSync.ts', 'src/utils/headerAuthSync.ts', 'src/utils/wizardValidation.ts']) {
    const src = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8');
    assert.doesNotMatch(src, /francois@7amgym\.app'/i, `${rel} must not hardcode the owner email as an identity`);
    assert.doesNotMatch(src, /return 'François'/);
  }
});

test('(a) default state boots unauthenticated: blank guest profile, no saved accounts, no seeded logs/photos/weights', () => {
  const profile = extractGuestDefaultProfile();
  assert.equal(profile.email, '');
  assert.equal(profile.name, '');
  assert.equal(profile.isGuest, true);
  assert.equal(profile.authProvider, 'guest_local');

  const defaultStateBlock = html.slice(html.indexOf('const DEFAULT_STATE = {'), html.indexOf('/*__BAKED_STATE_END__*/'));
  assert.ok(defaultStateBlock.length > 500);
  assert.match(defaultStateBlock, /userProfile: JSON\.parse\(JSON\.stringify\(GUEST_DEFAULT_PROFILE\)\)/);
  assert.match(defaultStateBlock, /accountsByEmail: \{\},/);
  assert.match(defaultStateBlock, /\n      workoutLogs: \{\},/);
  assert.match(defaultStateBlock, /\n      pullupLogs: \{\},/);
  assert.match(defaultStateBlock, /bodyWeightLogs: \[\],/);
  assert.match(defaultStateBlock, /progressPhotos: \[\],/);
  assert.doesNotMatch(defaultStateBlock, /@/);
});

test('(a) a clean boot renders header "Log In" and sync bar "Local Guest Mode" with zero placeholder emails', () => {
  const profile = extractGuestDefaultProfile();

  const header = resolveHeaderAuthState({ session: null, localProfile: profile, isAuthLoading: false });
  assert.equal(header.status, 'signed-out');
  assert.equal(header.displayName, 'Log In');
  assert.equal(header.displayName, LOGGED_OUT_HEADER_BUTTON_LABEL);
  assert.equal(header.email, null);

  const acct = resolveSyncAccountEndpoint({ state: { userProfile: profile }, origin: 'https://7am-gym-app.vercel.app' });
  assert.equal(acct.accountKey, 'guest_local');
  assert.equal(acct.email, '');
  assert.equal(acct.endpoint, '');

  const client = createCloudStateSyncClient({
    getState: () => ({ userProfile: profile, updatedAt: '2026-12-07T07:00:00.000Z', last_updated: '2026-12-07T07:00:00.000Z' } as any),
    resolveAccountEndpoint: () => acct,
    onApplyRemoteState: () => {}
  });
  assert.equal(client.getStatus().phase, 'guest');
  assert.equal(client.getStatus().label, 'Local Guest Mode');
  assert.equal(client.getStatus().label, LOGGED_OUT_SYNC_STATUS_LABEL);
  assert.doesNotMatch(JSON.stringify(client.getStatus()), /@/);
});

test('(a) a stale cached placeholder profile never shows as an account in the header', () => {
  const header = resolveHeaderAuthState({
    session: null,
    localProfile: { name: 'François', email: PLACEHOLDER, isGuest: false, authProvider: 'email_password' },
    isAuthLoading: false
  });
  assert.equal(header.status, 'signed-out');
  assert.equal(header.displayName, 'Log In');
  assert.equal(header.email, null);
});

test('(a) legacy placeholder is cleared on next load without erasing valid local workout logs', async () => {
  const workoutLogs = { w2_0_mon_bench_1: { weight: '135', reps: '8', done: true, unit: 'lbs' } };
  const staleState = {
    currentWeek: 2,
    workoutLogs,
    userProfile: { name: 'François', email: PLACEHOLDER, isGuest: false },
    accountsByEmail: {
      [PLACEHOLDER]: { profile: { email: PLACEHOLDER }, workoutLogs: {} },
      'real.person@example.com': { profile: { email: 'real.person@example.com' } }
    },
    capturedLeads: [{ email: PLACEHOLDER }, { email: 'lead@example.com' }]
  };
  const backing = new Map<string, string>([
    ['bws_vegan_7am_app_v1', JSON.stringify(staleState)],
    ['budget_gym_last_sync_email', PLACEHOLDER],
    [
      'sync_outbox',
      JSON.stringify([
        { id: 'a', endpoint: 'https://7am-gym-app.vercel.app/api/state?account_key=default' },
        { id: 'b', endpoint: 'https://7am-gym-app.vercel.app/api/state?account_key=user_athlete.test%40example.com' }
      ])
    ],
    ['unrelated', 'keep me']
  ]);
  const localStorage = {
    get length() {
      return backing.size;
    },
    key: (i: number) => Array.from(backing.keys())[i] ?? null,
    getItem: (k: string) => (backing.has(k) ? backing.get(k)! : null),
    setItem: (k: string, v: string) => void backing.set(k, String(v)),
    removeItem: (k: string) => void backing.delete(k)
  };
  const win: any = {
    localStorage,
    sessionStorage: { getItem: () => null, setItem() {} },
    navigator: {},
    location: { reload() {} },
    name: '',
    URL
  };
  win.window = win;
  vm.createContext(win);
  vm.runInContext(extractBootSelfHealScript(), win);
  await win.__gymBootSelfHealDone;

  const cleaned = JSON.parse(backing.get('bws_vegan_7am_app_v1')!);
  assert.deepEqual(JSON.parse(JSON.stringify(cleaned.workoutLogs)), workoutLogs, 'workout logs preserved');
  assert.equal(cleaned.currentWeek, 2);
  assert.equal(cleaned.userProfile.email, '');
  assert.equal(cleaned.userProfile.isGuest, true);
  assert.equal(cleaned.isGuestMode, true);
  assert.deepEqual(Object.keys(cleaned.accountsByEmail), ['real.person@example.com']);
  assert.equal(cleaned.capturedLeads.length, 1);
  assert.equal(backing.has('budget_gym_last_sync_email'), false);
  assert.equal(backing.get('unrelated'), 'keep me');
  const outbox = JSON.parse(backing.get('sync_outbox')!);
  assert.deepEqual(outbox.map((i: any) => i.id), ['b'], 'outbox entries for the shared default row are dropped');
  assert.doesNotMatch(Array.from(backing.values()).join('\n'), /7amgym\.app/);
});

// ---------------------------------------------------------------------------------------------
// (b) Guest mode never calls /api/state or writes the shared `default` row
// ---------------------------------------------------------------------------------------------

function makeRes() {
  const res: any = {
    statusCode: 200,
    body: undefined as any,
    headers: {} as Record<string, string>,
    setHeader(k: string, v: string) {
      this.headers[k] = v;
    },
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(b: any) {
      this.body = b;
      return this;
    },
    end() {
      return this;
    }
  };
  return res;
}

function makeApi(existingRows: Array<{ id: string; data: any }> = []) {
  const supabaseCalls: Array<{ url: string; method: string; body: any }> = [];
  const fetchImpl = (async (url: any, init: any = {}) => {
    const method = String(init.method || 'GET');
    let body: any = undefined;
    try {
      body = init.body ? JSON.parse(init.body) : undefined;
    } catch {
      body = init.body;
    }
    supabaseCalls.push({ url: String(url), method, body });
    if (method === 'GET') {
      const u = decodeURIComponent(String(url));
      const rows = existingRows.filter((r) => u.includes(`"${r.id}"`) || u.includes(`id=eq.${r.id}`));
      return new Response(JSON.stringify(rows), { status: 200 });
    }
    return new Response('', { status: 201 });
  }) as typeof fetch;
  const handler = createStateApiHandler({
    fetchImpl,
    getEnv: () => ({ SUPABASE_URL: 'https://proj.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'service-key' })
  });
  return { handler, supabaseCalls };
}

test('(b) guest sync client never issues a fetch (push, debounced mutation push, hydrate, flush) even with a stale cached email', async () => {
  const fetchCalls: string[] = [];
  const spyFetch = (async (url: any) => {
    fetchCalls.push(String(url));
    return new Response('{}', { status: 200 });
  }) as typeof fetch;

  const state: any = {
    userProfile: { name: 'Cached Name', email: 'stale.cached@example.com', isGuest: false },
    isGuestMode: true,
    workoutLogs: { w1_0_mon_bench_1: { weight: '95', done: true } },
    updatedAt: '2026-12-07T07:00:00.000Z',
    last_updated: '2026-12-07T07:00:00.000Z'
  };
  const persisted: any[] = [];
  let timerCb: (() => void) | null = null;
  const statuses: string[] = [];
  const client = createCloudStateSyncClient({
    getState: () => state,
    // No `liveSession` => no authenticated identity.
    resolveAccountEndpoint: () => resolveSyncAccountEndpoint({ state, origin: 'https://7am-gym-app.vercel.app' }),
    onApplyRemoteState: () => {},
    onStatusChange: (s) => statuses.push(s.phase),
    persistLocalState: (s) => persisted.push(JSON.parse(JSON.stringify(s))),
    fetchImpl: spyFetch,
    isOnlineFn: () => true,
    debounceMs: 1200,
    setTimer: (cb) => {
      timerCb = cb;
      return 1;
    },
    clearTimer: () => {
      timerCb = null;
    }
  });

  client.scheduleMutationPush('set_logged');
  assert.equal(client.getStatus().phase, 'guest');
  (timerCb as (() => void) | null)?.();
  const pushed = await client.pushToCloudNow({ reason: 'set_logged' });
  assert.equal(pushed.saved, false);
  assert.equal(pushed.error, null);
  const hydrated = await client.hydrateFromCloud({ forceRemote: true });
  assert.equal(hydrated.winner, 'local');
  await client.flushPendingPush();

  assert.equal(fetchCalls.length, 0, 'guest mode must never call /api/state');
  assert.equal(client.getStatus().phase, 'guest');
  assert.equal(client.getStatus().label, 'Local Guest Mode');
  assert.equal(statuses.includes('syncing'), false);
  assert.ok(persisted.length >= 1, 'guest changes still persist locally');
  assert.equal(persisted[persisted.length - 1].workoutLogs.w1_0_mon_bench_1.weight, '95');
});

test('(b) legacy placeholder emails never resolve to an account or the default row', () => {
  assert.equal(normalizeSyncEmail(PLACEHOLDER), '');
  assert.equal(normalizeSyncEmail(`user_${PLACEHOLDER}`), '');
  const acct = resolveSyncAccountEndpoint({
    state: { userProfile: { email: PLACEHOLDER } },
    liveSession: { user: { email: PLACEHOLDER } },
    origin: 'https://7am-gym-app.vercel.app'
  });
  assert.equal(acct.accountKey, 'guest_local');
  assert.equal(acct.endpoint, '');
});

test('(b) /api/state rejects unauthenticated GET/POST (no Supabase call, never the `default` row)', async () => {
  const bodies: Array<Record<string, any>> = [
    {},
    { userProfile: { email: '', isGuest: true } },
    { userProfile: { email: PLACEHOLDER } },
    { account_key: 'default' },
    { account_key: `user_${PLACEHOLDER}` },
    { account_key: 'guest_local' }
  ];
  for (const method of ['POST', 'GET'] as const) {
    for (const body of bodies) {
      const { handler, supabaseCalls } = makeApi([{ id: 'default', data: { userProfile: { email: PLACEHOLDER } } }]);
      const res = makeRes();
      const query: Record<string, string> = {};
      if (body.account_key) query.account_key = body.account_key;
      await handler(
        {
          method,
          headers: body.account_key ? { 'x-account-key': body.account_key } : {},
          query,
          body: method === 'POST' ? JSON.stringify({ ...body, workoutLogs: {}, updatedAt: '2026-12-07T07:00:00.000Z' }) : undefined
        },
        res
      );
      assert.equal(res.statusCode, 401, `${method} ${JSON.stringify(body)} must be rejected`);
      assert.equal(res.body.requiresAuth, true);
      assert.equal(res.body.saved === true, false);
      assert.equal(res.body.data, null);
      assert.equal(supabaseCalls.length, 0, 'unauthenticated requests must never reach Supabase');
    }
  }
  assert.equal(resolveAccountRecordIdentity({ headers: {}, query: {} }, {}).activeEmail, '');
});

// ---------------------------------------------------------------------------------------------
// (c) Authenticated session -> strictly its own user_<email> row
// ---------------------------------------------------------------------------------------------

test('(c) an authenticated session resolves, displays and syncs strictly to its own user_<email> row', async () => {
  const state: any = {
    userProfile: { name: 'Stale', email: 'someone.else@example.com', isGuest: false },
    updatedAt: '2026-12-07T07:00:00.000Z',
    last_updated: '2026-12-07T07:00:00.000Z',
    workoutLogs: { w1_0_mon_bench_1: { weight: '100', done: true } }
  };
  const acct = resolveSyncAccountEndpoint({
    state,
    liveSession: { user: { id: 'u-1', email: 'Athlete.Test@Example.com' } },
    origin: 'https://7am-gym-app.vercel.app'
  });
  assert.equal(acct.accountKey, `user_${REAL_EMAIL}`);
  assert.equal(acct.email, REAL_EMAIL, 'email comes from session user.email, not the cached profile');
  assert.ok(acct.endpoint.startsWith('https://7am-gym-app.vercel.app/api/state?'));
  assert.ok(acct.endpoint.includes('account_key=user_athlete.test%40example.com'));
  assert.ok(!acct.endpoint.includes('someone.else'));
  assert.ok(!/default/.test(acct.endpoint));

  const { handler, supabaseCalls } = makeApi();
  const client = createCloudStateSyncClient({
    getState: () => state,
    resolveAccountEndpoint: () => acct,
    onApplyRemoteState: () => {},
    fetchImpl: (async (url: any, init: any) => {
      const res = makeRes();
      const parsed = new URL(String(url));
      const query: Record<string, string> = {};
      parsed.searchParams.forEach((v, k) => (query[k] = v));
      await handler(
        { method: init?.method || 'GET', headers: init?.headers || {}, query, body: init?.body },
        res
      );
      return new Response(JSON.stringify(res.body), { status: res.statusCode });
    }) as typeof fetch,
    isOnlineFn: () => true
  });

  const pushed = await client.pushToCloudNow({ reason: 'set_logged' });
  assert.equal(pushed.saved, true);
  assert.equal(client.getStatus().phase, 'synced');
  assert.equal(client.getStatus().accountKey, `user_${REAL_EMAIL}`);

  const writes = supabaseCalls.filter((c) => c.method === 'POST');
  assert.equal(writes.length, 1);
  assert.equal(writes[0].body.length, 1, 'exactly one row is written');
  assert.equal(writes[0].body[0].id, `user_${REAL_EMAIL}`);
  assert.ok(writes.every((w) => w.body.every((row: any) => row.id !== 'default')), 'the shared default row is never written');
});

test('(c) an account never reads another identity\'s shared default row', async () => {
  const { handler } = makeApi([
    { id: 'default', data: { userProfile: { email: 'owner@example.com' }, workoutLogs: { secret: { weight: '999' } } } }
  ]);
  const res = makeRes();
  await handler(
    {
      method: 'GET',
      headers: { 'x-account-key': `user_${REAL_EMAIL}` },
      query: { account_key: `user_${REAL_EMAIL}`, email: REAL_EMAIL }
    },
    res
  );
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.data, null, 'default row owned by a different email must not leak');
  assert.equal(res.body.accountId, `user_${REAL_EMAIL}`);
});

test('(c) sync banner email is sourced only from the authenticated session (user.email)', () => {
  assert.match(html, /acctPillEl\.textContent = acctMeta\.email \? acctMeta\.email : 'Cloud DB';/);
  assert.match(html, /Only the active authenticated session email \(`user\.email`\) may identify a cloud account\./);
  // The inline fallback resolver no longer falls back to a profile/state label.
  const resolver = html.slice(html.indexOf('function resolveActiveSyncAccountMetaLocal()'), html.indexOf('function getActiveCloudEndpoint()'));
  assert.doesNotMatch(resolver, /prof\.email|profEmail|state\.userProfile\.email/);
  assert.match(resolver, /accountKey: 'guest_local'/);
  // Guest auto-sync entry point never queues to the outbox or hits the network.
  assert.match(html, /Guest mode \(no authenticated session email\): persist strictly in localStorage; no outbox, no `\/api\/state`\./);
});
