/**
 * Exercise Card Movement-Type Visual Differentiation & Competitor-Grounded
 * End-of-Week Wrap-Up Celebration + Next-Week Transition Engine.
 *
 * Pure, deterministic, unit-tested TypeScript module:
 * 1. Movement Family Classification (`resolveExerciseVisualProfile`):
 *    Differentiates Barbell, Dumbbell, Cable/Machine, Bodyweight, Timed Hold, and Cardio
 *    with an always-visible equipment icon, clean unboxed `·`-separated movement kicker,
 *    and subtle WCAG 2.2 AA all-around surface tint (Dark & Light) — zero thick left stripes.
 * 2. Weekly Wrap-Up Summary (`buildWeeklyWrapUpSummary`):
 *    Computes weekly total volume + week-over-week %, completed days & sets, new 1RM PRs /
 *    top lift highlight, and next-week RIR weight bumps for the Celebration Modal & inline card.
 */

import { calculateWcagContrastRatio } from './themeProvider';
import { validateEli12Readability } from './contentValidationProtocol';
import {
  calculateRirNextSessionWeight,
  isCompoundOrLowerExercise,
  isUnilateralExercise,
  type OneRmPrRecord,
  type RirEffortBucket
} from './advancedWorkoutTrackingAndNutrition';
import { isStackBasedExercise } from './deepReviewNutritionWorkoutMedia';

/* ============================================================================
 * 1. MOVEMENT-TYPE VISUAL DIFFERENTIATION ENGINE (6 FAMILIES · DARK & LIGHT AA)
 * ============================================================================ */

export type MovementFamilyKey =
  | 'barbell'
  | 'dumbbell'
  | 'cable_machine'
  | 'bodyweight'
  | 'timed_hold'
  | 'cardio';

export interface MovementFamilyThemeTokens {
  surfaceBg: string;
  surfaceBorder: string;
  iconBg: string;
  iconColor: string;
  kickerColor: string;
  titleColor: string;
}

export interface MovementFamilyPalette {
  dark: MovementFamilyThemeTokens;
  light: MovementFamilyThemeTokens;
}

/**
 * Subtle < 10% tonal surface differentiation paired with WCAG 2.2 AA (>= 4.5:1)
 * text and icon contrast in both Dark and Light modes.
 */
export const MOVEMENT_FAMILY_PALETTES: Record<MovementFamilyKey, MovementFamilyPalette> = {
  barbell: {
    dark: {
      surfaceBg: '#132033',
      surfaceBorder: '#38BDF8',
      iconBg: '#0C2D48',
      iconColor: '#7DD3FC',
      kickerColor: '#BAE6FD',
      titleColor: '#F8FAFC'
    },
    light: {
      surfaceBg: '#F0F9FF',
      surfaceBorder: '#0284C7',
      iconBg: '#E0F2FE',
      iconColor: '#0369A1',
      kickerColor: '#0C4A6E',
      titleColor: '#0F172A'
    }
  },
  dumbbell: {
    dark: {
      surfaceBg: '#181E36',
      surfaceBorder: '#818CF8',
      iconBg: '#1E2448',
      iconColor: '#C7D2FE',
      kickerColor: '#C7D2FE',
      titleColor: '#F8FAFC'
    },
    light: {
      surfaceBg: '#EEF2FF',
      surfaceBorder: '#4F46E5',
      iconBg: '#E0E7FF',
      iconColor: '#3730A3',
      kickerColor: '#312E81',
      titleColor: '#0F172A'
    }
  },
  cable_machine: {
    dark: {
      surfaceBg: '#11252C',
      surfaceBorder: '#2DD4BF',
      iconBg: '#0D3338',
      iconColor: '#5EEAD4',
      kickerColor: '#99F6E4',
      titleColor: '#F8FAFC'
    },
    light: {
      surfaceBg: '#F0FDFA',
      surfaceBorder: '#0D9488',
      iconBg: '#CCFBF1',
      iconColor: '#115E59',
      kickerColor: '#134E4A',
      titleColor: '#0F172A'
    }
  },
  bodyweight: {
    dark: {
      surfaceBg: '#1F1A34',
      surfaceBorder: '#C084FC',
      iconBg: '#2B1F4A',
      iconColor: '#E9D5FF',
      kickerColor: '#E9D5FF',
      titleColor: '#F8FAFC'
    },
    light: {
      surfaceBg: '#FAF5FF',
      surfaceBorder: '#7E22CE',
      iconBg: '#F3E8FF',
      iconColor: '#6B21A8',
      kickerColor: '#581C87',
      titleColor: '#0F172A'
    }
  },
  timed_hold: {
    dark: {
      surfaceBg: '#241D14',
      surfaceBorder: '#F59E0B',
      iconBg: '#3A280F',
      iconColor: '#FDE68A',
      kickerColor: '#FDE68A',
      titleColor: '#FEFCE8'
    },
    light: {
      surfaceBg: '#FFFBEB',
      surfaceBorder: '#B45309',
      iconBg: '#FEF3C7',
      iconColor: '#92400E',
      kickerColor: '#78350F',
      titleColor: '#0F172A'
    }
  },
  cardio: {
    dark: {
      surfaceBg: '#0F2430',
      surfaceBorder: '#22D3EE',
      iconBg: '#0C3547',
      iconColor: '#67E8F9',
      kickerColor: '#A5F3FC',
      titleColor: '#F8FAFC'
    },
    light: {
      surfaceBg: '#ECFEFF',
      surfaceBorder: '#0891B2',
      iconBg: '#CFFAFE',
      iconColor: '#155E75',
      kickerColor: '#164E63',
      titleColor: '#0F172A'
    }
  }
};

export interface ExerciseVisualProfileInput {
  id: string;
  name: string;
  equipType?: string;
  equipLabel?: string;
  isCardio?: boolean;
  isTimedHold?: boolean;
  isBodyweight?: boolean;
  isSwappedMachine?: boolean;
  isBarbell?: boolean;
}

export interface ExerciseVisualProfile {
  family: MovementFamilyKey;
  familyLabel: string;
  mechanicsLabel: string;
  patternLabel: string;
  isUnilateral: boolean;
  unboxedKickerText: string;
  cardFamilyClass: string;
  iconKey: MovementFamilyKey;
  ariaTypeSummary: string;
}

function inferPatternLabel(haystack: string, isCardio: boolean, isTimedHold: boolean): string {
  if (isCardio) return 'Conditioning';
  if (isTimedHold || /\b(plank|crunch|ab\b|abs|core|pallof|hollow|dead\s*bug)\b/i.test(haystack)) {
    return 'Core';
  }
  if (/\b(calf|calves)\b/i.test(haystack)) return 'Calves';
  if (/\b(lateral[\s_-]*raises?|overhead[\s_-]*press|ohp|shoulder|face[\s_-]*pulls?|rear[\s_-]*delt)\b/i.test(haystack)) {
    return 'Shoulders';
  }
  if (/\b(squat|deadlift|rdl|lunge|leg[\s_-]*press|leg[\s_-]*curl|leg[\s_-]*extension|glute|hip[\s_-]*thrust|bulgarian|abduction)\b/i.test(haystack)) {
    return 'Lower Body';
  }
  if (/\b(curls?|triceps?|pushdowns?|pressdowns?|skullcrushers?|hammer)\b/i.test(haystack)) {
    return 'Arms';
  }
  if (/\b(row|pulldown|pull[\s_-]*up|chin[\s_-]*up|lat|back|shrug)\b/i.test(haystack)) {
    return 'Upper Pull';
  }
  if (/\b(bench|chest|fly(?:e|es|s)?|pec|dip|push[\s_-]*up|incline[\s_-]*press)\b/i.test(haystack)) {
    return 'Upper Push';
  }
  return 'Strength';
}

export function resolveExerciseVisualProfile(
  input: ExerciseVisualProfileInput
): ExerciseVisualProfile {
  const id = String(input?.id || '');
  const name = String(input?.name || 'Exercise');
  const equipType = String(input?.equipType || '');
  const equipLabel = String(input?.equipLabel || '');
  const nameHaystack = `${id} ${name}`.toLowerCase();
  const haystack = `${id} ${name} ${equipType} ${equipLabel}`.toLowerCase();

  const isCardio = Boolean(
    input?.isCardio || /\b(bike|biking|treadmill|rowing|elliptical|stairmaster|cardio|jog|run)\b/i.test(haystack)
  );
  const isTimedHold = Boolean(
    !isCardio && (input?.isTimedHold || /\b(side[\s_-]*plank|plank|dead[\s_-]*hang|wall[\s_-]*sit|isometric|hold)\b/i.test(haystack))
  );
  const isUnilateral = Boolean(!isCardio && isUnilateralExercise({ id, name }));

  let family: MovementFamilyKey = 'barbell';
  let familyLabel = 'Barbell';

  if (isCardio) {
    family = 'cardio';
    familyLabel = 'Cardio';
  } else if (isTimedHold) {
    family = 'timed_hold';
    familyLabel = 'Timed Hold';
  } else if (
    input?.isSwappedMachine ||
    isStackBasedExercise({ id, name, equipType, isSwappedMachine: input?.isSwappedMachine }) ||
    /\b(machine|smith|leg[\s_-]*press|leg[\s_-]*curl|leg[\s_-]*extension|seated[\s_-]*calf|standing[\s_-]*calf|calf[\s_-]*raise|hack[\s_-]*squat|face[\s_-]*pulls?)\b/i.test(haystack)
  ) {
    family = 'cable_machine';
    familyLabel = /\b(cable|pulldown|pushdown|pressdown|rope|pulley|face[\s_-]*pulls?)\b/i.test(haystack)
      ? 'Cable Stack'
      : 'Machine';
  } else if (/\b(dumbbells?|db\b|kettlebells?|kb\b)\b/i.test(haystack)) {
    family = 'dumbbell';
    familyLabel = 'Dumbbell';
  } else if (
    input?.isBodyweight ||
    /\b(pull[\s-]*up|chin[\s-]*up|push[\s-]*up|bodyweight|band|dip|hanging\s*leg)\b/i.test(haystack)
  ) {
    family = 'bodyweight';
    familyLabel = /\bband\b/i.test(haystack) ? 'Resistance Band' : 'Bodyweight';
  } else if (
    input?.isBarbell ||
    /\b(barbell|bench\s*press|deadlift|back\s*squat|front\s*squat|overhead\s*press|rdl|ez[\s-]*bar)\b/i.test(haystack)
  ) {
    family = 'barbell';
    familyLabel = 'Barbell';
  } else {
    family = 'dumbbell';
    familyLabel = 'Free Weight';
  }

  const patternLabel = inferPatternLabel(nameHaystack, isCardio, isTimedHold);
  const isPureIsolationMove = /\b(curls?|pushdowns?|pressdowns?|skullcrushers?|lateral[\s_-]*raises?|face[\s_-]*pulls?|fly(?:e|es|s)?|calf[\s_-]*raises?|leg[\s_-]*extensions?)\b/i.test(
    nameHaystack
  );
  const mechanicsLabel = isCardio
    ? 'Aerobic'
    : isTimedHold
      ? 'Isometric'
      : !isPureIsolationMove && isCompoundOrLowerExercise(haystack)
        ? 'Compound'
        : 'Isolation';

  const kickerParts = [familyLabel, mechanicsLabel, patternLabel];
  if (isUnilateral) {
    kickerParts.push('1-Side');
  }

  const classMap: Record<MovementFamilyKey, string> = {
    barbell: 'ex-family-barbell',
    dumbbell: 'ex-family-dumbbell',
    cable_machine: 'ex-family-cable-machine',
    bodyweight: 'ex-family-bodyweight',
    timed_hold: 'ex-family-timed-hold',
    cardio: 'ex-family-cardio'
  };

  const unboxedKickerText = kickerParts.join(' · ');

  return {
    family,
    familyLabel,
    mechanicsLabel,
    patternLabel,
    isUnilateral,
    unboxedKickerText,
    cardFamilyClass: classMap[family],
    iconKey: family,
    ariaTypeSummary: `${familyLabel}, ${mechanicsLabel}, ${patternLabel}${isUnilateral ? ', one side at a time' : ''}`
  };
}

export function getMovementFamilyIconSvg(family: MovementFamilyKey): string {
  switch (family) {
    case 'barbell':
      return `<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 10v4"/><path d="M5 7v10"/><path d="M19 7v10"/><path d="M22 10v4"/><path d="M5 12h14"/></svg>`;
    case 'dumbbell':
      return `<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="8" width="4" height="8" rx="1"/><rect x="17" y="8" width="4" height="8" rx="1"/><path d="M7 12h10"/></svg>`;
    case 'cable_machine':
      return `<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="4" rx="1"/><rect x="4" y="10" width="16" height="4" rx="1"/><rect x="4" y="16" width="16" height="4" rx="1"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/></svg>`;
    case 'bodyweight':
      return `<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5h18"/><path d="M7 5v5"/><path d="M17 5v5"/><circle cx="12" cy="10" r="2"/><path d="M9 19l3-5 3 5"/><path d="M12 12v4"/></svg>`;
    case 'timed_hold':
      return `<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 2.5"/><path d="M9 3h6"/><path d="M12 3v2"/></svg>`;
    case 'cardio':
      return `<svg class="w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12h4l2.5-6 4 12 2.5-6H21"/></svg>`;
  }
}

export function verifyMovementFamilyWcagContrast(): {
  passed: boolean;
  minTextContrast: number;
  minIconContrast: number;
  failures: string[];
} {
  const failures: string[] = [];
  const textRatios: number[] = [];
  const iconRatios: number[] = [];

  (Object.keys(MOVEMENT_FAMILY_PALETTES) as MovementFamilyKey[]).forEach((family) => {
    const pal = MOVEMENT_FAMILY_PALETTES[family];
    (['dark', 'light'] as const).forEach((mode) => {
      const t = pal[mode];
      const titleRatio = calculateWcagContrastRatio(t.titleColor, t.surfaceBg);
      const kickerRatio = calculateWcagContrastRatio(t.kickerColor, t.surfaceBg);
      const iconRatio = calculateWcagContrastRatio(t.iconColor, t.iconBg);
      textRatios.push(titleRatio, kickerRatio);
      iconRatios.push(iconRatio);
      if (titleRatio < 4.5) failures.push(`${family}.${mode}.title (${titleRatio.toFixed(2)})`);
      if (kickerRatio < 4.5) failures.push(`${family}.${mode}.kicker (${kickerRatio.toFixed(2)})`);
      if (iconRatio < 4.5) failures.push(`${family}.${mode}.icon (${iconRatio.toFixed(2)})`);
    });
  });

  const minTextContrast = Number(Math.min(...textRatios).toFixed(2));
  const minIconContrast = Number(Math.min(...iconRatios).toFixed(2));

  return {
    passed: failures.length === 0 && minTextContrast >= 4.5 && minIconContrast >= 4.5,
    minTextContrast,
    minIconContrast,
    failures
  };
}

/* ============================================================================
 * 2. COMPETITOR-GROUNDED END-OF-WEEK WRAP-UP & NEXT-WEEK HANDOFF ENGINE
 * ============================================================================ */

export interface NextWeekRirBumpPreview {
  exId: string;
  exName: string;
  fromWeight: number;
  toWeight: number;
  deltaWeight: number;
  unitLabel: string;
  rirBucket: RirEffortBucket;
  direction: 'up' | 'ease';
  displayLine: string;
}

export interface WeeklyWrapUpSummaryInput {
  activeWeek: number;
  workoutLogs: Record<string, any>;
  rirFeedbackBySession?: Record<string, any>;
  personalRecords1RM?: readonly OneRmPrRecord[];
  dayStatuses: readonly { dayIdx: number; status: string; isRestDay?: boolean }[];
  preferredUnit?: 'lbs' | 'kg';
  nextWeekDay1Title?: string;
  exerciseNamesById?: Record<string, string>;
  cableLogModeByEx?: Record<string, string>;
  nowMs?: number;
}

export interface WeeklyWrapUpSummary {
  activeWeek: number;
  nextWeek: number;
  completedDaysCount: number;
  allSevenDaysComplete: boolean;
  totalCompletedSets: number;
  totalVolume: number;
  formattedVolume: string;
  previousWeekVolume: number;
  volumeDeltaPct: number | null;
  volumeDeltaLabel: string;
  unitLabel: 'lbs' | 'kg';
  newPrsCount: number;
  topPrLabel: string;
  topLiftHighlight: string;
  nextWeekRirBumps: NextWeekRirBumpPreview[];
  rirBumpsCount: number;
  nextWeekDay1Preview: string;
  headline: string;
  subheadline: string;
  inlineProofLine: string;
  primaryCtaLabel: string;
  secondaryCtaLabel: string;
}

function parseWeekLogKey(key: string): { week: number; exId: string; setIdx: number } | null {
  const mWeek = /^w(\d+)_(\d+)_(.+)_(\d+)$/.exec(key);
  if (mWeek) {
    return {
      week: parseInt(mWeek[1], 10),
      exId: mWeek[3],
      setIdx: parseInt(mWeek[4], 10)
    };
  }
  const mLegacy = /^(\d+)_(.+)_(\d+)$/.exec(key);
  if (mLegacy) {
    return {
      week: 1,
      exId: mLegacy[2],
      setIdx: parseInt(mLegacy[3], 10)
    };
  }
  return null;
}

function formatReadableExerciseId(exId: string, namesById?: Record<string, string>): string {
  if (namesById && namesById[exId]) return namesById[exId];
  const cleaned = String(exId || 'Exercise')
    .replace(/^(mon|tue|wed|thu|fri|sat|sun|day\d+)_/i, '')
    .replace(/_/g, ' ')
    .trim();
  if (!cleaned) return 'Exercise';
  return cleaned.replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function convertToPreferredUnit(weight: number, fromUnit: string, targetUnit: 'lbs' | 'kg'): number {
  const safeW = Number(weight) || 0;
  if (safeW <= 0) return 0;
  const src = fromUnit === 'kg' ? 'kg' : 'lbs';
  if (src === targetUnit) return safeW;
  return src === 'kg' ? safeW * 2.20462 : safeW / 2.20462;
}

export function buildWeeklyWrapUpSummary(input: WeeklyWrapUpSummaryInput): WeeklyWrapUpSummary {
  const activeWeek = Math.max(1, Math.floor(Number(input?.activeWeek) || 1));
  const nextWeek = activeWeek + 1;
  const preferredUnit: 'lbs' | 'kg' = input?.preferredUnit === 'kg' ? 'kg' : 'lbs';
  const workoutLogs = input?.workoutLogs && typeof input.workoutLogs === 'object' ? input.workoutLogs : {};
  const rirFeedback = input?.rirFeedbackBySession && typeof input.rirFeedbackBySession === 'object'
    ? input.rirFeedbackBySession
    : {};
  const namesById = input?.exerciseNamesById || {};
  const cableModes = input?.cableLogModeByEx || {};
  const nowMs = typeof input?.nowMs === 'number' ? input.nowMs : Date.now();

  const completedDaysSet = new Set<number>();
  if (Array.isArray(input?.dayStatuses)) {
    for (const d of input.dayStatuses) {
      if (d && typeof d.dayIdx === 'number' && d.dayIdx >= 0 && d.dayIdx < 7 && d.status === 'complete') {
        completedDaysSet.add(d.dayIdx);
      }
    }
  }
  const completedDaysCount = completedDaysSet.size;
  const allSevenDaysComplete = completedDaysCount === 7;

  // Deduplicate legacy Week 1 keys vs w1_ keys
  const seenWeekSetKeys = new Set<string>();
  let totalCompletedSets = 0;
  let totalVolumeRaw = 0;
  let prevWeekVolumeRaw = 0;
  const volumeByExId = new Map<string, number>();

  Object.entries(workoutLogs).forEach(([key, entry]) => {
    if (!entry || entry.done !== true) return;
    const parsed = parseWeekLogKey(key);
    if (!parsed) return;
    const dedupSig = `${parsed.week}|${parsed.exId}|${parsed.setIdx}`;
    if (seenWeekSetKeys.has(dedupSig)) return;
    seenWeekSetKeys.add(dedupSig);

    const wNum = parseFloat(String(entry.weight ?? '0')) || 0;
    const rNum = parseInt(String(entry.reps ?? '0'), 10) || 0;
    const isPin = cableModes[parsed.exId] === 'pin_plate' || entry.unit === 'pin';
    const convertedW = !isPin && wNum > 0
      ? convertToPreferredUnit(wNum, String(entry.unit || 'lbs'), preferredUnit)
      : 0;
    const setTonnage = convertedW > 0 && rNum > 0 ? convertedW * rNum : 0;

    if (parsed.week === activeWeek) {
      totalCompletedSets += 1;
      totalVolumeRaw += setTonnage;
      if (setTonnage > 0) {
        volumeByExId.set(parsed.exId, (volumeByExId.get(parsed.exId) || 0) + setTonnage);
      }
    } else if (activeWeek > 1 && parsed.week === activeWeek - 1) {
      prevWeekVolumeRaw += setTonnage;
    }
  });

  const totalVolume = Math.round(totalVolumeRaw);
  const previousWeekVolume = Math.round(prevWeekVolumeRaw);
  const formattedVolume = totalVolume > 0
    ? `${totalVolume.toLocaleString('en-US')} ${preferredUnit}`
    : `${totalCompletedSets} sets`;

  let volumeDeltaPct: number | null = null;
  let volumeDeltaLabel = activeWeek === 1 ? 'Baseline week locked in' : 'Fresh weekly record';
  if (activeWeek > 1 && previousWeekVolume > 0 && totalVolume > 0) {
    volumeDeltaPct = Math.round(((totalVolume - previousWeekVolume) / previousWeekVolume) * 100);
    if (volumeDeltaPct > 0) {
      volumeDeltaLabel = `↑ ${volumeDeltaPct}% vs Week ${activeWeek - 1}`;
    } else if (volumeDeltaPct === 0) {
      volumeDeltaLabel = `Matched Week ${activeWeek - 1}`;
    } else {
      volumeDeltaLabel = `Protected baseline (${volumeDeltaPct}% vs Week ${activeWeek - 1})`;
    }
  }

  // Top tonnage lift highlight
  let topExId = '';
  let topExVol = 0;
  volumeByExId.forEach((vol, exId) => {
    if (vol > topExVol) {
      topExVol = vol;
      topExId = exId;
    }
  });
  const topLiftHighlight = topExId
    ? `${formatReadableExerciseId(topExId, namesById)} · ${Math.round(topExVol).toLocaleString('en-US')} ${preferredUnit}`
    : `${totalCompletedSets} completed sets`;

  // New 1RM PRs logged recently (within 8 days)
  const eightDaysMs = 8 * 24 * 60 * 60 * 1000;
  const recentPrs = Array.isArray(input?.personalRecords1RM)
    ? input.personalRecords1RM.filter((pr) => {
        if (!pr || !pr.performedAtISO) return false;
        const ts = Date.parse(pr.performedAtISO);
        return Number.isFinite(ts) && Math.abs(nowMs - ts) <= eightDaysMs;
      })
    : [];
  const newPrsCount = recentPrs.length;
  const latestPr = recentPrs[0] || null;
  const topPrLabel = latestPr
    ? `${latestPr.exerciseName}: ${latestPr.weightValue} ${latestPr.unit}`
    : topLiftHighlight;

  // Extract next-week RIR weight bumps earned during activeWeek
  const bumpsByEx = new Map<string, NextWeekRirBumpPreview>();
  Object.values(rirFeedback).forEach((fb) => {
    if (!fb || Number(fb.week) !== activeWeek) return;
    const bucket = String(fb.rirBucket || '') as RirEffortBucket;
    if (bucket !== '3+' && bucket !== '0') return;
    const baseW = Number(fb.baseWeight) || 0;
    if (baseW <= 0) return;

    const exId = String(fb.exId || '');
    const exName = formatReadableExerciseId(exId, namesById);
    const fbUnit: 'lbs' | 'kg' = fb.unit === 'kg' ? 'kg' : 'lbs';
    const isPin = cableModes[exId] === 'pin_plate';
    const adj = calculateRirNextSessionWeight({
      lastWeight: baseW,
      unit: fbUnit,
      rirBucket: bucket,
      isCablePinMode: isPin,
      isCompoundOrLower: isCompoundOrLowerExercise(`${exId} ${exName}`)
    });
    if (adj.deltaWeight === 0) return;

    const sign = adj.deltaWeight > 0 ? '+' : '';
    const fromTxt = isPin ? `Pin ${adj.baseWeight}` : `${adj.baseWeight}`;
    const toTxt = isPin ? `Pin ${adj.suggestedWeight}` : `${adj.suggestedWeight} ${adj.unitLabel}`;
    const displayLine = `${exName}: ${fromTxt} → ${toTxt} (${sign}${adj.deltaWeight} ${adj.unitLabel} from ${bucket} RIR)`;

    bumpsByEx.set(exId, {
      exId,
      exName,
      fromWeight: adj.baseWeight,
      toWeight: adj.suggestedWeight,
      deltaWeight: adj.deltaWeight,
      unitLabel: adj.unitLabel,
      rirBucket: bucket,
      direction: adj.deltaWeight > 0 ? 'up' : 'ease',
      displayLine
    });
  });

  const nextWeekRirBumps = Array.from(bumpsByEx.values())
    .sort((a, b) => (a.direction === b.direction ? 0 : a.direction === 'up' ? -1 : 1))
    .slice(0, 4);

  const rirBumpsCount = nextWeekRirBumps.length;
  const nextWeekDay1Title = String(input?.nextWeekDay1Title || 'Upper Body 1 • Push & Pull');
  const nextWeekDay1Preview = `Next up: Week ${nextWeek} · Day 1 — ${nextWeekDay1Title}`;

  const headline = allSevenDaysComplete
    ? `Congrats! You Finished Week ${activeWeek}!`
    : `Great Work Finishing Week ${activeWeek}!`;

  const subheadline = allSevenDaysComplete
    ? `You closed out all 7 days and logged ${totalCompletedSets} sets. Week ${nextWeek} is lined up and ready.`
    : `You logged ${completedDaysCount} days and ${totalCompletedSets} sets this week. Keep your momentum rolling into Week ${nextWeek}.`;

  const inlineProofLine = [
    totalVolume > 0 ? `${formattedVolume} lifted` : `${totalCompletedSets} sets logged`,
    newPrsCount > 0 ? `${newPrsCount} new 1RM ${newPrsCount === 1 ? 'PR' : 'PRs'}` : null,
    rirBumpsCount > 0 ? `${rirBumpsCount} weight ${rirBumpsCount === 1 ? 'update' : 'updates'} queued for Week ${nextWeek}` : `Week ${nextWeek} Day 1 ready`
  ]
    .filter(Boolean)
    .join(' · ');

  return {
    activeWeek,
    nextWeek,
    completedDaysCount,
    allSevenDaysComplete,
    totalCompletedSets,
    totalVolume,
    formattedVolume,
    previousWeekVolume,
    volumeDeltaPct,
    volumeDeltaLabel,
    unitLabel: preferredUnit,
    newPrsCount,
    topPrLabel,
    topLiftHighlight,
    nextWeekRirBumps,
    rirBumpsCount,
    nextWeekDay1Preview,
    headline,
    subheadline,
    inlineProofLine,
    primaryCtaLabel: `Start Week ${nextWeek} (Day 1) →`,
    secondaryCtaLabel: `Stay in Week ${activeWeek}`
  };
}

export function validateCardAndWrapUpEli12Copy(): boolean {
  const sample = buildWeeklyWrapUpSummary({
    activeWeek: 2,
    workoutLogs: {
      w2_0_mon_bench_1: { weight: '135', reps: '8', unit: 'lbs', done: true },
      w1_0_mon_bench_1: { weight: '125', reps: '8', unit: 'lbs', done: true }
    },
    rirFeedbackBySession: {
      w2_d0_mon_bench: { week: 2, dayIdx: 0, exId: 'mon_bench', rirBucket: '3+', baseWeight: 135, unit: 'lbs' }
    },
    dayStatuses: [0, 1, 2, 3, 4, 5, 6].map((dayIdx) => ({ dayIdx, status: 'complete' })),
    preferredUnit: 'lbs'
  });

  const blocks = [
    sample.headline,
    sample.subheadline,
    sample.primaryCtaLabel,
    sample.secondaryCtaLabel,
    sample.nextWeekDay1Preview,
    ...sample.nextWeekRirBumps.map((b) => b.displayLine)
  ];
  return blocks.every((txt) => validateEli12Readability(txt).passed);
}
