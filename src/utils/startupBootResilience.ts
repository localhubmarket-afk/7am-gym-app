/**
 * Mobile PWA Startup Boot Resilience:
 * - Explicit 4.5-second hard timeouts (`AbortController` + `Promise.race` + `try / catch / finally`)
 *   for startup Supabase auth checks (`getSession()`) and `/api/state` cloud fetches.
 * - Non-deadlocking custom auth mutex (`createTimeoutSafeAuthLock`) preventing iOS Safari / Android
 *   WebView `navigator.locks` startup hangs when resuming a suspended PWA.
 */

export const STARTUP_AUTH_TIMEOUT_MS = 4500;
export const STARTUP_SYNC_TIMEOUT_MS = 4500;
export const SUPABASE_LOCK_TIMEOUT_MS = 4000;

export class StartupTimeoutError extends Error {
  readonly timeoutMs: number;
  readonly operation: string;

  constructor(operation: string, timeoutMs: number) {
    super(`${operation} timed out after ${Math.round(timeoutMs / 100) / 10}s`);
    this.name = 'StartupTimeoutError';
    this.timeoutMs = timeoutMs;
    this.operation = operation;
  }
}

/**
 * Wraps any async factory/promise in a hard `Promise.race` timeout with `try / catch / finally`
 * timer cleanup so hung mobile network or WebView auth calls always resolve deterministically.
 */
export async function resolvePromiseWithHardTimeout<T>(
  promiseOrFactory: Promise<T> | (() => Promise<T>),
  timeoutMs: number = STARTUP_AUTH_TIMEOUT_MS,
  fallbackValue: T,
  operationLabel: string = 'Startup check'
): Promise<{
  value: T;
  timedOut: boolean;
  error: unknown;
}> {
  const safeMs = Math.max(50, Math.floor(Number(timeoutMs) || STARTUP_AUTH_TIMEOUT_MS));
  let timerHandle: ReturnType<typeof setTimeout> | null = null;
  let timedOut = false;

  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timerHandle = setTimeout(() => {
      timedOut = true;
      reject(new StartupTimeoutError(operationLabel, safeMs));
    }, safeMs);
  });

  try {
    const task =
      typeof promiseOrFactory === 'function' ? promiseOrFactory() : promiseOrFactory;
    const value = await Promise.race([task, timeoutPromise]);
    return { value, timedOut: false, error: null };
  } catch (err) {
    return {
      value: fallbackValue,
      timedOut: timedOut || err instanceof StartupTimeoutError,
      error: err
    };
  } finally {
    if (timerHandle !== null) {
      clearTimeout(timerHandle);
      timerHandle = null;
    }
  }
}

/**
 * Executes `fetch()` with an explicit `AbortController` + `Promise.race` hard timeout
 * and `finally` cleanup so hung `/api/state` calls never leave `#cloud-sync-status-indicator`
 * stuck on "Syncing".
 */
export async function fetchWithHardTimeout(
  input: string | URL | Request,
  init?: RequestInit,
  timeoutMs: number = STARTUP_SYNC_TIMEOUT_MS,
  fetchImpl?: typeof fetch
): Promise<Response> {
  const activeFetch =
    fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
  if (!activeFetch) {
    throw new Error('Browser fetch API is unavailable.');
  }

  const safeMs = Math.max(50, Math.floor(Number(timeoutMs) || STARTUP_SYNC_TIMEOUT_MS));
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const externalSignal = init?.signal;
  let onExternalAbort: (() => void) | null = null;

  if (controller && externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      onExternalAbort = () => controller.abort();
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  let timerHandle: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timerHandle = setTimeout(() => {
      try {
        controller?.abort();
      } catch {
        // Ignore abort exceptions
      }
      reject(new StartupTimeoutError('Cloud sync request', safeMs));
    }, safeMs);
  });

  try {
    const mergedInit: RequestInit = controller
      ? { ...(init || {}), signal: controller.signal }
      : { ...(init || {}) };
    return await Promise.race([activeFetch(input as any, mergedInit), timeoutPromise]);
  } finally {
    if (timerHandle !== null) {
      clearTimeout(timerHandle);
      timerHandle = null;
    }
    if (externalSignal && onExternalAbort) {
      try {
        externalSignal.removeEventListener('abort', onExternalAbort);
      } catch {
        // Ignore cleanup error
      }
    }
  }
}

/**
 * Non-deadlocking in-memory async lock for `@supabase/supabase-js` (`auth.lock`).
 * Replaces browser `navigator.locks.request`, which can hang indefinitely on mobile PWAs
 * when an OS-suspended WebView or background service worker holds an orphaned Web Lock.
 * If an earlier lock holder exceeds `lockTimeoutMs`, the next operation proceeds cleanly.
 */
export function createTimeoutSafeAuthLock(lockTimeoutMs: number = SUPABASE_LOCK_TIMEOUT_MS) {
  const chains = new Map<string, Promise<unknown>>();
  const safeLockMs = Math.max(100, Math.floor(Number(lockTimeoutMs) || SUPABASE_LOCK_TIMEOUT_MS));

  return async function timeoutSafeLock<R>(
    name: string,
    acquireTimeout: number,
    fn: () => Promise<R>
  ): Promise<R> {
    const effectiveWaitMs =
      typeof acquireTimeout === 'number' && acquireTimeout > 0
        ? Math.min(acquireTimeout, safeLockMs)
        : safeLockMs;

    const prev = chains.get(name) || Promise.resolve();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const waitForPrev = Promise.race([
      prev.catch(() => undefined),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, effectiveWaitMs);
      })
    ]).finally(() => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    });

    const currentRun = waitForPrev.then(() => fn());
    const settledMarker = currentRun.then(
      () => undefined,
      () => undefined
    );
    chains.set(name, settledMarker);

    try {
      return await currentRun;
    } finally {
      if (chains.get(name) === settledMarker) {
        chains.delete(name);
      }
    }
  };
}
