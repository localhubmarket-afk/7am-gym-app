/**
 * Post-Set Real-Time Weight Auto-Regulation, Multi-Frequency History Formatter,
 * & Hands-Free 3-Phase Unilateral Hold Timer Engine
 *
 * Pure, deterministic, unit-tested TypeScript logic:
 * 1. Quick 3-tap post-set RIR feedback that updates remaining unlogged sets TODAY
 *    plus next-session targets, with 1-tap Undo snapshots.
 * 2. RP Hypertrophy-style smart rep fallback when a user manually dials a bumped
 *    weight back down (suggests +1 rep instead of stalling).
 * 3. Wall-clock 3-phase hands-free unilateral hold state machine:
 *    `left_hold` -> automatic `switch_buffer` (10s) -> automatic `right_hold` -> `complete`.
 * 4. Clean unboxed chronological source labels for multi-frequency lifts.
 */

import {
  UNILATERAL_SWITCH_SECONDS,
  calculateRirNextSessionWeight,
  computeWallClockRemainingSeconds,
  isCompoundOrLowerExercise,
  type ChronologicalProgressionResult,
  type RirEffortBucket
} from './advancedWorkoutTrackingAndNutrition';
import { validateEli12Readability } from './contentValidationProtocol';

/* ============================================================================
 * 1. POST-SET 3-TAP RIR AUTO-REGULATION (TODAY'S REMAINING SETS + NEXT SESSION)
 * ============================================================================ */

export interface PostSetRirQuickOption {
  bucket: RirEffortBucket;
  shortLabel: string;
  subLabel: string;
  directionGlyph: string;
  ariaLabel: string;
}

export const POST_SET_RIR_QUICK_OPTIONS: readonly PostSetRirQuickOption[] = [
  {
    bucket: '0',
    shortLabel: 'Too Heavy',
    subLabel: '0 RIR · Ease weight',
    directionGlyph: '↓',
    ariaLabel: 'Set felt too heavy, 0 reps in reserve, lower weight on remaining sets'
  },
  {
    bucket: '1-2',
    shortLabel: 'Just Right',
    subLabel: '1–2 RIR · Keep steady',
    directionGlyph: '✓',
    ariaLabel: 'Set felt just right, 1 to 2 reps in reserve, keep weight steady'
  },
  {
    bucket: '3+',
    shortLabel: 'Too Light',
    subLabel: '3+ RIR · Bump weight',
    directionGlyph: '↑',
    ariaLabel: 'Set felt too light, 3 or more reps in reserve, increase weight on remaining sets'
  }
] as const;

export interface MutableSetLogEntry {
  weight?: string | number;
  reps?: string | number;
  unit?: 'lbs' | 'kg';
  done?: boolean;
  isLogged?: boolean;
  skipped?: boolean;
  rirBucket?: RirEffortBucket;
  autoAdjustedFrom?: number;
  autoAdjustedTarget?: number;
  autoAdjustedDelta?: number;
  autoAdjustedBucket?: RirEffortBucket;
  updatedAt?: number;
}

export interface PostSetUndoEntry {
  logKey: string;
  setIdx: number;
  existedBefore: boolean;
  previousEntry: MutableSetLogEntry | null;
}

export interface PostSetUndoSnapshot {
  exId: string;
  completedSetIdx: number;
  rirBucket: RirEffortBucket;
  createdAtMs: number;
  entries: PostSetUndoEntry[];
  summaryText: string;
}

export interface ApplyPostSetAdjustmentResult {
  changedSetIndices: number[];
  baseWeight: number;
  newWeight: number;
  deltaWeight: number;
  unitLabel: string;
  actionType: 'increase' | 'hold' | 'ease';
  undoSnapshot: PostSetUndoSnapshot;
  summaryText: string;
  nextSessionSummary: string;
}

export function applyPostSetRirAdjustmentToRemainingSets(input: {
  workoutLogs: Record<string, MutableSetLogEntry>;
  week: number;
  slotIdx: number;
  dayIdx: number;
  exId: string;
  exName: string;
  completedSetIdx: number;
  totalSets: number;
  baseWeight: number;
  unit: 'lbs' | 'kg';
  rirBucket: RirEffortBucket;
  isCablePinMode?: boolean;
  isBodyweightOnly?: boolean;
}): ApplyPostSetAdjustmentResult {
  const {
    workoutLogs,
    week,
    slotIdx,
    dayIdx,
    exId,
    exName,
    completedSetIdx,
    totalSets,
    baseWeight,
    unit,
    rirBucket,
    isCablePinMode,
    isBodyweightOnly
  } = input;

  const keySlotIndex = exId === 'cable_ab_crunch' ? dayIdx : slotIdx;
  const completedKey = `w${week}_${keySlotIndex}_${exId}_${completedSetIdx}`;

  // Stamp RIR onto the completed set itself
  if (workoutLogs[completedKey]) {
    workoutLogs[completedKey].rirBucket = rirBucket;
  }

  const adj = calculateRirNextSessionWeight({
    lastWeight: isBodyweightOnly ? 0 : baseWeight,
    unit,
    rirBucket,
    isCablePinMode,
    isCompoundOrLower: isCompoundOrLowerExercise(`${exId} ${exName}`)
  });

  const undoEntries: PostSetUndoEntry[] = [];
  const changedSetIndices: number[] = [];

  if (!isBodyweightOnly && adj.deltaWeight !== 0 && adj.suggestedWeight > 0) {
    for (let s = completedSetIdx + 1; s <= totalSets; s++) {
      const targetKey = `w${week}_${keySlotIndex}_${exId}_${s}`;
      const existing = workoutLogs[targetKey];
      // Never overwrite sets that are already completed or skipped
      if (existing && (existing.done === true || existing.skipped === true)) {
        continue;
      }

      undoEntries.push({
        logKey: targetKey,
        setIdx: s,
        existedBefore: Boolean(existing),
        previousEntry: existing ? { ...existing } : null
      });

      const nextEntry: MutableSetLogEntry = existing ? { ...existing } : {};
      nextEntry.weight = String(adj.suggestedWeight);
      nextEntry.unit = unit;
      nextEntry.done = false;
      nextEntry.autoAdjustedFrom = baseWeight;
      nextEntry.autoAdjustedTarget = adj.suggestedWeight;
      nextEntry.autoAdjustedDelta = adj.deltaWeight;
      nextEntry.autoAdjustedBucket = rirBucket;
      workoutLogs[targetKey] = nextEntry;
      changedSetIndices.push(s);
    }
  }

  const weightDisplay = isCablePinMode
    ? `Pin ${adj.suggestedWeight}`
    : `${adj.suggestedWeight} ${adj.unitLabel}`;
  const signedDelta = adj.deltaWeight > 0 ? `+${adj.deltaWeight}` : `${adj.deltaWeight}`;

  let summaryText = adj.eli12Summary;
  if (changedSetIndices.length > 0) {
    const setsLabel =
      changedSetIndices.length === 1
        ? `Set ${changedSetIndices[0]}`
        : `Sets ${changedSetIndices.join(' & ')}`;
    if (adj.actionType === 'increase') {
      summaryText = `Bumped ${setsLabel} to ${weightDisplay} (${signedDelta} ${adj.unitLabel}) + saved for next session.`;
    } else if (adj.actionType === 'ease') {
      summaryText = `Eased ${setsLabel} to ${weightDisplay} (${signedDelta} ${adj.unitLabel}) to keep form crisp.`;
    }
  } else if (rirBucket === '1-2') {
    summaryText = `Just right! Keeping your weight steady at ${baseWeight > 0 ? `${baseWeight} ${adj.unitLabel}` : 'bodyweight'}.`;
  }

  const undoSnapshot: PostSetUndoSnapshot = {
    exId,
    completedSetIdx,
    rirBucket,
    createdAtMs: Date.now(),
    entries: undoEntries,
    summaryText
  };

  return {
    changedSetIndices,
    baseWeight: adj.baseWeight,
    newWeight: adj.suggestedWeight,
    deltaWeight: adj.deltaWeight,
    unitLabel: adj.unitLabel,
    actionType: adj.actionType,
    undoSnapshot,
    summaryText,
    nextSessionSummary: adj.eli12Summary
  };
}

export function revertPostSetWeightAdjustment(input: {
  workoutLogs: Record<string, MutableSetLogEntry>;
  undoSnapshot: PostSetUndoSnapshot | null | undefined;
}): { revertedCount: number; message: string } {
  const { workoutLogs, undoSnapshot } = input;
  if (!undoSnapshot || !Array.isArray(undoSnapshot.entries) || undoSnapshot.entries.length === 0) {
    return { revertedCount: 0, message: 'Nothing to undo.' };
  }

  let revertedCount = 0;
  for (const item of undoSnapshot.entries) {
    if (!item || !item.logKey) continue;
    if (item.existedBefore && item.previousEntry) {
      workoutLogs[item.logKey] = { ...item.previousEntry };
    } else {
      delete workoutLogs[item.logKey];
    }
    revertedCount++;
  }

  return {
    revertedCount,
    message: `Restored ${revertedCount === 1 ? 'remaining set' : `${revertedCount} remaining sets`} to previous weight.`
  };
}

/* ============================================================================
 * 2. RP HYPERTROPHY SMART REP FALLBACK ON MANUAL OVERRIDE
 * ============================================================================ */

export interface SmartRepFallbackResult {
  shouldSuggestExtraRep: boolean;
  keptWeight: number;
  nudgeText: string | null;
}

/**
 * When a user manually lowers an auto-increased set back down (e.g. gym dumbbells
 * jump by too much), honor their override and suggest +1 extra rep instead.
 */
export function detectManualOverrideRepFallback(input: {
  autoAdjustedTarget?: number | null;
  autoAdjustedFrom?: number | null;
  manualNewWeight: number;
  unit: 'lbs' | 'kg';
  isCablePinMode?: boolean;
}): SmartRepFallbackResult {
  const target = Number(input.autoAdjustedTarget);
  const from = Number(input.autoAdjustedFrom);
  const manual = Number(input.manualNewWeight);

  if (
    Number.isFinite(target) &&
    Number.isFinite(from) &&
    Number.isFinite(manual) &&
    target > from &&
    manual < target &&
    manual > 0
  ) {
    const wLabel = input.isCablePinMode
      ? `Pin ${Math.round(manual)}`
      : `${manual} ${input.unit}`;
    return {
      shouldSuggestExtraRep: true,
      keptWeight: manual,
      nudgeText: `Kept ${wLabel} — try +1 extra rep on this set to keep building strength!`
    };
  }

  return {
    shouldSuggestExtraRep: false,
    keptWeight: manual,
    nudgeText: null
  };
}

/* ============================================================================
 * 3. CLEAN CHRONOLOGICAL MULTI-FREQUENCY SOURCE LABEL
 * ============================================================================ */

export function formatChronologicalSourceContext(
  result: ChronologicalProgressionResult | null | undefined,
  isCablePinMode?: boolean
): string {
  if (!result || !result.found) return '';
  const unitDisplay = isCablePinMode ? 'pin' : result.unit;
  const parts: string[] = [`From ${result.sourceLabel}`];

  if (result.suggestedWeight > 0) {
    const wPart = isCablePinMode
      ? `Pin ${result.suggestedWeight}`
      : `${result.suggestedWeight} ${unitDisplay}`;
    parts.push(result.reps ? `${wPart} × ${result.reps}` : wPart);
  } else if (result.reps) {
    parts.push(`${result.reps} reps`);
  }

  if (result.rirApplied && result.rirAdjustmentDelta !== 0) {
    const sign = result.rirAdjustmentDelta > 0 ? '+' : '';
    parts.push(`${sign}${result.rirAdjustmentDelta} ${unitDisplay} from ${result.rirApplied} RIR`);
  } else if (result.rirApplied) {
    parts.push(`${result.rirApplied} RIR`);
  }

  return parts.join(' · ');
}

/* ============================================================================
 * 4. WALL-CLOCK 3-PHASE HANDS-FREE UNILATERAL HOLD TIMER STATE MACHINE
 *    Left Side Hold -> Automatic 10s Switch Sides Buffer -> Automatic Right Side Hold -> Complete
 * ============================================================================ */

export type UnilateralHoldPhase = 'left_hold' | 'switch_buffer' | 'right_hold' | 'complete';

export interface ThreePhaseUnilateralHoldSession {
  logKey: string;
  exId: string;
  exName: string;
  setIdx: number;
  holdSeconds: number;
  switchSeconds: number;
  phase: UnilateralHoldPhase;
  paused: boolean;
  phaseStartedAtMs: number;
  phaseEndTimeMs: number;
  remainingSeconds: number;
  pausedRemainingMs: number | null;
}

export interface ThreePhaseHoldAdvanceResult {
  session: ThreePhaseUnilateralHoldSession;
  transitioned: boolean;
  transitionedFrom: UnilateralHoldPhase | null;
  transitionedTo: UnilateralHoldPhase | null;
  shouldChime: boolean;
  announcement: string | null;
}

export function createThreePhaseUnilateralHoldSession(input: {
  logKey: string;
  exId: string;
  exName: string;
  setIdx: number;
  holdSeconds: number;
  switchSeconds?: number;
  nowMs?: number;
}): ThreePhaseUnilateralHoldSession {
  const nowMs = typeof input.nowMs === 'number' ? input.nowMs : Date.now();
  const holdSec = Math.max(5, Math.round(Number(input.holdSeconds) || 30));
  const switchSec = Math.max(3, Math.round(Number(input.switchSeconds) || UNILATERAL_SWITCH_SECONDS));

  return {
    logKey: String(input.logKey || ''),
    exId: String(input.exId || ''),
    exName: String(input.exName || 'Side Plank'),
    setIdx: Math.max(1, Math.round(Number(input.setIdx) || 1)),
    holdSeconds: holdSec,
    switchSeconds: switchSec,
    phase: 'left_hold',
    paused: false,
    phaseStartedAtMs: nowMs,
    phaseEndTimeMs: nowMs + holdSec * 1000,
    remainingSeconds: holdSec,
    pausedRemainingMs: null
  };
}

/**
 * Pure wall-clock phase advancement for timed unilateral holds.
 * Survives screen locks, background tabs, and timer jitter cleanly.
 */
export function advanceThreePhaseUnilateralHold(
  session: ThreePhaseUnilateralHoldSession,
  nowMs: number = Date.now()
): ThreePhaseHoldAdvanceResult {
  if (!session || session.phase === 'complete') {
    return {
      session,
      transitioned: false,
      transitionedFrom: null,
      transitionedTo: null,
      shouldChime: false,
      announcement: null
    };
  }

  if (session.paused) {
    const pausedRemSec = Math.max(1, Math.ceil((Number(session.pausedRemainingMs) || 1000) / 1000));
    return {
      session: { ...session, remainingSeconds: pausedRemSec },
      transitioned: false,
      transitionedFrom: null,
      transitionedTo: null,
      shouldChime: false,
      announcement: null
    };
  }

  const startPhase = session.phase;
  let cur: ThreePhaseUnilateralHoldSession = { ...session };
  let guard = 0;

  while (cur.phase !== 'complete' && guard < 4) {
    guard++;
    const check = computeWallClockRemainingSeconds(cur.phaseEndTimeMs, nowMs);
    if (!check.isExpired) {
      cur.remainingSeconds = check.remainingSeconds;
      break;
    }

    const phaseFinishedAt = cur.phaseEndTimeMs;
    if (cur.phase === 'left_hold') {
      cur.phase = 'switch_buffer';
      cur.phaseStartedAtMs = phaseFinishedAt;
      cur.phaseEndTimeMs = phaseFinishedAt + cur.switchSeconds * 1000;
      cur.remainingSeconds = cur.switchSeconds;
    } else if (cur.phase === 'switch_buffer') {
      cur.phase = 'right_hold';
      cur.phaseStartedAtMs = phaseFinishedAt;
      cur.phaseEndTimeMs = phaseFinishedAt + cur.holdSeconds * 1000;
      cur.remainingSeconds = cur.holdSeconds;
    } else if (cur.phase === 'right_hold') {
      cur.phase = 'complete';
      cur.phaseStartedAtMs = phaseFinishedAt;
      cur.phaseEndTimeMs = phaseFinishedAt;
      cur.remainingSeconds = 0;
      break;
    }
  }

  const transitioned = cur.phase !== startPhase;
  let announcement: string | null = null;
  if (transitioned) {
    if (cur.phase === 'switch_buffer') {
      announcement = `Left side done! You have ${cur.switchSeconds} seconds to switch to your Right side.`;
    } else if (cur.phase === 'right_hold') {
      announcement = `Switch complete! Right side hold (${cur.holdSeconds}s) started hands-free.`;
    } else if (cur.phase === 'complete') {
      announcement = `Both sides complete! Tap to log Set ${cur.setIdx}.`;
    }
  }

  return {
    session: cur,
    transitioned,
    transitionedFrom: transitioned ? startPhase : null,
    transitionedTo: transitioned ? cur.phase : null,
    shouldChime: transitioned,
    announcement
  };
}

export function skipUnilateralHoldSwitchPhase(
  session: ThreePhaseUnilateralHoldSession,
  nowMs: number = Date.now()
): ThreePhaseUnilateralHoldSession {
  if (!session || session.phase !== 'switch_buffer') return session;
  return {
    ...session,
    phase: 'right_hold',
    paused: false,
    pausedRemainingMs: null,
    phaseStartedAtMs: nowMs,
    phaseEndTimeMs: nowMs + session.holdSeconds * 1000,
    remainingSeconds: session.holdSeconds
  };
}

export function pauseThreePhaseUnilateralHold(
  session: ThreePhaseUnilateralHoldSession,
  nowMs: number = Date.now()
): ThreePhaseUnilateralHoldSession {
  if (!session || session.paused || session.phase === 'complete') return session;
  const remMs = Math.max(1000, session.phaseEndTimeMs - nowMs);
  return {
    ...session,
    paused: true,
    pausedRemainingMs: remMs,
    remainingSeconds: Math.ceil(remMs / 1000)
  };
}

export function resumeThreePhaseUnilateralHold(
  session: ThreePhaseUnilateralHoldSession,
  nowMs: number = Date.now()
): ThreePhaseUnilateralHoldSession {
  if (!session || !session.paused || session.phase === 'complete') return session;
  const remMs = Math.max(1000, Number(session.pausedRemainingMs) || session.remainingSeconds * 1000);
  return {
    ...session,
    paused: false,
    pausedRemainingMs: null,
    phaseStartedAtMs: nowMs,
    phaseEndTimeMs: nowMs + remMs,
    remainingSeconds: Math.ceil(remMs / 1000)
  };
}

export function validatePostSetAndHoldEli12Copy(): boolean {
  const samples = [
    ...POST_SET_RIR_QUICK_OPTIONS.map((o) => `${o.shortLabel}. ${o.subLabel}.`),
    'Bumped Sets 2 & 3 to 140 lbs (+5 lbs) + saved for next session.',
    'Eased Sets 2 & 3 to 130 lbs (-5 lbs) to keep form crisp.',
    'Kept 45 lbs — try +1 extra rep on this set to keep building strength!',
    'Left side done! You have 10 seconds to switch to your Right side.',
    'Switch complete! Right side hold (30s) started hands-free.'
  ];
  return samples.every((s) => validateEli12Readability(s).passed);
}
