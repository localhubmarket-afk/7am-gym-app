/**
 * Task 2: Workout Resume & Background State Manager (Strong / Hevy Best Practices)
 * - Persists the active workout session (week, day, active exercise, next incomplete
 *   exercise, rest timer wall-clock deadline) to localStorage so it survives browser
 *   refreshes, screen locks, and mobile OS background suspension.
 * - Automatically resumes to the active or next exercise on reopen without requiring
 *   a new login.
 */

export const ACTIVE_WORKOUT_SESSION_KEY = 'budget_gym_active_session_v1';
export const MAX_RESUME_SESSION_AGE_MS = 18 * 60 * 60 * 1000; // 18 hours

export interface ExerciseSummaryLike {
  id: string;
  name: string;
  sets: number;
}

export interface ActiveWorkoutSessionSnapshot {
  week: number;
  dayIndex: number;
  dayLabel: string;
  activeExerciseId: string | null;
  activeExerciseName: string | null;
  activeExerciseIndex: number;
  activeSetIndex: number;
  nextExerciseId: string | null;
  nextExerciseName: string | null;
  nextExerciseIndex: number;
  nextSetIndex: number;
  completedSets: number;
  totalSets: number;
  timerRunning: boolean;
  timerRemainingSec: number;
  timerEndTimestampMs: number | null;
  savedAtMs: number;
  savedAtIso: string;
  lastAction: string;
}

export interface ComputeActiveExerciseInput {
  week: number;
  dayIndex: number;
  dayLabel?: string;
  exercises: ExerciseSummaryLike[];
  workoutLogs?: Record<string, any> | null;
  lastTouchedExerciseId?: string | null;
  lastTouchedSetIndex?: number | null;
  timerRunning?: boolean;
  timerRemainingSec?: number;
  timerEndTimestampMs?: number | null;
  lastAction?: string;
  nowMs?: number;
}

export interface ResumeWorkoutBannerCopy {
  visible: boolean;
  headline: string;
  detail: string;
  ctaLabel: string;
  targetExerciseId: string | null;
  targetExerciseIndex: number;
  targetSetIndex: number;
}

export interface ResumeWorkoutActionPlan {
  canResume: boolean;
  targetWeek: number;
  targetDayIndex: number;
  targetExerciseId: string | null;
  targetSetIndex: number;
  panelKey: string | null;
  microGateKey: string;
  cardDomId: string | null;
  setFocusDomId: string | null;
}

function isSetDoneInLogs(
  workoutLogs: Record<string, any>,
  week: number,
  dayIndex: number,
  exerciseId: string,
  setIndex: number
): boolean {
  const candidates = [
    `w${week}_d${dayIndex}_${exerciseId}_s${setIndex}`,
    `w${week}_${dayIndex}_${exerciseId}_${setIndex}`
  ];
  for (const key of candidates) {
    const entry = workoutLogs[key];
    if (entry && (entry.done === true || entry.isLogged === true)) {
      return true;
    }
  }
  return false;
}

/**
 * Counts logged sets for a single exercise on a given week & day.
 */
function countDoneSetsForExercise(
  workoutLogs: Record<string, any>,
  week: number,
  dayIndex: number,
  exerciseId: string,
  totalSets: number
): number {
  let done = 0;
  for (let s = 1; s <= totalSets; s += 1) {
    if (isSetDoneInLogs(workoutLogs, week, dayIndex, exerciseId, s)) {
      done += 1;
    }
  }
  return done;
}

/**
 * Returns the 1-based index of the exact next incomplete set for an exercise.
 */
function findNextIncompleteSetIndex(
  workoutLogs: Record<string, any>,
  week: number,
  dayIndex: number,
  exerciseId: string,
  totalSets: number
): number {
  const clampedTotal = Math.max(1, Math.round(Number(totalSets) || 1));
  for (let s = 1; s <= clampedTotal; s += 1) {
    if (!isSetDoneInLogs(workoutLogs, week, dayIndex, exerciseId, s)) {
      return s;
    }
  }
  return clampedTotal;
}

/**
 * Computes the active in-progress exercise, the next incomplete exercise,
 * and the exact next incomplete set (1-based) so reopening the app after screen
 * lock or refresh opens the active card and lands right on the exact set.
 */
export function buildActiveWorkoutSessionSnapshot(
  input: ComputeActiveExerciseInput
): ActiveWorkoutSessionSnapshot {
  const week = Math.max(1, Math.round(Number(input.week) || 1));
  const dayIndex = Math.max(0, Math.min(6, Math.round(Number(input.dayIndex) || 0)));
  const logs = input.workoutLogs && typeof input.workoutLogs === 'object' ? input.workoutLogs : {};
  const exercises = Array.isArray(input.exercises) ? input.exercises : [];
  const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();

  let totalSets = 0;
  let completedSets = 0;
  let firstIncompleteIdx = -1;
  let touchedIdx = -1;
  let touchedIncomplete = false;

  exercises.forEach((ex, idx) => {
    const setCount = Math.max(1, Math.round(Number(ex.sets) || 1));
    totalSets += setCount;
    const exDone = countDoneSetsForExercise(logs, week, dayIndex, ex.id, setCount);
    completedSets += exDone;

    if (exDone < setCount && firstIncompleteIdx === -1) {
      firstIncompleteIdx = idx;
    }
    if (input.lastTouchedExerciseId && ex.id === input.lastTouchedExerciseId) {
      touchedIdx = idx;
      touchedIncomplete = exDone < setCount;
    }
  });

  // Strong/Hevy pattern:
  // - If the user was actively working on an incomplete exercise, resume that exact exercise.
  // - If they just finished that exercise's final set, auto-advance to the next incomplete exercise!
  let targetIdx = firstIncompleteIdx;
  if (touchedIdx >= 0 && touchedIncomplete) {
    targetIdx = touchedIdx;
  } else if (touchedIdx >= 0 && !touchedIncomplete) {
    // Look for next incomplete exercise after touchedIdx, else wrap to firstIncompleteIdx
    let afterIdx = -1;
    for (let i = touchedIdx + 1; i < exercises.length; i += 1) {
      const ex = exercises[i];
      const setCount = Math.max(1, Math.round(Number(ex.sets) || 1));
      if (countDoneSetsForExercise(logs, week, dayIndex, ex.id, setCount) < setCount) {
        afterIdx = i;
        break;
      }
    }
    targetIdx = afterIdx >= 0 ? afterIdx : firstIncompleteIdx;
  }

  const activeEx = targetIdx >= 0 ? exercises[targetIdx] : null;
  const nextEx = firstIncompleteIdx >= 0 ? exercises[firstIncompleteIdx] : activeEx;

  const computedActiveSetIndex = activeEx
    ? findNextIncompleteSetIndex(logs, week, dayIndex, activeEx.id, activeEx.sets)
    : 1;
  const requestedSetIdx =
    typeof input.lastTouchedSetIndex === 'number' &&
    Number.isFinite(input.lastTouchedSetIndex) &&
    activeEx &&
    input.lastTouchedExerciseId === activeEx.id
      ? Math.max(1, Math.min(Math.max(1, Math.round(Number(activeEx.sets) || 1)), Math.round(input.lastTouchedSetIndex)))
      : null;
  const activeSetIndex =
    requestedSetIdx && activeEx && !isSetDoneInLogs(logs, week, dayIndex, activeEx.id, requestedSetIdx)
      ? requestedSetIdx
      : computedActiveSetIndex;
  const nextSetIndex = nextEx
    ? findNextIncompleteSetIndex(logs, week, dayIndex, nextEx.id, nextEx.sets)
    : 1;

  return {
    week,
    dayIndex,
    dayLabel: String(input.dayLabel || `Week ${week} • Day ${dayIndex + 1}`).trim(),
    activeExerciseId: activeEx ? activeEx.id : null,
    activeExerciseName: activeEx ? activeEx.name : null,
    activeExerciseIndex: targetIdx >= 0 ? targetIdx : 0,
    activeSetIndex,
    nextExerciseId: nextEx ? nextEx.id : null,
    nextExerciseName: nextEx ? nextEx.name : null,
    nextExerciseIndex: firstIncompleteIdx >= 0 ? firstIncompleteIdx : 0,
    nextSetIndex,
    completedSets,
    totalSets,
    timerRunning: Boolean(input.timerRunning),
    timerRemainingSec: Math.max(0, Math.round(Number(input.timerRemainingSec) || 0)),
    timerEndTimestampMs:
      typeof input.timerEndTimestampMs === 'number' && Number.isFinite(input.timerEndTimestampMs)
        ? input.timerEndTimestampMs
        : null,
    savedAtMs: nowMs,
    savedAtIso: new Date(nowMs).toISOString(),
    lastAction: String(input.lastAction || 'workout_activity')
  };
}

/**
 * Saves the active workout session snapshot to localStorage cleanly.
 */
export function saveActiveWorkoutSession(
  snapshot: ActiveWorkoutSessionSnapshot,
  storage?: Pick<Storage, 'setItem'> | null
): boolean {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!store) return false;
  try {
    store.setItem(ACTIVE_WORKOUT_SESSION_KEY, JSON.stringify(snapshot));
    return true;
  } catch {
    return false;
  }
}

/**
 * Loads a valid, non-expired active workout session snapshot from localStorage.
 * Recalculates live remaining rest timer seconds using wall-clock timestamps.
 */
export function loadActiveWorkoutSession(
  storage?: Pick<Storage, 'getItem' | 'removeItem'> | null,
  nowMs: number = Date.now()
): ActiveWorkoutSessionSnapshot | null {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!store) return null;

  try {
    const raw = store.getItem(ACTIVE_WORKOUT_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveWorkoutSessionSnapshot>;
    if (!parsed || typeof parsed !== 'object') return null;

    const savedAtMs = typeof parsed.savedAtMs === 'number' ? parsed.savedAtMs : 0;
    if (!savedAtMs || nowMs - savedAtMs > MAX_RESUME_SESSION_AGE_MS) {
      return null;
    }

    let timerRemainingSec = Math.max(0, Math.round(Number(parsed.timerRemainingSec) || 0));
    let timerRunning = Boolean(parsed.timerRunning);
    if (timerRunning && typeof parsed.timerEndTimestampMs === 'number') {
      const liveLeft = Math.ceil((parsed.timerEndTimestampMs - nowMs) / 1000);
      if (liveLeft <= 0) {
        timerRemainingSec = 0;
        timerRunning = false;
      } else {
        timerRemainingSec = liveLeft;
      }
    }

    return {
      week: Math.max(1, Math.round(Number(parsed.week) || 1)),
      dayIndex: Math.max(0, Math.min(6, Math.round(Number(parsed.dayIndex) || 0))),
      dayLabel: String(parsed.dayLabel || `Week ${parsed.week || 1} • Day ${(parsed.dayIndex || 0) + 1}`),
      activeExerciseId: parsed.activeExerciseId || null,
      activeExerciseName: parsed.activeExerciseName || null,
      activeExerciseIndex: Math.max(0, Math.round(Number(parsed.activeExerciseIndex) || 0)),
      activeSetIndex: Math.max(1, Math.round(Number(parsed.activeSetIndex) || 1)),
      nextExerciseId: parsed.nextExerciseId || null,
      nextExerciseName: parsed.nextExerciseName || null,
      nextExerciseIndex: Math.max(0, Math.round(Number(parsed.nextExerciseIndex) || 0)),
      nextSetIndex: Math.max(1, Math.round(Number(parsed.nextSetIndex) || 1)),
      completedSets: Math.max(0, Math.round(Number(parsed.completedSets) || 0)),
      totalSets: Math.max(0, Math.round(Number(parsed.totalSets) || 0)),
      timerRunning,
      timerRemainingSec,
      timerEndTimestampMs: parsed.timerEndTimestampMs ?? null,
      savedAtMs,
      savedAtIso: String(parsed.savedAtIso || new Date(savedAtMs).toISOString()),
      lastAction: String(parsed.lastAction || 'resume')
    };
  } catch {
    return null;
  }
}

export function clearActiveWorkoutSession(
  storage?: Pick<Storage, 'removeItem'> | null
): void {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!store) return;
  try {
    store.removeItem(ACTIVE_WORKOUT_SESSION_KEY);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Verifies that a saved workout actually exists in the local database
 * (localStorage state or active session record), per AGENTS.md:
 * "Only show session recovery banners if a saved workout exists in the local database."
 */
export function hasSavedWorkoutInLocalDatabase(
  storage?: Pick<Storage, 'getItem'> | null,
  stateStorageKey = 'bws_v1_state'
): boolean {
  const store = storage ?? (typeof localStorage !== 'undefined' ? localStorage : null);
  if (!store) return false;

  try {
    const rawSession = store.getItem(ACTIVE_WORKOUT_SESSION_KEY);
    if (rawSession) {
      const parsedSession = JSON.parse(rawSession) as Partial<ActiveWorkoutSessionSnapshot>;
      const done = Math.max(0, Math.floor(Number(parsedSession?.completedSets) || 0));
      const total = Math.max(0, Math.floor(Number(parsedSession?.totalSets) || 0));
      if (done >= 1 && total > 0 && done < total) {
        return true;
      }
    }
  } catch {
    // Continue checking primary local state key
  }

  try {
    const rawState = store.getItem(stateStorageKey);
    if (!rawState) return false;
    const parsedState = JSON.parse(rawState) as Record<string, any>;
    const logs = parsedState && typeof parsedState.workoutLogs === 'object' ? parsedState.workoutLogs : null;
    if (!logs) return false;
    return Object.values(logs).some(
      (entry: any) => Boolean(entry && typeof entry === 'object' && (entry.done === true || entry.isLogged === true))
    );
  } catch {
    return false;
  }
}

/**
 * Generates short ELI12 copy for the Resume Workout banner.
 * Strictly requires >= 1 finished set and < totalSets finished.
 */
export function buildResumeWorkoutBannerCopy(
  snapshot: ActiveWorkoutSessionSnapshot | null
): ResumeWorkoutBannerCopy {
  if (!snapshot || !snapshot.activeExerciseId) {
    return {
      visible: false,
      headline: '',
      detail: '',
      ctaLabel: 'Jump to Exercise',
      targetExerciseId: null,
      targetExerciseIndex: 0,
      targetSetIndex: 1
    };
  }

  const completed = Math.max(0, Math.floor(Number(snapshot.completedSets) || 0));
  const total = Math.max(0, Math.floor(Number(snapshot.totalSets) || 0));

  if (total <= 0 || completed < 1 || completed >= total) {
    return {
      visible: false,
      headline: '',
      detail: '',
      ctaLabel: 'View Workout',
      targetExerciseId: null,
      targetExerciseIndex: 0,
      targetSetIndex: 1
    };
  }

  const exerciseNum = snapshot.activeExerciseIndex + 1;
  const targetSetIndex = Math.max(1, Math.round(Number(snapshot.activeSetIndex) || 1));
  const setsProgress = `${completed}/${total} sets done`;
  const timerNote =
    snapshot.timerRunning && snapshot.timerRemainingSec > 0
      ? ` • Rest timer: ${snapshot.timerRemainingSec}s left`
      : '';

  return {
    visible: true,
    headline: `Welcome back! Pick up at #${exerciseNum}: ${snapshot.activeExerciseName || 'Next Exercise'} (Set ${targetSetIndex})`,
    detail: `${snapshot.dayLabel} (${setsProgress}${timerNote}). No login needed.`,
    ctaLabel: `Resume #${exerciseNum}`,
    targetExerciseId: snapshot.activeExerciseId,
    targetExerciseIndex: snapshot.activeExerciseIndex,
    targetSetIndex
  };
}

/**
 * Computes the exact expansion & scroll/focus targets for clicking Resume so the
 * active workout day and exercise card always open and highlight the exact next incomplete set.
 */
export function buildResumeWorkoutActionPlan(
  snapshot: Partial<ActiveWorkoutSessionSnapshot> | null
): ResumeWorkoutActionPlan {
  const targetWeek = Math.max(1, Math.round(Number(snapshot?.week) || 1));
  const targetDayIndex = Math.max(0, Math.min(6, Math.round(Number(snapshot?.dayIndex) || 0)));
  const targetExerciseId = snapshot?.activeExerciseId ? String(snapshot.activeExerciseId).trim() : null;
  const targetSetIndex = Math.max(1, Math.round(Number(snapshot?.activeSetIndex) || 1));
  const microGateKey = `w${targetWeek}_d${targetDayIndex}`;
  const panelKey = targetExerciseId ? `${targetDayIndex}_${targetExerciseId}` : null;

  return {
    canResume: Boolean(targetExerciseId),
    targetWeek,
    targetDayIndex,
    targetExerciseId,
    targetSetIndex,
    panelKey,
    microGateKey,
    cardDomId: targetExerciseId ? `ex-card-${targetExerciseId}` : null,
    setFocusDomId: targetExerciseId ? `${targetExerciseId}_${targetSetIndex}` : null
  };
}

/**
 * Mutates/returns app state so clicking Resume expands the active workout day,
 * exits any micro-start collapse gate, expands the target exercise card via
 * `cardCollapsedState[panelKey] = 'expanded'`, and stores the exact active set target.
 */
export function applyResumeWorkoutExpansionState<T extends Record<string, any>>(
  stateObj: T,
  plan: ResumeWorkoutActionPlan
): T {
  if (!stateObj || typeof stateObj !== 'object' || !plan) return stateObj;
  stateObj.selectedWeek = plan.targetWeek;
  stateObj.currentWeek = plan.targetWeek;
  stateObj.selectedDayIndex = plan.targetDayIndex;
  stateObj.microStartActive = false;

  if (!stateObj.fullWorkoutUnlockedByDay || typeof stateObj.fullWorkoutUnlockedByDay !== 'object') {
    stateObj.fullWorkoutUnlockedByDay = {};
  }
  stateObj.fullWorkoutUnlockedByDay[plan.microGateKey] = true;

  if (!stateObj.cardCollapsedState || typeof stateObj.cardCollapsedState !== 'object') {
    stateObj.cardCollapsedState = {};
  }
  if (!stateObj.openExerciseCards || typeof stateObj.openExerciseCards !== 'object') {
    stateObj.openExerciseCards = {};
  }
  if (plan.targetExerciseId && plan.panelKey) {
    const dayPrefix = `${plan.targetDayIndex}_`;
    Object.keys(stateObj.cardCollapsedState).forEach((existingKey) => {
      if (existingKey.startsWith(dayPrefix) && existingKey !== plan.panelKey) {
        stateObj.cardCollapsedState[existingKey] = 'collapsed';
      }
    });
    stateObj.cardCollapsedState[plan.panelKey] = 'expanded';
    stateObj.openExerciseCards[plan.targetExerciseId] = true;
    stateObj.activeFocusedExId = plan.targetExerciseId;
    stateObj.activeFocusedSetIndex = plan.targetSetIndex;
    stateObj.resumeHighlightedSetKey = plan.setFocusDomId;
  }
  return stateObj;
}
