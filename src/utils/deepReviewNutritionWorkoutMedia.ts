/**
 * Deep UX, Nutrition, Workout Tracking & Custom Media Engine
 * (WCAG 2.2 AA & COGA Compliant • ELI12 Reading Level • Zero Feature Deletion)
 *
 * Implements:
 * - Action 1: 4-Day Batch-Prep Fresh Side Salads (Vegan / Vegetarian / Mixed), Goal-Aligned Dynamic
 *   Calorie & Macro Recalculation, and 2026 Sports Science Protein Timing (1.6–2.2g/kg, 4–6h window).
 * - Action 2: Clear Exercise Card Separation, Per-Exercise Completion Volume Summary, Whole-Number KG
 *   Conversions (with Exact Fixed Barbells 20kg <-> 45lbs), and Hevy-Method Cable Stack Mode
 *   (Weight vs. Pin Number / Plate Count) + Gym Location Tagging / Duplication (Gym A vs. Gym B).
 * - Action 3: Standardized Locally Hosted Neurodivergent-Friendly Looping Movement GIFs +
 *   custom_video_url Schema Field & "Link Custom Tutorial" Priority YouTube Embed Override.
 * - Action 4: Frictionless End-of-Week Final-Day Celebration & Prominent "Start Next Week" Momentum CTA.
 */

import { validateEli12Readability } from './contentValidationProtocol';

export type SideSaladDietCategory = 'vegan' | 'vegetarian' | 'mixed';

export interface FreshSideSaladOption {
  id: string;
  name: string;
  shortName: string;
  dietCategory: SideSaladDietCategory;
  weightGrams: number;
  weightLabel: string;
  kcal: number;
  protein: number;
  carbs: number;
  fat: number;
  costPerServing: number;
  micronutrientHighlight: string;
}

export const FRESH_SIDE_SALAD_CATALOG: readonly FreshSideSaladOption[] = [
  {
    id: 'salad_vegan_spinach_tahini',
    name: 'Crisp Baby Spinach, Cucumber & Lemon-Tahini Salad',
    shortName: 'Spinach Lemon-Tahini Salad',
    dietCategory: 'vegan',
    weightGrams: 115,
    weightLabel: '115g',
    kcal: 85,
    protein: 4,
    carbs: 8,
    fat: 4,
    costPerServing: 0.65,
    micronutrientHighlight: 'Vitamin K, Folate & Iron-Boosting Vitamin C'
  },
  {
    id: 'salad_vegan_tomato_hemp',
    name: 'Cherry Tomato, Parsley, Hemp Seed & Olive Oil Salad',
    shortName: 'Tomato & Hemp Seed Salad',
    dietCategory: 'vegan',
    weightGrams: 125,
    weightLabel: '125g',
    kcal: 110,
    protein: 5,
    carbs: 7,
    fat: 7,
    costPerServing: 0.75,
    micronutrientHighlight: 'Omega-3 ALA, Lycopene & Potassium'
  },
  {
    id: 'salad_veg_greek_feta',
    name: 'Crisp Romaine, Cucumber & Light Feta Greek Salad',
    shortName: 'Romaine & Feta Salad',
    dietCategory: 'vegetarian',
    weightGrams: 130,
    weightLabel: '130g',
    kcal: 115,
    protein: 6,
    carbs: 6,
    fat: 7,
    costPerServing: 0.85,
    micronutrientHighlight: 'Calcium, Vitamin B12 & Crisp Fiber'
  },
  {
    id: 'salad_veg_arugula_cottage',
    name: 'Arugula, Cherry Tomato & Herb Cottage Cheese Salad',
    shortName: 'Arugula & Cottage Salad',
    dietCategory: 'vegetarian',
    weightGrams: 135,
    weightLabel: '135g',
    kcal: 105,
    protein: 10,
    carbs: 5,
    fat: 5,
    costPerServing: 0.85,
    micronutrientHighlight: 'Slow-Release Casein Protein & Nitrates'
  },
  {
    id: 'salad_mixed_lemon_chicken',
    name: 'Mixed Greens, Cucumber & Lemon Herb Chicken Salad',
    shortName: 'Greens & Chicken Salad',
    dietCategory: 'mixed',
    weightGrams: 140,
    weightLabel: '140g',
    kcal: 135,
    protein: 16,
    carbs: 5,
    fat: 5,
    costPerServing: 1.1,
    micronutrientHighlight: 'High Leucine Protein & Leafy Greens'
  },
  {
    id: 'salad_mixed_arugula_tuna',
    name: 'Peppery Arugula, Tomato & Light Tuna Side Salad',
    shortName: 'Arugula & Tuna Salad',
    dietCategory: 'mixed',
    weightGrams: 135,
    weightLabel: '135g',
    kcal: 125,
    protein: 15,
    carbs: 4,
    fat: 5,
    costPerServing: 1.05,
    micronutrientHighlight: 'Omega-3 EPA/DHA, Selenium & Vitamin B12'
  }
] as const;

export function getFourDayBatchPrepCycleStatus(dayIdx: number): {
  batchCycleDay: 1 | 2 | 3 | 4;
  batchNumber: number;
  label: string;
  needsFreshGreensSupplement: boolean;
} {
  const safeIdx = Math.max(0, Math.floor(Number(dayIdx) || 0));
  const batchCycleDay = ((safeIdx % 4) + 1) as 1 | 2 | 3 | 4;
  const batchNumber = Math.floor(safeIdx / 4) + 1;
  return {
    batchCycleDay,
    batchNumber,
    label: `4-Day Prep · Day ${batchCycleDay} of 4`,
    needsFreshGreensSupplement: true
  };
}

export function resolveDefaultSaladCategoryForDiet(
  baseDiet?: string | null
): SideSaladDietCategory {
  const clean = String(baseDiet || 'vegan').trim().toLowerCase();
  if (clean === 'vegetarian') return 'vegetarian';
  if (clean === 'omnivore' || clean === 'keto' || clean === 'pescatarian' || clean === 'mixed') {
    return 'mixed';
  }
  return 'vegan';
}

export function getSideSaladsForCategory(
  category: SideSaladDietCategory
): readonly FreshSideSaladOption[] {
  return FRESH_SIDE_SALAD_CATALOG.filter((s) => s.dietCategory === category);
}

export interface GoalCalorieMacroInput {
  goalType?: string | null; // 'Lean Bulk' | 'Cut / Fat Loss' | 'Recomp / Lean Mass'
  mealMode?: string | null; // 'recomp_6pack' | 'low_appetite' | 'high_growth' | 'light_day'
  bodyWeightKg?: number | null;
  basePlanKcal: number;
  basePlanProtein: number;
  isRestDay?: boolean;
  restDayCarbMode?: string | null;
  loggedMealsKcal: number;
  loggedMealsProtein: number;
  addedSideSaladsKcal?: number;
  addedSideSaladsProtein?: number;
  quickAddKcal?: number;
}

export interface GoalCalorieMacroResult {
  primaryGoalMode: 'muscle_building' | 'fat_loss' | 'recomp';
  dailyCalorieTarget: number;
  dailyProteinTarget: number;
  proteinPerKgTargetRange: string;
  totalConsumedKcal: number;
  totalConsumedProtein: number;
  remainingKcal: number;
  remainingProtein: number;
  isOverCalorieTarget: boolean;
}

/**
 * Dynamically recalculates daily calorie targets and remaining macros the instant a meal or
 * side salad changes, aligned with the user's primary goal (muscle building vs. fat loss vs. recomp).
 */
export function computeGoalAlignedMacroState(
  input: GoalCalorieMacroInput
): GoalCalorieMacroResult {
  const goalRaw = `${input.goalType || ''} ${input.mealMode || ''}`.toLowerCase();
  let primaryGoalMode: 'muscle_building' | 'fat_loss' | 'recomp' = 'recomp';
  if (
    goalRaw.includes('bulk') ||
    goalRaw.includes('high_growth') ||
    goalRaw.includes('low_appetite') ||
    goalRaw.includes('muscle building')
  ) {
    primaryGoalMode = 'muscle_building';
  } else if (goalRaw.includes('cut') || goalRaw.includes('fat loss')) {
    primaryGoalMode = 'fat_loss';
  }

  let dailyCalorieTarget = Math.max(1000, Math.round(Number(input.basePlanKcal) || 1800));
  if (primaryGoalMode === 'muscle_building' && dailyCalorieTarget < 2200 && !input.mealMode) {
    dailyCalorieTarget += 250;
  } else if (primaryGoalMode === 'fat_loss' && !input.mealMode && dailyCalorieTarget > 2000) {
    dailyCalorieTarget -= 250;
  }

  if (input.isRestDay && input.restDayCarbMode === 'reduce_20') {
    dailyCalorieTarget = Math.max(1100, Math.round(dailyCalorieTarget * 0.9));
  }

  const bwKg = Number(input.bodyWeightKg) > 35 ? Number(input.bodyWeightKg) : 69;
  const scienceMinProtein = Math.round(bwKg * 1.6);
  const dailyProteinTarget = Math.max(
    scienceMinProtein,
    Math.round(Number(input.basePlanProtein) || 139)
  );

  const totalConsumedKcal = Math.max(
    0,
    Math.round(
      (Number(input.loggedMealsKcal) || 0) +
        (Number(input.addedSideSaladsKcal) || 0) +
        (Number(input.quickAddKcal) || 0)
    )
  );
  const totalConsumedProtein = Math.max(
    0,
    Math.round(
      ((Number(input.loggedMealsProtein) || 0) + (Number(input.addedSideSaladsProtein) || 0)) * 10
    ) / 10
  );

  const remainingKcal = Math.max(0, dailyCalorieTarget - totalConsumedKcal);
  const remainingProtein = Math.max(
    0,
    Math.round((dailyProteinTarget - totalConsumedProtein) * 10) / 10
  );

  return {
    primaryGoalMode,
    dailyCalorieTarget,
    dailyProteinTarget,
    proteinPerKgTargetRange: '1.6–2.2g/kg',
    totalConsumedKcal,
    totalConsumedProtein,
    remainingKcal,
    remainingProtein,
    isOverCalorieTarget: totalConsumedKcal > dailyCalorieTarget
  };
}

/**
 * 2026 Sports Science Validated Protein Timing Guidance (ELI12 Reading Level)
 */
export const PROTEIN_TIMING_2026_GUIDANCE = {
  headline: 'Total Daily Protein Wins (4–6 Hour Window)',
  shortSummary:
    'Hitting your total daily protein goal (1.6 to 2.2g per kg across 3 to 5 meals) drives muscle growth. There is no 30-minute rush.',
  bullets: [
    'Daily total comes first: aim for 1.6 to 2.2g of protein per kg of body weight across 3 to 5 meals.',
    'Wide 4 to 6 hour window: your muscles stay ready for protein for hours around your workout. There is no 30-minute rush.',
    'Steady fuel helps: pre-workout protein and bedtime slow protein (like casein or an evening shake with peanut butter) support overnight repair.'
  ],
  postWorkoutTip:
    'Eat your post-workout meal within 4 to 6 hours of your pre-workout meal. Hitting your daily protein total matters far more than a 30-minute rush.',
  preSleepTip:
    'Evening protein (like casein, cottage cheese, or pea protein with peanut butter) feeds your muscles steadily while you sleep.'
} as const;

export function validateProteinTiming2026Copy(): boolean {
  const blocks = [
    PROTEIN_TIMING_2026_GUIDANCE.headline,
    PROTEIN_TIMING_2026_GUIDANCE.shortSummary,
    ...PROTEIN_TIMING_2026_GUIDANCE.bullets,
    PROTEIN_TIMING_2026_GUIDANCE.postWorkoutTip,
    PROTEIN_TIMING_2026_GUIDANCE.preSleepTip
  ];
  return blocks.every((txt) => validateEli12Readability(txt).passed);
}

/**
 * Action 2 — Smart Pounds <-> Kilograms Conversion:
 * - Rounds converted kg values to the nearest whole number (e.g. 32.34 lbs / 14.67 kg -> 15 kg).
 * - Preserves exact standard fixed barbell weights (45 lbs <-> 20 kg, 35 lbs <-> 15 kg, 25 lbs <-> 10 kg, 15 lbs <-> 7 kg).
 */
export function convertWeightSmartWholeKg(
  value: number | string,
  fromUnit: 'lbs' | 'kg' | string,
  options?: { isFixedBarbell?: boolean }
): {
  targetUnit: 'lbs' | 'kg';
  rounded: number;
  exact: number;
  label: string;
} | null {
  const num = typeof value === 'number' ? value : parseFloat(String(value || ''));
  if (!Number.isFinite(num) || num <= 0) return null;

  const isBarbell = Boolean(options?.isFixedBarbell);
  const srcUnit = String(fromUnit || 'lbs').toLowerCase() === 'kg' ? 'kg' : 'lbs';

  if (srcUnit === 'lbs') {
    if (Math.abs(num - 45) < 0.25) {
      return { targetUnit: 'kg', rounded: 20, exact: 20, label: '20 kg' };
    }
    if (isBarbell && Math.abs(num - 35) < 0.25) {
      return { targetUnit: 'kg', rounded: 15, exact: 15, label: '15 kg' };
    }
    if (isBarbell && Math.abs(num - 25) < 0.25) {
      return { targetUnit: 'kg', rounded: 10, exact: 10, label: '10 kg' };
    }
    if (isBarbell && Math.abs(num - 15) < 0.25) {
      return { targetUnit: 'kg', rounded: 7, exact: 7, label: '7 kg' };
    }
    const rawKg = num / 2.20462;
    const wholeKg = Math.max(1, Math.round(rawKg));
    return {
      targetUnit: 'kg',
      rounded: wholeKg,
      exact: Number(rawKg.toFixed(1)),
      label: `≈ ${wholeKg} kg`
    };
  }

  // kg -> lbs
  if (Math.abs(num - 20) < 0.25) {
    return { targetUnit: 'lbs', rounded: 45, exact: 45, label: '45 lbs' };
  }
  if (isBarbell && Math.abs(num - 15) < 0.25) {
    return { targetUnit: 'lbs', rounded: 35, exact: 35, label: '35 lbs' };
  }
  if (isBarbell && Math.abs(num - 10) < 0.25) {
    return { targetUnit: 'lbs', rounded: 25, exact: 25, label: '25 lbs' };
  }
  if (isBarbell && Math.abs(num - 7) < 0.25) {
    return { targetUnit: 'lbs', rounded: 15, exact: 15, label: '15 lbs' };
  }
  const rawLbs = num * 2.20462;
  const roundedLbs = Math.max(2.5, Math.round(rawLbs / 2.5) * 2.5);
  return {
    targetUnit: 'lbs',
    rounded: Number(roundedLbs.toFixed(2)),
    exact: Number(rawLbs.toFixed(1)),
    label: `≈ ${roundedLbs} lbs`
  };
}

export interface ExerciseSetVolumeEntry {
  weight?: number | string | null;
  reps?: number | string | null;
  done?: boolean;
}

export interface ExerciseCompletionSummaryResult {
  completedSets: number;
  totalReps: number;
  totalVolume: number;
  unitLabel: string;
  summaryText: string;
}

/**
 * Action 2 — Per-Exercise Completion Feedback:
 * Computes total completed sets and total weight lifted (or bodyweight/pin volume) when an exercise finishes.
 */
export function computeExerciseCompletionVolumeSummary(input: {
  sets: readonly ExerciseSetVolumeEntry[];
  unit?: 'lbs' | 'kg' | string;
  isBodyweightOnly?: boolean;
  stackMode?: 'weight' | 'pin_plate';
}): ExerciseCompletionSummaryResult {
  const cleanUnit =
    input.stackMode === 'pin_plate'
      ? 'plates'
      : String(input.unit || 'lbs').toLowerCase() === 'kg'
      ? 'kg'
      : 'lbs';

  let completedSets = 0;
  let totalReps = 0;
  let totalVolume = 0;

  for (const s of input.sets || []) {
    if (!s || !s.done) continue;
    completedSets += 1;
    const reps = Math.max(0, parseInt(String(s.reps ?? '0'), 10) || 0);
    const weight = Math.max(0, parseFloat(String(s.weight ?? '0')) || 0);
    totalReps += reps;
    totalVolume += weight * reps;
  }

  const roundedVolume = Math.round(totalVolume);

  let summaryText = '';
  if (input.isBodyweightOnly && roundedVolume === 0) {
    summaryText = `Great job! ${completedSets} ${
      completedSets === 1 ? 'set' : 'sets'
    } complete • ${totalReps} total reps`;
  } else if (input.stackMode === 'pin_plate') {
    summaryText = `Great job! ${completedSets} ${
      completedSets === 1 ? 'set' : 'sets'
    } complete • ${totalReps} total reps (Pin / Plate Stack logged)`;
  } else {
    summaryText = `Great job! ${completedSets} ${
      completedSets === 1 ? 'set' : 'sets'
    } complete • ${roundedVolume.toLocaleString()} ${cleanUnit} total lifted`;
  }

  return {
    completedSets,
    totalReps,
    totalVolume: roundedVolume,
    unitLabel: cleanUnit,
    summaryText
  };
}

/**
 * Action 2 — Cable Machine Inconsistency (The Hevy Method):
 * 1. Toggle between "Weight (KG / LBS)" and "Pin Number / Plate Count".
 * 2. Tag or duplicate exercises by gym/machine location (e.g. "Tricep Pushdown - Gym A" vs "Gym B")
 *    so pulley ratio differences (1:1 vs 2:1) never corrupt historical progression.
 */
export type CableStackLogMode = 'weight' | 'pin_plate';

export const GYM_LOCATION_PRESETS = ['Gym A', 'Gym B', 'Home Gym', 'Travel Gym'] as const;

export function isStackBasedExercise(ex: {
  id?: string;
  name?: string;
  equipType?: string;
  isSwappedMachine?: boolean;
}): boolean {
  const combined = `${ex?.id || ''} ${ex?.name || ''} ${ex?.equipType || ''}`.toLowerCase();
  if (ex?.isSwappedMachine) return true;
  return /\b(cable|pulldown|pushdown|pressdown|rope|pulley|face\s*pull|lat\s*raise|pec\s*deck|machine|fly|extension|crunch|seated\s*row)\b/i.test(
    combined
  );
}

export function normalizeGymLocationSlug(locationTag?: string | null): string {
  return String(locationTag || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function formatExerciseNameWithLocation(
  baseName: string,
  locationTag?: string | null
): string {
  const cleanBase = String(baseName || 'Exercise')
    .replace(/\s+-\s+(Gym\s+[A-Z0-9]+|Home\s+Gym|Travel\s+Gym|[A-Za-z0-9 ]+Gym)$/i, '')
    .trim();
  const cleanTag = String(locationTag || '').trim();
  if (!cleanTag) return cleanBase;
  return `${cleanBase} - ${cleanTag}`;
}

export function buildLocationScopedExerciseId(
  canonicalExerciseId: string,
  locationTag?: string | null
): string {
  const baseId = String(canonicalExerciseId || 'ex_custom').trim();
  const slug = normalizeGymLocationSlug(locationTag);
  if (!slug) return baseId;
  return `${baseId}__${slug}`;
}

export function createLocationTaggedExerciseDuplicate<T extends Record<string, any>>(
  exObj: T,
  locationTag: string
): T {
  const cleanTag = String(locationTag || 'Gym B').trim() || 'Gym B';
  const slug = normalizeGymLocationSlug(cleanTag) || 'gym_b';
  const baseOriginalName = String(exObj.originalName || exObj.name || 'Exercise')
    .replace(/\s+-\s+[^-]+$/, '')
    .trim();
  const baseCanonical = String(exObj.exerciseID || exObj.id || 'ex_machine').replace(
    /__[a-z0-9_]+$/i,
    ''
  );
  const baseRawId = String(exObj.originalId || exObj.id || 'ex_machine').replace(
    /__[a-z0-9_]+$/i,
    ''
  );

  return {
    ...exObj,
    id: `${baseRawId}__${slug}`,
    exerciseID: buildLocationScopedExerciseId(baseCanonical, cleanTag),
    name: formatExerciseNameWithLocation(baseOriginalName, cleanTag),
    originalName: baseOriginalName,
    gymLocationTag: cleanTag,
    isLocationDuplicate: true
  };
}

/**
 * Action 3 — Standardized Neurodivergent-Friendly Local Looping Demos & custom_video_url Override
 */
export interface ExerciseMediaSchema {
  id: string;
  exerciseID?: string;
  name: string;
  equipType?: string;
  custom_video_url?: string;
  videoUrl?: string;
}

export const STANDARDIZED_LOCAL_LOOP_DEMOS = {
  push: {
    loopUrl: '/assets/demos/push-press-loop.gif',
    patternLabel: 'Controlled Push / Press Loop',
    cue: 'Smooth 2-second lower, steady pause, clean press.'
  },
  pull: {
    loopUrl: '/assets/demos/pull-row-loop.gif',
    patternLabel: 'Controlled Pull / Row Loop',
    cue: 'Pull elbows down smoothly, squeeze back, lower under control.'
  },
  squat: {
    loopUrl: '/assets/demos/squat-hinge-loop.gif',
    patternLabel: 'Controlled Squat / Hinge Loop',
    cue: 'Brace core, keep bar path over mid-foot, drive smoothly up.'
  },
  isolation: {
    loopUrl: '/assets/demos/isolation-core-loop.gif',
    patternLabel: 'Controlled Cable / Isolation Loop',
    cue: 'Keep torso still and move only through the target joint.'
  },
  cardio: {
    loopUrl: '/assets/demos/cardio-stride-loop.gif',
    patternLabel: 'Steady Pace Movement Loop',
    cue: 'Relax shoulders and keep a smooth, steady rhythm.'
  }
} as const;

export function inferMovementLoopKey(
  ex?: { id?: string; name?: string; equipType?: string } | null
): keyof typeof STANDARDIZED_LOCAL_LOOP_DEMOS {
  const txt = `${ex?.id || ''} ${ex?.name || ''} ${ex?.equipType || ''}`.toLowerCase();
  if (/\b(bike|biking|run|treadmill|row\s*erg|walk|cardio|stair)\b/i.test(txt)) {
    return 'cardio';
  }
  if (/\b(squat|deadlift|rdl|lunge|leg\s*press|hip\s*thrust|calf|hamstring|leg\s*curl)\b/i.test(txt)) {
    return 'squat';
  }
  if (/\b(pull[- ]?ups?|chin[- ]?ups?|pulldowns?|rows?|face\s*pulls?)\b/i.test(txt)) {
    return 'pull';
  }
  if (/\b(bench|ohp|overhead\s*press|shoulder\s*press|chest\s*press|dip|push[- ]?up|incline)\b/i.test(txt)) {
    return 'push';
  }
  return 'isolation';
}

export function extractYouTubeVideoId(rawUrl?: string | null): string | null {
  const clean = String(rawUrl || '').trim();
  if (!clean) return null;

  try {
    const parsed = new URL(clean);
    const host = parsed.hostname.toLowerCase();
    if (host === 'youtu.be' || host.endsWith('.youtu.be')) {
      const id = parsed.pathname.replace(/^\/+/, '').split('/')[0];
      return /^[A-Za-z0-9_-]{6,15}$/.test(id) ? id : null;
    }
    if (host.includes('youtube.com') || host.includes('youtube-nocookie.com')) {
      const vParam = parsed.searchParams.get('v');
      if (vParam && /^[A-Za-z0-9_-]{6,15}$/.test(vParam)) return vParam;
      const pathParts = parsed.pathname.split('/').filter(Boolean);
      const markerIdx = pathParts.findIndex((p) => p === 'embed' || p === 'shorts' || p === 'v');
      if (markerIdx >= 0 && pathParts[markerIdx + 1]) {
        const candidate = pathParts[markerIdx + 1];
        return /^[A-Za-z0-9_-]{6,15}$/.test(candidate) ? candidate : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export interface ResolvedExerciseMedia {
  mode: 'custom_youtube_embed' | 'custom_direct_video' | 'standardized_local_loop';
  hasCustomOverride: boolean;
  customVideoUrl: string;
  embedUrl: string | null;
  localLoopGifUrl: string;
  patternLabel: string;
  focusCue: string;
}

/**
 * Resolves the Exercise Detail media display:
 * - If custom_video_url is populated (on the exercise or in customVideosByEx), prioritizes
 *   rendering the user's custom YouTube embed (or direct MP4) over the default looping GIF!
 * - Otherwise renders the standardized, locally hosted, zero-noise looping GIF.
 */
export function resolveExerciseMediaPresentation(
  exercise: ExerciseMediaSchema,
  customVideosByEx?: Record<string, string | undefined> | null
): ResolvedExerciseMedia {
  const loopKey = inferMovementLoopKey(exercise);
  const loopSpec = STANDARDIZED_LOCAL_LOOP_DEMOS[loopKey];

  const mapVal =
    (customVideosByEx &&
      ((exercise.id && customVideosByEx[exercise.id]) ||
        (exercise.exerciseID && customVideosByEx[exercise.exerciseID]))) ||
    '';
  const rawCustom = String(exercise.custom_video_url || mapVal || '').trim();

  if (rawCustom) {
    const ytId = extractYouTubeVideoId(rawCustom);
    if (ytId) {
      return {
        mode: 'custom_youtube_embed',
        hasCustomOverride: true,
        customVideoUrl: rawCustom,
        embedUrl: `https://www.youtube-nocookie.com/embed/${ytId}?rel=0&modestbranding=1`,
        localLoopGifUrl: loopSpec.loopUrl,
        patternLabel: 'Your Custom Linked Tutorial',
        focusCue: loopSpec.cue
      };
    }
    if (/^https?:\/\/.+\.(mp4|webm|gif)(\?.*)?$/i.test(rawCustom) || rawCustom.startsWith('/assets/')) {
      return {
        mode: 'custom_direct_video',
        hasCustomOverride: true,
        customVideoUrl: rawCustom,
        embedUrl: rawCustom,
        localLoopGifUrl: loopSpec.loopUrl,
        patternLabel: 'Your Custom Linked Video',
        focusCue: loopSpec.cue
      };
    }
  }

  return {
    mode: 'standardized_local_loop',
    hasCustomOverride: false,
    customVideoUrl: '',
    embedUrl: null,
    localLoopGifUrl: loopSpec.loopUrl,
    patternLabel: loopSpec.patternLabel,
    focusCue: loopSpec.cue
  };
}

/**
 * Action 4 — Frictionless End-of-Week Final-Day Momentum Check:
 * Triggers when EITHER all 7 days of the week are marked complete OR the final day (Day 7, dayIdx === 6)
 * is logged complete so the user is never left at a dead end on Sunday!
 */
export function evaluateFinalDayWeekMomentum(input: {
  activeWeek: number;
  selectedDayIdx: number;
  isSelectedDayComplete: boolean;
  completedDaysCount: number;
}): {
  shouldShowStartNextWeekCta: boolean;
  nextWeek: number;
  buttonLabel: string;
  congratulatoryHeadline: string;
  congratulatorySubtext: string;
} {
  const safeWeek = Math.max(1, Math.floor(Number(input.activeWeek) || 1));
  const nextWeek = safeWeek + 1;
  const isFinalDayLogged = input.selectedDayIdx === 6 && Boolean(input.isSelectedDayComplete);
  const isAllSevenComplete = Number(input.completedDaysCount) >= 7;
  const shouldShow = isAllSevenComplete || isFinalDayLogged;

  return {
    shouldShowStartNextWeekCta: shouldShow,
    nextWeek,
    buttonLabel: `Start Next Week (Week ${nextWeek}) →`,
    congratulatoryHeadline: isAllSevenComplete
      ? `Congrats! You Finished All 7 Days of Week ${safeWeek}!`
      : `Congrats on Finishing Week ${safeWeek}!`,
    congratulatorySubtext: `Your Week ${nextWeek} schedule and target weights are ready. Tap below to start Day 1.`
  };
}
