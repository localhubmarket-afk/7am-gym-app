export type MobilityTiming = 'Bedtime' | 'Morning' | 'Warm-Up' | 'Cool-Down';

export const MOBILITY_TIMINGS: readonly MobilityTiming[] = [
  'Bedtime',
  'Morning',
  'Warm-Up',
  'Cool-Down'
] as const;

export const MOBILITY_HOLD_STEP_SECONDS = 5;
export const MOBILITY_HOLD_MAX_SECONDS = 600;
export const MOBILITY_MIN_SETS = 1;
export const MOBILITY_MAX_SETS = 20;
export const MOBILITY_MAX_REPS = 100;

export interface MobilityRoutineItem {
  id: string;
  name: string;
  timing: MobilityTiming;
  sets: number;
  holdSeconds?: number;
  reps?: number;
  notes: string;
  videoUrl?: string;
  completedDates: string[];
}

export interface MobilityRoutineDraft {
  id?: string;
  name: string;
  timing: MobilityTiming;
  sets: number;
  holdSeconds?: number;
  reps?: number;
  notes: string;
  videoUrl?: string;
}

export interface VideoUrlValidationResult {
  valid: boolean;
  url: string;
  error: string | null;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function formatLocalIsoDate(dateInput?: Date | number): string {
  const d =
    dateInput instanceof Date
      ? dateInput
      : typeof dateInput === 'number'
        ? new Date(dateInput)
        : new Date();
  if (Number.isNaN(d.getTime())) {
    const now = new Date();
    return formatLocalIsoDate(now);
  }
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isValidMobilityTiming(value: unknown): value is MobilityTiming {
  return typeof value === 'string' && (MOBILITY_TIMINGS as readonly string[]).includes(value);
}

/**
 * Strictly validates external stretch/physio video URLs.
 * Allows only http:// and https:// URLs with a valid hostname.
 * Rejects javascript:, data:, vbscript:, file:, blob:, and malformed schemes.
 */
export function validateMobilityVideoUrl(raw: unknown): VideoUrlValidationResult {
  if (raw === undefined || raw === null) {
    return { valid: true, url: '', error: null };
  }
  if (typeof raw !== 'string') {
    return {
      valid: false,
      url: '',
      error: 'Please enter a video link starting with https:// or http://.'
    };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: true, url: '', error: null };
  }
  if (trimmed.length > 2048 || /[\s\u0000-\u001F\u007F]/.test(trimmed)) {
    return {
      valid: false,
      url: '',
      error: 'Please enter a clean video link without spaces.'
    };
  }
  if (!/^https?:\/\//i.test(trimmed)) {
    return {
      valid: false,
      url: '',
      error: 'Video links must start with https:// or http://.'
    };
  }
  try {
    const parsed = new URL(trimmed);
    const protocol = parsed.protocol.toLowerCase();
    if (protocol !== 'https:' && protocol !== 'http:') {
      return {
        valid: false,
        url: '',
        error: 'Video links must start with https:// or http://.'
      };
    }
    if (!parsed.hostname || parsed.username || parsed.password) {
      return {
        valid: false,
        url: '',
        error: 'Please enter a valid web address like https://youtu.be/...'
      };
    }
    return { valid: true, url: parsed.toString(), error: null };
  } catch {
    return {
      valid: false,
      url: '',
      error: 'Please enter a valid video link starting with https:// or http://.'
    };
  }
}

export function clampMobilitySets(raw: unknown): number {
  const num = Math.round(Number(raw));
  if (!Number.isFinite(num)) return 2;
  return Math.max(MOBILITY_MIN_SETS, Math.min(MOBILITY_MAX_SETS, num));
}

export function clampMobilityHoldSeconds(raw: unknown): number {
  const num = Math.round(Number(raw));
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.max(0, Math.min(MOBILITY_HOLD_MAX_SECONDS, num));
}

export function clampMobilityReps(raw: unknown): number {
  const num = Math.round(Number(raw));
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.max(0, Math.min(MOBILITY_MAX_REPS, num));
}

/**
 * Adjusts holdSeconds strictly in 5-second increments (0, 5, 10, ..., 600).
 */
export function stepHoldSeconds(current: number | undefined, deltaSteps: number): number {
  const safeCurrent = clampMobilityHoldSeconds(current ?? 0);
  const aligned =
    Math.round(safeCurrent / MOBILITY_HOLD_STEP_SECONDS) * MOBILITY_HOLD_STEP_SECONDS;
  const next = aligned + deltaSteps * MOBILITY_HOLD_STEP_SECONDS;
  return Math.max(0, Math.min(MOBILITY_HOLD_MAX_SECONDS, next));
}

export function sanitizeCompletedDates(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const unique = new Set<string>();
  for (const item of raw) {
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (ISO_DATE_RE.test(trimmed)) {
        unique.add(trimmed);
      }
    }
  }
  return Array.from(unique).sort();
}

export function createMobilityRoutineId(): string {
  return `mob_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function sanitizeMobilityRoutineItem(raw: unknown): MobilityRoutineItem | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === 'string' ? obj.name.trim().slice(0, 120) : '';
  if (!name) return null;

  const id =
    typeof obj.id === 'string' && obj.id.trim()
      ? obj.id.trim().slice(0, 80)
      : createMobilityRoutineId();
  const timing: MobilityTiming = isValidMobilityTiming(obj.timing) ? obj.timing : 'Bedtime';
  const sets = clampMobilitySets(obj.sets);
  const holdSeconds = clampMobilityHoldSeconds(obj.holdSeconds);
  const reps = clampMobilityReps(obj.reps);
  const notes = typeof obj.notes === 'string' ? obj.notes.trim().slice(0, 600) : '';
  const urlCheck = validateMobilityVideoUrl(obj.videoUrl);
  const completedDates = sanitizeCompletedDates(obj.completedDates);

  const item: MobilityRoutineItem = {
    id,
    name,
    timing,
    sets,
    notes,
    completedDates
  };
  if (holdSeconds > 0) {
    item.holdSeconds = holdSeconds;
  }
  if (reps > 0) {
    item.reps = reps;
  }
  if (urlCheck.valid && urlCheck.url) {
    item.videoUrl = urlCheck.url;
  }
  return item;
}

/**
 * Backward-compatible extractor: returns [] whenever `mobilityRoutines` is missing
 * on legacy cloud rows or guest snapshots.
 */
export function hydrateMobilityRoutines(
  gymState: Record<string, unknown> | null | undefined
): MobilityRoutineItem[] {
  if (!gymState || typeof gymState !== 'object') return [];
  const rawList = (gymState as Record<string, unknown>).mobilityRoutines;
  if (!Array.isArray(rawList)) return [];

  const result: MobilityRoutineItem[] = [];
  const seenIds = new Set<string>();
  for (const rawItem of rawList) {
    const clean = sanitizeMobilityRoutineItem(rawItem);
    if (!clean) continue;
    if (seenIds.has(clean.id)) {
      clean.id = createMobilityRoutineId();
    }
    seenIds.add(clean.id);
    result.push(clean);
  }
  return result;
}

/**
 * Non-destructively hydrates a legacy or synced gym_state object so
 * `mobilityRoutines` always defaults cleanly to [] without touching
 * existing workoutLogs, pullupLogs, nutrition data, or userProfile.
 */
export function hydrateGymStateWithMobility<T extends Record<string, any>>(
  rawState: T | null | undefined
): T & { mobilityRoutines: MobilityRoutineItem[] } {
  const base = (rawState && typeof rawState === 'object' ? { ...rawState } : {}) as T;
  return {
    ...base,
    mobilityRoutines: hydrateMobilityRoutines(base)
  };
}

export function isMobilityCompletedOnDate(
  item: Pick<MobilityRoutineItem, 'completedDates'>,
  isoDate: string = formatLocalIsoDate()
): boolean {
  if (!item || !Array.isArray(item.completedDates)) return false;
  return item.completedDates.includes(isoDate);
}

/**
 * Toggles today's (or specified YYYY-MM-DD) completion state without duplicating dates.
 */
export function toggleMobilityCompletedForDate(
  routines: readonly MobilityRoutineItem[],
  routineId: string,
  isoDate: string = formatLocalIsoDate()
): MobilityRoutineItem[] {
  if (!ISO_DATE_RE.test(isoDate)) return [...routines];
  return routines.map((item) => {
    if (item.id !== routineId) return item;
    const deduped = new Set(sanitizeCompletedDates(item.completedDates));
    if (deduped.has(isoDate)) {
      deduped.delete(isoDate);
    } else {
      deduped.add(isoDate);
    }
    return {
      ...item,
      completedDates: Array.from(deduped).sort()
    };
  });
}

export function upsertMobilityRoutine(
  routines: readonly MobilityRoutineItem[],
  draft: MobilityRoutineDraft
): { routines: MobilityRoutineItem[]; saved: MobilityRoutineItem | null; error: string | null } {
  const cleanName = String(draft.name || '').trim().slice(0, 120);
  if (!cleanName) {
    return {
      routines: [...routines],
      saved: null,
      error: 'Please enter a stretch or physio exercise name.'
    };
  }

  const urlCheck = validateMobilityVideoUrl(draft.videoUrl);
  if (!urlCheck.valid) {
    return {
      routines: [...routines],
      saved: null,
      error: urlCheck.error
    };
  }

  const existing = draft.id ? routines.find((r) => r.id === draft.id) : undefined;
  const sets = clampMobilitySets(draft.sets);
  const holdSeconds = clampMobilityHoldSeconds(draft.holdSeconds);
  const reps = clampMobilityReps(draft.reps);
  const notes = String(draft.notes || '').trim().slice(0, 600);
  const timing: MobilityTiming = isValidMobilityTiming(draft.timing) ? draft.timing : 'Bedtime';

  const saved: MobilityRoutineItem = {
    id: existing ? existing.id : draft.id?.trim() || createMobilityRoutineId(),
    name: cleanName,
    timing,
    sets,
    notes,
    completedDates: existing ? sanitizeCompletedDates(existing.completedDates) : []
  };
  if (holdSeconds > 0) saved.holdSeconds = holdSeconds;
  if (reps > 0) saved.reps = reps;
  if (urlCheck.url) saved.videoUrl = urlCheck.url;

  const next = existing
    ? routines.map((r) => (r.id === existing.id ? saved : r))
    : [...routines, saved];

  return { routines: next, saved, error: null };
}

export function deleteMobilityRoutine(
  routines: readonly MobilityRoutineItem[],
  routineId: string
): MobilityRoutineItem[] {
  return routines.filter((item) => item.id !== routineId);
}

/**
 * Wall-clock countdown calculation (immune to setInterval drift and background throttling).
 */
export function computeRemainingWallClockSeconds(
  endsAtMs: number,
  nowMs: number = Date.now()
): number {
  if (!Number.isFinite(endsAtMs) || !Number.isFinite(nowMs)) return 0;
  return Math.max(0, Math.ceil((endsAtMs - nowMs) / 1000));
}

export function formatHoldDuration(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}
