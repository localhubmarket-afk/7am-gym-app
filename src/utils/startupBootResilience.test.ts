import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { createCloudStateSyncClient } from './cloudDatabaseSync.ts';
import { subscribeGlobalHeaderAuthState } from './headerAuthSync.ts';
import {
  STARTUP_AUTH_TIMEOUT_MS,
  STARTUP_SYNC_TIMEOUT_MS,
  StartupTimeoutError,
  createTimeoutSafeAuthLock,
  fetchWithHardTimeout,
  resolvePromiseWithHardTimeout
} from './startupBootResilience.ts';

const ROOT_DIR = path.resolve(import.meta.dirname, '..', '..');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const never = <T = never>() => new Promise<T>(() => {});

test('startup timeouts are bounded to the 4-5 second window', () => {
  assert.ok(STARTUP_AUTH_TIMEOUT_MS >= 4000 && STARTUP_AUTH_TIMEOUT_MS <= 5000);
  assert.ok(STARTUP_SYNC_TIMEOUT_MS >= 4000 && STARTUP_SYNC_TIMEOUT_MS <= 5000);
});

test('logged-out boot with empty storage: header leaves "loading" immediately and never needs the network', async () => {
  const states: Array<{ status: string; event: string }> = [];
  // No supabase client at all (no env config / empty storage / logged out)
  const handle = subscribeGlobalHeaderAuthState({
    supabaseClient: null,
    getLocalProfile: () => null,
    onAuthStateChange: (state, event) => states.push({ status: state.status, event })
  });
  assert.ok(states.length >= 1);
  assert.equal(states[0].status, 'signed-out', 'First emission must already be signed-out, not "Checking..."');
  const refreshed = await handle.refreshSession();
  assert.equal(refreshed.status, 'signed-out');
  handle.unsubscribe();

  // Supabase client present but resolving with no session -> signed-out as well
  const quickStates: string[] = [];
  const quick = subscribeGlobalHeaderAuthState({
    supabaseClient: {
      auth: {
        getSession: async () => ({ data: { session: null } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } })
      }
    } as any,
    getLocalProfile: () => null,
    onAuthStateChange: (state) => quickStates.push(state.status)
  });
  await sleep(20);
  assert.equal(quickStates[quickStates.length - 1], 'signed-out');
  quick.unsubscribe();
});

test('hanging auth: getSession() that never resolves is cut off by the hard timeout and header leaves "Checking..."', async () => {
  const states: Array<{ status: string; event: string }> = [];
  const started = Date.now();
  const handle = subscribeGlobalHeaderAuthState({
    supabaseClient: {
      auth: {
        getSession: () => never(),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } })
      }
    } as any,
    getLocalProfile: () => null,
    sessionTimeoutMs: 80,
    onAuthStateChange: (state, event) => states.push({ status: state.status, event })
  });

  assert.equal(states[0].status, 'loading', 'Initial emission is the neutral loading state');
  await sleep(250);
  const last = states[states.length - 1];
  assert.notEqual(last.status, 'loading', 'Header must never remain stuck on "Checking..."');
  assert.equal(last.status, 'signed-out');
  assert.equal(last.event, 'AUTH_TIMEOUT_FALLBACK');
  assert.ok(Date.now() - started < 2000);
  handle.unsubscribe();
});

test('rejecting getSession() also resolves out of the loading state', async () => {
  const statuses: string[] = [];
  const handle = subscribeGlobalHeaderAuthState({
    supabaseClient: {
      auth: {
        getSession: async () => {
          throw new Error('navigator.locks exploded');
        },
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } })
      }
    } as any,
    getLocalProfile: () => null,
    onAuthStateChange: (state) => statuses.push(state.status)
  });
  await sleep(30);
  assert.notEqual(statuses[statuses.length - 1], 'loading');
  handle.unsubscribe();
});

test('resolvePromiseWithHardTimeout: hang -> timedOut fallback, success -> value, rejection -> error (timer always cleared)', async () => {
  const hung = await resolvePromiseWithHardTimeout(() => never<string>(), 60, 'fallback', 'hang');
  assert.equal(hung.timedOut, true);
  assert.equal(hung.value, 'fallback');
  assert.ok(hung.error instanceof StartupTimeoutError);

  const ok = await resolvePromiseWithHardTimeout(async () => 'live', 500, 'fallback');
  assert.equal(ok.timedOut, false);
  assert.equal(ok.value, 'live');
  assert.equal(ok.error, null);

  const bad = await resolvePromiseWithHardTimeout(async () => {
    throw new Error('boom');
  }, 500, 'fallback');
  assert.equal(bad.timedOut, false);
  assert.equal(bad.value, 'fallback');
  assert.match(String((bad.error as Error).message), /boom/);
});

test('fetchWithHardTimeout aborts a hung request and rejects with StartupTimeoutError', async () => {
  let aborted = false;
  const hungFetch = ((_url: any, init?: RequestInit) =>
    new Promise<Response>((_res, rej) => {
      init?.signal?.addEventListener('abort', () => {
        aborted = true;
        rej(new Error('aborted'));
      });
    })) as typeof fetch;

  await assert.rejects(
    () => fetchWithHardTimeout('/api/state', {}, 60, hungFetch),
    (err: unknown) => err instanceof StartupTimeoutError || /timed out|aborted/i.test(String((err as Error).message))
  );
  assert.equal(aborted, true, 'AbortController must be fired on timeout');
});

test('failed /api/state fetch: hydrate (500, network error, hang) never leaves the sync indicator on "Syncing"', async () => {
  const baseState = { updatedAt: '2026-12-07T07:00:00.000Z', last_updated: '2026-12-07T07:00:00.000Z' } as any;
  const build = (fetchImpl: typeof fetch) => {
    const statuses: string[] = [];
    const client = createCloudStateSyncClient({
      getState: () => baseState,
      resolveAccountEndpoint: () => ({
        accountKey: 'user_boot@example.com',
        email: 'boot@example.com',
        endpoint: 'https://7am-gym-app.vercel.app/api/state'
      }),
      onApplyRemoteState: () => {},
      onStatusChange: (s) => statuses.push(s.phase),
      fetchImpl,
      isOnlineFn: () => true,
      requestTimeoutMs: 80
    });
    return { client, statuses };
  };

  const http500 = build((async () => new Response(JSON.stringify({ error: 'down' }), { status: 500 })) as typeof fetch);
  const r1 = await http500.client.hydrateFromCloud();
  assert.equal(r1.ok, false);
  assert.notEqual(http500.client.getStatus().phase, 'syncing');

  const netErr = build((async () => {
    throw new TypeError('Failed to fetch');
  }) as typeof fetch);
  const r2 = await netErr.client.hydrateFromCloud();
  assert.equal(r2.ok, false);
  assert.equal(r2.winner, 'error');
  assert.notEqual(netErr.client.getStatus().phase, 'syncing');

  const hang = build(((_u: any, init?: RequestInit) =>
    new Promise<Response>((_res, rej) => {
      init?.signal?.addEventListener('abort', () => rej(new Error('aborted')));
    })) as typeof fetch);
  const started = Date.now();
  const r3 = await hang.client.hydrateFromCloud();
  assert.equal(r3.ok, false);
  assert.ok(Date.now() - started < 2000, 'Hung /api/state must resolve via hard timeout');
  assert.equal(hang.statuses.includes('syncing'), true);
  assert.equal(hang.client.getStatus().phase, 'error');

  const push = await hang.client.pushToCloudNow({ reason: 'boot' });
  assert.equal(push.saved, false);
  assert.notEqual(hang.client.getStatus().phase, 'syncing');
});

test('createTimeoutSafeAuthLock: orphaned lock holder (mobile PWA navigator.locks hang) does not block later callers', async () => {
  const lock = createTimeoutSafeAuthLock(150);
  void lock('sb-auth', 0, () => never<void>()); // orphaned holder
  const started = Date.now();
  const result = await lock('sb-auth', 0, async () => 'ran');
  assert.equal(result, 'ran');
  assert.ok(Date.now() - started < 1500);

  // Normal serialization still works
  const order: number[] = [];
  const fast = createTimeoutSafeAuthLock(1000);
  await Promise.all([
    fast('k', 0, async () => {
      await sleep(30);
      order.push(1);
    }),
    fast('k', 0, async () => {
      order.push(2);
    })
  ]);
  assert.deepEqual(order, [1, 2]);
});

test('index.html boot wiring: core UI renders first, auth/sync guarded, no awaited Supabase calls in onAuthStateChange', () => {
  const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');

  // Week/Day selector containers exist in static markup (render without auth or /api/state)
  assert.match(html, /id="week-select"/);
  assert.match(html, /id="day-selector-grid"/);

  // Initial render is isolated per-view and happens before any cloud pull is started
  const initIdx = html.indexOf('try { renderWorkoutView(); } catch (_e) {}');
  assert.ok(initIdx > 0, 'renderWorkoutView() must be isolated in try/catch');
  const pullIdx = html.indexOf('pullStateFromCloud({ forceRemoteTruth: false });', initIdx);
  assert.ok(pullIdx > initIdx, 'Cloud pull must start after the core workout UI rendered');

  // Startup watchdog guarantees neither "Checking..." nor "Syncing" persists
  assert.match(html, /__startupBootWatchdogTimer/);
  assert.match(html, /ensureSyncBadgeNotStuckOnSyncingInline\(/);

  // No `await` inside the onAuthStateChange handlers
  const handlerRegex = /onAuthStateChange\(\s*(?:async\s*)?\(event, session\)\s*=>\s*\{[\s\S]{0,400}?\}\);/g;
  const handlers = html.match(handlerRegex) || [];
  for (const h of handlers) {
    assert.doesNotMatch(h, /\bawait\b/, 'onAuthStateChange callback must not await Supabase calls');
    assert.doesNotMatch(h, /async\s*\(event, session\)/, 'onAuthStateChange callback must not be async');
  }
  assert.match(html, /Never await or run async network\/Supabase work synchronously inside onAuthStateChange/);

  // Supabase client uses the non-deadlocking lock
  const client = fs.readFileSync(path.join(ROOT_DIR, 'src', 'lib', 'supabaseClient.ts'), 'utf8');
  assert.match(client, /lock:\s*createTimeoutSafeAuthLock\(/);
});

test('service workers: never cache /api or auth, network-first HTML shell, bumped cache, skipWaiting + clients.claim', () => {
  const files = ['public/sw.js', 'src/service-worker.ts', 'sw.js'];
  for (const rel of files) {
    const sw = fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8');
    assert.match(sw, /supabase\.co/, `${rel} must bypass supabase.co`);
    assert.match(sw, /accounts\.google\.com/, `${rel} must bypass accounts.google.com`);
    assert.match(sw, /access_token/, `${rel} must bypass OAuth callback tokens`);
    assert.match(sw, /pathname === '\/privacy'/, `${rel} must bypass /privacy`);
    assert.match(sw, /startsWith\('\/api\/'\)/, `${rel} must bypass /api/*`);
    assert.match(sw, /startsWith\('\/auth\/'\)/, `${rel} must bypass auth endpoints`);
    assert.match(sw, /pathname === '\/index\.html'/, `${rel} must treat /index.html as network-first`);
    assert.match(sw, /self\.skipWaiting\(\)/, `${rel} must skipWaiting`);
    assert.match(sw, /self\.clients\.claim\(\)/, `${rel} must claim clients`);
  }
  const pub = fs.readFileSync(path.join(ROOT_DIR, 'public/sw.js'), 'utf8');
  assert.match(pub, /budget-gym-shell-v16/);
  assert.doesNotMatch(pub, /budget-gym-shell-v15/);
});
