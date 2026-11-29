/**
 * Zero-Friction Rest Day Sanctuary UX Engine (WCAG 2.2 AA & COGA Compliant)
 *
 * Grounded in Competitor UX & Behavioral Psychology:
 * - Strong & Hevy: Zero required logging on rest days ("Rest means no work").
 * - Gentler Streak: Zero-guilt, affirming recovery copy that celebrates rest as progress.
 * - Hick's Law & COGA Progressive Disclosure:
 *   1. Prominent 1-tap "Mark Rest Day Complete" shortcut button at the top of the screen.
 *   2. Clean, empty, relaxing default Rest Day view with a single "Show Optional Activities" toggle
 *      hiding Mobility & Core, Dedicated Cardio Zone, and optional Core/Abs controls.
 *   3. Zero Abs prompts on the main Rest Day screen (moved inside Optional Activities).
 *   4. Frictionless 1-tap completion: logs the day complete, displays a positive, calming success
 *      message, and hides all other workout UI elements to reinforce the "rest" state.
 */

import { calculateWcagContrastRatio } from './themeProvider';
import { validateEli12Readability } from './contentValidationProtocol';

export const MARK_REST_DAY_COMPLETE_LABEL = 'Mark Rest Day Complete';
export const SHOW_OPTIONAL_ACTIVITIES_LABEL = 'Show Optional Activities';
export const HIDE_OPTIONAL_ACTIVITIES_LABEL = 'Hide Optional Activities';

export const REST_DAY_SANCTUARY_HEADLINE = 'Today Is Your Rest Day';
export const REST_DAY_SANCTUARY_SUBTITLE =
  'Rest means no work. Your muscles repair and grow stronger while you take today off.';

export const REST_DAY_COMPLETED_BADGE = 'Rest Day Logged';
export const REST_DAY_COMPLETED_HEADLINE = 'Rest Day Complete. Enjoy Your Day Off!';
export const REST_DAY_COMPLETED_MESSAGE =
  'Great choice. Taking a full day off helps your muscles, joints, and energy bounce back stronger.';
export const REST_DAY_COMPLETED_BULLETS: readonly string[] = [
  'You are all done for today. No workouts needed.',
  'Your muscles and joints are recharging right now.',
  'Drink water, eat your meals, and get good sleep tonight.'
];
export const REST_DAY_UNDO_LABEL = 'Undo or Show Optional Activities';

export interface RestDayCompletionRecord {
  completed: boolean;
  completedAt: string;
}

export interface RestDayUiVisibilityInput {
  isRestDay: boolean;
  isRestDayCompleted: boolean;
  showOptionalActivities: boolean;
}

export interface RestDayUiVisibilityMatrix {
  showRestDaySanctuaryHero: boolean;
  showMarkRestCompleteButton: boolean;
  showRestDayCompletedCalmView: boolean;
  showOptionalActivitiesToggle: boolean;
  optionalActivitiesButtonLabel: string;
  showOptionalActivitiesFolder: boolean;
  showMainScreenAbsPrompt: boolean;
  showOptionalFolderAbsControl: boolean;
  hideAllOtherWorkoutUiElements: boolean;
}

export function getRestDayCompletionKey(week: number, dayIdx: number): string {
  const safeWeek = Math.max(1, Math.floor(Number(week) || 1));
  const safeDay = Math.max(0, Math.floor(Number(dayIdx) || 0));
  return `w${safeWeek}_d${safeDay}`;
}

export function isRestDayMarkedComplete(
  restDaysCompletedByDay: Record<string, RestDayCompletionRecord | boolean | undefined> | null | undefined,
  week: number,
  dayIdx: number
): boolean {
  if (!restDaysCompletedByDay || typeof restDaysCompletedByDay !== 'object') return false;
  const entry = restDaysCompletedByDay[getRestDayCompletionKey(week, dayIdx)];
  if (typeof entry === 'boolean') return entry;
  return Boolean(entry && entry.completed === true);
}

export function markRestDayCompleteInState<T extends Record<string, any>>(
  state: T,
  week: number,
  dayIdx: number,
  nowIso: string = new Date().toISOString()
): T {
  const key = getRestDayCompletionKey(week, dayIdx);
  const prevMap =
    state && state.restDaysCompletedByDay && typeof state.restDaysCompletedByDay === 'object'
      ? state.restDaysCompletedByDay
      : {};

  return {
    ...state,
    restDaysCompletedByDay: {
      ...prevMap,
      [key]: {
        completed: true,
        completedAt: nowIso
      }
    },
    showRestDayOptionalActivities: false,
    showRestDayMobility: false,
    openRestMobilityDrawer: false,
    openDayWorkoutPicker: false
  };
}

export function undoRestDayCompleteInState<T extends Record<string, any>>(
  state: T,
  week: number,
  dayIdx: number,
  openOptionalActivities: boolean = false
): T {
  const key = getRestDayCompletionKey(week, dayIdx);
  const nextMap = {
    ...(state && state.restDaysCompletedByDay && typeof state.restDaysCompletedByDay === 'object'
      ? state.restDaysCompletedByDay
      : {})
  };
  delete nextMap[key];

  return {
    ...state,
    restDaysCompletedByDay: nextMap,
    showRestDayOptionalActivities: Boolean(openOptionalActivities)
  };
}

export function toggleRestDayOptionalActivities(currentOpen: boolean): {
  isOpen: boolean;
  buttonLabel: string;
} {
  const nextOpen = !Boolean(currentOpen);
  return {
    isOpen: nextOpen,
    buttonLabel: nextOpen ? HIDE_OPTIONAL_ACTIVITIES_LABEL : SHOW_OPTIONAL_ACTIVITIES_LABEL
  };
}

/**
 * Computes the exact Rest Day progressive-disclosure visibility matrix:
 * - Default Rest Day: Clean, empty, relaxing card with "Mark Rest Day Complete" + "Show Optional Activities".
 *   Hides Mobility & Core, Cardio Zone, Abs question, and lifting clutter.
 * - Optional Activities Open: Reveals Mobility & Core, Cardio Zone, and optional Core/Abs inside the folder.
 * - Rest Day Completed: Displays calming success view and hides ALL other workout UI elements.
 */
export function computeRestDayUiVisibility(
  input: RestDayUiVisibilityInput
): RestDayUiVisibilityMatrix {
  if (!input.isRestDay) {
    return {
      showRestDaySanctuaryHero: false,
      showMarkRestCompleteButton: false,
      showRestDayCompletedCalmView: false,
      showOptionalActivitiesToggle: false,
      optionalActivitiesButtonLabel: SHOW_OPTIONAL_ACTIVITIES_LABEL,
      showOptionalActivitiesFolder: false,
      showMainScreenAbsPrompt: true,
      showOptionalFolderAbsControl: false,
      hideAllOtherWorkoutUiElements: false
    };
  }

  if (input.isRestDayCompleted) {
    return {
      showRestDaySanctuaryHero: false,
      showMarkRestCompleteButton: false,
      showRestDayCompletedCalmView: true,
      showOptionalActivitiesToggle: false,
      optionalActivitiesButtonLabel: SHOW_OPTIONAL_ACTIVITIES_LABEL,
      showOptionalActivitiesFolder: false,
      showMainScreenAbsPrompt: false,
      showOptionalFolderAbsControl: false,
      hideAllOtherWorkoutUiElements: true
    };
  }

  const isOptionalOpen = Boolean(input.showOptionalActivities);
  return {
    showRestDaySanctuaryHero: true,
    showMarkRestCompleteButton: true,
    showRestDayCompletedCalmView: false,
    showOptionalActivitiesToggle: true,
    optionalActivitiesButtonLabel: isOptionalOpen
      ? HIDE_OPTIONAL_ACTIVITIES_LABEL
      : SHOW_OPTIONAL_ACTIVITIES_LABEL,
    showOptionalActivitiesFolder: isOptionalOpen,
    showMainScreenAbsPrompt: false,
    showOptionalFolderAbsControl: isOptionalOpen,
    hideAllOtherWorkoutUiElements: !isOptionalOpen
  };
}

export const REST_DAY_SANCTUARY_PALETTE = {
  dark: {
    cardBg: '#0B1F2A',
    cardText: '#F0FDFA',
    cardSubtext: '#CCFBF1',
    cardBorder: '#2DD4BF',
    primaryBtnBg: '#047857',
    primaryBtnText: '#FFFFFF',
    primaryBtnBorder: '#34D399',
    optionalToggleBg: '#0F172A',
    optionalToggleText: '#E2E8F0',
    optionalToggleBorder: '#64748B',
    calmCompletedBg: '#062C24',
    calmCompletedText: '#ECFDF5',
    calmCompletedBorder: '#34D399'
  },
  light: {
    cardBg: '#F0FDFA',
    cardText: '#0E1A40',
    cardSubtext: '#134E4A',
    cardBorder: '#0D9488',
    primaryBtnBg: '#047857',
    primaryBtnText: '#FFFFFF',
    primaryBtnBorder: '#065F46',
    optionalToggleBg: '#FFFFFF',
    optionalToggleText: '#0E1A40',
    optionalToggleBorder: '#475569',
    calmCompletedBg: '#ECFDF5',
    calmCompletedText: '#064E3B',
    calmCompletedBorder: '#059669'
  }
} as const;

export function verifyRestDaySanctuaryAccessibilityAndCopy(): {
  passed: boolean;
  minTextContrast: number;
  minBorderContrast: number;
  readabilityPassed: boolean;
} {
  const dark = REST_DAY_SANCTUARY_PALETTE.dark;
  const light = REST_DAY_SANCTUARY_PALETTE.light;

  const textRatios = [
    calculateWcagContrastRatio(dark.cardText, dark.cardBg),
    calculateWcagContrastRatio(dark.cardSubtext, dark.cardBg),
    calculateWcagContrastRatio(dark.primaryBtnText, dark.primaryBtnBg),
    calculateWcagContrastRatio(dark.optionalToggleText, dark.optionalToggleBg),
    calculateWcagContrastRatio(dark.calmCompletedText, dark.calmCompletedBg),
    calculateWcagContrastRatio(light.cardText, light.cardBg),
    calculateWcagContrastRatio(light.cardSubtext, light.cardBg),
    calculateWcagContrastRatio(light.primaryBtnText, light.primaryBtnBg),
    calculateWcagContrastRatio(light.optionalToggleText, light.optionalToggleBg),
    calculateWcagContrastRatio(light.calmCompletedText, light.calmCompletedBg)
  ];

  const borderRatios = [
    calculateWcagContrastRatio(dark.cardBorder, dark.cardBg),
    calculateWcagContrastRatio(dark.optionalToggleBorder, dark.optionalToggleBg),
    calculateWcagContrastRatio(dark.calmCompletedBorder, dark.calmCompletedBg),
    calculateWcagContrastRatio(light.cardBorder, light.cardBg),
    calculateWcagContrastRatio(light.optionalToggleBorder, light.optionalToggleBg),
    calculateWcagContrastRatio(light.calmCompletedBorder, light.calmCompletedBg)
  ];

  const minTextContrast = Number(Math.min(...textRatios).toFixed(2));
  const minBorderContrast = Number(Math.min(...borderRatios).toFixed(2));

  const copyBlocks = [
    REST_DAY_SANCTUARY_HEADLINE,
    REST_DAY_SANCTUARY_SUBTITLE,
    REST_DAY_COMPLETED_HEADLINE,
    REST_DAY_COMPLETED_MESSAGE,
    ...REST_DAY_COMPLETED_BULLETS
  ];
  const readabilityPassed = copyBlocks.every((txt) => validateEli12Readability(txt).passed);

  return {
    passed: minTextContrast >= 4.5 && minBorderContrast >= 3.0 && readabilityPassed,
    minTextContrast,
    minBorderContrast,
    readabilityPassed
  };
}
