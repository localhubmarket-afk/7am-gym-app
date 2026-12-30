/**
 * Calm, Non-Blocking Set-Count Status & Post-Log Rep-Calibration Engine
 *
 * Pure, deterministic TypeScript module with zero external dependencies:
 * 1. Parses prescribed set counts and rep ranges ("8-10", "10-15", "12").
 * 2. Evaluates live set-count status across 4 calm, non-red tiers with
 *    WCAG 2.2 / COGA color + icon + plain-text pairing.
 * 3. Evaluates post-log rep calibration ONLY on completed sets (`done === true`)
 *    with valid positive reps, exempting bodyweight max-effort lifts,
 *    timed/isometric holds, and cardio entries.
 * 4. Applies an optional 1-tap next-set weight delta to the next unlogged set
 *    without touching already-logged sets or locking manual overrides.
 */

export type SetCountStatus = 'under_target' | 'on_target' | 'slightly_over' | 'high_volume';
export type CalmFeedbackTone = 'slate' | 'emerald' | 'teal' | 'amber';
export type RepCalibrationStatus =
  | 'on_target'
  | 'slightly_under'
  | 'far_under'
  | 'above_range'
  | 'extreme_high';

export interface ParsedRepRange {
  min: number;
  max: number;
  label: string;
}

export interface SetCountEvaluationInput {
  loggedSets: number;
  prescribedSets: number | string | null | undefined;
  plannedSets?: number | string | null;
  repTargetLabel?: string | number | null;
  manuallyReduced?: boolean;
}

export interface SetCountFeedback {
  status: SetCountStatus;
  tone: CalmFeedbackTone;
  icon: '○' | '✓' | '+' | 'i';
  loggedSets: number;
  prescribedSets: number;
  plannedSets: number;
  extraSets: number;
  label: string;
  headerBadgeText: string;
  quietNote: string | null;
  fatigueNotice: string | null;
  badgeClass: string;
  ariaLabel: string;
}

export interface RepCueExemptionInput {
  prescribedReps?: string | number | null;
  weight?: number | string | null;
  isBodyweight?: boolean;
  isTimedHold?: boolean;
  isCardio?: boolean;
  isPullup?: boolean;
  exerciseName?: string | null;
  exerciseId?: string | null;
  category?: string | null;
}

export interface LoggedRepFeedbackInput extends RepCueExemptionInput {
  done: boolean;
  reps: number | string | null | undefined;
  unit?: 'lbs' | 'kg' | string;
  customStep?: number | null;
  hasNextUnloggedSet: boolean;
  isPinMode?: boolean;
}

export interface LoggedRepFeedback {
  status: RepCalibrationStatus;
  tone: CalmFeedbackTone;
  icon: '✓' | 'i' | '↓' | '↑';
  showCoachingCue: boolean;
  message: string;
  suggestedDelta: number;
  canApplyNextSet: boolean;
  step: number;
  unit: 'lbs' | 'kg';
  stepLabel: string;
  rangeMin: number;
  rangeMax: number;
  rangeLabel: string;
  cueClass: string;
  ariaLabel: string;
}

export interface SetWeightLogEntry {
  weight?: string | number;
  reps?: string | number;
  unit?: 'lbs' | 'kg' | string;
  done?: boolean;
  skipped?: boolean;
  manualEdited?: boolean;
  autoPrefilled?: boolean;
  repCueAppliedDelta?: number;
  repCueAppliedTargetSet?: number;
  repCueAppliedForReps?: string;
  updatedAt?: number;
  [key: string]: unknown;
}

export interface ApplyNextSetWeightDeltaInput {
  workoutLogs: Record<string, SetWeightLogEntry | undefined>;
  sourceSetIdx: number;
  totalSets: number;
  getLogKey: (setIdx: number) => string;
  delta: number;
  unit?: 'lbs' | 'kg' | string;
  sourceBaseWeight?: number | string | null;
  sourceLoggedReps?: number | string | null;
  nowMs?: number;
}

export interface ApplyNextSetWeightDeltaResult {
  applied: boolean;
  targetSetIdx: number | null;
  targetKey: string | null;
  previousWeight: number | null;
  nextWeight: number | null;
  delta: number;
  unit: 'lbs' | 'kg';
  updatedLogs: Record<string, SetWeightLogEntry>;
}

const TIMED_HOLD_RE =
  /\b(\d+\s*(?:s|sec|secs|second|seconds|min|mins|minute|minutes)\b|\/\s*side|hold|isometric|plank|dead\s*hang|wall\s*sit)\b/i;

const CARDIO_RE =
  /\b(cardio|biking|bike|cycling|treadmill|running|run|jog|rowing|erg|elliptical|stairmaster|walk|walking|zone\s*2)\b/i;

const MAX_EFFORT_RE = /\b(max|amrap|to\s*failure|failure)\b/i;

const PULLUP_BODYWEIGHT_RE = /\b(pull[\s-]*ups?|chin[\s-]*ups?)\b/i;

const SET_BADGE_CLASSES: Record<CalmFeedbackTone, string> = {
  slate: 'set-status-pill set-status-slate border border-sky-400/35 bg-slate-800/90 text-slate-200',
  emerald: 'set-status-pill set-status-emerald border border-emerald-400/50 bg-emerald-500/15 text-emerald-200',
  teal: 'set-status-pill set-status-teal border border-teal-400/50 bg-teal-500/15 text-teal-200',
  amber: 'set-status-pill set-status-amber border border-amber-400/55 bg-amber-500/15 text-amber-200'
};

const REP_CUE_CLASSES: Record<CalmFeedbackTone, string> = {
  slate: 'rep-cue-chip rep-cue-slate border border-sky-400/40 bg-slate-900/90 text-slate-200',
  emerald: 'rep-cue-chip rep-cue-emerald border border-emerald-400/45 bg-emerald-950/60 text-emerald-200',
  teal: 'rep-cue-chip rep-cue-teal border border-teal-400/50 bg-teal-950/55 text-teal-200',
  amber: 'rep-cue-chip rep-cue-amber border border-amber-400/55 bg-amber-950/50 text-amber-200'
};

function roundWeightClean(value: number): number {
  return Math.round(value * 100) / 100;
}

function parseNonNegativeNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  const cleaned = String(value).trim().replace(/[^0-9.\-]/g, '');
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 ? num : null;
}

function parsePositiveInt(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const str = String(value).trim();
  if (!str || /[a-z]/i.test(str)) return null;
  const num = Number(str);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.floor(num);
}

export function parsePrescribedSetCount(value: unknown, fallback = 3): number {
  const safeFallback = Math.max(1, Math.floor(Number.isFinite(fallback) ? fallback : 3));
  if (typeof value === 'number' && Number.isFinite(value) && value >= 1) {
    return Math.floor(value);
  }
  if (typeof value === 'string') {
    const match = value.trim().match(/(\d+)/);
    if (match) {
      const parsed = parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed >= 1) return parsed;
    }
  }
  return safeFallback;
}

export function isTimedHoldRepSpec(raw: unknown): boolean {
  if (raw === null || raw === undefined) return false;
  const text = String(raw).trim();
  if (!text) return false;
  return TIMED_HOLD_RE.test(text);
}

export function parsePrescribedRepRange(raw: unknown): ParsedRepRange | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 1) return null;
    const single = Math.floor(raw);
    return { min: single, max: single, label: String(single) };
  }

  const text = String(raw).trim();
  if (!text) return null;
  if (isTimedHoldRepSpec(text) || MAX_EFFORT_RE.test(text)) {
    return null;
  }

  // Match range like "8-10", "8–10", "8 - 10 reps", "8 to 10"
  const rangeMatch = text.match(/(\d+)\s*(?:[-–—]|\bto\b)\s*(\d+)/i);
  if (rangeMatch) {
    const a = parseInt(rangeMatch[1], 10);
    const b = parseInt(rangeMatch[2], 10);
    if (Number.isFinite(a) && Number.isFinite(b) && a >= 1 && b >= 1) {
      const min = Math.min(a, b);
      const max = Math.max(a, b);
      return { min, max, label: min === max ? String(min) : `${min}-${max}` };
    }
  }

  // Match single numeric target like "12" or "12 reps"
  const singleMatch = text.match(/^(\d+)(?:\s*reps?)?$/i);
  if (singleMatch) {
    const single = parseInt(singleMatch[1], 10);
    if (Number.isFinite(single) && single >= 1) {
      return { min: single, max: single, label: String(single) };
    }
  }

  return null;
}

export function isExemptFromRepWeightCue(input: RepCueExemptionInput): boolean {
  if (input.isCardio) return true;
  if (input.isTimedHold) return true;

  const repText = String(input.prescribedReps ?? '').trim();
  if (repText && (isTimedHoldRepSpec(repText) || MAX_EFFORT_RE.test(repText))) {
    return true;
  }

  const identity = `${input.exerciseId ?? ''} ${input.exerciseName ?? ''} ${input.category ?? ''}`.trim();
  if (identity) {
    if (String(input.category ?? '').toLowerCase() === 'cardio' || CARDIO_RE.test(identity)) {
      return true;
    }
    if (/\b(plank|dead\s*hang|wall\s*sit|isometric)\b/i.test(identity)) {
      return true;
    }
  }

  const parsedWeight = parseNonNegativeNumber(input.weight);
  const hasAddedWeight = parsedWeight !== null && parsedWeight > 0;

  if (input.isPullup && !hasAddedWeight) {
    return true;
  }
  if (PULLUP_BODYWEIGHT_RE.test(identity) && !hasAddedWeight) {
    return true;
  }
  if (input.isBodyweight && !hasAddedWeight) {
    return true;
  }

  return false;
}

export function resolveStandardLoadStep(
  unit?: 'lbs' | 'kg' | string,
  customStep?: number | null,
  isPinMode = false
): { step: number; unit: 'lbs' | 'kg'; stepLabel: string } {
  const normalizedUnit: 'lbs' | 'kg' = String(unit || 'lbs').toLowerCase() === 'kg' ? 'kg' : 'lbs';
  if (typeof customStep === 'number' && Number.isFinite(customStep) && customStep > 0) {
    const clean = roundWeightClean(customStep);
    return {
      step: clean,
      unit: normalizedUnit,
      stepLabel: isPinMode ? `${clean} pin` : `${clean} ${normalizedUnit}`
    };
  }
  if (isPinMode) {
    return { step: 1, unit: normalizedUnit, stepLabel: '1 pin' };
  }
  const defaultStep = normalizedUnit === 'kg' ? 2.5 : 5;
  return {
    step: defaultStep,
    unit: normalizedUnit,
    stepLabel: `${defaultStep} ${normalizedUnit}`
  };
}

export function evaluateSetCountStatus(input: SetCountEvaluationInput): SetCountFeedback {
  const prescribed = parsePrescribedSetCount(input.prescribedSets, 3);
  const logged = Math.max(0, Math.floor(Number.isFinite(input.loggedSets) ? input.loggedSets : 0));
  const planned =
    input.plannedSets !== undefined && input.plannedSets !== null
      ? parsePrescribedSetCount(input.plannedSets, prescribed)
      : prescribed;
  const repSuffixRaw = String(input.repTargetLabel ?? '').trim();
  const repSuffix = repSuffixRaw ? ` • ${repSuffixRaw}` : '';
  const isManuallyReduced = Boolean(input.manuallyReduced || planned < prescribed);

  if (logged < prescribed) {
    const label = `${logged} / ${prescribed} Sets`;
    const savedCount = logged > 0 ? logged : planned;
    const quietNote = isManuallyReduced
      ? `${savedCount} ${savedCount === 1 ? 'set' : 'sets'} today — lighter volume saved`
      : null;
    return {
      status: 'under_target',
      tone: 'slate',
      icon: '○',
      loggedSets: logged,
      prescribedSets: prescribed,
      plannedSets: planned,
      extraSets: 0,
      label,
      headerBadgeText: `${label}${repSuffix}`,
      quietNote,
      fatigueNotice: null,
      badgeClass: SET_BADGE_CLASSES.slate,
      ariaLabel: `${logged} of ${prescribed} sets logged${repSuffixRaw ? `, target ${repSuffixRaw}` : ''}`
    };
  }

  if (logged === prescribed) {
    const label = `${logged} / ${prescribed} Done`;
    return {
      status: 'on_target',
      tone: 'emerald',
      icon: '✓',
      loggedSets: logged,
      prescribedSets: prescribed,
      plannedSets: planned,
      extraSets: 0,
      label,
      headerBadgeText: label,
      quietNote: null,
      fatigueNotice: null,
      badgeClass: SET_BADGE_CLASSES.emerald,
      ariaLabel: `Target complete: ${logged} of ${prescribed} sets done`
    };
  }

  const extraSets = logged - prescribed;
  const isHighVolume = logged >= 6 || logged >= prescribed * 2;
  if (isHighVolume) {
    const label = `${logged} / ${prescribed} • High Volume`;
    const fatigueNotice = 'High volume — extra sets may add fatigue faster than muscle.';
    return {
      status: 'high_volume',
      tone: 'amber',
      icon: 'i',
      loggedSets: logged,
      prescribedSets: prescribed,
      plannedSets: planned,
      extraSets,
      label,
      headerBadgeText: label,
      quietNote: null,
      fatigueNotice,
      badgeClass: SET_BADGE_CLASSES.amber,
      ariaLabel: `High volume: ${logged} of ${prescribed} planned sets logged. ${fatigueNotice}`
    };
  }

  const label = `${logged} / ${prescribed} (+${extraSets})`;
  return {
    status: 'slightly_over',
    tone: 'teal',
    icon: '+',
    loggedSets: logged,
    prescribedSets: prescribed,
    plannedSets: planned,
    extraSets,
    label,
    headerBadgeText: label,
    quietNote: null,
    fatigueNotice: null,
    badgeClass: SET_BADGE_CLASSES.teal,
    ariaLabel: `${logged} of ${prescribed} sets logged, ${extraSets} extra ${extraSets === 1 ? 'set' : 'sets'}`
  };
}

export function evaluateLoggedRepFeedback(input: LoggedRepFeedbackInput): LoggedRepFeedback | null {
  if (!input.done) return null;
  if (isExemptFromRepWeightCue(input)) return null;

  const reps = parsePositiveInt(input.reps);
  if (reps === null || reps <= 0) return null;

  const range = parsePrescribedRepRange(input.prescribedReps);
  if (!range) return null;

  const { min, max, label: rangeLabel } = range;
  const { step, unit, stepLabel } = resolveStandardLoadStep(
    input.unit,
    input.customStep,
    Boolean(input.isPinMode)
  );
  const hasNext = Boolean(input.hasNextUnloggedSet);

  if (reps >= min && reps <= max) {
    return {
      status: 'on_target',
      tone: 'emerald',
      icon: '✓',
      showCoachingCue: false,
      message: '',
      suggestedDelta: 0,
      canApplyNextSet: false,
      step,
      unit,
      stepLabel,
      rangeMin: min,
      rangeMax: max,
      rangeLabel,
      cueClass: REP_CUE_CLASSES.emerald,
      ariaLabel: `${reps} reps logged, inside target range ${rangeLabel}`
    };
  }

  const extremeHighThreshold = Math.max(25, max * 2);
  if (reps >= extremeHighThreshold) {
    const message = `Very light load — bump weight up to stay in ${rangeLabel}.`;
    return {
      status: 'extreme_high',
      tone: 'amber',
      icon: '↑',
      showCoachingCue: true,
      message,
      suggestedDelta: step,
      canApplyNextSet: hasNext,
      step,
      unit,
      stepLabel,
      rangeMin: min,
      rangeMax: max,
      rangeLabel,
      cueClass: REP_CUE_CLASSES.amber,
      ariaLabel: `Upward weight cue: ${message}`
    };
  }

  if (reps > max) {
    const message = hasNext
      ? `Strong set — ready for +${stepLabel} next set`
      : `Strong set — ready for +${stepLabel} next week`;
    return {
      status: 'above_range',
      tone: 'teal',
      icon: '↑',
      showCoachingCue: true,
      message,
      suggestedDelta: step,
      canApplyNextSet: hasNext,
      step,
      unit,
      stepLabel,
      rangeMin: min,
      rangeMax: max,
      rangeLabel,
      cueClass: REP_CUE_CLASSES.teal,
      ariaLabel: `Upward progression cue: ${message}`
    };
  }

  const isFarUnder = reps < min - 2 || (min >= 8 && reps < 5);
  if (isFarUnder) {
    const message = hasNext
      ? `Weight feels heavy — drop ${stepLabel} next set?`
      : `Weight felt heavy — consider -${stepLabel} next week`;
    return {
      status: 'far_under',
      tone: 'amber',
      icon: '↓',
      showCoachingCue: true,
      message,
      suggestedDelta: -step,
      canApplyNextSet: hasNext,
      step,
      unit,
      stepLabel,
      rangeMin: min,
      rangeMax: max,
      rangeLabel,
      cueClass: REP_CUE_CLASSES.amber,
      ariaLabel: `Downward weight cue: ${message}`
    };
  }

  const message = 'Close to range — keep weight or rest longer.';
  return {
    status: 'slightly_under',
    tone: 'slate',
    icon: 'i',
    showCoachingCue: true,
    message,
    suggestedDelta: 0,
    canApplyNextSet: false,
    step,
    unit,
    stepLabel,
    rangeMin: min,
    rangeMax: max,
    rangeLabel,
    cueClass: REP_CUE_CLASSES.slate,
    ariaLabel: `Info cue: ${message}`
  };
}

export function applyNextSetWeightDelta(
  input: ApplyNextSetWeightDeltaInput
): ApplyNextSetWeightDeltaResult {
  const normalizedUnit: 'lbs' | 'kg' = String(input.unit || 'lbs').toLowerCase() === 'kg' ? 'kg' : 'lbs';
  const updatedLogs: Record<string, SetWeightLogEntry> = {};
  for (const [key, val] of Object.entries(input.workoutLogs || {})) {
    if (val && typeof val === 'object') {
      updatedLogs[key] = { ...val };
    }
  }

  if (!Number.isFinite(input.delta) || input.delta === 0) {
    return {
      applied: false,
      targetSetIdx: null,
      targetKey: null,
      previousWeight: null,
      nextWeight: null,
      delta: 0,
      unit: normalizedUnit,
      updatedLogs
    };
  }

  const totalSets = Math.max(1, Math.floor(input.totalSets));
  const startIdx = Math.max(1, Math.floor(input.sourceSetIdx)) + 1;

  let targetSetIdx: number | null = null;
  let targetKey: string | null = null;
  for (let s = startIdx; s <= totalSets; s++) {
    const key = input.getLogKey(s);
    const entry = updatedLogs[key];
    if (!entry || (!entry.done && !entry.skipped)) {
      targetSetIdx = s;
      targetKey = key;
      break;
    }
  }

  if (targetSetIdx === null || !targetKey) {
    return {
      applied: false,
      targetSetIdx: null,
      targetKey: null,
      previousWeight: null,
      nextWeight: null,
      delta: input.delta,
      unit: normalizedUnit,
      updatedLogs
    };
  }

  const sourceKey = input.getLogKey(Math.max(1, Math.floor(input.sourceSetIdx)));
  const sourceEntry = updatedLogs[sourceKey];
  const targetEntry = updatedLogs[targetKey];

  const targetCurrentWeight = parseNonNegativeNumber(targetEntry?.weight);
  const sourceWeight = parseNonNegativeNumber(
    input.sourceBaseWeight !== undefined && input.sourceBaseWeight !== null
      ? input.sourceBaseWeight
      : sourceEntry?.weight
  );
  const baseWeight = targetCurrentWeight !== null ? targetCurrentWeight : (sourceWeight ?? 0);
  const nextWeight = Math.max(0, roundWeightClean(baseWeight + input.delta));
  const stamp = typeof input.nowMs === 'number' && Number.isFinite(input.nowMs) ? input.nowMs : Date.now();

  updatedLogs[targetKey] = {
    ...(targetEntry || {}),
    weight: String(nextWeight),
    unit: normalizedUnit,
    done: false,
    skipped: false,
    manualEdited: true,
    autoPrefilled: false,
    updatedAt: stamp
  };

  if (sourceEntry) {
    updatedLogs[sourceKey] = {
      ...sourceEntry,
      repCueAppliedDelta: input.delta,
      repCueAppliedTargetSet: targetSetIdx,
      repCueAppliedForReps:
        input.sourceLoggedReps !== undefined && input.sourceLoggedReps !== null
          ? String(input.sourceLoggedReps)
          : String(sourceEntry.reps ?? '')
    };
  }

  return {
    applied: true,
    targetSetIdx,
    targetKey,
    previousWeight: baseWeight,
    nextWeight,
    delta: input.delta,
    unit: normalizedUnit,
    updatedLogs
  };
}
