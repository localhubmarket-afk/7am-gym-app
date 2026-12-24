import React, { useEffect, useState } from 'react';
import {
  STALE_UNSYNCED_HEADER_BANNER_TEXT,
  STALE_UNSYNCED_WARNING_MS,
  readFirstUnsyncedAtMs
} from '../utils/workoutSyncEngine';

export interface OfflineIndicatorProps {
  pendingCountOverride?: number;
  firstUnsyncedAtMsOverride?: number | null;
  nowMsOverride?: number;
}

/**
 * Quiet Offline-First Sync Reminder:
 * Stays completely hidden during normal online use and short-term (< 24h) offline use.
 * Renders a calm amber reminder ONLY when local edits have remained unsynced for >= 24 hours.
 */
export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({
  firstUnsyncedAtMsOverride,
  nowMsOverride
}) => {
  const [firstUnsyncedAtMs, setFirstUnsyncedAtMs] = useState<number | null>(() => {
    if (firstUnsyncedAtMsOverride !== undefined) return firstUnsyncedAtMsOverride;
    return typeof localStorage !== 'undefined' ? readFirstUnsyncedAtMs(localStorage) : null;
  });

  useEffect(() => {
    if (firstUnsyncedAtMsOverride !== undefined) {
      setFirstUnsyncedAtMs(firstUnsyncedAtMsOverride);
    }
  }, [firstUnsyncedAtMsOverride]);

  useEffect(() => {
    if (typeof window === 'undefined' || firstUnsyncedAtMsOverride !== undefined) return;

    const refresh = () => {
      setFirstUnsyncedAtMs(
        typeof localStorage !== 'undefined' ? readFirstUnsyncedAtMs(localStorage) : null
      );
    };

    refresh();
    window.addEventListener('online', refresh);
    window.addEventListener('offline', refresh);
    window.addEventListener('storage', refresh);

    return () => {
      window.removeEventListener('online', refresh);
      window.removeEventListener('offline', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, [firstUnsyncedAtMsOverride]);

  const nowMs = typeof nowMsOverride === 'number' ? nowMsOverride : Date.now();
  const isStaleOver24h =
    firstUnsyncedAtMs !== null && nowMs - firstUnsyncedAtMs >= STALE_UNSYNCED_WARNING_MS;

  if (!isStaleOver24h) {
    return null;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className="rounded-xl border border-amber-400/50 bg-amber-950/60 px-3.5 py-2.5 text-xs font-bold leading-relaxed text-amber-100 flex items-center gap-2.5"
    >
      <span aria-hidden="true" className="w-2.5 h-2.5 rounded-full shrink-0 bg-amber-400" />
      <span className="whitespace-normal break-normal">{STALE_UNSYNCED_HEADER_BANNER_TEXT}</span>
    </div>
  );
};

export default OfflineIndicator;
