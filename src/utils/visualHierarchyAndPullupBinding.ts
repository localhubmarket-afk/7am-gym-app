/**
 * Visual Hierarchy Separation, Deterministic 6-Color Sequential Set Palette,
 * and Pull-Up Training Set Rep Data-Binding Engine (WCAG 2.2 AA).
 *
 * Pure, deterministic, offline-safe TypeScript module:
 * 1. Consecutive Same-Equipment Exercise Card Separation:
 *    Detects adjacent exercise cards sharing the same MovementFamilyKey (e.g., two
 *    Dumbbell curls or two Cable rows back-to-back) and assigns a bigger gap,
 *    thicker established-palette border, and subtle divider between them.
 * 2. Sequential Set Color Differentiation (6-Step Deterministic Order):
 *    Set 1 Sky -> Set 2 Indigo -> Set 3 Amber -> Set 4 Teal -> Set 5 Blue -> Set 6 Violet
 *    (cycling cleanly via `(setIdx - 1) % 6` for Sets 7+, so no consecutive sets ever collide).
 *    Every dark & light surface/border/badge pair is mathematically verified against WCAG 2.2 AA.
 * 3. Pull-Up Training Set Rep Data Binding:
 *    Binds unlogged Training Set inputs directly to `pullupTrainingSetReps` (e.g., 4 reps)
 *    and immediately propagates `+` / `-` header updates across all unlogged Training Sets
 *    while preserving completed (`done: true`) sets and per-set manual overrides.
 */

import { calculateWcagContrastRatio } from './themeProvider';
import type { MovementFamilyKey } from './cardDifferentiationAndWeekWrapUp';

/* ============================================================================
 * 1. CONSECUTIVE SAME-EQUIPMENT EXERCISE CARD SEPARATION
 * ============================================================================ */

export interface ConsecutiveCardSeparationInput {
  prevFamily: MovementFamilyKey | string | null | undefined;
  currentFamily: MovementFamilyKey | string | null | undefined;
  familyLabel?: string;
}

export interface ConsecutiveCardSeparationSpec {
  isSameFamilyAsPrev: boolean;
  cardExtraClass: string;
  showSubtleDivider: boolean;
  dividerClass: string;
  dataSameFamilyAttr: 'true' | 'false';
}

export function evaluateConsecutiveCardSeparation(
  input: ConsecutiveCardSeparationInput
): ConsecutiveCardSeparationSpec {
  const prev = String(input?.prevFamily || '').trim().toLowerCase();
  const curr = String(input?.currentFamily || '').trim().toLowerCase();
  const isSame = Boolean(prev && curr && prev === curr);

  return {
    isSameFamilyAsPrev: isSame,
    cardExtraClass: isSame ? 'ex-card-same-family-next' : '',
    showSubtleDivider: isSame,
    dividerClass: isSame ? `ex-card-same-family-divider ex-divider-${curr.replace(/_/g, '-')}` : '',
    dataSameFamilyAttr: isSame ? 'true' : 'false'
  };
}

export function buildSameFamilyDividerHtml(
  family: MovementFamilyKey | string,
  familyLabel?: string
): string {
  const safeFamily = String(family || 'strength').toLowerCase().replace(/[^a-z0-9_-]/g, '');
  const slug = safeFamily.replace(/_/g, '-');
  const safeLabel = String(familyLabel || 'Next Exercise')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return `<div class="ex-card-same-family-divider ex-divider-${slug}" data-same-family-divider="${safeFamily}" aria-hidden="true"><span class="ex-card-same-family-divider-line"></span><span class="ex-card-same-family-divider-tag">Next ${safeLabel}</span><span class="ex-card-same-family-divider-line"></span></div>`;
}

/* ============================================================================
 * 2. DETERMINISTIC 6-COLOR SEQUENTIAL SET PALETTE (WCAG 2.2 AA DARK & LIGHT)
 *    Confirmed Order: Set 1 Sky -> Set 2 Indigo -> Set 3 Amber ->
 *                     Set 4 Teal -> Set 5 Blue -> Set 6 Violet
 * ============================================================================ */

export interface SequentialSetColorToken {
  slot: 1 | 2 | 3 | 4 | 5 | 6;
  colorName: 'Sky' | 'Indigo' | 'Amber' | 'Teal' | 'Blue' | 'Violet';
  tierClass: string;
  badgeClass: string;
  darkBg: string;
  darkBorder: string;
  darkText: string;
  darkBadgeBg: string;
  darkBadgeText: string;
  lightBg: string;
  lightBorder: string;
  lightText: string;
  lightBadgeBg: string;
  lightBadgeText: string;
}

export const SEQUENTIAL_SET_COLOR_PALETTE: readonly SequentialSetColorToken[] = [
  {
    slot: 1,
    colorName: 'Sky',
    tierClass: 'workout-set-tier workout-set-tier-1',
    badgeClass: 'workout-set-badge workout-set-badge-1',
    darkBg: '#0C243E',
    darkBorder: '#38BDF8',
    darkText: '#E0F2FE',
    darkBadgeBg: '#E0F2FE',
    darkBadgeText: '#0C4A6E',
    lightBg: '#E0F2FE',
    lightBorder: '#0284C7',
    lightText: '#0C4A6E',
    lightBadgeBg: '#0369A1',
    lightBadgeText: '#FFFFFF'
  },
  {
    slot: 2,
    colorName: 'Indigo',
    tierClass: 'workout-set-tier workout-set-tier-2',
    badgeClass: 'workout-set-badge workout-set-badge-2',
    darkBg: '#191D42',
    darkBorder: '#818CF8',
    darkText: '#E0E7FF',
    darkBadgeBg: '#E0E7FF',
    darkBadgeText: '#312E81',
    lightBg: '#E0E7FF',
    lightBorder: '#4F46E5',
    lightText: '#312E81',
    lightBadgeBg: '#4338CA',
    lightBadgeText: '#FFFFFF'
  },
  {
    slot: 3,
    colorName: 'Amber',
    tierClass: 'workout-set-tier workout-set-tier-3',
    badgeClass: 'workout-set-badge workout-set-badge-3',
    darkBg: '#362107',
    darkBorder: '#FBBF24',
    darkText: '#FEF3C7',
    darkBadgeBg: '#FEF3C7',
    darkBadgeText: '#78350F',
    lightBg: '#FEF3C7',
    lightBorder: '#B45309',
    lightText: '#78350F',
    lightBadgeBg: '#B45309',
    lightBadgeText: '#FFFFFF'
  },
  {
    slot: 4,
    colorName: 'Teal',
    tierClass: 'workout-set-tier workout-set-tier-4',
    badgeClass: 'workout-set-badge workout-set-badge-4',
    darkBg: '#0A2E2E',
    darkBorder: '#2DD4BF',
    darkText: '#CCFBF1',
    darkBadgeBg: '#CCFBF1',
    darkBadgeText: '#134E4A',
    lightBg: '#CCFBF1',
    lightBorder: '#0D9488',
    lightText: '#134E4A',
    lightBadgeBg: '#0F766E',
    lightBadgeText: '#FFFFFF'
  },
  {
    slot: 5,
    colorName: 'Blue',
    tierClass: 'workout-set-tier workout-set-tier-5',
    badgeClass: 'workout-set-badge workout-set-badge-5',
    darkBg: '#0E2247',
    darkBorder: '#60A5FA',
    darkText: '#DBEAFE',
    darkBadgeBg: '#DBEAFE',
    darkBadgeText: '#1E3A8A',
    lightBg: '#DBEAFE',
    lightBorder: '#2563EB',
    lightText: '#1E3A8A',
    lightBadgeBg: '#1D4ED8',
    lightBadgeText: '#FFFFFF'
  },
  {
    slot: 6,
    colorName: 'Violet',
    tierClass: 'workout-set-tier workout-set-tier-6',
    badgeClass: 'workout-set-badge workout-set-badge-6',
    darkBg: '#241542',
    darkBorder: '#C084FC',
    darkText: '#F3E8FF',
    darkBadgeBg: '#F3E8FF',
    darkBadgeText: '#4C1D95',
    lightBg: '#F3E8FF',
    lightBorder: '#7E22CE',
    lightText: '#4C1D95',
    lightBadgeBg: '#6D28D9',
    lightBadgeText: '#FFFFFF'
  }
] as const;

export interface ResolvedSequentialSetVisual {
  status: 'done' | 'skipped' | 'unlogged';
  slot: 1 | 2 | 3 | 4 | 5 | 6 | 0;
  colorName: string;
  tierClass: string;
  badgeClass: string;
  darkBorder: string;
  lightBorder: string;
}

export function resolveSequentialSetVisualSpec(input: {
  setIndex: number;
  isDone?: boolean;
  isSkipped?: boolean;
}): ResolvedSequentialSetVisual {
  if (input?.isDone) {
    return {
      status: 'done',
      slot: 0,
      colorName: 'Emerald',
      tierClass: 'workout-set-tier workout-set-tier-done',
      badgeClass: 'workout-set-badge workout-set-badge-done',
      darkBorder: '#34D399',
      lightBorder: '#059669'
    };
  }
  if (input?.isSkipped) {
    return {
      status: 'skipped',
      slot: 0,
      colorName: 'Slate',
      tierClass: 'workout-set-tier workout-set-tier-skipped',
      badgeClass: 'workout-set-badge workout-set-badge-skipped',
      darkBorder: '#9CA3AF',
      lightBorder: '#475569'
    };
  }

  const safeIdx = Math.max(1, Math.floor(Number(input?.setIndex) || 1));
  const paletteIdx = (safeIdx - 1) % SEQUENTIAL_SET_COLOR_PALETTE.length;
  const token = SEQUENTIAL_SET_COLOR_PALETTE[paletteIdx];

  return {
    status: 'unlogged',
    slot: token.slot,
    colorName: token.colorName,
    tierClass: token.tierClass,
    badgeClass: token.badgeClass,
    darkBorder: token.darkBorder,
    lightBorder: token.lightBorder
  };
}

export function verifySequentialSetPaletteWcagContrast(): {
  passed: boolean;
  minTextContrast: number;
  minBadgeContrast: number;
  minBorderContrast: number;
  failures: string[];
} {
  const failures: string[] = [];
  const textRatios: number[] = [];
  const badgeRatios: number[] = [];
  const borderRatios: number[] = [];

  for (const token of SEQUENTIAL_SET_COLOR_PALETTE) {
    const darkText = calculateWcagContrastRatio(token.darkText, token.darkBg);
    const lightText = calculateWcagContrastRatio(token.lightText, token.lightBg);
    const darkBadge = calculateWcagContrastRatio(token.darkBadgeText, token.darkBadgeBg);
    const lightBadge = calculateWcagContrastRatio(token.lightBadgeText, token.lightBadgeBg);
    const darkBorder = calculateWcagContrastRatio(token.darkBorder, token.darkBg);
    const lightBorder = calculateWcagContrastRatio(token.lightBorder, token.lightBg);

    textRatios.push(darkText, lightText);
    badgeRatios.push(darkBadge, lightBadge);
    borderRatios.push(darkBorder, lightBorder);

    if (darkText < 4.5) failures.push(`slot${token.slot}.darkText (${darkText.toFixed(2)})`);
    if (lightText < 4.5) failures.push(`slot${token.slot}.lightText (${lightText.toFixed(2)})`);
    if (darkBadge < 4.5) failures.push(`slot${token.slot}.darkBadge (${darkBadge.toFixed(2)})`);
    if (lightBadge < 4.5) failures.push(`slot${token.slot}.lightBadge (${lightBadge.toFixed(2)})`);
    if (darkBorder < 3.0) failures.push(`slot${token.slot}.darkBorder (${darkBorder.toFixed(2)})`);
    if (lightBorder < 3.0) failures.push(`slot${token.slot}.lightBorder (${lightBorder.toFixed(2)})`);
  }

  const minTextContrast = Number(Math.min(...textRatios).toFixed(2));
  const minBadgeContrast = Number(Math.min(...badgeRatios).toFixed(2));
  const minBorderContrast = Number(Math.min(...borderRatios).toFixed(2));

  return {
    passed:
      failures.length === 0 &&
      minTextContrast >= 4.5 &&
      minBadgeContrast >= 4.5 &&
      minBorderContrast >= 3.0,
    minTextContrast,
    minBadgeContrast,
    minBorderContrast,
    failures
  };
}

/* ============================================================================
 * 3. PULL-UP TRAINING SET REP DATA BINDING & IMMEDIATE SYNC
 * ============================================================================ */

export interface PullupTrainingSetCheckInput {
  dayNum: number;
  day5SelectedSessionNum?: number;
}

/**
 * Returns true when a Pull-Up session uses "Your Training Set Reps"
 * (Day 3: Three Grips Training Sets, Day 4: Max Number of Training Sets,
 * or Day 5 when repeating Day 3 or Day 4).
 */
export function isTrainingSetPullupSession(input: PullupTrainingSetCheckInput): boolean {
  const dayNum = Math.floor(Number(input?.dayNum) || 0);
  if (dayNum === 3 || dayNum === 4) return true;
  if (dayNum === 5) {
    const sel = Math.floor(Number(input?.day5SelectedSessionNum) || 0);
    return sel === 3 || sel === 4;
  }
  return false;
}

export interface PullupEntryLike {
  reps?: string | number | null;
  weight?: string | number | null;
  done?: boolean;
  skipped?: boolean;
  manualRepOverride?: boolean;
  autoPrefilled?: boolean;
  pyramidCascaded?: boolean;
  unit?: string;
}

export interface ResolveBoundPullupRepsInput {
  dayNum: number;
  setIndex: number;
  trainingSetReps: number;
  isPyramidSession: boolean;
  isTrainingSetSession: boolean;
  savedEntry?: PullupEntryLike | null;
}

/**
 * Computes the exact rep string to bind into a Pull-Up set's rep input `value`.
 * - Completed (`done: true`) sets ALWAYS keep their logged reps.
 * - Skipped (`skipped: true`) sets stay blank.
 * - Unlogged Training Set sessions bind directly to `trainingSetReps` (e.g., "4"),
 *   unless the user explicitly manually overrode that individual set (`manualRepOverride: true`).
 *   This guarantees stale/accidental unlogged values like "1" never override the header's "4 reps".
 * - Pyramid sessions keep strict `1, 2, 3, ...` progression unless saved.
 */
export function resolveBoundPullupSetReps(input: ResolveBoundPullupRepsInput): string {
  const safeSet = Math.max(1, Math.floor(Number(input?.setIndex) || 1));
  const safeTarget = Math.max(1, Math.min(30, Math.floor(Number(input?.trainingSetReps) || 3)));
  const entry = input?.savedEntry || null;
  const rawSaved =
    entry && entry.reps !== undefined && entry.reps !== null ? String(entry.reps).trim() : '';

  if (entry && entry.skipped) {
    return '';
  }

  if (entry && entry.done) {
    if (rawSaved !== '') return rawSaved;
    if (input.isPyramidSession) return String(safeSet);
    if (input.isTrainingSetSession) return String(safeTarget);
    return '';
  }

  if (input.isTrainingSetSession) {
    if (entry && entry.manualRepOverride && rawSaved !== '') {
      return rawSaved;
    }
    return String(safeTarget);
  }

  if (input.isPyramidSession) {
    if (entry && (entry.manualRepOverride || entry.pyramidCascaded) && rawSaved !== '') {
      return rawSaved;
    }
    return String(safeSet);
  }

  if (rawSaved !== '') {
    return rawSaved;
  }

  return '';
}

export interface TrainingSessionSyncTarget {
  dayNum: number;
  dayIdx: number;
  exId: string;
  setsCount: number;
}

export interface SyncTrainingSetRepsInput {
  week: number;
  trainingSetReps: number;
  workoutLogs: Record<string, any>;
  pullupLogs: Record<string, any>;
  trainingSessions: readonly TrainingSessionSyncTarget[];
}

export interface SyncTrainingSetRepsResult {
  updatedSetCount: number;
  preservedDoneCount: number;
  targetRepsStr: string;
}

/**
 * Immediately updates every unlogged (`!done && !skipped`) set across all Training Set
 * Pull-Up sessions in the active week to the new `trainingSetReps` target, clearing any
 * prior per-set manual override on those unlogged sets while strictly preserving every
 * completed (`done: true`) or skipped set.
 */
export function syncTrainingSetRepsAcrossUnloggedPullups(
  input: SyncTrainingSetRepsInput
): SyncTrainingSetRepsResult {
  const week = Math.max(1, Math.floor(Number(input?.week) || 1));
  const targetReps = Math.max(1, Math.min(30, Math.floor(Number(input?.trainingSetReps) || 3)));
  const targetRepsStr = String(targetReps);
  const workoutLogs = input?.workoutLogs || {};
  const pullupLogs = input?.pullupLogs || {};

  let updatedSetCount = 0;
  let preservedDoneCount = 0;

  for (const session of input?.trainingSessions || []) {
    const setsCount = Math.max(1, Math.min(12, Math.floor(Number(session.setsCount) || 5)));
    const pSlotIdx = Math.max(0, Math.floor(Number(session.dayNum) || 1) - 1);

    for (let s = 1; s <= setsCount; s++) {
      const wSlotKey = `w${week}_${pSlotIdx}_${session.exId}_${s}`;
      const wCalKey = `w${week}_${session.dayIdx}_${session.exId}_${s}`;
      const wLegacySlotKey = `${pSlotIdx}_${session.exId}_${s}`;
      const uWeekKey = `w${week}_day_${session.dayNum}_set_${s}`;
      const uLegacyKey = `day_${session.dayNum}_set_${s}`;

      const prevW =
        workoutLogs[wSlotKey] ||
        workoutLogs[wCalKey] ||
        (week === 1 ? workoutLogs[wLegacySlotKey] : null) ||
        null;
      const prevU =
        pullupLogs[uWeekKey] || (week === 1 ? pullupLogs[uLegacyKey] : null) || null;

      const isDone = Boolean((prevW && prevW.done) || (prevU && prevU.done));
      const isSkipped = Boolean((prevW && prevW.skipped) || (prevU && prevU.skipped));

      if (isDone) {
        preservedDoneCount += 1;
        continue;
      }
      if (isSkipped) {
        continue;
      }

      const nextWeight =
        prevW && prevW.weight !== undefined && prevW.weight !== ''
          ? prevW.weight
          : prevU && prevU.weight !== undefined && prevU.weight !== ''
            ? prevU.weight
            : '0';
      const nextUnit = (prevW && prevW.unit) || 'lbs';

      const nextWRecord = {
        ...(prevW || {}),
        weight: nextWeight,
        reps: targetRepsStr,
        done: false,
        skipped: false,
        manualRepOverride: false,
        unit: nextUnit
      };

      const nextURecord = {
        ...(prevU || {}),
        weight: nextWeight,
        reps: targetRepsStr,
        done: false,
        skipped: false,
        manualRepOverride: false
      };

      workoutLogs[wSlotKey] = nextWRecord;
      if (wCalKey !== wSlotKey && workoutLogs[wCalKey]) {
        workoutLogs[wCalKey] = { ...nextWRecord };
      }
      pullupLogs[uWeekKey] = nextURecord;

      if (week === 1) {
        workoutLogs[wLegacySlotKey] = { ...nextWRecord };
        pullupLogs[uLegacyKey] = { ...nextURecord };
      }

      updatedSetCount += 1;
    }
  }

  return {
    updatedSetCount,
    preservedDoneCount,
    targetRepsStr
  };
}
