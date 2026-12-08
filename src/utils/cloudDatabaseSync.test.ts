import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { createStateApiHandler } from '../../api/state.js';
import {
  createCloudStateSyncClient,
  prepareCloudSyncJsonPayload,
  resolveSyncAccountEndpoint,
  resolveTimestampedCloudConflict,
  type CloudSyncStatusSnapshot
} from './cloudDatabaseSync.ts';

const ROOT_DIR = path.resolve(import.meta.dirname, '..', '..');
const INDEX_HTML_PATH = path.join(ROOT_DIR, 'index.html');

interface InMemorySupabaseOptions {
  hasUpdatedAtColumn?: boolean;
  failWithStatus?: number | null;
  failMessage?: string;
}

/**
 * In-memory Supabase PostgREST `/rest/v1/gym_state` + `/api/state` bridge
 * for deterministic end-to-end Phone <-> Cloud <-> Desktop round-trip tests.
 */
function createInMemoryCloudHarness(opts: InMemorySupabaseOptions = {}) {
  const rows = new Map<string, { id: string; data: any; updated_at?: string }>();
  let hasUpdatedAtCol = opts.hasUpdatedAtColumn !== false;
  let failStatus: number | null = opts.failWithStatus ?? null;
  let failMessage = opts.failMessage || 'Row-level security policy violation';

  const supabaseFetchMock: typeof fetch = async (input, init) => {
    const urlStr = typeof input === 'string' ? input : input.toString();
    const method = (init?.method || 'GET').toUpperCase();

    if (failStatus) {
      return new Response(
        JSON.stringify({ message: failMessage, code: String(failStatus) }),
        { status: failStatus, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const parsedUrl = new URL(urlStr);
    const selectParam = parsedUrl.searchParams.get('select') || '';

    if (!hasUpdatedAtCol && selectParam.includes('updated_at')) {
      return new Response(
        JSON.stringify({
          code: '42703',
          message: 'column gym_state.updated_at does not exist'
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (method === 'GET') {
      const idParam = parsedUrl.searchParams.get('id') || '';
      let targetIds: string[] = [];
      if (idParam.startsWith('eq.')) {
        targetIds = [idParam.slice(3)];
      } else if (idParam.startsWith('in.(') && idParam.endsWith(')')) {
        const inner = idParam.slice(4, -1);
        targetIds = inner
          .split(',')
          .map((s) => s.trim().replace(/^"|"$/g, ''))
          .filter(Boolean);
      } else {
        targetIds = Array.from(rows.keys());
      }

      const matched = targetIds
        .map((id) => rows.get(id))
        .filter((r): r is { id: string; data: any; updated_at?: string } => Boolean(r));
      return new Response(JSON.stringify(matched), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    }

    if (method === 'POST') {
      assert.equal(
        parsedUrl.searchParams.get('on_conflict'),
        'id',
        'PostgREST upsert must specify ?on_conflict=id'
      );
      const bodyRows = JSON.parse(String(init?.body || '[]'));
      if (
        !hasUpdatedAtCol &&
        Array.isArray(bodyRows) &&
        bodyRows.some((r) => Object.prototype.hasOwnProperty.call(r, 'updated_at'))
      ) {
        return new Response(
          JSON.stringify({
            code: '42703',
            message: "Could not find the 'updated_at' column of 'gym_state' in the schema cache"
          }),
          { status: 400, headers: { 'Content-Type': 'application/json' } }
        );
      }

      for (const row of bodyRows) {
        rows.set(row.id, JSON.parse(JSON.stringify(row)));
      }
      return new Response('', { status: 201 });
    }

    return new Response('Method Not Allowed', { status: 405 });
  };

  const apiHandler = createStateApiHandler({
    fetchImpl: supabaseFetchMock,
    getEnv: () => ({
      SUPABASE_URL: 'https://mock-project.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'service_role_test_secret_key'
    })
  });

  const clientFetchToApi: typeof fetch = async (input, init) => {
    const urlStr = typeof input === 'string' ? input : input.toString();
    const u = new URL(urlStr, 'https://7am-gym-app.vercel.app');
    const query: Record<string, string> = {};
    u.searchParams.forEach((v, k) => {
      query[k] = v;
    });
    const reqHeaders: Record<string, string> = {};
    if (init?.headers) {
      const h = new Headers(init.headers);
      h.forEach((v, k) => {
        reqHeaders[k.toLowerCase()] = v;
      });
    }

    let statusCode = 200;
    const respHeaders: Record<string, string> = {};
    let respBody = '';

    const req = {
      method: (init?.method || 'GET').toUpperCase(),
      query,
      headers: reqHeaders,
      body: init?.body ?? ''
    };
    const res = {
      setHeader(name: string, val: string) {
        respHeaders[name] = val;
      },
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(obj: unknown) {
        respHeaders['Content-Type'] = 'application/json';
        respBody = JSON.stringify(obj);
        return this;
      },
      end() {
        return this;
      }
    };

    await apiHandler(req, res);
    return new Response(respBody, { status: statusCode, headers: respHeaders });
  };

  return {
    rows,
    clientFetchToApi,
    setFailure(status: number | null, message?: string) {
      failStatus = status;
      if (message) failMessage = message;
    },
    setHasUpdatedAtColumn(flag: boolean) {
      hasUpdatedAtCol = flag;
    }
  };
}

test('1. Round-trip Phone POST -> Supabase -> Desktop GET hydrates newer remote state over stale localStorage', async () => {
  const harness = createInMemoryCloudHarness();

  // Phone starts on Week 1 baseline and logs a new Week 2 workout set + nutrition meal + side salad
  let phoneState: Record<string, any> = {
    currentWeek: 2,
    selectedWeek: 2,
    selectedDayIndex: 0,
    userProfile: { name: 'François', email: 'francois@7amgym.app', isGuest: false },
    workoutLogs: {
      w1_0_mon_bench_1: { weight: '135', reps: '8', done: true, unit: 'lbs' }
    },
    checkedMeals: {},
    sideSaladsByDay: {},
    updatedAt: '2026-12-07T07:00:00.000Z',
    last_updated: '2026-12-07T07:00:00.000Z'
  };

  const phoneStatuses: CloudSyncStatusSnapshot[] = [];
  let pendingTimerCb: (() => void) | null = null;

  const phoneSync = createCloudStateSyncClient({
    getState: () => phoneState,
    resolveAccountEndpoint: () =>
      resolveSyncAccountEndpoint({
        state: phoneState,
        origin: 'https://7am-gym-app.vercel.app'
      }),
    onApplyRemoteState: (remote) => {
      phoneState = remote;
    },
    onStatusChange: (st) => phoneStatuses.push(st),
    fetchImpl: harness.clientFetchToApi,
    debounceMs: 1200,
    setTimer: (cb) => {
      pendingTimerCb = cb;
      return 1;
    },
    clearTimer: () => {
      pendingTimerCb = null;
    }
  });

  // Rapid mutations on Phone collapse into one debounced POST and immediately show `Syncing`
  phoneState.workoutLogs.w2_0_mon_bench_1 = { weight: '155', reps: '10', done: true, unit: 'lbs' };
  phoneSync.scheduleMutationPush('set_logged');
  assert.equal(phoneSync.getStatus().phase, 'syncing');
  assert.equal(phoneSync.getStatus().label, 'Syncing');

  phoneState.checkedMeals.w2_d0_lunch = true;
  phoneState.sideSaladsByDay.w2_d0 = ['salad_vegan_spinach_tahini'];
  phoneSync.scheduleMutationPush('fuel_checked');

  assert.ok(pendingTimerCb, 'Debounced mutation timer must be scheduled');
  pendingTimerCb!();
  // Wait for async POST to complete
  await new Promise((r) => setTimeout(r, 25));

  assert.equal(phoneSync.getStatus().phase, 'synced');
  assert.equal(phoneSync.getStatus().label, 'Synced');
  assert.ok(harness.rows.has('user_francois@7amgym.app'), 'Supabase must hold user_francois@7amgym.app row');

  // Desktop opens with STALE localStorage (older updatedAt, Week 1, old bench weight 135, zero Week 2 sets or meals)
  let desktopLocalStorageJson = '';
  let desktopState: Record<string, any> = {
    currentWeek: 1,
    selectedWeek: 1,
    selectedDayIndex: 0,
    userProfile: { name: 'François', email: 'francois@7amgym.app', isGuest: false },
    workoutLogs: {
      w1_0_mon_bench_1: { weight: '135', reps: '8', done: true, unit: 'lbs' },
      w1_0_mon_ohp_1: { weight: '85', reps: '8', done: true, unit: 'lbs' } // Extra stale set that used to trigger conflict_prompt!
    },
    checkedMeals: {},
    sideSaladsByDay: {},
    updatedAt: '2026-12-07T07:30:00.000Z',
    last_updated: '2026-12-07T07:30:00.000Z'
  };

  const desktopSync = createCloudStateSyncClient({
    getState: () => desktopState,
    resolveAccountEndpoint: () =>
      resolveSyncAccountEndpoint({
        state: desktopState,
        origin: 'https://7am-gym-app.vercel.app'
      }),
    onApplyRemoteState: (remote, ts) => {
      desktopState = { ...remote, updatedAt: ts, last_updated: ts };
      desktopLocalStorageJson = JSON.stringify(desktopState);
    },
    persistLocalState: (st) => {
      desktopLocalStorageJson = JSON.stringify(st);
    },
    fetchImpl: harness.clientFetchToApi
  });

  const hydrateRes = await desktopSync.hydrateFromCloud();
  assert.equal(hydrateRes.ok, true);
  assert.equal(hydrateRes.winner, 'remote');
  assert.equal(desktopSync.getStatus().phase, 'synced');
  assert.equal(desktopSync.getStatus().label, 'Synced');

  // Verify Desktop hydrated Phone's newer workout & nutrition logs over stale localStorage
  assert.equal(desktopState.currentWeek, 2);
  assert.equal(desktopState.workoutLogs.w2_0_mon_bench_1?.weight, '155');
  assert.equal(desktopState.workoutLogs.w2_0_mon_bench_1?.reps, '10');
  assert.equal(desktopState.checkedMeals.w2_d0_lunch, true);
  assert.deepEqual(desktopState.sideSaladsByDay.w2_d0, ['salad_vegan_spinach_tahini']);
  assert.ok(desktopLocalStorageJson.includes('"155"'), 'Desktop localStorage must be overwritten with newer remote state');
});

test('2. Timestamped conflict resolution: newer local pushes to cloud, and stale background tab POST (409) hydrates newer remote instead of clobbering', async () => {
  const harness = createInMemoryCloudHarness();

  // Seed cloud with an older 10:00 snapshot
  harness.rows.set('user_francois@7amgym.app', {
    id: 'user_francois@7amgym.app',
    updated_at: '2026-12-07T10:00:00.000Z',
    data: {
      currentWeek: 1,
      selectedDayIndex: 0,
      userProfile: { email: 'francois@7amgym.app' },
      workoutLogs: { w1_0_mon_bench_1: { weight: '135', reps: '8', done: true } },
      updatedAt: '2026-12-07T10:00:00.000Z',
      last_updated: '2026-12-07T10:00:00.000Z'
    }
  });

  // Phone reconnects with offline-logged 14:00 snapshot (newer local than remote!)
  let phoneState: Record<string, any> = {
    currentWeek: 2,
    selectedDayIndex: 2,
    userProfile: { email: 'francois@7amgym.app' },
    workoutLogs: {
      w1_0_mon_bench_1: { weight: '135', reps: '8', done: true },
      w2_2_thu_inc_db_1: { weight: '50', reps: '10', done: true }
    },
    updatedAt: '2026-12-07T14:00:00.000Z',
    last_updated: '2026-12-07T14:00:00.000Z'
  };

  const phoneSync = createCloudStateSyncClient({
    getState: () => phoneState,
    resolveAccountEndpoint: () =>
      resolveSyncAccountEndpoint({
        state: phoneState,
        origin: 'https://7am-gym-app.vercel.app'
      }),
    onApplyRemoteState: (remote) => {
      phoneState = remote;
    },
    fetchImpl: harness.clientFetchToApi
  });

  const phoneHydrate = await phoneSync.hydrateFromCloud();
  assert.equal(phoneHydrate.ok, true);
  assert.equal(phoneHydrate.winner, 'local');
  assert.equal(
    harness.rows.get('user_francois@7amgym.app')?.data?.workoutLogs?.w2_2_thu_inc_db_1?.weight,
    '50',
    'Newer local state must automatically push up and update Supabase'
  );

  // Now simulate an old unrefreshed Desktop background tab (timestamp 11:00 < 14:00) attempting a stale POST
  let staleTabState: Record<string, any> = {
    currentWeek: 1,
    selectedDayIndex: 0,
    userProfile: { email: 'francois@7amgym.app' },
    workoutLogs: { w1_0_mon_bench_1: { weight: '120', reps: '6', done: true } },
    updatedAt: '2026-12-07T11:00:00.000Z',
    last_updated: '2026-12-07T11:00:00.000Z'
  };

  const staleTabSync = createCloudStateSyncClient({
    getState: () => staleTabState,
    resolveAccountEndpoint: () =>
      resolveSyncAccountEndpoint({
        state: staleTabState,
        origin: 'https://7am-gym-app.vercel.app'
      }),
    onApplyRemoteState: (remote, ts) => {
      staleTabState = { ...remote, updatedAt: ts, last_updated: ts };
    },
    fetchImpl: harness.clientFetchToApi
  });

  const stalePush = await staleTabSync.pushToCloudNow({ reason: 'stale_tab_write' });
  assert.equal(stalePush.appliedRemoteConflict, true, 'Server 409 conflict guard must reject stale write and return newer cloud data');
  assert.equal(staleTabState.workoutLogs.w2_2_thu_inc_db_1?.weight, '50');
  assert.equal(
    harness.rows.get('user_francois@7amgym.app')?.data?.workoutLogs?.w2_2_thu_inc_db_1?.weight,
    '50',
    'Supabase row must NOT be clobbered by stale tab'
  );
});

test('3. Legacy 2-column gym_state fallback succeeds, while real Supabase errors surface exact error reasons (zero silent catches)', async () => {
  // Part A: Table created with `CREATE TABLE gym_state (id text primary key, data jsonb)` (no updated_at column)
  const legacyHarness = createInMemoryCloudHarness({ hasUpdatedAtColumn: false });
  let guestDeviceState: Record<string, any> = {
    isGuestMode: true,
    userProfile: { name: 'Guest', email: '', isGuest: true, authProvider: 'guest_local' },
    currentWeek: 1,
    selectedDayIndex: 1,
    workoutLogs: { w1_1_tue_squat_1: { weight: '185', reps: '8', done: true } },
    updatedAt: '2026-12-07T16:00:00.000Z',
    last_updated: '2026-12-07T16:00:00.000Z'
  };

  // Verify guest / single-owner deployment still resolves `/api/state?account_key=default` (never empty string!)
  const resolvedAcct = resolveSyncAccountEndpoint({
    state: guestDeviceState,
    origin: 'https://7am-gym-app.vercel.app'
  });
  assert.equal(resolvedAcct.accountKey, 'default');
  assert.equal(resolvedAcct.endpoint, 'https://7am-gym-app.vercel.app/api/state?account_key=default');

  const guestSync = createCloudStateSyncClient({
    getState: () => guestDeviceState,
    resolveAccountEndpoint: () => resolvedAcct,
    onApplyRemoteState: (remote) => {
      guestDeviceState = remote;
    },
    fetchImpl: legacyHarness.clientFetchToApi
  });

  const legacyPush = await guestSync.pushToCloudNow({ reason: 'set_logged' });
  assert.equal(legacyPush.saved, true, 'Must retry without updated_at column and save cleanly');
  assert.equal(guestSync.getStatus().phase, 'synced');
  assert.equal(legacyHarness.rows.get('default')?.data?.workoutLogs?.w1_1_tue_squat_1?.weight, '185');

  // Part B: Simulate Supabase 401 / RLS rejection -> MUST NOT return { saved: true } or swallow error!
  legacyHarness.setFailure(401, 'Invalid API key or RLS policy blocked gym_state write');
  const failedPush = await guestSync.pushToCloudNow({ reason: 'set_logged' });
  assert.equal(failedPush.saved, false);
  assert.equal(guestSync.getStatus().phase, 'error');
  assert.match(String(failedPush.error), /Invalid API key or RLS policy blocked gym_state write/);
  assert.match(guestSync.getStatus().detail, /Invalid API key or RLS policy blocked gym_state write/);

  // Simulate GET failure -> MUST return error (NOT data: null which would trick a stale device into overwriting cloud!)
  const failedGet = await guestSync.hydrateFromCloud();
  assert.equal(failedGet.ok, false);
  assert.equal(failedGet.winner, 'error');
  assert.equal(guestSync.getStatus().phase, 'error');
  assert.match(String(failedGet.error), /Invalid API key or RLS policy blocked gym_state write/);
});

test('4. Payload slimming, pure timestamp comparator, and visible sync indicator wiring in index.html', () => {
  // Payload slimming strips duplicate accountsByEmail workoutLogs bloat while keeping top-level workoutLogs intact
  const bloatedState = {
    currentWeek: 2,
    workoutLogs: { w2_0_bench_1: { weight: '160', reps: '8', done: true } },
    undoBackup: { huge: 'backup' },
    accountsByEmail: {
      'francois@7amgym.app': {
        profile: { name: 'François', email: 'francois@7amgym.app' },
        workoutLogs: { duplicate_1: { weight: '45', reps: '8', done: true } },
        snapshot: { workoutLogs: { duplicate_2: { weight: '45', reps: '8', done: true } } },
        currentWeek: 2,
        completedWeeks: { 1: true }
      }
    }
  };
  const slimmed = prepareCloudSyncJsonPayload(bloatedState);
  const parsed = JSON.parse(slimmed.json);
  assert.equal(parsed.undoBackup, undefined);
  assert.equal(parsed.workoutLogs.w2_0_bench_1.weight, '160');
  assert.equal(parsed.accountsByEmail['francois@7amgym.app'].workoutLogs, undefined);
  assert.equal(parsed.accountsByEmail['francois@7amgym.app'].snapshot, undefined);
  assert.equal(parsed.accountsByEmail['francois@7amgym.app'].profile.email, 'francois@7amgym.app');

  // Untimestamped seeded local state (`localMs === 0`) yields to valid remote cloud data
  const untimestampedLocal = { workoutLogs: { seeded: { done: true } }, last_updated: null };
  const cloudWithData = {
    configured: true,
    ok: true,
    updatedAt: '2026-12-07T19:00:00.000Z',
    data: { workoutLogs: { cloud_set: { weight: '200', reps: '5', done: true } }, updatedAt: '2026-12-07T19:00:00.000Z' }
  };
  const untimestampedRes = resolveTimestampedCloudConflict(untimestampedLocal, cloudWithData);
  assert.equal(untimestampedRes.winner, 'remote');
  assert.equal(untimestampedRes.shouldHydrateRemote, true);

  // Verify visible sync indicator & pagehide unload flush in index.html
  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  assert.match(html, /id="cloud-sync-status-indicator"/);
  assert.match(html, /id="cloud-sync-status-text"/);
  assert.match(html, /flushPendingCloudSyncNow\(true\)/);
});
