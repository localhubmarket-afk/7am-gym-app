/**
 * End-of-Week Celebration & Seamless Next-Week Momentum Engine (WCAG 2.2 AA & COGA Compliant)
 *
 * Grounded in Competitor UX & Behavioral Psychology:
 * - Fitbod, Peloton, & Sweat: Never leave users at a static dead-end after finishing the final day of a week.
 * - Peak-End Rule (Kahneman) & Goal-Gradient Effect:
 *   1. Detects when all 7 days (indices 0..6) of the active week are marked complete.
 *   2. Renders an immediate celebration + high-prominence Momentum CTA button directly below
 *      the "Rest Day Complete" message (and on completed final lifting days if schedule was swapped).
 *   3. Clear ELI12 actionable copy ("Start Week 4 →").
 *   4. Seamless 1-tap transition: unlocks/generates the next week, updates the active week tab at
 *      the top of the screen, and focuses on Day 1 of the new week.
 */

import { calculateWcagContrastRatio } from './themeProvider';
import { validateEli12Readability } from './contentValidationProtocol';

export const DAYS_IN_TRAINING_WEEK = 7;
export const UNLOCK_NEXT_WEEK_FALLBACK_LABEL = 'Unlock Next Week';

export interface WeekDayCompletionItem {
  dayIdx: number;
  isRestDay?: boolean;
  status: 'complete' | 'partial' | 'none' | string;
}

export interface EndOfWeekEvaluationInput {
  activeWeek: number;
  maxUnlockedWeek?: number;
  dayStatuses: readonly WeekDayCompletionItem[];
}

export interface EndOfWeekEvaluationResult {
  allSevenDaysComplete: boolean;
  completedDaysCount: number;
  remainingDaysCount: number;
  activeWeek: number;
  nextWeek: number;
  isNextWeekNewUnlock: boolean;
  shouldShowMomentumTransitionCta: boolean;
  primaryButtonLabel: string;
  buttonAriaLabel: string;
  celebrationBadgeText: string;
  celebrationHeadline: string;
  celebrationMessage: string;
  celebrationBullets: string[];
}

export function buildStartNextWeekButtonLabel(nextWeek: number): string {
  const safeNext = Math.max(2, Math.floor(Number(nextWeek) || 2));
  return `Start Week ${safeNext} →`;
}

/**
 * Evaluates whether all 7 days (Day 1 through Day 7) of the active week are marked complete,
 * and returns ELI12 celebration + momentum CTA metadata.
 */
export function evaluateEndOfWeekCompletion(
  input: EndOfWeekEvaluationInput
): EndOfWeekEvaluationResult {
  const safeActiveWeek = Math.max(1, Math.floor(Number(input.activeWeek) || 1));
  const nextWeek = safeActiveWeek + 1;
  const safeMaxUnlocked = Math.max(1, Math.floor(Number(input.maxUnlockedWeek) || 1));
  const isNextWeekNewUnlock = nextWeek > safeMaxUnlocked;

  const statusesByDay = new Map<number, boolean>();
  if (Array.isArray(input.dayStatuses)) {
    for (const item of input.dayStatuses) {
      if (!item || typeof item.dayIdx !== 'number') continue;
      if (item.dayIdx >= 0 && item.dayIdx < DAYS_IN_TRAINING_WEEK) {
        statusesByDay.set(item.dayIdx, item.status === 'complete');
      }
    }
  }

  let completedDaysCount = 0;
  for (let d = 0; d < DAYS_IN_TRAINING_WEEK; d++) {
    if (statusesByDay.get(d) === true) {
      completedDaysCount += 1;
    }
  }

  const allSevenDaysComplete = completedDaysCount === DAYS_IN_TRAINING_WEEK;
  const remainingDaysCount = Math.max(0, DAYS_IN_TRAINING_WEEK - completedDaysCount);
  const primaryButtonLabel = buildStartNextWeekButtonLabel(nextWeek);

  return {
    allSevenDaysComplete,
    completedDaysCount,
    remainingDaysCount,
    activeWeek: safeActiveWeek,
    nextWeek,
    isNextWeekNewUnlock,
    shouldShowMomentumTransitionCta: allSevenDaysComplete,
    primaryButtonLabel,
    buttonAriaLabel: `Unlock next week and start Week ${nextWeek}, Day 1`,
    celebrationBadgeText: `★ Week ${safeActiveWeek} Complete · 7 of 7 Days Done`,
    celebrationHeadline: `You Finished All 7 Days of Week ${safeActiveWeek}!`,
    celebrationMessage: `Awesome job this week. Week ${nextWeek} is ready to go with Day 1 lined up for you.`,
    celebrationBullets: [
      `All 7 days of Week ${safeActiveWeek} are done and saved.`,
      `Your Week ${nextWeek} plan and target weights are ready.`,
      `Tap the gold button above to open Week ${nextWeek}, Day 1.`
    ]
  };
}

/**
 * Pure state transition helper for unlocking/generating the next week and focusing on Day 1.
 * Preserves any existing logged sets if the user revisits an earlier completed week.
 */
export function transitionStateToNextWeekDayOne<T extends Record<string, any>>(
  state: T,
  fromWeek?: number
): {
  nextState: T;
  previousWeek: number;
  nextWeek: number;
  selectedDayIndex: number;
  preservedExistingNextWeekLogs: boolean;
} {
  const curWeek = Math.max(
    1,
    Math.floor(Number(fromWeek ?? state?.selectedWeek ?? state?.currentWeek ?? 1) || 1)
  );
  const nextWeek = curWeek + 1;

  const prevCompleted =
    state && state.completedWeeks && typeof state.completedWeeks === 'object'
      ? state.completedWeeks
      : {};
  const prevMaxUnlocked = Math.max(1, Math.floor(Number(state?.maxUnlockedWeek) || 1));
  const updatedMaxUnlocked = Math.max(prevMaxUnlocked, nextWeek);

  const workoutLogs =
    state && state.workoutLogs && typeof state.workoutLogs === 'object' ? state.workoutLogs : {};
  const nextWeekPrefix = `w${nextWeek}_`;
  const preservedExistingNextWeekLogs = Object.keys(workoutLogs).some(
    (k) => k.startsWith(nextWeekPrefix) && Boolean(workoutLogs[k] && workoutLogs[k].done)
  );

  const prevCustomSchedule =
    state && state.customDayScheduleByWeek && typeof state.customDayScheduleByWeek === 'object'
      ? { ...state.customDayScheduleByWeek }
      : {};
  const prevRestDays =
    state && state.weeklyRestDays && typeof state.weeklyRestDays === 'object'
      ? { ...state.weeklyRestDays }
      : { default: [5, 6] };
  const prevManualOverrides =
    state && state.manualScheduleOverrideByWeek && typeof state.manualScheduleOverrideByWeek === 'object'
      ? { ...state.manualScheduleOverrideByWeek }
      : {};

  if (!preservedExistingNextWeekLogs) {
    if (prevCustomSchedule[String(curWeek)] && !prevCustomSchedule[String(nextWeek)]) {
      prevCustomSchedule[String(nextWeek)] = JSON.parse(
        JSON.stringify(prevCustomSchedule[String(curWeek)])
      );
    }
    const curRestList = prevRestDays[String(curWeek)] || prevRestDays.default || [5, 6];
    if (!prevRestDays[String(nextWeek)] && Array.isArray(curRestList)) {
      prevRestDays[String(nextWeek)] = curRestList.slice();
    }
  }

  const nextState: T = {
    ...state,
    completedWeeks: {
      ...prevCompleted,
      [curWeek]: true
    },
    maxUnlockedWeek: updatedMaxUnlocked,
    selectedWeek: nextWeek,
    currentWeek: nextWeek,
    selectedDayIndex: 0,
    customDayScheduleByWeek: prevCustomSchedule,
    weeklyRestDays: prevRestDays,
    manualScheduleOverrideByWeek: prevManualOverrides,
    showRestDayOptionalActivities: false,
    showRestDayMobility: false,
    openRestMobilityDrawer: false,
    openDayWorkoutPicker: false,
    microStartActive: false
  };

  return {
    nextState,
    previousWeek: curWeek,
    nextWeek,
    selectedDayIndex: 0,
    preservedExistingNextWeekLogs
  };
}

/**
 * High-prominence WCAG 2.2 AA palette using Von Restorff isolation (warm championship gold CTA
 * against deep emerald/mint calm surfaces so the Start Next Week button is the #1 focal element).
 */
export const END_OF_WEEK_MOMENTUM_PALETTE = {
  dark: {
    containerBg: '#08382E',
    containerText: '#FEFCE8',
    containerSubtext: '#ECFDF5',
    containerBorder: '#FBBF24',
    ctaBg: '#FBBF24',
    ctaText: '#020617',
    ctaBorder: '#FEF08A'
  },
  light: {
    containerBg: '#FFFBEB',
    containerText: '#0F172A',
    containerSubtext: '#1E293B',
    containerBorder: '#B45309',
    ctaBg: '#F59E0B',
    ctaText: '#020617',
    ctaBorder: '#78350F'
  }
} as const;

export function verifyEndOfWeekTransitionAccessibilityAndCopy(): {
  passed: boolean;
  minTextContrast: number;
  minBorderContrast: number;
  ctaContrastDark: number;
  ctaContrastLight: number;
  readabilityPassed: boolean;
} {
  const dark = END_OF_WEEK_MOMENTUM_PALETTE.dark;
  const light = END_OF_WEEK_MOMENTUM_PALETTE.light;

  const ctaContrastDark = calculateWcagContrastRatio(dark.ctaText, dark.ctaBg);
  const ctaContrastLight = calculateWcagContrastRatio(light.ctaText, light.ctaBg);

  const textRatios = [
    calculateWcagContrastRatio(dark.containerText, dark.containerBg),
    calculateWcagContrastRatio(dark.containerSubtext, dark.containerBg),
    ctaContrastDark,
    calculateWcagContrastRatio(light.containerText, light.containerBg),
    calculateWcagContrastRatio(light.containerSubtext, light.containerBg),
    ctaContrastLight
  ];

  const borderRatios = [
    calculateWcagContrastRatio(dark.containerBorder, dark.containerBg),
    calculateWcagContrastRatio(dark.ctaBg, dark.containerBg),
    calculateWcagContrastRatio(light.containerBorder, light.containerBg),
    calculateWcagContrastRatio(light.ctaBorder, light.containerBg)
  ];

  const minTextContrast = Number(Math.min(...textRatios).toFixed(2));
  const minBorderContrast = Number(Math.min(...borderRatios).toFixed(2));

  const sampleEval = evaluateEndOfWeekCompletion({
    activeWeek: 3,
    maxUnlockedWeek: 3,
    dayStatuses: [0, 1, 2, 3, 4, 5, 6].map((dayIdx) => ({ dayIdx, status: 'complete' }))
  });

  const copyBlocks = [
    sampleEval.primaryButtonLabel,
    sampleEval.celebrationHeadline,
    sampleEval.celebrationMessage,
    ...sampleEval.celebrationBullets
  ];
  const readabilityPassed = copyBlocks.every((txt) => validateEli12Readability(txt).passed);

  return {
    passed: minTextContrast >= 4.5 && minBorderContrast >= 3.0 && readabilityPassed,
    minTextContrast,
    minBorderContrast,
    ctaContrastDark: Number(ctaContrastDark.toFixed(2)),
    ctaContrastLight: Number(ctaContrastLight.toFixed(2)),
    readabilityPassed
  };
}
