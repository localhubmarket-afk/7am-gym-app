import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

import { subscribeGlobalHeaderAuthState } from './headerAuthSync.ts';

const ROOT_DIR = path.resolve(import.meta.dirname, '..', '..');
const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');

function extractBootSelfHealScript(): string {
  const m = /<script id="boot-self-heal">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(m, 'index.html must contain <script id="boot-self-heal">');
  return m![1];
}

class MockStorage {
  private map = new Map<string, string>();
  constructor(initial: Record<string, string> = {}) {
    Object.entries(initial).forEach(([k, v]) => this.map.set(k, v));
  }
  get length() {
    return this.map.size;
  }
  key(i: number) {
    return Array.from(this.map.keys())[i] ?? null;
  }
  getItem(k: string) {
    return this.map.has(k) ? this.map.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, String(v));
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
  has(k: string) {
    return this.map.has(k);
  }
}

interface BootOpts {
  local?: Record<string, string>;
  session?: Record<string, string>;
  controllerScript?: string | null;
  registrations?: Array<{ active?: string; waiting?: string; installing?: string }>;
  caches?: string[];
}

async function runBoot(opts: BootOpts) {
  const localStorage = new MockStorage(opts.local);
  const sessionStorage = new MockStorage(opts.session);
  const cacheNames = new Set(opts.caches ?? []);
  const unregistered: string[] = [];
  const registered: string[] = [];
  let reloads = 0;

  const regs = (opts.registrations ?? []).map((r, i) => ({
    active: r.active ? { scriptURL: r.active } : null,
    waiting: r.waiting ? { scriptURL: r.waiting } : null,
    installing: r.installing ? { scriptURL: r.installing } : null,
    unregister: async () => {
      unregistered.push(r.active || r.waiting || r.installing || `reg${i}`);
      return true;
    }
  }));

  const win: any = {
    localStorage,
    sessionStorage,
    caches: {
      keys: async () => Array.from(cacheNames),
      delete: async (n: string) => cacheNames.delete(n)
    },
    navigator: {
      serviceWorker: {
        controller: opts.controllerScript ? { scriptURL: opts.controllerScript } : null,
        getRegistrations: async () => regs,
        register: async (url: string) => {
          registered.push(url);
          return {};
        }
      }
    },
    location: { reload: () => (reloads += 1) }
  };
  win.window = win;
  win.URL = URL;
  vm.createContext(win);
  vm.runInContext(extractBootSelfHealScript(), win);
  const result = await win.__gymBootSelfHealDone;
  return { localStorage, sessionStorage, cacheNames, unregistered, registered, reloads: () => reloads, result };
}

test('(a) legacy /sw.js is unregistered, /service-worker.js re-registered, obsolete caches purged, one guarded reload', async () => {
  const run = await runBoot({
    controllerScript: 'https://7am-gym-app.vercel.app/sw.js',
    registrations: [{ active: 'https://7am-gym-app.vercel.app/sw.js' }],
    caches: [
      'budget-gym-v8',
      'budget-gym-v9',
      'budget-gym-shell-v12',
      'budget-gym-shell-v13',
      'budget-gym-shell-v14',
      'budget-gym-shell-v15',
      'budget-gym-assets-v12',
      'budget-gym-assets-v13',
      'budget-gym-assets-v14',
      'budget-gym-assets-v15',
      'budget-gym-shell-v16',
      'budget-gym-assets-v16',
      'budget-gym-sync-queue-v1',
      'workbox-precache-v2-https://x/'
    ]
  });

  assert.deepEqual(run.unregistered, ['https://7am-gym-app.vercel.app/sw.js']);
  assert.deepEqual(run.registered, ['/service-worker.js']);
  assert.deepEqual(
    Array.from(run.cacheNames).sort(),
    ['budget-gym-assets-v16', 'budget-gym-shell-v16', 'budget-gym-sync-queue-v1', 'workbox-precache-v2-https://x/'].sort()
  );
  assert.equal(run.reloads(), 1);
  assert.equal(run.sessionStorage.getItem('gym_legacy_sw_reload_v16'), '1');
});

test('(a) reload can never loop: second boot in the same session with a legacy controller does not reload', async () => {
  const run = await runBoot({
    controllerScript: '/sw.js',
    registrations: [{ active: '/sw.js' }],
    session: { gym_legacy_sw_reload_v16: '1' }
  });
  assert.equal(run.reloads(), 0);
});

test('(a) current worker is left alone: no unregister, no reload, v16 caches kept', async () => {
  const run = await runBoot({
    controllerScript: 'https://7am-gym-app.vercel.app/service-worker.js',
    registrations: [{ active: 'https://7am-gym-app.vercel.app/service-worker.js' }],
    caches: ['budget-gym-shell-v16', 'budget-gym-assets-v16']
  });
  assert.equal(run.unregistered.length, 0);
  assert.equal(run.registered.length, 0);
  assert.equal(run.reloads(), 0);
  assert.equal(run.cacheNames.size, 2);
});

test('(a) a registration already upgrading to /service-worker.js is not unregistered', async () => {
  const run = await runBoot({
    controllerScript: '/sw.js',
    registrations: [{ active: '/sw.js', installing: '/service-worker.js' }]
  });
  assert.equal(run.unregistered.length, 0);
});

test('(a) missing serviceWorker/caches APIs never throw', async () => {
  const win: any = { localStorage: new MockStorage(), sessionStorage: new MockStorage(), navigator: {}, location: { reload() {} } };
  win.window = win;
  win.URL = URL;
  vm.createContext(win);
  vm.runInContext(extractBootSelfHealScript(), win);
  const result = await win.__gymBootSelfHealDone;
  assert.equal(result.unregistered, 0);
});

test('(c) corrupted localStorage keys are removed individually; valid workout data survives', async () => {
  const validState = JSON.stringify({ currentWeek: 3, workoutLogs: { a: { weight: '135' } } });
  const run = await runBoot({
    local: {
      bws_vegan_7am_app_v1: validState,
      bws_5day_gym_state_v1: '{not json',
      budget_gym_active_session_v1: '"a string, not an object"',
      budget_gym_persistent_rest_timer_v1: 'undefined',
      sync_outbox: '{"not":"an array"}',
      budget_gym_offline_sync_queue_v1: JSON.stringify([{ id: 1, endpoint: '/api/state' }]),
      'sb-abcdefgh-auth-token': '<<<garbage>>>',
      'sb-abcdefgh-auth-token-code-verifier': 'plain-non-json-verifier-is-valid',
      cloudDbUrl: 'https://script.google.com/macros/s/x/exec\nfunction doGet() {}',
      customSyncUrl: 'https://good.example.com/api/state',
      budget_gym_cloud_db_url: '//evil',
      unrelated_key: 'hello'
    }
  });

  assert.equal(run.localStorage.getItem('bws_vegan_7am_app_v1'), validState, 'valid workout state untouched');
  assert.equal(run.localStorage.has('bws_5day_gym_state_v1'), false);
  assert.equal(run.localStorage.has('budget_gym_active_session_v1'), false);
  assert.equal(run.localStorage.has('budget_gym_persistent_rest_timer_v1'), false);
  assert.equal(run.localStorage.has('sync_outbox'), false);
  assert.equal(run.localStorage.has('sb-abcdefgh-auth-token'), false);
  assert.equal(run.localStorage.has('cloudDbUrl'), false);
  assert.equal(run.localStorage.has('budget_gym_cloud_db_url'), false);

  assert.equal(run.localStorage.has('budget_gym_offline_sync_queue_v1'), true);
  assert.equal(run.localStorage.has('sb-abcdefgh-auth-token-code-verifier'), true);
  assert.equal(run.localStorage.has('customSyncUrl'), true);
  assert.equal(run.localStorage.getItem('unrelated_key'), 'hello');
  assert.equal(run.result.removedKeys.length, 7);
});

test('(c) empty storage boots cleanly with nothing removed', async () => {
  const run = await runBoot({});
  assert.equal(run.result.removedKeys.length, 0);
});

test('(c) a throwing/unavailable localStorage does not break boot', async () => {
  const win: any = {
    navigator: {},
    location: { reload() {} },
    sessionStorage: new MockStorage()
  };
  Object.defineProperty(win, 'localStorage', {
    get() {
      throw new Error('SecurityError');
    }
  });
  win.window = win;
  win.URL = URL;
  vm.createContext(win);
  vm.runInContext(extractBootSelfHealScript(), win);
  const result = await win.__gymBootSelfHealDone;
  assert.equal(result.removedKeys.length, 0);
});

test('(c) corrupted Supabase auth storage (getSession throws SyntaxError) still leaves "Checking..." immediately', async () => {
  const statuses: string[] = [];
  const handle = subscribeGlobalHeaderAuthState({
    supabaseClient: {
      auth: {
        getSession: async () => JSON.parse('<<<garbage>>>'),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } })
      }
    } as any,
    getLocalProfile: () => null,
    onAuthStateChange: (state) => statuses.push(state.status)
  });
  await new Promise((r) => setTimeout(r, 30));
  assert.notEqual(statuses[statuses.length - 1], 'loading');
  assert.equal(statuses[statuses.length - 1], 'signed-out');
  handle.unsubscribe();
});

test('boot self-heal runs before the main app script, auth, and sync initialization', () => {
  const healIdx = html.indexOf('<script id="boot-self-heal">');
  const mainIdx = html.indexOf('const STORAGE_KEY = ');
  const moduleIdx = html.indexOf('<script type="module" src="/src/d3ChartBridge.ts">');
  assert.ok(healIdx > 0 && healIdx < mainIdx && healIdx < moduleIdx);
});

test('single service worker: index.html never registers /sw.js and does not register a second worker', () => {
  assert.doesNotMatch(html, /serviceWorker\.register\(\s*['"`]\/sw\.js/);
  // Only the boot self-heal may call register(), and only for /service-worker.js
  const registerCalls = html.match(/serviceWorker\.register\(/g) || [];
  assert.equal(registerCalls.length, 0, 'main inline script must not call navigator.serviceWorker.register');
  assert.match(extractBootSelfHealScript(), /sw\.register\('\/service-worker\.js'/);
  assert.match(fs.readFileSync(path.join(ROOT_DIR, 'src', 'service-worker.ts'), 'utf8'), /budget-gym-shell-v16/);
});

test('(b) vercel.json keeps cleanUrls and sets strict no-cache headers for the SW, registerSW and entry HTML', () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'vercel.json'), 'utf8'));
  assert.equal(cfg.cleanUrls, true);
  assert.ok(Array.isArray(cfg.headers));
  for (const source of ['/service-worker.js', '/sw.js', '/registerSW.js', '/index.html', '/']) {
    const rule = cfg.headers.find((h: any) => h.source === source);
    assert.ok(rule, `missing header rule for ${source}`);
    const cc = rule.headers.find((h: any) => h.key.toLowerCase() === 'cache-control');
    assert.ok(cc, `${source} must set Cache-Control`);
    assert.equal(cc.value, 'no-cache, no-store, must-revalidate');
  }
});

test('(b) .gitignore keeps node_modules/ and dist/ ignored', () => {
  const gi = fs.readFileSync(path.join(ROOT_DIR, '.gitignore'), 'utf8').split(/\r?\n/);
  assert.ok(gi.includes('node_modules/'));
  assert.ok(gi.includes('dist/'));
});
