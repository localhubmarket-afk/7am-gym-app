import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { GUEST_LOCAL_ACCOUNT_KEY, normalizeSyncEmail } from '../utils/cloudDatabaseSync';
import { createTimeoutSafeAuthLock, SUPABASE_LOCK_TIMEOUT_MS } from '../utils/startupBootResilience';

export interface SupabasePublicConfig {
  url: string;
  anonKey: string;
}

declare global {
  interface Window {
    __SUPABASE_PUBLIC_CONFIG__?: Partial<SupabasePublicConfig>;
  }
}

let cachedClient: SupabaseClient | null = null;
let cachedConfigSignature = '';

function readPublicSupabaseConfig(): SupabasePublicConfig | null {
  let url = '';
  let anonKey = '';

  // 1. Standard Vite client environment variables (VITE_*)
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> })?.env;
    if (metaEnv) {
      url = String(metaEnv.VITE_SUPABASE_URL || '').trim();
      anonKey = String(metaEnv.VITE_SUPABASE_ANON_KEY || '').trim();
    }
  } catch {
    // Non-Vite runtime (e.g. Node unit tests)
  }

  // 2. Optional runtime public config injected into window (anon key only)
  if ((!url || !anonKey) && typeof window !== 'undefined' && window.__SUPABASE_PUBLIC_CONFIG__) {
    url = url || String(window.__SUPABASE_PUBLIC_CONFIG__.url || '').trim();
    anonKey = anonKey || String(window.__SUPABASE_PUBLIC_CONFIG__.anonKey || '').trim();
  }

  // Reject placeholder values from env.example
  if (
    !url ||
    !anonKey ||
    url.includes('your-project-id') ||
    anonKey.includes('your_supabase_')
  ) {
    return null;
  }

  return { url, anonKey };
}

/**
 * Returns a singleton Supabase client configured for Realtime Postgres Changes.
 * Returns `null` cleanly when public Supabase env vars are not set so the PWA
 * gracefully falls back to local-only storage + REST sync without crashing.
 */
export function getSupabaseClient(): SupabaseClient | null {
  const cfg = readPublicSupabaseConfig();
  if (!cfg) return null;

  const signature = `${cfg.url}::${cfg.anonKey.slice(0, 12)}`;
  if (cachedClient && cachedConfigSignature === signature) {
    return cachedClient;
  }

  cachedClient = createClient(cfg.url, cfg.anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      lock: createTimeoutSafeAuthLock(SUPABASE_LOCK_TIMEOUT_MS)
    },
    realtime: {
      params: {
        eventsPerSecond: 5
      }
    }
  });
  cachedConfigSignature = signature;
  return cachedClient;
}

export function isSupabaseRealtimeConfigured(): boolean {
  return Boolean(readPublicSupabaseConfig());
}

let inflightPublicConfigFetch: Promise<SupabaseClient | null> | null = null;

/**
 * Resolves the singleton Supabase Auth client synchronously when build-time `VITE_SUPABASE_*`
 * env vars exist, or fetches the public anon config from `/api/auth-lead?public_config=1`
 * on demand during explicit user login actions (e.g. "Continue with Google").
 */
export async function ensureSupabaseClientAsync(): Promise<SupabaseClient | null> {
  const existing = getSupabaseClient();
  if (existing) return existing;
  if (typeof window === 'undefined' || typeof fetch !== 'function') return null;
  if (inflightPublicConfigFetch) return inflightPublicConfigFetch;

  inflightPublicConfigFetch = (async () => {
    try {
      const resp = await fetch('/api/auth-lead?public_config=1', {
        method: 'GET',
        cache: 'no-store'
      });
      if (!resp.ok) return null;
      const json = (await resp.json()) as {
        configured?: boolean;
        url?: string;
        anonKey?: string;
      } | null;
      if (json?.configured && json.url && json.anonKey) {
        window.__SUPABASE_PUBLIC_CONFIG__ = {
          url: String(json.url).trim(),
          anonKey: String(json.anonKey).trim()
        };
        return getSupabaseClient();
      }
      return null;
    } catch {
      return null;
    } finally {
      inflightPublicConfigFetch = null;
    }
  })();

  return inflightPublicConfigFetch;
}

/**
 * Matches the exact row `id` convention used by `/api/state.js` in the `gym_state` table:
 * - Signed-in email: `user_<lowercase_email>`
 * - Unauthenticated / guest / placeholder identity: `guest_local` (never `default`)
 */
export function resolveGymStateRecordId(email?: string | null): string {
  const normalized = normalizeSyncEmail(email);
  if (normalized) {
    return `user_${normalized}`;
  }
  return GUEST_LOCAL_ACCOUNT_KEY;
}
