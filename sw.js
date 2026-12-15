const CACHE_NAME = 'budget-gym-v11';
const SYNC_QUEUE_CACHE = 'budget-gym-sync-queue-v1';
const SYNC_QUEUE_KEY = '/__offline_gym_state_queue__.json';
const ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icon-192.png',
  '/icon-512.png',
  '/assets/machines/barbell-bench-rack.jpg',
  '/assets/machines/cable-lat-pulldown.jpg',
  '/assets/machines/chest-shoulder-press.jpg',
  '/assets/machines/pullup-bar-station.jpg',
  '/assets/machines/seated-leg-press-curl.jpg',
  '/assets/machines/resistance-bands.jpg',
  '/assets/demos/push-press-loop.gif',
  '/assets/demos/pull-row-loop.gif',
  '/assets/demos/squat-hinge-loop.gif',
  '/assets/demos/isolation-core-loop.gif',
  '/assets/demos/cardio-stride-loop.gif'
];

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS)).catch(() => {})
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME && k !== SYNC_QUEUE_CACHE).map(k => caches.delete(k)))
    ).then(() => self.clients.claim()).catch(() => {})
  );
});

async function readSwSyncQueue() {
  try {
    const cache = await caches.open(SYNC_QUEUE_CACHE);
    const resp = await cache.match(SYNC_QUEUE_KEY);
    if (!resp) return [];
    const data = await resp.json();
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

async function writeSwSyncQueue(items) {
  try {
    const cache = await caches.open(SYNC_QUEUE_CACHE);
    await cache.put(
      SYNC_QUEUE_KEY,
      new Response(JSON.stringify(items.slice(-10)), {
        headers: { 'Content-Type': 'application/json' }
      })
    );
  } catch {
    // Ignore cache write errors
  }
}

function sanitizeSyncUrlSw(rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0 || rawUrl.length > 2048) return '/api/state';
  if (/\s/.test(rawUrl) || rawUrl.startsWith('//') || rawUrl.replace(/^https:\/\//i, '').includes('//')) return '/api/state';
  if (/[{}<>`\\;]/.test(rawUrl) || /\b(function\b|doGet\b|doPost\b|PropertiesService\b|ContentService\b)\b|=>|\/\*|\*\//.test(rawUrl)) {
    return '/api/state';
  }
  if (rawUrl.startsWith('/')) {
    if (rawUrl !== '/api/state' && !rawUrl.startsWith('/api/')) return '/api/state';
    try {
      const rel = new URL(rawUrl, 'https://sync-validator.internal');
      return rel.origin === 'https://sync-validator.internal' && rel.pathname.startsWith('/api/') ? rawUrl : '/api/state';
    } catch {
      return '/api/state';
    }
  }
  if (!/^https:\/\//i.test(rawUrl)) return '/api/state';
  try {
    const abs = new URL(rawUrl);
    return abs.protocol === 'https:' && Boolean(abs.hostname) && !abs.username && !abs.password ? rawUrl : '/api/state';
  } catch {
    return '/api/state';
  }
}

async function flushSwSyncQueue() {
  const queue = await readSwSyncQueue();
  if (!queue.length) return;
  const remaining = [];
  let flushedCount = 0;

  for (const item of queue) {
    const endpoint = sanitizeSyncUrlSw(item && item.endpoint);
    try {
      const isApi = endpoint.includes('/api/state');
      const res = await fetch(endpoint, {
        method: 'POST',
        cache: 'no-store',
        headers: {
          'Content-Type': isApi ? 'application/json' : 'text/plain;charset=utf-8'
        },
        body: item.payloadJson
      });
      if (res && (res.ok || res.status === 409)) {
        flushedCount += 1;
      } else if (!res || res.status === 408 || res.status === 429 || res.status >= 500) {
        remaining.push(Object.assign({}, item, { endpoint }));
      }
    } catch (err) {
      const msg = err && err.message ? String(err.message) : '';
      if (!/Failed to parse URL|Invalid URL/i.test(msg)) {
        remaining.push(Object.assign({}, item, { endpoint }));
      }
    }
  }

  await writeSwSyncQueue(remaining);

  if (flushedCount > 0) {
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    clients.forEach(client => {
      client.postMessage({ type: 'OFFLINE_GYM_STATE_SYNCED', flushedCount, remainingCount: remaining.length });
    });
  }
}

self.addEventListener('message', event => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;
  if (data.type === 'QUEUE_GYM_STATE_SYNC' && data.item && data.item.endpoint) {
    event.waitUntil(
      (async () => {
        const safeEndpoint = sanitizeSyncUrlSw(data.item.endpoint);
        const safeItem = Object.assign({}, data.item, { endpoint: safeEndpoint });
        const current = await readSwSyncQueue();
        const deduped = current.filter(entry => entry.endpoint !== safeEndpoint);
        deduped.push(safeItem);
        await writeSwSyncQueue(deduped);
      })()
    );
  } else if (data.type === 'FLUSH_GYM_STATE_SYNC') {
    event.waitUntil(flushSwSyncQueue());
  }
});

self.addEventListener('sync', event => {
  if (event.tag === 'sync-gym-state') {
    event.waitUntil(flushSwSyncQueue());
  }
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  let url;
  try {
    url = new URL(event.request.url);
  } catch (e) {
    return;
  }
  if (
    url.hostname === 'supabase.co' ||
    url.hostname.endsWith('.supabase.co') ||
    url.hostname === 'accounts.google.com' ||
    url.hostname.endsWith('.accounts.google.com')
  ) {
    return;
  }
  if (url.origin !== self.location.origin) return;
  if (
    url.searchParams.has('code') ||
    url.searchParams.has('error_description') ||
    /[?#&](?:code|access_token|refresh_token|error_description)=/i.test(event.request.url)
  ) {
    return;
  }
  if (
    url.pathname === '/privacy' ||
    url.pathname === '/privacy/' ||
    url.pathname.startsWith('/privacy/') ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.startsWith('/@') ||
    url.pathname.startsWith('/node_modules/') ||
    url.pathname === '/sw.js' ||
    url.pathname.startsWith('/auth/') ||
    url.pathname.startsWith('/rest/v1/') ||
    url.pathname.startsWith('/realtime/')
  ) {
    return;
  }

  // Network-first for the HTML shell (navigations, /, and /index.html) so a fresh build always wins.
  if (event.request.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html') {
    event.respondWith(
      fetch(event.request)
        .then(res => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(c => c.put(event.request, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match('/index.html'))
    );
    return;
  }

  event.respondWith(
    caches.match(event.request).then(cached => {
      const networkFetch = fetch(event.request)
        .then(res => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(c => c.put(event.request, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});
