/**
 * Advanced Workout Tracking, Progressive Overload, Dual-Media & Meal Weight Engine
 * (WCAG 2.2 AA & COGA Compliant • ELI12 Reading Level • Zero Feature Deletion)
 *
 * Implements pure, deterministic, unit-tested logic for:
 * 1. Wall-clock timestamp-diff background rest timer & wake/reload reconciliation.
 * 2. Automatic 10-second unilateral transition buffer (Left -> 10s Switch -> Right).
 * 3. 3-Button RIR (Reps in Reserve) progressive overload engine + chronological
 *    multi-frequency session lookup (same-week earlier days first, then prior weeks).
 * 4. Timestamped One-Rep Max (1RM) Personal Record logging, sorting & formatting.
 * 5. Stay-expanded Warm-Up checklist state invariant (never auto-collapses on drill tap).
 * 6. Equipment-accurate Dual-Media resolver (silent looping demo on top + expandable
 *    step-by-step video tutorial below honoring global custom_video_url).
 * 7. Total combined daily meal weight in grams (g) alongside daily calories & side salads.
 */

import {
  STANDARDIZED_LOCAL_LOOP_DEMOS,
  convertWeightSmartWholeKg,
  extractYouTubeVideoId,
  inferMovementLoopKey,
  normalizeGymLocationSlug,
  type FreshSideSaladOption
} from './deepReviewNutritionWorkoutMedia';
import { validateEli12Readability } from './contentValidationProtocol';

/* ============================================================================
 * 1. WALL-CLOCK BACKGROUND REST TIMER ENGINE
 * ============================================================================ */

export const WALL_CLOCK_TIMER_STORAGE_KEY = 'budget_gym_persistent_rest_timer_v1';
export const MAX_EXPIRED_TIMER_ALERT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes

export interface WallClockRemainingResult {
  remainingMs: number;
  remainingSeconds: number;
  isExpired: boolean;
  overtimeSeconds: number;
}

export function computeWallClockRemainingSeconds(
  endTimeMs: number | null | undefined,
  nowMs: number = Date.now()
): WallClockRemainingResult {
  const endNum = Number(endTimeMs);
  if (!Number.isFinite(endNum) || endNum <= 0) {
    return {
      remainingMs: 0,
      remainingSeconds: 0,
      isExpired: true,
      overtimeSeconds: 0
    };
  }
  const diffMs = endNum - nowMs;
  if (diffMs > 0) {
    return {
      remainingMs: diffMs,
      remainingSeconds: Math.ceil(diffMs / 1000),
      isExpired: false,
      overtimeSeconds: 0
    };
  }
  return {
    remainingMs: diffMs,
    remainingSeconds: 0,
    isExpired: true,
    overtimeSeconds: Math.max(0, Math.floor(Math.abs(diffMs) / 1000))
  };
}

export interface PersistedWallClockSnapshot {
  timerRunning?: boolean;
  timerEndTime?: number | null;
  timerTotalSeconds?: number;
  lastUsedTimerSeconds?: number;
  timerContextLabel?: string;
  timerStartTime?: number | null;
}

export interface ReconciledTimerState {
  status: 'idle' | 'running' | 'completed_while_away';
  remainingSeconds: number;
  overtimeSeconds: number;
  timerEndTime: number | null;
  timerTotalSeconds: number;
  contextLabel: string;
  toastMessage: string | null;
}

/**
 * Reconciles a persisted wall-clock rest timer across device sleep, screen lock,
 * tab backgrounding, or full page reload using exact `endTime - nowMs` math.
 */
export function reconcileTimerOnWakeOrReload(
  snapshot: PersistedWallClockSnapshot | null | undefined,
  nowMs: number = Date.now()
): ReconciledTimerState {
  const fallbackTotal = Math.max(
    5,
    Math.round(Number(snapshot?.timerTotalSeconds || snapshot?.lastUsedTimerSeconds || 90))
  );
  const contextLabel = String(snapshot?.timerContextLabel || 'Rest Timer').trim() || 'Rest Timer';

  if (!snapshot || !snapshot.timerRunning || !Number.isFinite(Number(snapshot.timerEndTime))) {
    return {
      status: 'idle',
      remainingSeconds: fallbackTotal,
      overtimeSeconds: 0,
      timerEndTime: null,
      timerTotalSeconds: fallbackTotal,
      contextLabel,
      toastMessage: null
    };
  }

  const endMs = Number(snapshot.timerEndTime);
  const check = computeWallClockRemainingSeconds(endMs, nowMs);

  if (!check.isExpired) {
    return {
      status: 'running',
      remainingSeconds: check.remainingSeconds,
      overtimeSeconds: 0,
      timerEndTime: endMs,
      timerTotalSeconds: fallbackTotal,
      contextLabel,
      toastMessage: null
    };
  }

  const elapsedPastEndMs = nowMs - endMs;
  if (elapsedPastEndMs <= MAX_EXPIRED_TIMER_ALERT_WINDOW_MS) {
    return {
      status: 'completed_while_away',
      remainingSeconds: 0,
      overtimeSeconds: check.overtimeSeconds,
      timerEndTime: null,
      timerTotalSeconds: fallbackTotal,
      contextLabel,
      toastMessage: `${contextLabel} finished while your screen was locked. You are ready for your next set.`
    };
  }

  return {
    status: 'idle',
    remainingSeconds: fallbackTotal,
    overtimeSeconds: 0,
    timerEndTime: null,
    timerTotalSeconds: fallbackTotal,
    contextLabel,
    toastMessage: null
  };
}

/* ============================================================================
 * 2. UNILATERAL 10-SECOND TRANSITION BUFFER
 * ============================================================================ */

export const UNILATERAL_SWITCH_SECONDS = 10;

export function isUnilateralExercise(ex?: {
  id?: string | null;
  name?: string | null;
  reps?: string | null;
  notes?: string | null;
  isUnilateral?: boolean;
} | null): boolean {
  if (!ex) return false;
  if (ex.isUnilateral === true) return true;
  const text = `${ex.id || ''} ${ex.name || ''} ${ex.reps || ''} ${ex.notes || ''}`.toLowerCase();
  return /\b(single[- ]?arm|one[- ]?arm|single[- ]?leg|one[- ]?leg|unilateral|side\s*plank|bulgarian\s*split\s*squat|split\s*squat|walking\s*lunges?|lunge|step[- ]?ups?|per\s*side|\/\s*side|each\s*side|cable\s*lateral\s*raise|mon_lat_raise|tue_side_plank|tue_lunges|sat_bss)\b/i.test(
    text
  );
}

export interface UnilateralSwitchTimerState {
  active: boolean;
  exId: string;
  exName: string;
  setIdx: number;
  startTimeMs: number;
  endTimeMs: number;
  durationSec: number;
  remainingSeconds: number;
  isComplete: boolean;
}

export function createUnilateralSwitchTimerState(input: {
  exId: string;
  exName: string;
  setIdx: number;
  nowMs?: number;
  durationSec?: number;
}): UnilateralSwitchTimerState {
  const nowMs = typeof input.nowMs === 'number' ? input.nowMs : Date.now();
  const durationSec = Math.max(3, Math.round(Number(input.durationSec) || UNILATERAL_SWITCH_SECONDS));
  return {
    active: true,
    exId: String(input.exId || ''),
    exName: String(input.exName || 'Unilateral Lift'),
    setIdx: Math.max(1, Math.round(Number(input.setIdx) || 1)),
    startTimeMs: nowMs,
    endTimeMs: nowMs + durationSec * 1000,
    durationSec,
    remainingSeconds: durationSec,
    isComplete: false
  };
}

export function syncUnilateralSwitchTimer(
  timerState: UnilateralSwitchTimerState | null | undefined,
  nowMs: number = Date.now()
): UnilateralSwitchTimerState | null {
  if (!timerState || !timerState.active) return null;
  const check = computeWallClockRemainingSeconds(timerState.endTimeMs, nowMs);
  return {
    ...timerState,
    remainingSeconds: check.remainingSeconds,
    isComplete: check.isExpired,
    active: !check.isExpired
  };
}

/* ============================================================================
 * 3. 3-BUTTON RIR PROGRESSIVE OVERLOAD ENGINE & CHRONOLOGICAL MULTI-FREQUENCY LOOKUP
 * ============================================================================ */

export type RirEffortBucket = '0' | '1-2' | '3+';

export interface RirOptionSpec {
  bucket: RirEffortBucket;
  shortLabel: 'Max' | 'Just Right' | 'Too Light';
  label: string;
  subLabel: string;
  shortBadge: string;
  ariaLabel: string;
}

export const RIR_FEEDBACK_OPTIONS: readonly RirOptionSpec[] = [
  {
    bucket: '0',
    shortLabel: 'Max',
    label: '0 RIR · Max',
    subLabel: 'No reps left',
    shortBadge: '0 RIR (Max)',
    ariaLabel: 'Max effort, 0 reps in reserve'
  },
  {
    bucket: '1-2',
    shortLabel: 'Just Right',
    label: '1–2 RIR · Just Right',
    subLabel: '1 to 2 reps left',
    shortBadge: '1–2 RIR (Just Right)',
    ariaLabel: 'Just Right, 1 to 2 reps in reserve'
  },
  {
    bucket: '3+',
    shortLabel: 'Too Light',
    label: '3+ RIR · Too Light',
    subLabel: '3+ reps left',
    shortBadge: '3+ RIR (Too Light)',
    ariaLabel: 'Too Light, 3 or more reps in reserve'
  }
] as const;

export interface RirSegmentToggleResult {
  nextBucket: RirEffortBucket | null;
  action: 'selected' | 'overwritten' | 'cleared';
}

/**
 * Frictionless 1-tap RIR Segmented Control state transition:
 * - Tapping a different segment immediately overwrites the prior selection
 *   so next-session weight recalculates cleanly from baseWeight (no Undo button needed).
 * - Tapping the already-selected segment clears it back to unset.
 */
export function resolveRirSegmentSelection(
  currentBucket: RirEffortBucket | null | undefined,
  tappedBucket: RirEffortBucket
): RirSegmentToggleResult {
  if (currentBucket && currentBucket === tappedBucket) {
    return { nextBucket: null, action: 'cleared' };
  }
  if (currentBucket && currentBucket !== tappedBucket) {
    return { nextBucket: tappedBucket, action: 'overwritten' };
  }
  return { nextBucket: tappedBucket, action: 'selected' };
}

export interface RirWeightAdjustmentInput {
  lastWeight: number;
  unit: 'lbs' | 'kg';
  rirBucket: RirEffortBucket;
  isCablePinMode?: boolean;
  isCompoundOrLower?: boolean;
  isFixedBarbell?: boolean;
}

export interface RirWeightAdjustmentResult {
  baseWeight: number;
  suggestedWeight: number;
  deltaWeight: number;
  unitLabel: string;
  actionType: 'increase' | 'hold' | 'ease';
  eli12Summary: string;
}

export function isCompoundOrLowerExercise(exNameOrId?: string | null): boolean {
  const txt = String(exNameOrId || '').toLowerCase();
  return /\b(squat|deadlift|rdl|hip\s*thrust|leg\s*press|bench|row|pulldown|lunge|calf|split\s*squat)\b/i.test(
    txt
  );
}

/**
 * Computes next-session suggested weight from the last logged weight and 1-tap RIR feedback.
 * - 3+ RIR (Too Light): clean weight bump (+5 lbs / +2 kg compound, +2.5 lbs / +1 kg isolation, +1 pin)
 * - 1–2 RIR (Just Right): keep weight steady (progress reps cleanly)
 * - 0 RIR (Max / Strain): ease slightly on heavy lifts (-2.5 lbs / -1 kg or -5 lbs over 135 lbs) so form stays crisp
 */
export function calculateRirNextSessionWeight(
  input: RirWeightAdjustmentInput
): RirWeightAdjustmentResult {
  const baseWeight = Math.max(0, Number(input.lastWeight) || 0);
  const isPin = Boolean(input.isCablePinMode);
  const unitLabel = isPin ? 'pin' : input.unit === 'kg' ? 'kg' : 'lbs';

  if (baseWeight <= 0) {
    return {
      baseWeight: 0,
      suggestedWeight: 0,
      deltaWeight: 0,
      unitLabel,
      actionType: 'hold',
      eli12Summary:
        input.rirBucket === '3+'
          ? 'Felt easy! Aim for 1 extra rep next session.'
          : input.rirBucket === '0'
          ? 'Big effort! Keep your form smooth next session.'
          : 'Great control! Repeat this target next session.'
    };
  }

  let deltaWeight = 0;
  let actionType: 'increase' | 'hold' | 'ease' = 'hold';

  if (input.rirBucket === '3+') {
    actionType = 'increase';
    if (isPin) {
      deltaWeight = 1;
    } else if (input.unit === 'kg') {
      deltaWeight = input.isCompoundOrLower ? 2 : 1;
    } else {
      deltaWeight = input.isCompoundOrLower ? 5 : 2.5;
    }
  } else if (input.rirBucket === '0') {
    actionType = 'ease';
    if (isPin) {
      deltaWeight = baseWeight > 1 ? -1 : 0;
    } else if (input.unit === 'kg') {
      deltaWeight = baseWeight >= 60 ? -2 : baseWeight > 5 ? -1 : 0;
    } else {
      deltaWeight = baseWeight >= 135 ? -5 : baseWeight > 10 ? -2.5 : 0;
    }
  } else {
    actionType = 'hold';
    deltaWeight = 0;
  }

  let suggestedWeight = Math.max(0, baseWeight + deltaWeight);
  if (isPin) {
    suggestedWeight = Math.max(1, Math.round(suggestedWeight));
  } else if (input.unit === 'kg') {
    suggestedWeight = Math.max(1, Math.round(suggestedWeight));
  } else {
    suggestedWeight = Math.round(suggestedWeight * 2) / 2;
  }

  const actualDelta = Number((suggestedWeight - baseWeight).toFixed(2));
  const unitDisplay = isPin ? (suggestedWeight === 1 ? 'Pin 1' : `Pin ${suggestedWeight}`) : `${suggestedWeight} ${unitLabel}`;

  let eli12Summary = '';
  if (actionType === 'increase' && actualDelta > 0) {
    eli12Summary = `Felt light (3+ RIR). Next session suggests ${unitDisplay} (+${actualDelta} ${unitLabel}).`;
  } else if (actionType === 'ease' && actualDelta < 0) {
    eli12Summary = `Max effort (0 RIR). Next session suggests ${unitDisplay} (${actualDelta} ${unitLabel}) for crisp form.`;
  } else {
    eli12Summary = `Just right (1–2 RIR). Next session stays at ${unitDisplay} to build steady reps.`;
  }

  return {
    baseWeight,
    suggestedWeight,
    deltaWeight: actualDelta,
    unitLabel,
    actionType,
    eli12Summary
  };
}

/**
 * Resolves a shared multi-frequency family key so exercises trained multiple times per week
 * (e.g. Calf Raises on Day 2 & Day 5, Standing Face Pulls on Day 1 & Day 4, Cable Ab Crunch daily)
 * share chronological progression while keeping Gym A vs Gym B cable tags strictly isolated.
 */
export function resolveMultiFrequencyFamilyKey(
  exId?: string | null,
  exName?: string | null,
  gymLocationTag?: string | null
): string {
  const rawId = String(exId || '').trim().toLowerCase();
  const baseId = rawId.replace(/__[a-z0-9_]+$/i, '');
  const tagFromIdMatch = /__([a-z0-9_]+)$/i.exec(rawId);
  const explicitSlug = normalizeGymLocationSlug(gymLocationTag || (tagFromIdMatch ? tagFromIdMatch[1] : ''));

  const text = `${baseId} ${String(exName || '').toLowerCase()}`;
  let family = baseId || 'ex_unknown';

  // Isolate distinct calf variations so Seated Calf Press never mixes with Standing Calf Raise
  if (/\b(sat_seated_calf|seated[\s_-]*(weighted[\s_-]*)?calf|calf[\s_-]*press|bent[- ]?knee[\s_-]*calf)\b/i.test(text)) {
    family = 'family_seated_calf_press';
  } else if (/\b(tue_calf|standing[\s_-]*(dumbbell[\s_-]*)?calf|straight[- ]?leg[\s_-]*calf)\b/i.test(text)) {
    family = 'family_standing_calf_raise';
  } else if (/\b(face\s*pull|mon_face_pull|fri_face_pull)\b/i.test(text)) {
    family = 'family_face_pull';
  } else if (/\b(cable.*ab.*crunch|cable_ab_crunch)\b/i.test(text)) {
    family = 'family_cable_ab_crunch';
  } else if (/\b(lateral\s*raise|mon_lat_raise|thu_db_lat)\b/i.test(text)) {
    // Keep dumbbell vs cable lateral raises separate when modality differs, share within same modality
    family = text.includes('cable') ? 'family_cable_lateral_raise' : 'family_db_lateral_raise';
  } else if (/\b(overhand\s*pull[- ]?ups?|day\d+_pullups|fri_pullups)\b/i.test(text)) {
    family = 'family_overhand_pullups';
  }

  return explicitSlug ? `${family}__${explicitSlug}` : family;
}

export interface RirSessionFeedbackEntry {
  rirBucket: RirEffortBucket;
  week: number;
  dayIdx: number;
  exId: string;
  canonicalId?: string;
  familyKey?: string;
  loggedAtISO: string;
  baseWeight?: number;
  unit?: 'lbs' | 'kg';
}

export interface HistoricalSetEntry {
  weight?: string | number;
  reps?: string | number;
  unit?: 'lbs' | 'kg';
  done?: boolean;
  isLogged?: boolean;
  skipped?: boolean;
  updatedAt?: number | string;
  completedAt?: number | string;
  loggedAt?: number | string;
  exName?: string;
  canonicalId?: string;
  exerciseID?: string;
  gymLocationTag?: string;
  childVariantId?: string;
  rirBucket?: RirEffortBucket;
  tooHeavy?: boolean;
  feedback?: string;
  effort?: string;
}

export interface HistoricalExerciseSessionInput {
  week?: number;
  dayIdx?: number;
  timestamp?: number | string;
  updatedAt?: number | string;
  completedAt?: number | string;
  childVariantId?: string;
  sets?: Array<HistoricalSetEntry & { setIdx?: number }>;
}

function normalizeExerciseNameForRecency(rawName?: string | null): string {
  return String(rawName || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function isSetExplicitlyTooHeavy(entry: HistoricalSetEntry | null | undefined): boolean {
  if (!entry || typeof entry !== 'object') return false;
  if (entry.tooHeavy === true) return true;
  if (entry.rirBucket === '0') return true;
  const text = `${String(entry.feedback || '')} ${String(entry.effort || '')}`.trim();
  return /\b(too[\s_-]*heavy|0\s*rir)\b/i.test(text);
}

function extractSetRirBucket(entry: HistoricalSetEntry | null | undefined): RirEffortBucket | null {
  if (!entry || typeof entry !== 'object') return null;
  if (isSetExplicitlyTooHeavy(entry)) return '0';
  if (entry.rirBucket === '0' || entry.rirBucket === '1-2' || entry.rirBucket === '3+') {
    return entry.rirBucket;
  }
  const text = `${String(entry.feedback || '')} ${String(entry.effort || '')}`.trim();
  if (/\b(too[\s_-]*light|3\+\s*rir)\b/i.test(text)) return '3+';
  if (/\b(just[\s_-]*right|1[\s–-]*2\s*rir)\b/i.test(text)) return '1-2';
  return null;
}

function parseFlexibleLogTimestampMs(entry: {
  completedAt?: number | string;
  loggedAt?: number | string;
  updatedAt?: number | string;
  timestamp?: number | string;
} | null | undefined): number {
  if (!entry || typeof entry !== 'object') return 0;
  const candidates = [entry.completedAt, entry.loggedAt, entry.updatedAt, entry.timestamp];
  let best = 0;
  for (const raw of candidates) {
    if (typeof raw === 'number' && Number.isFinite(raw) && raw > best) {
      best = raw;
    } else if (typeof raw === 'string' && raw.trim()) {
      const parsed = Date.parse(raw.trim());
      if (Number.isFinite(parsed) && parsed > best) {
        best = parsed;
      } else {
        const asNum = Number(raw.trim());
        if (Number.isFinite(asNum) && asNum > best) {
          best = asNum;
        }
      }
    }
  }
  return best;
}

function parseWorkoutLogKeyForRecency(key: string): {
  week: number;
  dayIdx: number;
  exId: string;
  setIdx: number;
} | null {
  const mBonus = /^w(\d+)_d(\d+)_ai_bonus_(.+)_(?:s)?(\d+)$/i.exec(key);
  if (mBonus) {
    return {
      week: parseInt(mBonus[1], 10),
      dayIdx: parseInt(mBonus[2], 10),
      exId: mBonus[3],
      setIdx: parseInt(mBonus[4], 10)
    };
  }
  const mBonusSlot = /^w(\d+)_d(\d+)_bonus_slot\d+_(.+)_(?:s)?(\d+)$/i.exec(key);
  if (mBonusSlot) {
    return {
      week: parseInt(mBonusSlot[1], 10),
      dayIdx: parseInt(mBonusSlot[2], 10),
      exId: mBonusSlot[3],
      setIdx: parseInt(mBonusSlot[4], 10)
    };
  }
  const mWeek = /^w(\d+)_(?:d)?(\d+)_(.+)_(?:s)?(\d+)$/i.exec(key);
  if (mWeek) {
    return {
      week: parseInt(mWeek[1], 10),
      dayIdx: parseInt(mWeek[2], 10),
      exId: mWeek[3],
      setIdx: parseInt(mWeek[4], 10)
    };
  }
  const mLegacy = /^(\d+)_(.+)_(\d+)$/i.exec(key);
  if (mLegacy) {
    return {
      week: 1,
      dayIdx: parseInt(mLegacy[1], 10),
      exId: mLegacy[2],
      setIdx: parseInt(mLegacy[3], 10)
    };
  }
  return null;
}

function selectMostRecentSessionByRecency<
  T extends { week: number; dayIdx: number; latestUpdatedAt: number }
>(sessions: readonly T[], targetWeek: number, targetDayIdx: number): T | null {
  if (!Array.isArray(sessions) || sessions.length === 0) return null;

  const isStrictlyPrior = (s: T): boolean =>
    s.week < targetWeek || (s.week === targetWeek && s.dayIdx < targetDayIdx);

  const timestamped = sessions
    .filter((s) => s.latestUpdatedAt > 0)
    .slice()
    .sort((a, b) => {
      if (b.latestUpdatedAt !== a.latestUpdatedAt) return b.latestUpdatedAt - a.latestUpdatedAt;
      const priorDiff = (isStrictlyPrior(b) ? 1 : 0) - (isStrictlyPrior(a) ? 1 : 0);
      if (priorDiff !== 0) return priorDiff;
      if (b.week !== a.week) return b.week - a.week;
      return b.dayIdx - a.dayIdx;
    });

  const untimestampedAll = sessions.filter((s) => s.latestUpdatedAt <= 0);
  const untimestampedPrior = untimestampedAll
    .filter((s) => isStrictlyPrior(s))
    .slice()
    .sort((a, b) => {
      if (b.week !== a.week) return b.week - a.week;
      return b.dayIdx - a.dayIdx;
    });

  const bestTs = timestamped[0] || null;
  const bestUnts = untimestampedPrior[0] || null;

  if (bestTs && bestUnts) {
    // Never let an older week's timestamp beat a newer week's completed session that lacks a timestamp.
    if (bestUnts.week > bestTs.week) return bestUnts;
    if (bestUnts.week === bestTs.week && isStrictlyPrior(bestTs) && bestUnts.dayIdx > bestTs.dayIdx) {
      return bestUnts;
    }
    return bestTs;
  }

  if (bestTs) return bestTs;
  if (bestUnts) return bestUnts;

  // Fallback only if every remaining session is an untimestamped future slot
  const untimestampedFallback = untimestampedAll.slice().sort((a, b) => {
    if (b.week !== a.week) return b.week - a.week;
    return b.dayIdx - a.dayIdx;
  });
  return untimestampedFallback[0] || null;
}

export interface ChronologicalCompletedSetRecord {
  setIdx: number;
  weight: number;
  reps: number;
  repsRaw: string;
  unit: 'lbs' | 'kg';
  isTooHeavy: boolean;
}

export interface ChronologicalProgressionResult {
  found: boolean;
  sourceWeek: number | null;
  sourceDayIdx: number | null;
  sourceLabel: string;
  baseWeight: number;
  suggestedWeight: number;
  reps: string;
  unit: 'lbs' | 'kg';
  rirApplied: RirEffortBucket | null;
  rirAdjustmentDelta: number;
  explanationText: string;
  /** All completed working sets from the single most recent completed session, converted to `unit` */
  completedSets: ChronologicalCompletedSetRecord[];
}

/**
 * Chronological Multi-Frequency Historical Progression Engine:
 * Scans ALL completed sessions across EVERY other (week, day) slot — including
 * earlier days in the SAME week (e.g., daily Abs), out-of-order timestamped days,
 * and all prior weeks — strictly excluding the currently viewed (week, day) slot.
 * Sorts by latest valid completion timestamp descending first, falling back to
 * highest (week, day) strictly before the current slot when timestamps are missing
 * or tied, while never letting an older timestamped week beat a newer untimestamped week.
 * Carries over the last completed working set weight & reps and respects explicit
 * "Too Heavy" feedback stored on the set or session.
 */
export function resolveMostRecentChronologicalSession(input: {
  exId: string;
  exName: string;
  canonicalId?: string | null;
  gymLocationTag?: string | null;
  currentWeek: number;
  currentDayIdx: number;
  currentSlotIdx?: number | null;
  workoutLogs: Record<string, HistoricalSetEntry> | null | undefined;
  exerciseHistory?: Record<string, HistoricalExerciseSessionInput[]> | null;
  rirFeedbackBySession?: Record<string, RirSessionFeedbackEntry> | null;
  exerciseNameById?: Record<string, string> | null;
  targetUnit?: 'lbs' | 'kg';
  isCablePinMode?: boolean;
}): ChronologicalProgressionResult | null {
  const targetWeek = Math.max(1, Math.floor(Number(input.currentWeek) || 1));
  const targetDayIdx = Math.max(0, Math.floor(Number(input.currentDayIdx) || 0));
  const hasExplicitSlotIdx =
    typeof input.currentSlotIdx === 'number' &&
    Number.isFinite(input.currentSlotIdx) &&
    input.currentSlotIdx >= 0;
  const targetSlotIdx = hasExplicitSlotIdx ? Math.floor(input.currentSlotIdx as number) : -1;

  const targetFamily = resolveMultiFrequencyFamilyKey(
    input.exId,
    input.exName,
    input.gymLocationTag
  );
  const targetRawLower = String(input.exId || '').toLowerCase();
  const targetCanonicalLower = String(input.canonicalId || '').toLowerCase();
  const targetNormName = normalizeExerciseNameForRecency(input.exName);
  const targetGymSlug = normalizeGymLocationSlug(input.gymLocationTag || '');

  interface SessionSetRecord {
    setIdx: number;
    weight: number;
    reps: string;
    unit: 'lbs' | 'kg';
    isTooHeavy: boolean;
    rirBucket: RirEffortBucket | null;
  }

  interface SessionBucket {
    week: number;
    dayIdx: number;
    exId: string;
    latestUpdatedAt: number;
    sets: SessionSetRecord[];
  }

  const buckets: Record<string, SessionBucket> = {};
  const logs = input.workoutLogs || {};

  const isExcludedCurrentSlot = (wNum: number, dNum: number): boolean => {
    if (wNum !== targetWeek) return false;
    if (dNum === targetDayIdx) return true;
    if (hasExplicitSlotIdx && dNum === targetSlotIdx) return true;
    return false;
  };

  Object.keys(logs).forEach((key) => {
    const entry = logs[key];
    if (!entry || typeof entry !== 'object') return;
    if (entry.skipped === true) return;
    const isCompleted =
      entry.done === true || (entry.done === undefined && entry.isLogged === true);
    if (!isCompleted || entry.isLogged === false) return;

    const parsedKey = parseWorkoutLogKeyForRecency(key);
    if (!parsedKey) return;

    const wNum = parsedKey.week;
    const dNum = parsedKey.dayIdx;
    const logExId = parsedKey.exId;
    const sNum = parsedKey.setIdx;

    if (isExcludedCurrentSlot(wNum, dNum)) return;

    const logExName =
      entry.exName || (input.exerciseNameById && input.exerciseNameById[logExId]) || '';
    const logGymTag = entry.gymLocationTag || null;
    const logFamily = resolveMultiFrequencyFamilyKey(logExId, logExName, logGymTag);
    const logTagMatch = /__([a-z0-9_]+)$/i.exec(logExId);
    const logGymSlug = normalizeGymLocationSlug(
      logGymTag || (logTagMatch ? logTagMatch[1] : '')
    );

    const logExIdLower = logExId.toLowerCase();
    const entryCanonLower = String(entry.canonicalId || entry.exerciseID || '').toLowerCase();

    const exactMatch =
      logExIdLower === targetRawLower ||
      (targetCanonicalLower !== '' &&
        (logExIdLower === targetCanonicalLower || entryCanonLower === targetCanonicalLower));
    const familyMatch = logFamily === targetFamily;
    const logNormName = normalizeExerciseNameForRecency(logExName);
    const normalizedNameMatch =
      targetNormName.length >= 3 &&
      logNormName === targetNormName &&
      logGymSlug === targetGymSlug;

    if (!exactMatch && !familyMatch && !normalizedNameMatch) return;

    const weightNum = parseFloat(String(entry.weight ?? ''));
    const repsStr = String(entry.reps ?? '').trim();
    if ((!Number.isFinite(weightNum) || weightNum <= 0) && repsStr === '') return;

    const entryTs = parseFlexibleLogTimestampMs(entry);
    const slotKey = `w${wNum}_d${dNum}_${logExIdLower}`;
    if (!buckets[slotKey]) {
      buckets[slotKey] = {
        week: wNum,
        dayIdx: dNum,
        exId: logExId,
        latestUpdatedAt: entryTs,
        sets: []
      };
    } else if (entryTs > buckets[slotKey].latestUpdatedAt) {
      buckets[slotKey].latestUpdatedAt = entryTs;
    }

    buckets[slotKey].sets.push({
      setIdx: sNum,
      weight: Number.isFinite(weightNum) && weightNum > 0 ? weightNum : 0,
      reps: repsStr,
      unit: entry.unit === 'kg' ? 'kg' : 'lbs',
      isTooHeavy: isSetExplicitlyTooHeavy(entry),
      rirBucket: extractSetRirBucket(entry)
    });
  });

  // Also merge structured exerciseHistory sessions if supplied (never miss synced history records)
  if (input.exerciseHistory && typeof input.exerciseHistory === 'object') {
    const historyKeys = new Set<string>();
    Object.keys(input.exerciseHistory).forEach((hk) => {
      const hkl = hk.toLowerCase();
      if (
        hkl === targetRawLower ||
        (targetCanonicalLower !== '' && hkl === targetCanonicalLower) ||
        resolveMultiFrequencyFamilyKey(hk, '', null) === targetFamily
      ) {
        historyKeys.add(hk);
      }
    });

    historyKeys.forEach((hk) => {
      const sessList = input.exerciseHistory?.[hk];
      if (!Array.isArray(sessList)) return;
      sessList.forEach((sess) => {
        if (!sess || !Array.isArray(sess.sets) || sess.sets.length === 0) return;
        const wNum = Math.max(1, Math.floor(Number(sess.week) || 1));
        const dNum = Math.max(0, Math.floor(Number(sess.dayIdx) || 0));
        if (isExcludedCurrentSlot(wNum, dNum)) return;

        // Avoid duplicating a session slot already populated from workoutLogs
        const hasLogBucketForSlot = Object.values(buckets).some(
          (b) => b.week === wNum && b.dayIdx === dNum && b.sets.length > 0
        );
        if (hasLogBucketForSlot) return;

        const sessTs = parseFlexibleLogTimestampMs(sess);
        const slotKey = `hist_w${wNum}_d${dNum}_${hk.toLowerCase()}`;
        const validSets: SessionSetRecord[] = [];
        sess.sets.forEach((st, idx) => {
          if (!st || st.skipped === true) return;
          if (st.done === false || st.isLogged === false) return;
          const weightNum = parseFloat(String(st.weight ?? ''));
          const repsStr = String(st.reps ?? '').trim();
          if ((!Number.isFinite(weightNum) || weightNum <= 0) && repsStr === '') return;
          validSets.push({
            setIdx: Number(st.setIdx) || idx + 1,
            weight: Number.isFinite(weightNum) && weightNum > 0 ? weightNum : 0,
            reps: repsStr,
            unit: st.unit === 'kg' ? 'kg' : 'lbs',
            isTooHeavy: isSetExplicitlyTooHeavy(st),
            rirBucket: extractSetRirBucket(st)
          });
        });

        if (validSets.length > 0) {
          buckets[slotKey] = {
            week: wNum,
            dayIdx: dNum,
            exId: input.exId,
            latestUpdatedAt: sessTs,
            sets: validSets
          };
        }
      });
    });
  }

  const sessions = Object.values(buckets).filter((s) => s.sets.length > 0);
  if (sessions.length === 0) return null;

  const latest = selectMostRecentSessionByRecency(sessions, targetWeek, targetDayIdx);
  if (!latest) return null;

  latest.sets.sort((a, b) => a.setIdx - b.setIdx);

  // Inspect completed working sets within the most recent session:
  // pick the last completed working set with positive weight (or last completed set for bodyweight).
  let chosenSet = latest.sets[latest.sets.length - 1];
  for (let i = latest.sets.length - 1; i >= 0; i--) {
    if (latest.sets[i].weight > 0) {
      chosenSet = latest.sets[i];
      break;
    }
  }

  // Respect explicit "Too Heavy" feedback stored on that last stepped-up working set:
  // If the user stepped up on the last set (e.g., 25 lbs -> 30 lbs) and explicitly marked it
  // "Too Heavy", do NOT carry over the higher "Too Heavy" weight — stay at the last comfortable
  // working weight from that session instead.
  let heldBackFromTooHeavyStepUp = false;
  if (chosenSet.isTooHeavy && chosenSet.weight > 0) {
    for (let i = latest.sets.length - 1; i >= 0; i--) {
      const cand = latest.sets[i];
      if (!cand.isTooHeavy && cand.weight > 0 && cand.weight < chosenSet.weight) {
        chosenSet = cand;
        heldBackFromTooHeavyStepUp = true;
        break;
      }
    }
  }

  const desiredUnit: 'lbs' | 'kg' = input.targetUnit || chosenSet.unit;
  const isFixedBarbellEx = /barbell|bench|squat|deadlift|ohp|hip\s*thrust/i.test(input.exName);
  const convertSetWeightToDesiredUnit = (w: number, setUnit: 'lbs' | 'kg'): number => {
    if (!input.isCablePinMode && w > 0 && setUnit !== desiredUnit) {
      const conv = convertWeightSmartWholeKg(w, setUnit, {
        isFixedBarbell: isFixedBarbellEx
      });
      if (conv) return conv.rounded;
    }
    return w;
  };
  const baseWeightInDesiredUnit = convertSetWeightToDesiredUnit(chosenSet.weight, chosenSet.unit);
  const completedSets: ChronologicalCompletedSetRecord[] = latest.sets.map((st) => {
    const parsedRep = parseInt(String(st.reps ?? '').trim(), 10);
    return {
      setIdx: st.setIdx,
      weight: convertSetWeightToDesiredUnit(st.weight, st.unit),
      reps: Number.isFinite(parsedRep) && parsedRep > 0 ? parsedRep : 0,
      repsRaw: st.reps,
      unit: desiredUnit,
      isTooHeavy: st.isTooHeavy
    };
  });

  // Check if RIR feedback exists for that exact source session (session map OR set-level feedback)
  const rirMap = input.rirFeedbackBySession || {};
  const candidateRirKeys = [
    `w${latest.week}_d${latest.dayIdx}_${latest.exId}`,
    `w${latest.week}_d${latest.dayIdx}_${targetFamily}`,
    `w${latest.week}_d${latest.dayIdx}_${input.exId}`
  ];
  let matchedRir: RirSessionFeedbackEntry | null = null;
  for (const rk of candidateRirKeys) {
    if (rirMap[rk] && rirMap[rk].rirBucket) {
      matchedRir = rirMap[rk];
      break;
    }
  }
  if (!matchedRir) {
    const values = Object.values(rirMap);
    matchedRir =
      values.find(
        (v) =>
          v &&
          Number(v.week) === latest.week &&
          Number(v.dayIdx) === latest.dayIdx &&
          (v.exId === latest.exId || v.familyKey === targetFamily)
      ) || null;
  }

  const sourceLabel =
    latest.week === targetWeek && latest.dayIdx < targetDayIdx
      ? `Wk ${latest.week} • Day ${latest.dayIdx + 1} (Earlier This Week)`
      : `Wk ${latest.week} • Day ${latest.dayIdx + 1}`;

  if (heldBackFromTooHeavyStepUp) {
    return {
      found: true,
      sourceWeek: latest.week,
      sourceDayIdx: latest.dayIdx,
      sourceLabel,
      baseWeight: baseWeightInDesiredUnit,
      suggestedWeight: baseWeightInDesiredUnit,
      reps: chosenSet.reps,
      unit: desiredUnit,
      rirApplied: '0',
      rirAdjustmentDelta: 0,
      explanationText: `Based on ${sourceLabel} (Too Heavy on top set): holding steady at ${baseWeightInDesiredUnit} ${input.isCablePinMode ? 'pin' : desiredUnit} for crisp form.`,
      completedSets
    };
  }

  const effectiveRirBucket: RirEffortBucket | null = chosenSet.isTooHeavy
    ? '0'
    : matchedRir
    ? matchedRir.rirBucket
    : chosenSet.rirBucket;

  if (effectiveRirBucket) {
    const rirAdj = calculateRirNextSessionWeight({
      lastWeight: baseWeightInDesiredUnit,
      unit: desiredUnit,
      rirBucket: effectiveRirBucket,
      isCablePinMode: input.isCablePinMode,
      isCompoundOrLower: isCompoundOrLowerExercise(`${input.exId} ${input.exName}`)
    });
    return {
      found: true,
      sourceWeek: latest.week,
      sourceDayIdx: latest.dayIdx,
      sourceLabel,
      baseWeight: baseWeightInDesiredUnit,
      suggestedWeight: rirAdj.suggestedWeight,
      reps: chosenSet.reps,
      unit: desiredUnit,
      rirApplied: effectiveRirBucket,
      rirAdjustmentDelta: rirAdj.deltaWeight,
      explanationText: `Based on ${sourceLabel} (${effectiveRirBucket} RIR): ${rirAdj.eli12Summary}`,
      completedSets
    };
  }

  return {
    found: true,
    sourceWeek: latest.week,
    sourceDayIdx: latest.dayIdx,
    sourceLabel,
    baseWeight: baseWeightInDesiredUnit,
    suggestedWeight: baseWeightInDesiredUnit,
    reps: chosenSet.reps,
    unit: desiredUnit,
    rirApplied: null,
    rirAdjustmentDelta: 0,
    explanationText: `Matched from your most recent session (${sourceLabel}).`,
    completedSets
  };
}

export interface CurrentSessionSetEntry extends HistoricalSetEntry {
  autoPrefilled?: boolean;
  manualEdited?: boolean;
  manualRepOverride?: boolean;
  pyramidCascaded?: boolean;
}

export interface ResolvedUnloggedSetPrefillItem {
  setIdx: number;
  weight: string;
  reps: string;
  unit: 'lbs' | 'kg';
  source: 'completed' | 'skipped' | 'manual_edit' | 'current_session_cascade' | 'latest_session' | 'baseline';
  referenceLabel: string;
  sourceWeek: number | null;
  sourceDayIdx: number | null;
  shouldOverwriteStaleLog: boolean;
}

export interface ResolvedExerciseSetPrefillsResult {
  latestSession: ChronologicalProgressionResult | null;
  sets: ResolvedUnloggedSetPrefillItem[];
}

export function isExplicitManualUnloggedEdit(
  entry: CurrentSessionSetEntry | null | undefined
): boolean {
  if (!entry || typeof entry !== 'object') return false;
  if (entry.done === true || entry.skipped === true) return false;
  return Boolean(
    entry.manualEdited === true ||
      entry.manualRepOverride === true ||
      entry.pyramidCascaded === true
  );
}

/**
 * Unified Single Source of Truth for Per-Set Unlogged Prefills (Set 1, Set 2, Set 3, ...):
 * - Consumes `resolveMostRecentChronologicalSession` once so all unlogged sets and the
 *   Target card share the exact same most-recent completed session.
 * - Carries the latest completed working set weight & reps across ALL remaining unlogged
 *   sets (even when the prior session had fewer logged sets than today's prescribed sets).
 * - Overwrites stale unlogged rows (including legacy rows where `autoPrefilled` was unset)
 *   whenever `done !== true` and `manualEdited !== true`.
 * - Strictly preserves completed sets (`done === true`) and explicit manual edits
 *   (`manualEdited: true` / `manualRepOverride: true`).
 */
export function resolveUnloggedSetPrefillsFromLatestSession(input: {
  exId: string;
  exName: string;
  canonicalId?: string | null;
  gymLocationTag?: string | null;
  currentWeek: number;
  currentDayIdx: number;
  currentSlotIdx?: number | null;
  targetSets: number;
  defaultWeight?: number | string;
  defaultReps?: number | string;
  targetUnit?: 'lbs' | 'kg';
  isCablePinMode?: boolean;
  isBodyweight?: boolean;
  isPyramidPullup?: boolean;
  workoutLogs: Record<string, CurrentSessionSetEntry> | null | undefined;
  exerciseHistory?: Record<string, HistoricalExerciseSessionInput[]> | null;
  rirFeedbackBySession?: Record<string, RirSessionFeedbackEntry> | null;
  exerciseNameById?: Record<string, string> | null;
  currentSessionEntriesBySet?: Record<number, CurrentSessionSetEntry | null | undefined> | null;
}): ResolvedExerciseSetPrefillsResult {
  const safeSets = Math.max(1, Math.floor(Number(input.targetSets) || 3));
  const unit: 'lbs' | 'kg' = input.targetUnit === 'kg' ? 'kg' : 'lbs';
  const safeWeek = Math.max(1, Math.floor(Number(input.currentWeek) || 1));
  const safeDayIdx = Math.max(0, Math.floor(Number(input.currentDayIdx) || 0));
  const safeSlotIdx =
    typeof input.currentSlotIdx === 'number' &&
    Number.isFinite(input.currentSlotIdx) &&
    input.currentSlotIdx >= 0
      ? Math.floor(input.currentSlotIdx)
      : safeDayIdx;

  const latestSession = resolveMostRecentChronologicalSession({
    exId: input.exId,
    exName: input.exName,
    canonicalId: input.canonicalId,
    gymLocationTag: input.gymLocationTag,
    currentWeek: safeWeek,
    currentDayIdx: safeDayIdx,
    currentSlotIdx: safeSlotIdx,
    workoutLogs: input.workoutLogs,
    exerciseHistory: input.exerciseHistory,
    rirFeedbackBySession: input.rirFeedbackBySession,
    exerciseNameById: input.exerciseNameById,
    targetUnit: unit,
    isCablePinMode: input.isCablePinMode
  });

  const logs = input.workoutLogs || {};
  const getTodayEntry = (s: number): CurrentSessionSetEntry | null => {
    if (
      input.currentSessionEntriesBySet &&
      Object.prototype.hasOwnProperty.call(input.currentSessionEntriesBySet, s)
    ) {
      return input.currentSessionEntriesBySet[s] || null;
    }
    const primaryKey = `w${safeWeek}_${safeSlotIdx}_${input.exId}_${s}`;
    if (logs[primaryKey]) return logs[primaryKey];
    const dayKey = `w${safeWeek}_${safeDayIdx}_${input.exId}_${s}`;
    if (logs[dayKey]) return logs[dayKey];
    if (safeWeek === 1) {
      const legacyKey = `${safeSlotIdx}_${input.exId}_${s}`;
      if (logs[legacyKey]) return logs[legacyKey];
    }
    return null;
  };

  const defaultWeightStr =
    input.isBodyweight
      ? '0'
      : input.defaultWeight !== undefined &&
          input.defaultWeight !== null &&
          String(input.defaultWeight).trim() !== ''
        ? String(input.defaultWeight).trim()
        : '';
  const defaultRepsStr =
    input.defaultReps !== undefined &&
    input.defaultReps !== null &&
    String(input.defaultReps).trim() !== ''
      ? String(input.defaultReps).trim()
      : '';

  const buildRefLabel = (sess: ChronologicalProgressionResult | null): string => {
    if (!sess || !sess.found) return '';
    const shortSource = String(sess.sourceLabel || '').replace(/\s*\(Earlier This Week\)\s*/i, '').trim();
    const wDisplay = input.isCablePinMode
      ? `Pin ${sess.baseWeight}`
      : sess.baseWeight > 0
        ? `${sess.baseWeight} ${sess.unit}`
        : '';
    const repsPart = sess.reps ? ` × ${sess.reps}` : '';
    const perfPart = wDisplay ? `${wDisplay}${repsPart}` : sess.reps ? `${sess.reps} reps` : '';
    return perfPart ? `From ${shortSource} · ${perfPart}` : `From ${shortSource}`;
  };

  const latestRefLabel = buildRefLabel(latestSession);
  const latestWeightStr =
    latestSession && latestSession.found && latestSession.suggestedWeight > 0
      ? String(latestSession.suggestedWeight)
      : defaultWeightStr;
  const latestRepsStr =
    latestSession && latestSession.found && String(latestSession.reps || '').trim() !== ''
      ? String(latestSession.reps).trim()
      : defaultRepsStr;

  const resolvedSets: ResolvedUnloggedSetPrefillItem[] = [];

  for (let s = 1; s <= safeSets; s++) {
    const existing = getTodayEntry(s);
    const isDone = Boolean(existing && existing.done === true);
    const isSkipped = Boolean(existing && existing.skipped === true && !isDone);
    const isManual = isExplicitManualUnloggedEdit(existing);

    if (isSkipped) {
      resolvedSets.push({
        setIdx: s,
        weight: '',
        reps: '',
        unit,
        source: 'skipped',
        referenceLabel: '',
        sourceWeek: null,
        sourceDayIdx: null,
        shouldOverwriteStaleLog: false
      });
      continue;
    }

    if (isDone) {
      resolvedSets.push({
        setIdx: s,
        weight:
          existing && existing.weight !== undefined && String(existing.weight).trim() !== ''
            ? String(existing.weight)
            : latestWeightStr,
        reps:
          existing && existing.reps !== undefined && String(existing.reps).trim() !== ''
            ? String(existing.reps)
            : latestRepsStr,
        unit: existing && existing.unit === 'kg' ? 'kg' : unit,
        source: 'completed',
        referenceLabel: '',
        sourceWeek: safeWeek,
        sourceDayIdx: safeDayIdx,
        shouldOverwriteStaleLog: false
      });
      continue;
    }

    if (isManual && existing) {
      const preservedWeight =
        existing.weight !== undefined && String(existing.weight).trim() !== ''
          ? String(existing.weight)
          : latestWeightStr;
      const preservedReps =
        existing.reps !== undefined && String(existing.reps).trim() !== ''
          ? String(existing.reps)
          : input.isPyramidPullup
            ? String(s)
            : latestRepsStr;
      resolvedSets.push({
        setIdx: s,
        weight: preservedWeight,
        reps: preservedReps,
        unit: existing.unit === 'kg' ? 'kg' : unit,
        source: 'manual_edit',
        referenceLabel: '',
        sourceWeek: null,
        sourceDayIdx: null,
        shouldOverwriteStaleLog: false
      });
      continue;
    }

    // Check if an earlier set in TODAY's session was completed (`done`) or manually edited (`manualEdited`)
    let priorActiveToday: CurrentSessionSetEntry | null = null;
    for (let prevS = s - 1; prevS >= 1; prevS--) {
      const cand = getTodayEntry(prevS);
      if (cand && (cand.done === true || isExplicitManualUnloggedEdit(cand))) {
        priorActiveToday = cand;
        break;
      }
    }

    if (s > 1 && priorActiveToday) {
      const cascadeWeight =
        priorActiveToday.weight !== undefined && String(priorActiveToday.weight).trim() !== ''
          ? String(priorActiveToday.weight)
          : latestWeightStr;
      const cascadeReps = input.isPyramidPullup
        ? String(s)
        : priorActiveToday.reps !== undefined && String(priorActiveToday.reps).trim() !== ''
          ? String(priorActiveToday.reps)
          : latestRepsStr;
      const existingChanged =
        Boolean(existing) &&
        (String(existing?.weight ?? '') !== cascadeWeight ||
          String(existing?.reps ?? '') !== cascadeReps ||
          existing?.autoPrefilled !== true);
      resolvedSets.push({
        setIdx: s,
        weight: cascadeWeight,
        reps: cascadeReps,
        unit,
        source: 'current_session_cascade',
        referenceLabel: latestRefLabel,
        sourceWeek: latestSession?.sourceWeek ?? null,
        sourceDayIdx: latestSession?.sourceDayIdx ?? null,
        shouldOverwriteStaleLog: existingChanged
      });
      continue;
    }

    if (latestSession && latestSession.found) {
      const targetReps = input.isPyramidPullup ? String(s) : latestRepsStr;
      const existingChanged =
        Boolean(existing) &&
        (String(existing?.weight ?? '') !== latestWeightStr ||
          String(existing?.reps ?? '') !== targetReps ||
          existing?.autoPrefilled !== true);
      resolvedSets.push({
        setIdx: s,
        weight: latestWeightStr,
        reps: targetReps,
        unit: latestSession.unit || unit,
        source: 'latest_session',
        referenceLabel: latestRefLabel,
        sourceWeek: latestSession.sourceWeek,
        sourceDayIdx: latestSession.sourceDayIdx,
        shouldOverwriteStaleLog: existingChanged
      });
      continue;
    }

    const baseReps = input.isPyramidPullup ? String(s) : defaultRepsStr;
    resolvedSets.push({
      setIdx: s,
      weight: defaultWeightStr,
      reps: baseReps,
      unit,
      source: 'baseline',
      referenceLabel: '',
      sourceWeek: null,
      sourceDayIdx: null,
      shouldOverwriteStaleLog: false
    });
  }

  return {
    latestSession,
    sets: resolvedSets
  };
}

/* ============================================================================
 * 4. TIMESTAMPED 1RM PERSONAL RECORD TRACKER
 * ============================================================================ */

export interface OneRmPrLiftOption {
  canonicalExerciseId: string;
  exerciseName: string;
  defaultWeightLbs: number;
  defaultWeightKg: number;
}

export const ONE_RM_PR_DEFAULT_LIFTS: readonly OneRmPrLiftOption[] = [
  {
    canonicalExerciseId: 'sat_deadlift',
    exerciseName: 'Barbell Deadlift',
    defaultWeightLbs: 225,
    defaultWeightKg: 100
  },
  {
    canonicalExerciseId: 'tue_squat',
    exerciseName: 'Barbell Back Squat',
    defaultWeightLbs: 185,
    defaultWeightKg: 85
  },
  {
    canonicalExerciseId: 'mon_bench',
    exerciseName: 'Barbell Bench Press',
    defaultWeightLbs: 135,
    defaultWeightKg: 60
  },
  {
    canonicalExerciseId: 'mon_ohp',
    exerciseName: 'Standing Barbell Overhead Press',
    defaultWeightLbs: 95,
    defaultWeightKg: 43
  },
  {
    canonicalExerciseId: 'sat_hip_thrust',
    exerciseName: 'Barbell Hip Thrust',
    defaultWeightLbs: 155,
    defaultWeightKg: 70
  },
  {
    canonicalExerciseId: 'day1_pullups',
    exerciseName: 'Weighted Overhand Pull-Up',
    defaultWeightLbs: 45,
    defaultWeightKg: 20
  }
] as const;

export interface PersonalRecord1RM {
  id: string;
  canonicalExerciseId: string;
  exerciseName: string;
  weightValue: number;
  unit: 'lbs' | 'kg';
  weightLbs: number;
  weightKg: number;
  performedAtISO: string;
  performedAtMs: number;
  performedAtDisplay: string;
}

export function formatOneRmTimestampDisplay(dateInput: Date | string | number): string {
  const dt = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(dt.getTime())) return 'Date recorded';
  try {
    const datePart = dt.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
    const timePart = dt.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit'
    });
    return `${datePart} · ${timePart}`;
  } catch {
    return dt.toISOString().slice(0, 16).replace('T', ' ');
  }
}

export function createTimestampedOneRmRecord(input: {
  canonicalExerciseId: string;
  exerciseName: string;
  weightValue: number;
  unit: 'lbs' | 'kg';
  performedAtMs?: number;
}): PersonalRecord1RM | null {
  const num = Number(input.weightValue);
  if (!Number.isFinite(num) || num <= 0) return null;

  const cleanUnit: 'lbs' | 'kg' = input.unit === 'kg' ? 'kg' : 'lbs';
  const cleanValue = cleanUnit === 'kg' ? Math.max(1, Math.round(num)) : Math.round(num * 2) / 2;
  const isBarbell = /barbell|bench|squat|deadlift|ohp|hip\s*thrust/i.test(input.exerciseName);

  let weightLbs = cleanValue;
  let weightKg = cleanValue;
  if (cleanUnit === 'lbs') {
    const conv = convertWeightSmartWholeKg(cleanValue, 'lbs', { isFixedBarbell: isBarbell });
    weightKg = conv ? conv.rounded : Math.max(1, Math.round(cleanValue / 2.20462));
  } else {
    const conv = convertWeightSmartWholeKg(cleanValue, 'kg', { isFixedBarbell: isBarbell });
    weightLbs = conv ? conv.rounded : Math.round(cleanValue * 2.20462);
  }

  const tsMs =
    typeof input.performedAtMs === 'number' && Number.isFinite(input.performedAtMs)
      ? input.performedAtMs
      : Date.now();
  const iso = new Date(tsMs).toISOString();

  return {
    id: `pr1rm_${tsMs}_${Math.random().toString(36).slice(2, 6)}`,
    canonicalExerciseId: String(input.canonicalExerciseId || 'custom_lift').trim(),
    exerciseName: String(input.exerciseName || 'Lift').trim(),
    weightValue: cleanValue,
    unit: cleanUnit,
    weightLbs,
    weightKg,
    performedAtISO: iso,
    performedAtMs: tsMs,
    performedAtDisplay: formatOneRmTimestampDisplay(tsMs)
  };
}

export function sortOneRmRecordsNewestFirst(
  records: readonly PersonalRecord1RM[] | null | undefined
): PersonalRecord1RM[] {
  if (!Array.isArray(records)) return [];
  return records
    .filter((r) => r && Number.isFinite(Number(r.weightValue)) && Number(r.weightValue) > 0)
    .slice()
    .sort((a, b) => {
      const timeA = Number(a.performedAtMs) || Date.parse(a.performedAtISO || '') || 0;
      const timeB = Number(b.performedAtMs) || Date.parse(b.performedAtISO || '') || 0;
      return timeB - timeA;
    });
}

export function getBestOneRmForExercise(
  records: readonly PersonalRecord1RM[] | null | undefined,
  canonicalExerciseId: string,
  exerciseName?: string
): PersonalRecord1RM | null {
  const sorted = sortOneRmRecordsNewestFirst(records);
  const cleanId = String(canonicalExerciseId || '').toLowerCase().replace(/__[a-z0-9_]+$/i, '');
  const cleanName = String(exerciseName || '').toLowerCase().trim();

  const matching = sorted.filter((r) => {
    const rId = String(r.canonicalExerciseId || '').toLowerCase().replace(/__[a-z0-9_]+$/i, '');
    const rName = String(r.exerciseName || '').toLowerCase().trim();
    return (cleanId && rId === cleanId) || (cleanName && rName === cleanName);
  });

  if (matching.length === 0) return null;
  return matching.reduce((best, cur) => (cur.weightLbs > best.weightLbs ? cur : best), matching[0]);
}

/* ============================================================================
 * 5. WARM-UP CHECKLIST STAY-EXPANDED INVARIANT
 * ============================================================================ */

export function resolveWarmupExpandedAfterItemToggle(input: {
  wasOpen: boolean;
  checkedCount: number;
  totalCount: number;
}): {
  keepOpen: boolean;
  allChecked: boolean;
  statusMessage: string;
} {
  const allChecked = input.totalCount > 0 && input.checkedCount >= input.totalCount;
  // Never auto-collapse the warm-up checklist when tapping individual drills!
  return {
    keepOpen: Boolean(input.wasOpen),
    allChecked,
    statusMessage: allChecked
      ? 'All warm-up drills checked! Tap Collapse whenever you are ready for Exercise #1.'
      : `${input.checkedCount} of ${input.totalCount} warm-up items checked.`
  };
}

/* ============================================================================
 * 6. TOTAL COMBINED DAILY MEAL WEIGHT (GRAMS) ENGINE
 * ============================================================================ */

export interface MealWeightItemLike {
  id?: string;
  name?: string;
  label?: string;
  grams?: number | string | null;
  weight?: string | null;
}

export interface MealSlotWeightInput {
  slotId: string;
  isChecked: boolean;
  items: readonly MealWeightItemLike[];
  checkedItemIds?: readonly string[];
  flexMealGrams?: number | null;
}

export interface DailyMealWeightSummary {
  totalPlannedGrams: number;
  totalLoggedGrams: number;
  sideSaladsGrams: number;
  totalCombinedTargetGrams: number;
  formattedPlannedLabel: string;
  formattedCombinedLabel: string;
  formattedLbEquivalent: string;
}

export function parseItemWeightGrams(item?: MealWeightItemLike | null): number {
  if (!item) return 0;
  const label = `${item.name || ''} ${item.label || ''}`.toLowerCase();
  // Exclude plain drinking water in shaker bottles so food weight reflects actual meals & milk/shakes
  if (/\bcold\s+water\b|\bshaker\s+bottle\b|\bplain\s+water\b/.test(label)) {
    return 0;
  }
  const direct = Number(item.grams);
  if (Number.isFinite(direct) && direct > 0) {
    return direct;
  }
  const rawWeight = String(item.weight || '');
  const m = /(\d+(?:\.\d+)?)\s*(g|grams?|ml)\b/i.exec(rawWeight);
  if (m) {
    const val = parseFloat(m[1]);
    return Number.isFinite(val) && val > 0 ? val : 0;
  }
  return 0;
}

/**
 * Calculates total combined daily meal weight in grams (planned meals + fresh side salads)
 * so the Fuel tab displays exact food volume (`g`) right beside the daily calorie target (`kcal`).
 */
export function computeTotalDailyMealWeightGrams(input: {
  mealSlots: readonly MealSlotWeightInput[];
  addedSideSalads?: readonly Pick<FreshSideSaladOption, 'weightGrams'>[];
}): DailyMealWeightSummary {
  let plannedMealGrams = 0;
  let loggedMealGrams = 0;

  for (const slot of input.mealSlots || []) {
    if (!slot) continue;
    if (typeof slot.flexMealGrams === 'number' && slot.flexMealGrams > 0) {
      plannedMealGrams += slot.flexMealGrams;
      loggedMealGrams += slot.flexMealGrams;
      continue;
    }

    const slotTotalGrams = (slot.items || []).reduce((sum, it) => sum + parseItemWeightGrams(it), 0);
    plannedMealGrams += slotTotalGrams;

    if (slot.isChecked) {
      loggedMealGrams += slotTotalGrams;
    } else if (Array.isArray(slot.checkedItemIds) && slot.checkedItemIds.length > 0) {
      const checkedSet = new Set(slot.checkedItemIds);
      for (const it of slot.items || []) {
        if (it && it.id && checkedSet.has(it.id)) {
          loggedMealGrams += parseItemWeightGrams(it);
        }
      }
    }
  }

  const sideSaladsGrams = Math.round(
    (input.addedSideSalads || []).reduce((sum, s) => sum + Math.max(0, Number(s?.weightGrams) || 0), 0)
  );

  const totalPlannedGrams = Math.round(plannedMealGrams);
  const totalCombinedTargetGrams = totalPlannedGrams + sideSaladsGrams;
  const totalLoggedGrams = Math.round(loggedMealGrams) + sideSaladsGrams;
  const lbsEq = (totalCombinedTargetGrams / 453.592).toFixed(1);

  return {
    totalPlannedGrams,
    totalLoggedGrams,
    sideSaladsGrams,
    totalCombinedTargetGrams,
    formattedPlannedLabel: `${totalPlannedGrams.toLocaleString('en-US')} g`,
    formattedCombinedLabel: `${totalCombinedTargetGrams.toLocaleString('en-US')} g`,
    formattedLbEquivalent: `${lbsEq} lb`
  };
}

/* ============================================================================
 * 7. EQUIPMENT-ACCURATE DUAL-MEDIA FORM DEMO RESOLVER
 * ============================================================================ */

export type EquipmentModality = 'barbell' | 'dumbbell' | 'cable' | 'machine' | 'bodyweight';

export interface EquipmentModalitySpec {
  modality: EquipmentModality;
  badgeLabel: string;
  setupHint: string;
}

export function inferExerciseEquipmentModality(ex?: {
  id?: string | null;
  name?: string | null;
  equipType?: string | null;
  isSwappedMachine?: boolean;
} | null): EquipmentModalitySpec {
  if (ex?.isSwappedMachine) {
    return {
      modality: 'machine',
      badgeLabel: 'Machine',
      setupHint: 'Adjust seat height and pad alignment before lifting.'
    };
  }
  const text = `${ex?.id || ''} ${ex?.name || ''} ${ex?.equipType || ''}`.toLowerCase();

  if (/\b(cable|pulley|rope|face\s*pull|pushdown|pulldown|mon_cable|thu_mid_fly|thu_oh_ext|thu_pushdown|fri_lat_row|fri_rear_row|cable_ab_crunch)\b/i.test(text)) {
    return {
      modality: 'cable',
      badgeLabel: 'Cable Stack',
      setupHint: 'Check pulley pin height and keep steady cable tension.'
    };
  }
  if (/\b(barbell|bench\s*press|back\s*squat|overhead\s*press|deadlift|hip\s*thrust|mon_bench|mon_ohp|tue_squat|sat_deadlift|sat_hip_thrust)\b/i.test(text) && !/\b(dumbbell|db)\b/i.test(text)) {
    return {
      modality: 'barbell',
      badgeLabel: 'Barbell',
      setupHint: 'Center your hands evenly on the knurling and brace your core.'
    };
  }
  if (/\b(dumbbell|db|hammer\s*curl|incline\s*dumbbell|walking\s*lunge|bulgarian\s*split|standing\s*dumbbell|tue_rdl|tue_calf|thu_inc_db|thu_flat_db|thu_db_lat|fri_inc_curl|fri_hammer)\b/i.test(text)) {
    return {
      modality: 'dumbbell',
      badgeLabel: 'Dumbbell',
      setupHint: 'Keep both dumbbells balanced and control the lowering phase.'
    };
  }
  if (/\b(machine|leg\s*ext|leg\s*curl|pec\s*deck|smith|seated\s*weighted\s*calf|tue_leg_ext|sat_leg_curl|sat_seated_calf)\b/i.test(text)) {
    return {
      modality: 'machine',
      badgeLabel: 'Machine',
      setupHint: 'Set the seat pad and pin weight smoothly before starting.'
    };
  }
  return {
    modality: 'bodyweight',
    badgeLabel: 'Bodyweight / Band',
    setupHint: 'Control your full body line and pause cleanly at each rep.'
  };
}

export interface DualMediaPresentation {
  topLoopDemo: {
    gifUrl: string;
    equipmentModality: EquipmentModality;
    equipmentBadge: string;
    patternLabel: string;
    movementCue: string;
    setupHint: string;
    isMuted: true;
  };
  expandableVideoTutorial: {
    hasCustomOverride: boolean;
    sourceLabel: string;
    videoUrl: string;
    embedUrl: string | null;
    isDirectVideo: boolean;
    toggleButtonLabel: string;
  };
}

/**
 * Resolves the Dual-Media Exercise Detail layout:
 * - TOP: Always renders the silent, equipment-accurate looping animation demo.
 * - BOTTOM: Renders an expandable "Watch Step-by-Step Video Tutorial" drawer that prioritizes
 *   the user's global `custom_video_url` override when set, otherwise embeds the verified default tutorial.
 */
export function resolveDualMediaExercisePresentation(input: {
  exercise: {
    id: string;
    exerciseID?: string;
    name: string;
    equipType?: string;
    isSwappedMachine?: boolean;
    custom_video_url?: string;
    videoUrl?: string;
  };
  customVideosByEx?: Record<string, string | undefined> | null;
  defaultVideoUrl?: string | null;
}): DualMediaPresentation {
  const { exercise, customVideosByEx, defaultVideoUrl } = input;
  const loopKey = inferMovementLoopKey(exercise);
  const loopSpec = STANDARDIZED_LOCAL_LOOP_DEMOS[loopKey];
  const equipSpec = inferExerciseEquipmentModality(exercise);

  const baseId = String(exercise.id || '').replace(/__[a-z0-9_]+$/i, '');
  const mapVal =
    (customVideosByEx &&
      (customVideosByEx[baseId] ||
        customVideosByEx[exercise.id] ||
        (exercise.exerciseID ? customVideosByEx[exercise.exerciseID] : ''))) ||
    '';
  const rawCustom = String(exercise.custom_video_url || mapVal || '').trim();
  const fallbackUrl = String(defaultVideoUrl || exercise.videoUrl || '').trim();

  let hasCustomOverride = false;
  let activeUrl = fallbackUrl;
  let embedUrl: string | null = null;
  let isDirectVideo = false;

  if (rawCustom) {
    const customYtId = extractYouTubeVideoId(rawCustom);
    if (customYtId) {
      hasCustomOverride = true;
      activeUrl = rawCustom;
      embedUrl = `https://www.youtube-nocookie.com/embed/${customYtId}?rel=0&modestbranding=1`;
    } else if (/^https?:\/\/.+\.(mp4|webm|gif)(\?.*)?$/i.test(rawCustom) || rawCustom.startsWith('/assets/')) {
      hasCustomOverride = true;
      activeUrl = rawCustom;
      embedUrl = rawCustom;
      isDirectVideo = true;
    }
  }

  if (!embedUrl && fallbackUrl) {
    const defaultYtId = extractYouTubeVideoId(fallbackUrl);
    if (defaultYtId) {
      embedUrl = `https://www.youtube-nocookie.com/embed/${defaultYtId}?rel=0&modestbranding=1`;
    }
  }

  return {
    topLoopDemo: {
      gifUrl: loopSpec.loopUrl,
      equipmentModality: equipSpec.modality,
      equipmentBadge: equipSpec.badgeLabel,
      patternLabel: `${equipSpec.badgeLabel} · ${loopSpec.patternLabel}`,
      movementCue: loopSpec.cue,
      setupHint: equipSpec.setupHint,
      isMuted: true
    },
    expandableVideoTutorial: {
      hasCustomOverride,
      sourceLabel: hasCustomOverride
        ? 'Your Custom Linked Tutorial (All Weeks)'
        : 'Step-by-Step Video Tutorial',
      videoUrl: activeUrl,
      embedUrl,
      isDirectVideo,
      toggleButtonLabel: hasCustomOverride
        ? 'Watch Your Custom Video Tutorial'
        : 'Watch Step-by-Step Video Tutorial'
    }
  };
}

export function validateAdvancedTrackingEli12Copy(): boolean {
  const sampleStrings = [
    ...RIR_FEEDBACK_OPTIONS.map((o) => `${o.label}. ${o.subLabel}.`),
    calculateRirNextSessionWeight({
      lastWeight: 135,
      unit: 'lbs',
      rirBucket: '3+',
      isCompoundOrLower: true
    }).eli12Summary,
    calculateRirNextSessionWeight({
      lastWeight: 60,
      unit: 'kg',
      rirBucket: '0',
      isCompoundOrLower: true
    }).eli12Summary,
    resolveWarmupExpandedAfterItemToggle({ wasOpen: true, checkedCount: 5, totalCount: 5 }).statusMessage
  ];
  return sampleStrings.every((txt) => validateEli12Readability(txt).passed);
}
