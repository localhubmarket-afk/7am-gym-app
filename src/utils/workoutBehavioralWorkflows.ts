/**
 * Behavioral UX & Workout Workflow Engine (WCAG 2.2 AA & COGA Compliant)
 *
 * Implements pure, deterministic, offline-safe logic for:
 * 1. Set & Rep Tracking: Real-time Set 2 -> Set 3 cascade + out-of-order Set 3 -> Set 2 auto-log backfill
 * 2. Exercise Flow & Auto-Scroll: Set 1 -> Set 2 smooth focus + auto-close finished exercise -> open next
 * 3. Visual Hierarchy: Distinct WCAG 2.2 AA (>= 4.5:1 text, >= 3.0:1 border) color tiers for Set 1, Set 2, Set 3
 * 4. Pull-Up 9+ Reps Rule: Hide weight fields under 9 reps; unlock & recommend adding weight at 9+ reps (with manual override)
 * 5. Globally Adapted Warm-Up: Include pull-up warm-up drills even on lower-body days when pull-ups are active
 * 6. Band & Weightless Exercises: Remove weight fields completely where weight is not needed
 * 7. Dedicated Cardio Section: Separate cardio cleanly from weightlifting movements
 * 8. Persistent Rest Timer & Accidental-Stop Safeguard: Survives exercise close/reopen & account switch + 2-tap stop guard
 * 9. Weightlifting Completion Message: Congratulate user when all weightlifting lifts finish (excluding Cardio & CC)
 */

import { calculateWcagContrastRatio } from './themeProvider';

export const PERSISTENT_REST_TIMER_STORAGE_KEY = 'budget_gym_persistent_rest_timer_v1';
export const TIMER_STOP_SAFEGUARD_WINDOW_MS = 2500;
export const PULLUP_WEIGHT_UNLOCK_REP_THRESHOLD = 9;

export interface SetLogSnapshot {
  weight?: string | number;
  reps?: string | number;
  unit?: 'lbs' | 'kg' | string;
  done?: boolean;
  skipped?: boolean;
  updatedAt?: number;
  autoLoggedFromLaterSet?: boolean;
}

export interface CascadeAndBackfillInput {
  targetSetIdx: number;
  totalSets: number;
  unit: 'lbs' | 'kg';
  loggedWeight: string;
  loggedReps: string;
  currentSetsByIndex: Record<number, SetLogSnapshot | undefined>;
  nowMs?: number;
  isPyramidMode?: boolean;
  pyramidSuggestedRepsBySet?: Record<number, string>;
}

export interface CascadeAndBackfillResult {
  updatedSetsByIndex: Record<number, SetLogSnapshot>;
  autoLoggedSetIndices: number[];
  cascadedUnloggedSetIndices: number[];
  toastNotice: string | null;
}

/**
 * 1. Set & Rep Tracking (Competitor-Researched Cascade + Out-of-Order Backfill):
 * - Automatically updates Set 3 (and later unlogged sets) whenever Set 2's reps or weight change or are logged.
 * - If a user logs Set 3 before Set 2 (while Set 1 is already logged or skipped), automatically logs Set 2
 *   using Set 2's entered numbers (or working weight/reps from Set 3 / Set 1) so no accidental gap is left behind.
 */
export function cascadeSet2ToSet3AndBackfillOutOfOrder(
  input: CascadeAndBackfillInput
): CascadeAndBackfillResult {
  const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
  const targetIdx = Math.max(1, Math.floor(Number(input.targetSetIdx) || 1));
  const totalSets = Math.max(targetIdx, Math.floor(Number(input.totalSets) || 3));
  const unit: 'lbs' | 'kg' = input.unit === 'kg' ? 'kg' : 'lbs';

  const updatedSetsByIndex: Record<number, SetLogSnapshot> = {};
  Object.entries(input.currentSetsByIndex || {}).forEach(([k, v]) => {
    const idx = Number(k);
    if (Number.isFinite(idx) && idx >= 1 && v) {
      updatedSetsByIndex[idx] = { ...v };
    }
  });

  const cleanWeight = String(input.loggedWeight ?? '').trim();
  const cleanReps = String(input.loggedReps ?? '').trim();

  // Log the target set
  updatedSetsByIndex[targetIdx] = {
    ...(updatedSetsByIndex[targetIdx] || {}),
    weight: cleanWeight,
    reps: cleanReps,
    unit,
    done: true,
    skipped: false,
    updatedAt: nowMs
  };

  const autoLoggedSetIndices: number[] = [];
  const cascadedUnloggedSetIndices: number[] = [];

  // Out-of-order backfill: if user logs Set 3 (or Set > 2) before Set 2, and Set 2 is neither done nor explicitly skipped,
  // automatically log Set 2 (and any intermediate unlogged sets >= 2) once Set 1 is resolved or when logging Set 3+.
  const set1 = updatedSetsByIndex[1];
  const isSet1Resolved = Boolean(set1 && (set1.done || set1.skipped));
  if (targetIdx >= 3 && isSet1Resolved) {
    for (let sPrev = 2; sPrev < targetIdx; sPrev++) {
      const prevEntry = updatedSetsByIndex[sPrev];
      if (!prevEntry || (!prevEntry.done && !prevEntry.skipped)) {
        const inheritedWeight =
          prevEntry && prevEntry.weight !== undefined && String(prevEntry.weight).trim() !== ''
            ? String(prevEntry.weight).trim()
            : cleanWeight || (set1 && set1.weight !== undefined ? String(set1.weight).trim() : '0');
        const inheritedReps =
          prevEntry && prevEntry.reps !== undefined && String(prevEntry.reps).trim() !== ''
            ? String(prevEntry.reps).trim()
            : input.isPyramidMode
              ? String(sPrev)
              : cleanReps || (set1 && set1.reps !== undefined ? String(set1.reps).trim() : '');

        updatedSetsByIndex[sPrev] = {
          ...(prevEntry || {}),
          weight: inheritedWeight,
          reps: inheritedReps,
          unit,
          done: true,
          skipped: false,
          updatedAt: nowMs,
          autoLoggedFromLaterSet: true
        };
        autoLoggedSetIndices.push(sPrev);
      }
    }
  }

  // Forward cascade: update Set 2 -> Set 3 (and any subsequent unlogged sets) with working weight & reps
  for (let sNext = targetIdx + 1; sNext <= totalSets; sNext++) {
    const existingNext = updatedSetsByIndex[sNext];
    if (existingNext && (existingNext.done || existingNext.skipped)) continue;
    const nextReps =
      input.isPyramidMode &&
      input.pyramidSuggestedRepsBySet &&
      input.pyramidSuggestedRepsBySet[sNext] !== undefined
        ? String(input.pyramidSuggestedRepsBySet[sNext])
        : input.isPyramidMode
          ? String(sNext)
          : cleanReps;

    updatedSetsByIndex[sNext] = {
      ...(existingNext || {}),
      weight: cleanWeight,
      reps: nextReps,
      unit,
      done: false,
      skipped: false
    };
    cascadedUnloggedSetIndices.push(sNext);
  }

  const toastNotice =
    autoLoggedSetIndices.length > 0
      ? `Set ${autoLoggedSetIndices.join(' & ')} logged automatically with Set ${targetIdx}!`
      : null;

  return {
    updatedSetsByIndex,
    autoLoggedSetIndices,
    cascadedUnloggedSetIndices,
    toastNotice
  };
}

/**
 * Propagates live stepper (+/-) edits on Set 2 directly into Set 3 (and later unlogged sets)
 * even before the user taps "Log", while still allowing manual overrides on Set 3 afterward.
 */
export function propagateStepperEditToSubsequentSets(input: {
  editedSetIdx: number;
  totalSets: number;
  newWeight?: string;
  newReps?: string;
  unit: 'lbs' | 'kg';
  currentSetsByIndex: Record<number, SetLogSnapshot | undefined>;
}): { updatedSetsByIndex: Record<number, SetLogSnapshot>; updatedIndices: number[] } {
  const fromIdx = Math.max(1, Math.floor(Number(input.editedSetIdx) || 1));
  const total = Math.max(fromIdx, Math.floor(Number(input.totalSets) || 3));
  const unit: 'lbs' | 'kg' = input.unit === 'kg' ? 'kg' : 'lbs';

  const updatedSetsByIndex: Record<number, SetLogSnapshot> = {};
  Object.entries(input.currentSetsByIndex || {}).forEach(([k, v]) => {
    const idx = Number(k);
    if (Number.isFinite(idx) && v) {
      updatedSetsByIndex[idx] = { ...v };
    }
  });

  const updatedIndices: number[] = [];
  for (let sNext = fromIdx + 1; sNext <= total; sNext++) {
    const existing = updatedSetsByIndex[sNext];
    if (existing && (existing.done || existing.skipped)) continue;
    const nextEntry: SetLogSnapshot = {
      ...(existing || { weight: '', reps: '', done: false, unit })
    };
    if (input.newWeight !== undefined) {
      nextEntry.weight = String(input.newWeight);
    }
    if (input.newReps !== undefined) {
      nextEntry.reps = String(input.newReps);
    }
    nextEntry.unit = unit;
    updatedSetsByIndex[sNext] = nextEntry;
    updatedIndices.push(sNext);
  }

  return { updatedSetsByIndex, updatedIndices };
}

export interface ExerciseFlowTransitionInput {
  exerciseId: string;
  loggedSetIdx: number;
  isLoggedDone: boolean;
  completedSetsInExercise: number;
  resolvedSetsInExercise: number;
  totalSetsInExercise: number;
  orderedExerciseIds: string[];
  completedExerciseIds: string[];
  sensoryCalmActive?: boolean;
}

export interface ExerciseFlowTransitionResult {
  action: 'none' | 'focus_next_set' | 'collapse_and_open_next_exercise' | 'collapse_completed_final';
  focusSetRowSelector: string | null;
  targetSetIdx: number | null;
  collapseExerciseId: string | null;
  openNextExerciseId: string | null;
  shouldSmoothScroll: boolean;
}

/**
 * 2. Exercise Flow & Auto-Scroll:
 * - When Set 1 is finished (and more sets remain), smoothly scroll down slightly to focus Set 2.
 * - When ALL sets of an exercise are finished, automatically close that exercise card and
 *   smoothly open + scroll to the next incomplete exercise.
 * - Honors Sensory-Calm / reduced-motion mode by skipping animated scroll while keeping state clean.
 */
export function computeExerciseFlowTransition(
  input: ExerciseFlowTransitionInput
): ExerciseFlowTransitionResult {
  if (!input.isLoggedDone) {
    return {
      action: 'none',
      focusSetRowSelector: null,
      targetSetIdx: null,
      collapseExerciseId: null,
      openNextExerciseId: null,
      shouldSmoothScroll: false
    };
  }

  const total = Math.max(1, Math.floor(Number(input.totalSetsInExercise) || 1));
  const resolved = Math.max(0, Math.floor(Number(input.resolvedSetsInExercise) || 0));
  const done = Math.max(0, Math.floor(Number(input.completedSetsInExercise) || 0));
  const isExerciseFinished = resolved >= total && done > 0;

  if (isExerciseFinished) {
    const completedSet = new Set(input.completedExerciseIds || []);
    completedSet.add(input.exerciseId);

    const ordered = Array.isArray(input.orderedExerciseIds) ? input.orderedExerciseIds : [];
    const currentPos = ordered.indexOf(input.exerciseId);
    let nextIncompleteId: string | null = null;

    if (currentPos >= 0) {
      for (let i = currentPos + 1; i < ordered.length; i++) {
        if (!completedSet.has(ordered[i])) {
          nextIncompleteId = ordered[i];
          break;
        }
      }
    }
    if (!nextIncompleteId) {
      for (const candidateId of ordered) {
        if (candidateId !== input.exerciseId && !completedSet.has(candidateId)) {
          nextIncompleteId = candidateId;
          break;
        }
      }
    }

    if (nextIncompleteId) {
      return {
        action: 'collapse_and_open_next_exercise',
        focusSetRowSelector: null,
        targetSetIdx: null,
        collapseExerciseId: input.exerciseId,
        openNextExerciseId: nextIncompleteId,
        shouldSmoothScroll: !input.sensoryCalmActive
      };
    }

    return {
      action: 'collapse_completed_final',
      focusSetRowSelector: null,
      targetSetIdx: null,
      collapseExerciseId: input.exerciseId,
      openNextExerciseId: null,
      shouldSmoothScroll: false
    };
  }

  // When Set 1 finishes (or Set k finishes with Set k+1 remaining), smoothly nudge focus to Set 2 (or next set)
  const nextSetIdx = Math.min(total, Math.max(1, Math.floor(Number(input.loggedSetIdx) || 1)) + 1);
  return {
    action: 'focus_next_set',
    focusSetRowSelector: `[data-set-focus-id="${input.exerciseId}_${nextSetIdx}"]`,
    targetSetIdx: nextSetIdx,
    collapseExerciseId: null,
    openNextExerciseId: null,
    shouldSmoothScroll: !input.sensoryCalmActive
  };
}

/**
 * 3. Visual Hierarchy Palette for Set 1, Set 2, Set 3, Set 4+, and Completed Sets.
 * Every foreground/background pair meets strict WCAG 2.2 AA (>= 4.5:1 text, >= 3.0:1 border)
 * in BOTH Dark Mode and Light Mode.
 */
export interface SetVisualTierSpec {
  tierKey: 'set1' | 'set2' | 'set3' | 'set4plus' | 'done' | 'skipped';
  rowClassName: string;
  badgeClassName: string;
  shortTag: string;
  darkBg: string;
  darkText: string;
  darkBorder: string;
  lightBg: string;
  lightText: string;
  lightBorder: string;
}

export const SET_VISUAL_HIERARCHY_PALETTE: Record<SetVisualTierSpec['tierKey'], SetVisualTierSpec> = {
  set1: {
    tierKey: 'set1',
    rowClassName: 'workout-set-tier workout-set-tier-1',
    badgeClassName: 'workout-set-badge workout-set-badge-1',
    shortTag: 'Opener',
    darkBg: '#0C243E',
    darkText: '#E0F2FE',
    darkBorder: '#38BDF8',
    lightBg: '#E0F2FE',
    lightText: '#0C4A6E',
    lightBorder: '#0284C7'
  },
  set2: {
    tierKey: 'set2',
    rowClassName: 'workout-set-tier workout-set-tier-2',
    badgeClassName: 'workout-set-badge workout-set-badge-2',
    shortTag: 'Build',
    darkBg: '#231542',
    darkText: '#F3E8FF',
    darkBorder: '#C084FC',
    lightBg: '#F3E8FF',
    lightText: '#4C1D95',
    lightBorder: '#7C3AED'
  },
  set3: {
    tierKey: 'set3',
    rowClassName: 'workout-set-tier workout-set-tier-3',
    badgeClassName: 'workout-set-badge workout-set-badge-3',
    shortTag: 'Push',
    darkBg: '#362107',
    darkText: '#FEF3C7',
    darkBorder: '#FBBF24',
    lightBg: '#FEF3C7',
    lightText: '#78350F',
    lightBorder: '#B45309'
  },
  set4plus: {
    tierKey: 'set4plus',
    rowClassName: 'workout-set-tier workout-set-tier-4plus',
    badgeClassName: 'workout-set-badge workout-set-badge-4plus',
    shortTag: 'Bonus',
    darkBg: '#0A2E2E',
    darkText: '#CCFBF1',
    darkBorder: '#2DD4BF',
    lightBg: '#CCFBF1',
    lightText: '#134E4A',
    lightBorder: '#0D9488'
  },
  done: {
    tierKey: 'done',
    rowClassName: 'workout-set-tier workout-set-tier-done',
    badgeClassName: 'workout-set-badge workout-set-badge-done',
    shortTag: 'Done',
    darkBg: '#062E22',
    darkText: '#D1FAE5',
    darkBorder: '#34D399',
    lightBg: '#DCFCE7',
    lightText: '#064E3B',
    lightBorder: '#059669'
  },
  skipped: {
    tierKey: 'skipped',
    rowClassName: 'workout-set-tier workout-set-tier-skipped',
    badgeClassName: 'workout-set-badge workout-set-badge-skipped',
    shortTag: 'Skipped',
    darkBg: '#1F2937',
    darkText: '#F3F4F6',
    darkBorder: '#9CA3AF',
    lightBg: '#F1F5F9',
    lightText: '#1E293B',
    lightBorder: '#475569'
  }
};

export function resolveSetVisualTier(
  setIdx: number,
  options?: { isDone?: boolean; isSkipped?: boolean }
): SetVisualTierSpec {
  if (options?.isDone) return SET_VISUAL_HIERARCHY_PALETTE.done;
  if (options?.isSkipped) return SET_VISUAL_HIERARCHY_PALETTE.skipped;
  const idx = Math.max(1, Math.floor(Number(setIdx) || 1));
  if (idx === 1) return SET_VISUAL_HIERARCHY_PALETTE.set1;
  if (idx === 2) return SET_VISUAL_HIERARCHY_PALETTE.set2;
  if (idx === 3) return SET_VISUAL_HIERARCHY_PALETTE.set3;
  return SET_VISUAL_HIERARCHY_PALETTE.set4plus;
}

export function verifySetHierarchyContrastCompliance(): {
  passed: boolean;
  minimumTextRatio: number;
  minimumBorderRatio: number;
} {
  let minText = Infinity;
  let minBorder = Infinity;

  Object.values(SET_VISUAL_HIERARCHY_PALETTE).forEach((spec) => {
    const darkTextRatio = calculateWcagContrastRatio(spec.darkText, spec.darkBg);
    const lightTextRatio = calculateWcagContrastRatio(spec.lightText, spec.lightBg);
    const darkBorderRatio = calculateWcagContrastRatio(spec.darkBorder, spec.darkBg);
    const lightBorderRatio = calculateWcagContrastRatio(spec.lightBorder, spec.lightBg);

    minText = Math.min(minText, darkTextRatio, lightTextRatio);
    minBorder = Math.min(minBorder, darkBorderRatio, lightBorderRatio);
  });

  return {
    passed: minText >= 4.5 && minBorder >= 3.0,
    minimumTextRatio: Number(minText.toFixed(2)),
    minimumBorderRatio: Number(minBorder.toFixed(2))
  };
}

/**
 * 4. Pull-Up 9+ Reps Rule:
 * - Do NOT show weight fields on pull-ups unless the user completes 9+ reps (or manually unlocks added weight).
 * - At 9+ reps, trigger a plain-English ELI12 recommendation to add weight (+2.5 lbs / +1.25 kg).
 */
export interface PullupWeightRuleInput {
  workoutLogs?: Record<string, SetLogSnapshot | undefined> | null;
  pullupLogs?: Record<string, SetLogSnapshot | undefined> | null;
  manualWeightOverrideUnlocked?: boolean;
  unit?: 'lbs' | 'kg';
}

export interface PullupWeightRuleResult {
  maxCompletedReps: number;
  hasHitNinePlusReps: boolean;
  hasLoggedAddedWeight: boolean;
  showWeightFields: boolean;
  shouldRecommendAddingWeight: boolean;
  recommendedIncrementLabel: string;
  recommendationHeadline: string;
  recommendationBody: string;
}

function isPullupKey(key: string): boolean {
  const lower = String(key || '').toLowerCase();
  return (
    lower.includes('pullup') ||
    lower.includes('chinup') ||
    /^w\d+_day_\d+_s\d+$/i.test(lower) ||
    /^day_\d+_s\d+$/i.test(lower)
  );
}

export function evaluatePullupWeightLogic(
  input: PullupWeightRuleInput
): PullupWeightRuleResult {
  const unit: 'lbs' | 'kg' = input.unit === 'kg' ? 'kg' : 'lbs';
  let maxCompletedReps = 0;
  let hasLoggedAddedWeight = false;

  const inspectEntry = (entry: SetLogSnapshot | undefined) => {
    if (!entry) return;
    const parsedW = parseFloat(String(entry.weight ?? ''));
    if (Number.isFinite(parsedW) && parsedW > 0) {
      hasLoggedAddedWeight = true;
    }
    if (entry.done && !entry.skipped) {
      const parsedR = parseInt(String(entry.reps ?? ''), 10);
      if (Number.isFinite(parsedR) && parsedR > maxCompletedReps) {
        maxCompletedReps = parsedR;
      }
    }
  };

  Object.entries(input.workoutLogs || {}).forEach(([k, entry]) => {
    if (isPullupKey(k)) inspectEntry(entry);
  });

  Object.entries(input.pullupLogs || {}).forEach(([_k, entry]) => {
    inspectEntry(entry);
  });

  const hasHitNinePlusReps = maxCompletedReps >= PULLUP_WEIGHT_UNLOCK_REP_THRESHOLD;
  const showWeightFields = Boolean(
    hasHitNinePlusReps || hasLoggedAddedWeight || input.manualWeightOverrideUnlocked
  );
  const incLabel = unit === 'kg' ? '+1.25 kg' : '+2.5 lbs';

  return {
    maxCompletedReps,
    hasHitNinePlusReps,
    hasLoggedAddedWeight,
    showWeightFields,
    shouldRecommendAddingWeight: hasHitNinePlusReps,
    recommendedIncrementLabel: incLabel,
    recommendationHeadline: `Strong work! You hit ${maxCompletedReps} pull-ups in one set.`,
    recommendationBody: `You passed 9 reps. Try adding ${incLabel} on a belt or between your feet to build more back strength.`
  };
}

/**
 * 5. Warm-Up Logic:
 * Include pull-up warm-up drills even on lower-body days whenever pull-ups are part of the
 * globally adapted warm-up / active day routine.
 */
export interface WarmupDrillItem {
  id: string;
  name: string;
  reps: string;
  videoUrl: string;
  notes: string;
  isPullupPrep?: boolean;
}

export const GLOBAL_PULLUP_WARMUP_DRILLS: WarmupDrillItem[] = [
  {
    id: 'pullup_band_pull_aparts',
    name: 'Band Pull-Aparts (Pull-Up Prep)',
    reps: '12 reps',
    videoUrl: 'https://www.youtube.com/watch?v=mHWlgqPvyxI',
    notes: 'Squeeze your shoulder blades together to wake up your upper back before pull-ups.',
    isPullupPrep: true
  },
  {
    id: 'pullup_scapular_hang',
    name: 'Dead Hang + Scapular Pulls',
    reps: '8 slow reps',
    videoUrl: 'https://youtu.be/w_yuTRQd6HA',
    notes: 'Hang with straight arms. Pull your shoulders down away from your ears before your first pull-up set.',
    isPullupPrep: true
  }
];

export function buildGloballyAdaptedWarmupDrills(input: {
  warmupType: 'upper' | 'lower' | string;
  hasPullupsInGlobalWarmup: boolean;
  upperDrills: WarmupDrillItem[];
  lowerDrills: WarmupDrillItem[];
}): {
  drills: WarmupDrillItem[];
  includesPullupPrepOnLowerDay: boolean;
  titleLabel: string;
  quickTips: string[];
} {
  const isLower = String(input.warmupType || '').toLowerCase() === 'lower';
  const baseDrills = (isLower ? input.lowerDrills : input.upperDrills).map((d) => ({ ...d }));

  if (isLower && input.hasPullupsInGlobalWarmup) {
    const existingIds = new Set(baseDrills.map((d) => d.id));
    GLOBAL_PULLUP_WARMUP_DRILLS.forEach((prepDrill) => {
      if (!existingIds.has(prepDrill.id)) {
        baseDrills.push({ ...prepDrill });
      }
    });

    return {
      drills: baseDrills,
      includesPullupPrepOnLowerDay: true,
      titleLabel: 'Lower Body + Pull-Up Warm-Up (~10 Min)',
      quickTips: [
        'Prep your pull-up shoulders first: 12 band pull-aparts + 8 scapular pulls.',
        'Loosen hips & knees next: 5 leg swings per side + 30s deep squat hold.',
        'Ramp your first heavy lift: 50% × 8 reps → 70% × 4 reps → 90% × 2 reps.'
      ]
    };
  }

  if (!isLower && input.hasPullupsInGlobalWarmup) {
    const hasScapHang = baseDrills.some((d) => /scapular|dead_hang|pullup_scapular_hang/i.test(d.id + ' ' + d.name));
    if (!hasScapHang) {
      baseDrills.push({ ...GLOBAL_PULLUP_WARMUP_DRILLS[1] });
    }
  }

  return {
    drills: baseDrills,
    includesPullupPrepOnLowerDay: false,
    titleLabel: isLower ? 'Lower Body Warm-Up (~10 Min)' : 'Upper Body Warm-Up (~10 Min)',
    quickTips: isLower
      ? [
          'Move joints first: 5 leg swings per side + 30s deep squat hold.',
          'Brace your core: 5 slow dead bugs per side before heavy squats or deadlifts.',
          'Ramp your first lift: 50% × 8 reps → 70% × 4 reps → 90% × 2 reps.'
        ]
      : [
          'Loosen shoulders first: 10 arm circles + 10 band pull-aparts.',
          'Wake up your lats: 8 slow scapular pulls on the pull-up bar.',
          'Ramp your first lift: 50% × 8 reps → 70% × 4 reps → 90% × 2 reps.'
        ]
  };
}

/**
 * 6. Band Exercises & Weightless Movements:
 * Determines when an exercise uses bands or pure bodyweight so weight input fields
 * are completely omitted from the UI across the app.
 */
export function isBandBasedExercise(input: {
  id?: string;
  name?: string;
  equipType?: string;
  equipLabel?: string;
}): boolean {
  const combined = [
    input.id || '',
    input.name || '',
    input.equipType || '',
    input.equipLabel || ''
  ]
    .join(' ')
    .toLowerCase();

  return /\b(band|banded|mini_band|mini[- ]band|resistance\s+band|pull[- ]?apart|over[- ]and[- ]back)\b/i.test(
    combined
  );
}

export function shouldRemoveWeightInputForExercise(input: {
  id?: string;
  name?: string;
  equipType?: string;
  equipLabel?: string;
  defaultWeightLbs?: number;
  isBodyweightRepsOnly?: boolean;
  isTimedHold?: boolean;
  isCardio?: boolean;
  isPullup?: boolean;
  pullupShowWeightFields?: boolean;
}): boolean {
  if (input.isCardio || input.isTimedHold) return true;
  if (isBandBasedExercise(input)) return true;

  const combined = [input.id || '', input.name || '', input.equipType || '', input.equipLabel || '']
    .join(' ')
    .toLowerCase();

  const isPullupMove =
    Boolean(input.isPullup) ||
    /\b(pull[- ]?ups?|chin[- ]?ups?|overhand\s+pull)\b/i.test(combined);
  if (isPullupMove) {
    return !input.pullupShowWeightFields;
  }

  // Bodyweight-only core/mobility/calisthenics moves where external weight is not used
  if (
    /\b(dead\s*bug|bird\s*dog|side\s*plank|plank|push[- ]?ups?|stretching|mobility|bodyweight\s+only|floor\s+mat\s*\(bodyweight)\b/i.test(
      combined
    )
  ) {
    return true;
  }

  if (input.isBodyweightRepsOnly && (input.defaultWeightLbs ?? 0) <= 0) {
    return true;
  }

  return false;
}

/**
 * 8. Timer Persistence & Accidental-Stop Safeguard:
 * - Persists active rest timer wall-clock deadline (`timerEndTime`) independently so closing/reopening
 *   exercises or logging out and back into an account keeps the green timer bar running uninterrupted.
 * - Requires a 2nd tap within 2.5s (or double-click) to pause/stop or reset an active timer.
 */
export interface PersistentRestTimerSnapshot {
  timerRunning: boolean;
  timerEndTime: number | null;
  timerTotalSeconds: number;
  lastUsedTimerSeconds: number;
  timerContextLabel: string;
  timerStartTime: number | null;
  savedAtMs: number;
}

export function buildPersistentRestTimerSnapshot(input: {
  timerRunning: boolean;
  timerEndTime: number | null;
  timerTotalSeconds: number;
  lastUsedTimerSeconds?: number;
  timerContextLabel?: string;
  timerStartTime?: number | null;
  nowMs?: number;
}): PersistentRestTimerSnapshot {
  const nowMs = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
  const endTime =
    input.timerRunning && typeof input.timerEndTime === 'number' && Number.isFinite(input.timerEndTime)
      ? input.timerEndTime
      : null;

  return {
    timerRunning: Boolean(input.timerRunning && endTime && endTime > nowMs),
    timerEndTime: endTime && endTime > nowMs ? endTime : null,
    timerTotalSeconds: Math.max(5, Math.floor(Number(input.timerTotalSeconds) || 90)),
    lastUsedTimerSeconds: Math.max(
      5,
      Math.floor(Number(input.lastUsedTimerSeconds || input.timerTotalSeconds) || 90)
    ),
    timerContextLabel: String(input.timerContextLabel || 'Rest Timer'),
    timerStartTime: typeof input.timerStartTime === 'number' ? input.timerStartTime : null,
    savedAtMs: nowMs
  };
}

export function resolveRemainingPersistentTimerState(
  snapshot: PersistentRestTimerSnapshot | null | undefined,
  nowMs: number = Date.now()
): {
  isStillRunning: boolean;
  remainingSeconds: number;
  progressPercent: number;
  timerEndTime: number | null;
  timerTotalSeconds: number;
  timerContextLabel: string;
} {
  if (!snapshot || !snapshot.timerRunning || !snapshot.timerEndTime) {
    const totalIdle = Math.max(5, Math.floor(Number(snapshot?.timerTotalSeconds) || 90));
    return {
      isStillRunning: false,
      remainingSeconds: totalIdle,
      progressPercent: 100,
      timerEndTime: null,
      timerTotalSeconds: totalIdle,
      timerContextLabel: String(snapshot?.timerContextLabel || 'Ready • Tap any set')
    };
  }

  const total = Math.max(5, Math.floor(Number(snapshot.timerTotalSeconds) || 90));
  const remMs = snapshot.timerEndTime - nowMs;
  if (remMs <= 0) {
    return {
      isStillRunning: false,
      remainingSeconds: 0,
      progressPercent: 0,
      timerEndTime: null,
      timerTotalSeconds: total,
      timerContextLabel: String(snapshot.timerContextLabel || 'Rest Complete')
    };
  }

  const remainingSeconds = Math.ceil(remMs / 1000);
  const progressPercent = Math.max(0, Math.min(100, Math.round((remainingSeconds / total) * 100)));
  return {
    isStillRunning: true,
    remainingSeconds,
    progressPercent,
    timerEndTime: snapshot.timerEndTime,
    timerTotalSeconds: total,
    timerContextLabel: String(snapshot.timerContextLabel || 'Rest Timer')
  };
}

export interface TimerStopSafeguardCheckInput {
  timerRunning: boolean;
  action: 'pause' | 'reset';
  nowMs: number;
  armedAction: 'pause' | 'reset' | null;
  armedUntilMs: number | null;
  isDoubleClickEvent?: boolean;
}

export interface TimerStopSafeguardCheckResult {
  allowImmediateStop: boolean;
  nextArmedAction: 'pause' | 'reset' | null;
  nextArmedUntilMs: number | null;
  armedButtonLabel: string | null;
  promptToast: string | null;
}

export function evaluateTimerStopSafeguard(
  input: TimerStopSafeguardCheckInput
): TimerStopSafeguardCheckResult {
  // Starting an idle timer is ALWAYS instant 1-tap
  if (!input.timerRunning) {
    return {
      allowImmediateStop: true,
      nextArmedAction: null,
      nextArmedUntilMs: null,
      armedButtonLabel: null,
      promptToast: null
    };
  }

  // Native double-click or second tap within the 2.5s window confirms the stop/reset
  const isArmedAndValid =
    input.armedAction === input.action &&
    typeof input.armedUntilMs === 'number' &&
    input.nowMs <= input.armedUntilMs;

  if (input.isDoubleClickEvent || isArmedAndValid) {
    return {
      allowImmediateStop: true,
      nextArmedAction: null,
      nextArmedUntilMs: null,
      armedButtonLabel: null,
      promptToast: null
    };
  }

  const nextUntil = input.nowMs + TIMER_STOP_SAFEGUARD_WINDOW_MS;
  const label = input.action === 'reset' ? 'Tap 2× Reset' : 'Tap 2× Pause';
  const verb = input.action === 'reset' ? 'reset' : 'pause';

  return {
    allowImmediateStop: false,
    nextArmedAction: input.action,
    nextArmedUntilMs: nextUntil,
    armedButtonLabel: label,
    promptToast: `Timer stays running! Tap again quickly to ${verb}.`
  };
}

/**
 * 9. Weightlifting Completion Message (Excluding Cardio and CC / Cable Crunch):
 * Checks all scheduled strength/lifting exercises for the active day (excluding Cardio and
 * Cable Abdominal Crunch `cable_ab_crunch`) and triggers a congratulatory message when complete.
 */
export interface WeightliftingCandidateExercise {
  id: string;
  name: string;
  sets: number;
  isCardio?: boolean;
  type?: string;
}

export interface WeightliftingCompletionEvaluation {
  allWeightliftingCompleted: boolean;
  completedExercisesCount: number;
  totalWeightliftingExercisesCount: number;
  excludedCardioOrCcIds: string[];
  headline: string;
  subheadline: string;
}

export function isExcludedFromWeightliftingCompletion(ex: WeightliftingCandidateExercise): boolean {
  const id = String(ex.id || '').toLowerCase();
  const name = String(ex.name || '').toLowerCase();
  const type = String(ex.type || '').toLowerCase();

  // Exclude Cardio sessions
  if (
    ex.isCardio ||
    type === 'cardio' ||
    id === 'sun_cardio' ||
    /\b(biking|cycling|treadmill|elliptical|rowing|stairmaster|jogging|running|cardio)\b/i.test(name)
  ) {
    return true;
  }

  // Exclude CC (Cable Abdominal Crunch / optional daily core add-on)
  if (id === 'cable_ab_crunch' || /\bcable\s+abdominal\s+crunch\b/i.test(name)) {
    return true;
  }

  return false;
}

export function evaluateWeightliftingCompletionStatus(input: {
  isRestDay?: boolean;
  exercises: WeightliftingCandidateExercise[];
  isExerciseDoneFn: (ex: WeightliftingCandidateExercise) => boolean;
}): WeightliftingCompletionEvaluation {
  if (input.isRestDay) {
    return {
      allWeightliftingCompleted: false,
      completedExercisesCount: 0,
      totalWeightliftingExercisesCount: 0,
      excludedCardioOrCcIds: [],
      headline: '',
      subheadline: ''
    };
  }

  const excludedCardioOrCcIds: string[] = [];
  let totalWeightliftingExercisesCount = 0;
  let completedExercisesCount = 0;

  (input.exercises || []).forEach((ex) => {
    if (!ex || !ex.id) return;
    if (isExcludedFromWeightliftingCompletion(ex)) {
      excludedCardioOrCcIds.push(ex.id);
      return;
    }
    totalWeightliftingExercisesCount += 1;
    if (input.isExerciseDoneFn(ex)) {
      completedExercisesCount += 1;
    }
  });

  const allWeightliftingCompleted =
    totalWeightliftingExercisesCount > 0 &&
    completedExercisesCount === totalWeightliftingExercisesCount;

  return {
    allWeightliftingCompleted,
    completedExercisesCount,
    totalWeightliftingExercisesCount,
    excludedCardioOrCcIds,
    headline: 'Awesome job! All weightlifting exercises are done!',
    subheadline:
      'You finished every main lift for today. Drink some water, stretch, or do optional cardio and abs below if you have extra energy.'
  };
}
