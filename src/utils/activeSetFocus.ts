/**
 * Active-Set Focus, Contextual Sticky Exercise Bar & Modal Scroll-Recovery Helpers
 *
 * Pure, deterministic TypeScript module with zero DOM dependencies:
 * 1. Resolves which single set inside an active exercise card is expanded at full height
 *    (defaulting to the first unlogged set `done !== true`), while completed and upcoming
 *    sets collapse to compact 1-line rows.
 * 2. Auto-advances active expansion to the next unlogged set when a set is logged, while
 *    preserving instant 1-tap manual override to expand any completed or upcoming set.
 * 3. Determines contextual sticky exercise bar activation strictly from active-exercise
 *    header/card geometry with optional hysteresis to prevent scroll-edge jitter.
 * 4. Resolves which exercise the rest-timer `Guide` shortcut opens and manages deterministic
 *    scroll-offset capture & restoration across `Guide` and `Setup` modal transitions.
 */

export interface SetFocusEntry {
  setIdx: number;
  done?: boolean;
  skipped?: boolean;
  isActiveHold?: boolean;
}

export type SetRowDisplayMode = 'expanded' | 'collapsed_done' | 'collapsed_upcoming';

export interface ResolveActiveExpandedSetInput {
  totalSets: number;
  sets: SetFocusEntry[];
  manualExpandedSetIdx?: number | null;
}

export interface ComputeSetFocusAfterLogInput {
  totalSets: number;
  loggedSetIdx: number;
  isNowDone: boolean;
  sets: SetFocusEntry[];
}

export interface CollapsedSetSummaryInput {
  setLabel: string;
  weight?: string | number | null;
  reps?: string | number | null;
  unit?: 'lbs' | 'kg' | string;
  isBodyweight?: boolean;
  hideWeight?: boolean;
  isTimedHold?: boolean;
  isPinMode?: boolean;
  isSkipped?: boolean;
  holdSec?: number | null;
}

export interface StickyExerciseBarEvalInput {
  activeTab: string;
  hasActiveExercise: boolean;
  isCardExpanded: boolean;
  headerBottomY: number;
  cardBottomY: number;
  topBoundaryY: number;
  currentlyVisible?: boolean;
  hysteresisPx?: number;
  minCardRemainingPx?: number;
}

export interface StickyExerciseBarLabelInput {
  exerciseName: string;
  doneSets: number;
  totalSets: number;
}

export interface TimerGuideExerciseResolutionInput {
  lastLoggedExId?: string | null;
  activeFocusedExId?: string | null;
  firstIncompleteExId?: string | null;
  availableExIds: string[];
}

export interface ModalScrollLockState {
  active: boolean;
  scrollX: number;
  scrollY: number;
}

function normalizePositiveInt(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 1) {
    return Math.floor(value);
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = parseInt(value.trim(), 10);
    if (Number.isFinite(parsed) && parsed >= 1) {
      return parsed;
    }
  }
  return null;
}

/**
 * Resolves the single expanded set index (`1..totalSets`) for an exercise card.
 * - If a timed-hold set currently has an active countdown, keep it expanded.
 * - If the user manually tapped a collapsed completed or upcoming set, expand that set.
 * - Otherwise, expand the first unlogged (`done !== true && skipped !== true`) set.
 * - If every set is completed/skipped and there is no manual selection, return `null`
 *   so all completed rows remain compact until tapped.
 */
export function resolveActiveExpandedSetIndex(
  input: ResolveActiveExpandedSetInput
): number | null {
  const total = Math.max(0, Math.floor(Number.isFinite(input.totalSets) ? input.totalSets : 0));
  if (total === 0) return null;

  const byIdx = new Map<number, SetFocusEntry>();
  for (const item of input.sets || []) {
    const idx = normalizePositiveInt(item?.setIdx);
    if (idx !== null && idx <= total) {
      byIdx.set(idx, item);
    }
  }

  for (let s = 1; s <= total; s++) {
    if (byIdx.get(s)?.isActiveHold) {
      return s;
    }
  }

  const manualIdx = normalizePositiveInt(input.manualExpandedSetIdx);
  if (manualIdx !== null && manualIdx <= total) {
    return manualIdx;
  }

  for (let s = 1; s <= total; s++) {
    const entry = byIdx.get(s);
    if (!entry || (!entry.done && !entry.skipped)) {
      return s;
    }
  }

  return null;
}

/**
 * Computes the next expanded set index immediately after toggling a set's logged state.
 * - When a set is marked done (`isNowDone === true`), collapse it and auto-advance to the
 *   next unlogged set (checking sets after `loggedSetIdx` first, then earlier sets).
 * - When a set is unchecked (`isNowDone === false`), keep that set expanded for immediate edits.
 */
export function computeSetFocusAfterLog(
  input: ComputeSetFocusAfterLogInput
): number | null {
  const total = Math.max(0, Math.floor(Number.isFinite(input.totalSets) ? input.totalSets : 0));
  if (total === 0) return null;

  const loggedIdx = normalizePositiveInt(input.loggedSetIdx);
  if (!input.isNowDone) {
    return loggedIdx !== null && loggedIdx <= total ? loggedIdx : resolveActiveExpandedSetIndex({
      totalSets: total,
      sets: input.sets,
      manualExpandedSetIdx: null
    });
  }

  const byIdx = new Map<number, SetFocusEntry>();
  for (const item of input.sets || []) {
    const idx = normalizePositiveInt(item?.setIdx);
    if (idx !== null && idx <= total) {
      byIdx.set(idx, item);
    }
  }

  const startAfter = loggedIdx !== null ? loggedIdx + 1 : 1;
  for (let s = startAfter; s <= total; s++) {
    const entry = byIdx.get(s);
    if (!entry || (!entry.done && !entry.skipped)) {
      return s;
    }
  }

  for (let s = 1; s < Math.min(startAfter, total + 1); s++) {
    const entry = byIdx.get(s);
    if (!entry || (!entry.done && !entry.skipped)) {
      return s;
    }
  }

  return null;
}

/**
 * Handles manual tap on any collapsed set row (completed or upcoming) with zero confirmation pop-ups.
 */
export function selectManualExpandedSet(input: {
  targetSetIdx: number;
  totalSets: number;
}): number | null {
  const total = Math.max(0, Math.floor(Number.isFinite(input.totalSets) ? input.totalSets : 0));
  const target = normalizePositiveInt(input.targetSetIdx);
  if (total === 0 || target === null || target > total) return null;
  return target;
}

/**
 * Classifies a single set row as `expanded`, `collapsed_done`, or `collapsed_upcoming`.
 */
export function classifySetRowDisplayMode(input: {
  setIdx: number;
  activeExpandedSetIdx: number | null;
  done?: boolean;
  skipped?: boolean;
}): SetRowDisplayMode {
  if (input.activeExpandedSetIdx !== null && input.setIdx === input.activeExpandedSetIdx) {
    return 'expanded';
  }
  if (input.done) {
    return 'collapsed_done';
  }
  return 'collapsed_upcoming';
}

/**
 * Builds a concise 1-line summary for collapsed set rows (e.g. `Set 2 • 165 lbs × 8`).
 */
export function formatCollapsedSetSummary(input: CollapsedSetSummaryInput): string {
  const label = String(input.setLabel || 'Set').trim() || 'Set';
  if (input.isSkipped) {
    return `${label} • Skipped`;
  }
  if (input.isTimedHold) {
    const sec = normalizePositiveInt(input.holdSec) ?? 30;
    return `${label} • ${sec}s / side`;
  }

  const unit = String(input.unit || 'lbs').toLowerCase() === 'kg' ? 'kg' : 'lbs';
  const rawReps = String(input.reps ?? '').trim();
  const repsPart = rawReps || '—';
  const rawWeight = String(input.weight ?? '').trim();
  const numericWeight = rawWeight !== '' ? Number(rawWeight) : NaN;

  if (input.isBodyweight || input.hideWeight) {
    if (!input.hideWeight && Number.isFinite(numericWeight) && numericWeight > 0) {
      return `${label} • +${rawWeight} ${unit} × ${repsPart}`;
    }
    return `${label} • BW × ${repsPart}`;
  }

  if (input.isPinMode) {
    const pinText = rawWeight !== '' && rawWeight.toLowerCase() !== 'pin #'
      ? `Pin ${rawWeight}`
      : 'Pin';
    return `${label} • ${pinText} × ${repsPart}`;
  }

  if (rawWeight !== '' && rawWeight.toLowerCase() !== 'skipped') {
    return `${label} • ${rawWeight} ${unit} × ${repsPart}`;
  }

  return `${label} • ${repsPart} reps`;
}

/**
 * Determines whether the contextual sticky exercise bar should replace the global nav row.
 * Activates strictly when:
 * - User is on the `workout` tab with an expanded active exercise card
 * - The exercise card's main header (`Exercise Title`, `Guide`, `Setup`) has scrolled
 *   above `topBoundaryY`
 * - The exercise card body is still meaningfully visible below `topBoundaryY`
 */
export function shouldShowContextualStickyExerciseBar(
  input: StickyExerciseBarEvalInput
): boolean {
  if (String(input.activeTab || '').toLowerCase() !== 'workout') return false;
  if (!input.hasActiveExercise || !input.isCardExpanded) return false;
  if (
    !Number.isFinite(input.headerBottomY) ||
    !Number.isFinite(input.cardBottomY) ||
    !Number.isFinite(input.topBoundaryY)
  ) {
    return false;
  }

  const hysteresis = typeof input.hysteresisPx === 'number' && Number.isFinite(input.hysteresisPx)
    ? Math.max(0, input.hysteresisPx)
    : 8;
  const minRemaining = typeof input.minCardRemainingPx === 'number' && Number.isFinite(input.minCardRemainingPx)
    ? Math.max(0, input.minCardRemainingPx)
    : 48;

  if (input.currentlyVisible) {
    const stillScrolledPastHeader = input.headerBottomY <= input.topBoundaryY + hysteresis;
    const cardStillInView = input.cardBottomY > input.topBoundaryY + Math.max(24, minRemaining - 16);
    return stillScrolledPastHeader && cardStillInView;
  }

  const scrolledPastHeader = input.headerBottomY <= input.topBoundaryY;
  const cardStillInView = input.cardBottomY > input.topBoundaryY + minRemaining;
  return scrolledPastHeader && cardStillInView;
}

/**
 * Formats the left side of the contextual sticky exercise bar (e.g. `Barbell Deadlift • 1/3`).
 */
export function formatStickyExerciseBarLabel(input: StickyExerciseBarLabelInput): string {
  const name = String(input.exerciseName || 'Active Exercise').trim() || 'Active Exercise';
  const total = Math.max(0, Math.floor(Number.isFinite(input.totalSets) ? input.totalSets : 0));
  const done = Math.max(0, Math.floor(Number.isFinite(input.doneSets) ? input.doneSets : 0));
  if (total <= 0) return name;
  return `${name} • ${done}/${total}`;
}

/**
 * Resolves the target exercise ID for the 1-tap `Guide` button inside the active rest timer bar.
 * Prioritizes the most recently logged exercise, then currently focused exercise, then first incomplete.
 */
export function resolveTimerGuideExerciseId(
  input: TimerGuideExerciseResolutionInput
): string | null {
  const available = Array.isArray(input.availableExIds)
    ? input.availableExIds.filter((id) => typeof id === 'string' && id.trim() !== '')
    : [];
  if (available.length === 0) return null;

  const availableSet = new Set(available);
  const candidates = [
    input.lastLoggedExId,
    input.activeFocusedExId,
    input.firstIncompleteExId
  ];
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && availableSet.has(candidate)) {
      return candidate;
    }
  }
  return available[0];
}

/**
 * Captures the exact scroll coordinates when locking background scrolling for `Guide` or `Setup`.
 * If a lock is already active (e.g. switching directly from `Setup` to `Guide`), preserves the
 * original saved scroll offset instead of overwriting it with 0.
 */
export function beginModalScrollLock(
  existingLock: ModalScrollLockState | null | undefined,
  currentScrollX: number,
  currentScrollY: number
): ModalScrollLockState {
  if (existingLock && existingLock.active) {
    return {
      active: true,
      scrollX: existingLock.scrollX,
      scrollY: existingLock.scrollY
    };
  }
  return {
    active: true,
    scrollX: Number.isFinite(currentScrollX) ? Math.max(0, Math.round(currentScrollX)) : 0,
    scrollY: Number.isFinite(currentScrollY) ? Math.max(0, Math.round(currentScrollY)) : 0
  };
}

/**
 * Releases an active modal scroll lock and returns the exact coordinates to restore.
 */
export function endModalScrollLock(
  existingLock: ModalScrollLockState | null | undefined
): { shouldRestore: boolean; scrollX: number; scrollY: number; nextLock: null } {
  if (!existingLock || !existingLock.active) {
    return { shouldRestore: false, scrollX: 0, scrollY: 0, nextLock: null };
  }
  return {
    shouldRestore: true,
    scrollX: existingLock.scrollX,
    scrollY: existingLock.scrollY,
    nextLock: null
  };
}
