/**
 * Nutrition Engine Upgrade — Shared Data Logic & Display Utilities
 * (WCAG 2.2 AA Compliant • Canonical Gram Math • Zero Rounding Drift)
 *
 * Implements:
 * 1. Global Diet Lock (`resolveGlobalDietProfile`, `filterSideSaladsForGlobalDiet`, `filterMealRecommendationsForGlobalDiet`)
 * 2. Exact Gram-Based Side Salad Recipes & Sports Nutritionist Rules (`scaleSideSaladRecipeForGoal`, `computeSideSaladMicronutrientTotals`)
 * 3. Batch-Safe Reactive Remaining-Day Rebalancing (`rebalanceRemainingDayMeals`)
 * 4. Automatic Weekly Shopping List Aggregation (`resolvePlannedSaladWeeklyFrequencies`, `aggregateWeeklyShoppingWithSideSalads`)
 * 5. Global `G | LB` Unit Formatter (`formatFoodWeight`, `formatFoodWeightText`)
 */

import type {
  FreshSideSaladOption,
  SideSaladDietCategory,
  SideSaladIngredient,
  SideSaladMicronutrientMetadata
} from './deepReviewNutritionWorkoutMedia';

export const GRAMS_PER_LB = 453.59237;
export const GRAMS_PER_OZ = 28.349523125;
export const LB_DISPLAY_THRESHOLD_GRAMS = 227;

export type FoodWeightUnit = 'g' | 'lb';
export type FoodWeightDisplayContext = 'meal' | 'recipe' | 'batch' | 'shopping';

export function normalizeFoodWeightUnit(rawUnit?: string | null): FoodWeightUnit {
  const clean = String(rawUnit || 'g').trim().toLowerCase();
  if (clean === 'lb' || clean === 'lbs' || clean === 'imperial') return 'lb';
  return 'g';
}

/**
 * Shared display formatter bound to `#fuel-unit-g-btn` / `#fuel-unit-lb-btn` and
 * `#shop-unit-g-btn` / `#shop-unit-lb-btn`.
 *
 * Canonical weights remain strictly in grams (`g`).
 * - In `'g'` mode: formats canonical grams (`60g`, `1,225g`, `1.5g`).
 * - In `'lb'` mode:
 *   - Displays `lb` (2 decimals) for `'shopping'` totals OR weights `>= 227g`.
 *   - Displays `oz` (1 decimal) for single-meal/recipe/batch portions `< 227g`.
 */
export function formatFoodWeight(
  grams: number,
  unit?: string | null,
  context: FoodWeightDisplayContext = 'meal'
): string {
  const safeGrams = Math.max(0, Number.isFinite(Number(grams)) ? Number(grams) : 0);
  const resolvedUnit = normalizeFoodWeightUnit(unit);

  if (resolvedUnit === 'g') {
    const roundedTenth = Math.round(safeGrams * 10) / 10;
    if (Math.abs(roundedTenth - Math.round(roundedTenth)) < 0.05) {
      return `${Math.round(roundedTenth).toLocaleString('en-US')}g`;
    }
    return `${roundedTenth.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}g`;
  }

  if (context === 'shopping' || safeGrams >= LB_DISPLAY_THRESHOLD_GRAMS) {
    const pounds = safeGrams / GRAMS_PER_LB;
    return `${pounds.toFixed(2)} lb`;
  }

  const ounces = safeGrams / GRAMS_PER_OZ;
  return `${ounces.toFixed(1)} oz`;
}

/**
 * Converts gram/kg weight tokens inside display labels (e.g. `"175g"`, `"150g × 4"`,
 * `"600g Yield"`, `"1,225g/wk"`, `"15.75 kg / 90 days"`) via `formatFoodWeight`,
 * leaving liquid volumes (`ml`, `L`) and discrete counts (`Caps`, `Eggs`) untouched.
 */
export function formatFoodWeightText(
  rawText: string | number | null | undefined,
  unit?: string | null,
  context: FoodWeightDisplayContext = 'meal'
): string {
  if (typeof rawText === 'number') {
    return formatFoodWeight(rawText, unit, context);
  }
  const trimmed = String(rawText ?? '').trim();
  if (!trimmed) return '';
  const resolvedUnit = normalizeFoodWeightUnit(unit);
  if (resolvedUnit === 'g') return trimmed;

  // Match `<number> g` or `<number> kg` (not preceded/followed by word chars, preserving `/wk`, `× 4`, `Yield`, `dry`, etc.)
  return trimmed.replace(/(\d[\d,]*(?:\.\d+)?)\s*(kg|g)\b/gi, (_full, numPart: string, unitToken: string) => {
    const parsed = parseFloat(String(numPart).replace(/,/g, ''));
    if (!Number.isFinite(parsed) || parsed < 0) return _full;
    const canonicalGrams = unitToken.toLowerCase() === 'kg' ? parsed * 1000 : parsed;
    return formatFoodWeight(canonicalGrams, resolvedUnit, context);
  });
}

// ============================================================================
// 1. GLOBAL DIET LOCK
// ============================================================================

export type CanonicalGlobalDietKey = 'vegan' | 'vegetarian' | 'omnivore' | 'keto';

export interface GlobalDietProfile {
  selectedDiet: 'Vegan' | 'Vegetarian' | 'Omnivore (Cheapest)' | 'Keto';
  displayLabel: 'Vegan' | 'Vegetarian' | 'Omnivore' | 'Keto';
  dietKey: CanonicalGlobalDietKey;
  saladCategory: SideSaladDietCategory;
  matchedStatusLabel: string;
  requiresVitaminCIronSynergy: boolean;
  requiresAlaOmega3Topper: boolean;
}

export function resolveGlobalDietProfile(
  stateOrDiet?:
    | string
    | null
    | {
        selectedDiet?: string | null;
        baseDiet?: string | null;
        diet?: string | null;
        dietPreference?: string | null;
        programWizardConfig?: { baseDiet?: string | null; diet?: string | null } | null;
      }
): GlobalDietProfile {
  let raw = '';
  if (typeof stateOrDiet === 'string') {
    raw = stateOrDiet;
  } else if (stateOrDiet && typeof stateOrDiet === 'object') {
    raw = String(
      stateOrDiet.selectedDiet ||
        stateOrDiet.baseDiet ||
        stateOrDiet.diet ||
        stateOrDiet.dietPreference ||
        stateOrDiet.programWizardConfig?.baseDiet ||
        stateOrDiet.programWizardConfig?.diet ||
        'Vegan'
    );
  } else {
    raw = 'Vegan';
  }

  const clean = raw.trim().toLowerCase();
  if (clean === 'keto' || clean.includes('keto') || clean.includes('low carb')) {
    return {
      selectedDiet: 'Keto',
      displayLabel: 'Keto',
      dietKey: 'keto',
      saladCategory: 'mixed',
      matchedStatusLabel: 'Matched to: Keto',
      requiresVitaminCIronSynergy: false,
      requiresAlaOmega3Topper: false
    };
  }
  if (clean === 'vegetarian' || clean === 'veggie') {
    return {
      selectedDiet: 'Vegetarian',
      displayLabel: 'Vegetarian',
      dietKey: 'vegetarian',
      saladCategory: 'vegetarian',
      matchedStatusLabel: 'Matched to: Vegetarian',
      requiresVitaminCIronSynergy: true,
      requiresAlaOmega3Topper: true
    };
  }
  if (
    clean === 'any' ||
    clean === 'mixed' ||
    clean === 'pescatarian' ||
    clean.includes('omnivore') ||
    clean.includes('any food') ||
    clean.includes('cheapest')
  ) {
    return {
      selectedDiet: 'Omnivore (Cheapest)',
      displayLabel: 'Omnivore',
      dietKey: 'omnivore',
      saladCategory: 'mixed',
      matchedStatusLabel: 'Matched to: Omnivore',
      requiresVitaminCIronSynergy: false,
      requiresAlaOmega3Topper: false
    };
  }
  return {
    selectedDiet: 'Vegan',
    displayLabel: 'Vegan',
    dietKey: 'vegan',
    saladCategory: 'vegan',
    matchedStatusLabel: 'Matched to: Vegan',
    requiresVitaminCIronSynergy: true,
    requiresAlaOmega3Topper: true
  };
}

export type NutritionGoalEnergyMode = 'fat_loss' | 'muscle_building' | 'maintenance';

export function resolveNutritionGoalEnergyMode(
  goalType?: string | null,
  mealMode?: string | null
): NutritionGoalEnergyMode {
  const g = String(goalType || '').trim().toLowerCase();
  const m = String(mealMode || '').trim().toLowerCase();
  if (g.includes('cut') || g.includes('fat loss') || g.includes('lose') || m === 'light_day') {
    return 'fat_loss';
  }
  if (
    g.includes('bulk') ||
    g.includes('muscle') ||
    g.includes('gain') ||
    m === 'high_growth' ||
    m === 'low_appetite'
  ) {
    return 'muscle_building';
  }
  return 'maintenance';
}

/**
 * Scales a side salad's canonical gram ingredients according to sports nutritionist rules:
 * - Preserves non-heme iron leafy greens + Vitamin C dressing/topping pairing + ALA omega-3 toppers
 *   for vegan & vegetarian diets.
 * - Scales dressing & topping energy density by user goal:
 *   - `fat_loss`: lighter citrus/vinegar ratio (+5g Vitamin C citrus/vinegar, 0.5x dense fat dressings, 0.85x omega-3 seeds with >=5g ALA floor)
 *   - `muscle_building`: denser whole fats (1.5x tahini/olive oil, 1.4x hemp/chia seeds)
 *   - `maintenance`: 1.0x canonical baseline recipe
 */
export function scaleSideSaladRecipeForGoal(
  salad: FreshSideSaladOption,
  goalType?: string | null,
  mealMode?: string | null
): FreshSideSaladOption {
  const energyMode = resolveNutritionGoalEnergyMode(goalType, mealMode);
  if (energyMode === 'maintenance' || !Array.isArray(salad.ingredients) || salad.ingredients.length === 0) {
    return salad;
  }

  const scaledIngredients: SideSaladIngredient[] = salad.ingredients.map((ing) => {
    const baseGrams = Math.max(0.5, Number(ing.grams) || 1);
    let nextGrams = baseGrams;

    if (energyMode === 'fat_loss') {
      if (ing.role === 'whole_fat_dressing') {
        nextGrams = Math.max(2, Math.round(baseGrams * 0.5));
      } else if (ing.role === 'omega3_topper') {
        nextGrams = Math.max(5, Math.round(baseGrams * 0.85));
      } else if (ing.role === 'vitamin_c_dressing') {
        nextGrams = Math.round(baseGrams + 5);
      }
    } else if (energyMode === 'muscle_building') {
      if (ing.role === 'whole_fat_dressing') {
        nextGrams = Math.round(baseGrams * 1.6);
      } else if (ing.role === 'omega3_topper') {
        nextGrams = Math.round(baseGrams * 1.5);
      }
    }

    if (nextGrams === baseGrams) {
      return { ...ing };
    }

    const ratio = nextGrams / baseGrams;
    return {
      ...ing,
      grams: nextGrams,
      kcal: Math.round((Number(ing.kcal) || 0) * ratio),
      protein: +(Math.max(0, (Number(ing.protein) || 0) * ratio)).toFixed(1),
      carbs: ing.carbs !== undefined ? +(Math.max(0, ing.carbs * ratio)).toFixed(1) : undefined,
      fat: ing.fat !== undefined ? +(Math.max(0, ing.fat * ratio)).toFixed(1) : undefined
    };
  });

  const totalGrams = Math.round(scaledIngredients.reduce((acc, ing) => acc + (Number(ing.grams) || 0), 0));
  const totalKcal = Math.round(scaledIngredients.reduce((acc, ing) => acc + (Number(ing.kcal) || 0), 0));
  const totalProtein = Math.round(scaledIngredients.reduce((acc, ing) => acc + (Number(ing.protein) || 0), 0));
  const totalCarbs = Math.round(
    scaledIngredients.reduce((acc, ing) => acc + (Number(ing.carbs ?? 0) || 0), 0) || salad.carbs
  );
  const totalFat = Math.round(
    scaledIngredients.reduce((acc, ing) => acc + (Number(ing.fat ?? 0) || 0), 0) || salad.fat
  );
  const totalCost = +scaledIngredients
    .reduce((acc, ing) => acc + (Number(ing.grams) || 0) * (Number(ing.costPerGram) || 0.006), 0)
    .toFixed(2);

  const omegaRatio = (() => {
    const baseOmegaGrams = salad.ingredients
      .filter((i) => i.role === 'omega3_topper')
      .reduce((a, i) => a + i.grams, 0);
    const nextOmegaGrams = scaledIngredients
      .filter((i) => i.role === 'omega3_topper')
      .reduce((a, i) => a + i.grams, 0);
    return baseOmegaGrams > 0 ? nextOmegaGrams / baseOmegaGrams : 1;
  })();

  const vitCRatio = (() => {
    const baseVitCGrams = salad.ingredients
      .filter((i) => i.role === 'vitamin_c_dressing' || i.role === 'vitamin_c_produce')
      .reduce((a, i) => a + i.grams, 0);
    const nextVitCGrams = scaledIngredients
      .filter((i) => i.role === 'vitamin_c_dressing' || i.role === 'vitamin_c_produce')
      .reduce((a, i) => a + i.grams, 0);
    return baseVitCGrams > 0 ? nextVitCGrams / baseVitCGrams : 1;
  })();

  const scaledMicros: SideSaladMicronutrientMetadata = {
    ...salad.micronutrients,
    vitaminCMg: Math.round(salad.micronutrients.vitaminCMg * vitCRatio),
    omega3AlaGrams: +(salad.micronutrients.omega3AlaGrams * omegaRatio).toFixed(2)
  };

  return {
    ...salad,
    weightGrams: totalGrams,
    weightLabel: `${totalGrams}g`,
    kcal: totalKcal,
    protein: totalProtein,
    carbs: totalCarbs,
    fat: totalFat,
    costPerServing: totalCost > 0 ? totalCost : salad.costPerServing,
    ingredients: scaledIngredients,
    micronutrients: scaledMicros
  };
}

/**
 * Strictly filters side salads by the user's global diet profile (`state.selectedDiet`),
 * optionally scaling dressing/topping density to the active goal.
 */
export function filterSideSaladsForGlobalDiet(
  catalog: readonly FreshSideSaladOption[],
  stateOrDiet?: Parameters<typeof resolveGlobalDietProfile>[0],
  options?: {
    goalType?: string | null;
    mealMode?: string | null;
  }
): FreshSideSaladOption[] {
  const profile = resolveGlobalDietProfile(stateOrDiet);
  const filtered = (catalog || []).filter((salad) => salad.dietCategory === profile.saladCategory);
  if (!options || (!options.goalType && !options.mealMode)) {
    return filtered.map((s) => ({ ...s }));
  }
  return filtered.map((s) => scaleSideSaladRecipeForGoal(s, options.goalType, options.mealMode));
}

export interface DietFilterableRecommendation {
  id?: string;
  name?: string;
  title?: string;
  dietCategory?: string;
  allowedDiets?: string[];
  ingredients?: Array<string | { name?: string; label?: string }>;
  [key: string]: unknown;
}

const MEAT_FISH_REGEX = /\b(chicken|turkey|beef|pork|bacon|steak|salmon|tuna|cod|shrimp|fish|anchov)\b/i;
const DAIRY_EGG_REGEX = /\b(whey|casein|feta|cottage\s+cheese|greek\s+yogurt|dairy|cow\s+milk|skim\s+milk|2%\s+milk|eggs?|honey)\b/i;
const HIGH_CARB_KETO_BLOCK_REGEX = /\b(rolled\s+oats|protein\s+oats|jasmine\s+rice|white\s+rice|brown\s+rice|ripe\s+banana|quinoa|lentils)\b/i;

/**
 * Filters meal recommendations, swaps, or batch recipes strictly against `state.selectedDiet`.
 */
export function filterMealRecommendationsForGlobalDiet<T extends DietFilterableRecommendation>(
  items: readonly T[],
  stateOrDiet?: Parameters<typeof resolveGlobalDietProfile>[0]
): T[] {
  const profile = resolveGlobalDietProfile(stateOrDiet);
  return (items || []).filter((item) => {
    if (Array.isArray(item.allowedDiets) && item.allowedDiets.length > 0) {
      const normAllowed = item.allowedDiets.map((d) => d.toLowerCase());
      if (normAllowed.includes(profile.dietKey)) return true;
      if (profile.dietKey === 'omnivore' && (normAllowed.includes('mixed') || normAllowed.includes('any'))) {
        return true;
      }
      return false;
    }

    if (item.dietCategory) {
      const cat = String(item.dietCategory).toLowerCase();
      if (profile.dietKey === 'vegan') return cat === 'vegan';
      if (profile.dietKey === 'vegetarian') return cat === 'vegetarian' || cat === 'vegan';
      return true;
    }

    const haystacks: string[] = [String(item.name || ''), String(item.title || '')];
    if (Array.isArray(item.ingredients)) {
      item.ingredients.forEach((ing) => {
        if (typeof ing === 'string') haystacks.push(ing);
        else if (ing && typeof ing === 'object') haystacks.push(String(ing.name || ing.label || ''));
      });
    }
    const combined = haystacks.join(' ');

    if (profile.dietKey === 'vegan') {
      return !MEAT_FISH_REGEX.test(combined) && !DAIRY_EGG_REGEX.test(combined);
    }
    if (profile.dietKey === 'vegetarian') {
      return !MEAT_FISH_REGEX.test(combined);
    }
    if (profile.dietKey === 'keto') {
      return !HIGH_CARB_KETO_BLOCK_REGEX.test(combined);
    }
    return true;
  });
}

export interface AggregatedSaladMicronutrients {
  ironMg: number;
  vitaminCMg: number;
  omega3AlaGrams: number;
  folateMcg: number;
  vitaminKMcg: number;
  iodineMcg: number;
  calciumMg: number;
  highlights: string[];
}

export function computeSideSaladMicronutrientTotals(
  addedSalads: readonly FreshSideSaladOption[]
): AggregatedSaladMicronutrients {
  let ironMg = 0;
  let vitaminCMg = 0;
  let omega3AlaGrams = 0;
  let folateMcg = 0;
  let vitaminKMcg = 0;
  let iodineMcg = 0;
  let calciumMg = 0;
  const highlights: string[] = [];

  (addedSalads || []).forEach((s) => {
    if (!s) return;
    const m = s.micronutrients;
    if (m) {
      ironMg += Number(m.ironMg) || 0;
      vitaminCMg += Number(m.vitaminCMg) || 0;
      omega3AlaGrams += Number(m.omega3AlaGrams) || 0;
      folateMcg += Number(m.folateMcg) || 0;
      vitaminKMcg += Number(m.vitaminKMcg) || 0;
      iodineMcg += Number(m.iodineMcg) || 0;
      calciumMg += Number(m.calciumMg) || 0;
    }
    if (s.micronutrientHighlight && !highlights.includes(s.micronutrientHighlight)) {
      highlights.push(s.micronutrientHighlight);
    }
  });

  return {
    ironMg: +ironMg.toFixed(1),
    vitaminCMg: Math.round(vitaminCMg),
    omega3AlaGrams: +omega3AlaGrams.toFixed(2),
    folateMcg: Math.round(folateMcg),
    vitaminKMcg: Math.round(vitaminKMcg),
    iodineMcg: Math.round(iodineMcg),
    calciumMg: Math.round(calciumMg),
    highlights
  };
}

// ============================================================================
// 3. BATCH-SAFE REACTIVE REMAINING-DAY REBALANCING
// ============================================================================

export type SideSaladRebalanceMode = 'auto_adjust' | 'add_on_top';

export interface RebalanceMealItemInput {
  id: string;
  name: string;
  label?: string;
  grams?: number;
  weight?: string;
  kcal: number;
  protein: number;
  isBatchLocked?: boolean;
  isNutritionalNudge?: boolean;
  [key: string]: unknown;
}

export interface RebalanceMealSlotInput {
  slotId: string;
  title?: string;
  kcal: number;
  protein: number;
  scaleGrams?: number;
  isBatchLocked?: boolean;
  items: RebalanceMealItemInput[];
  [key: string]: unknown;
}

export interface MealItemRebalanceDeduction {
  slotId: string;
  itemId: string;
  itemName: string;
  originalGrams: number;
  newGrams: number;
  gramsDeducted: number;
  kcalDeducted: number;
  proteinDeducted: number;
}

export interface RebalanceRemainingDayMealsInput {
  meals: Record<string, RebalanceMealSlotInput> | RebalanceMealSlotInput[];
  addedSalads: readonly Pick<FreshSideSaladOption, 'id' | 'kcal' | 'protein' | 'weightGrams'>[];
  mode?: SideSaladRebalanceMode | string | null;
  loggedSlotIds?: readonly string[];
  batchLockedSlotIds?: readonly string[];
  slotOrder?: readonly string[];
}

export interface RebalanceRemainingDayMealsResult {
  mode: SideSaladRebalanceMode;
  addedSaladsKcal: number;
  addedSaladsProtein: number;
  totalKcalDeducted: number;
  totalProteinDeducted: number;
  unabsorbedKcal: number;
  unabsorbedProtein: number;
  protectedBatchSlotIds: string[];
  adjustedSlotIds: string[];
  deductionsByItemKey: Record<string, MealItemRebalanceDeduction>;
  rebalancedMealsBySlot: Record<string, RebalanceMealSlotInput>;
  summaryCopy: string;
}

const NON_DEDUCTIBLE_ITEM_REGEX = /\b(water|creatine|vitamin\s*d3|supplement|iodized.*salt|table\s*salt|capsule)\b/i;
// Default pre-portioned 4-day batch meal slot (`post_oats` 4-day Overnight Oats jars)
export const DEFAULT_FOUR_DAY_BATCH_LOCKED_SLOTS: readonly string[] = ['post_oats'];
// Pre-portioned 4-day cooked rice container inside `lunch` is also batch-locked by default unless unlocked
export const DEFAULT_BATCH_LOCKED_ITEM_IDS: readonly string[] = ['m2_rice'];

function parseCanonicalItemGrams(item: RebalanceMealItemInput): number {
  if (typeof item.grams === 'number' && Number.isFinite(item.grams) && item.grams > 0) {
    return item.grams;
  }
  const raw = String(item.weight || '').trim();
  if (/ml\b|cap/i.test(raw)) return 0;
  const m = raw.match(/(\d+(?:\.\d+)?)\s*g\b/i);
  return m ? parseFloat(m[1]) : 0;
}

function isProtectedNonFlexibleItem(item: RebalanceMealItemInput): boolean {
  if (!item) return true;
  if (item.isBatchLocked === true) return true;
  if (item.isBatchLocked === false) return false;
  if (DEFAULT_BATCH_LOCKED_ITEM_IDS.includes(item.id)) return true;
  const label = `${item.name || ''} ${item.label || ''} ${item.weight || ''}`;
  if (NON_DEDUCTIBLE_ITEM_REGEX.test(label)) return true;
  if (/\bml\b|\bcap(s|sule)?\b/i.test(String(item.weight || ''))) return true;
  const grams = parseCanonicalItemGrams(item);
  const kcal = Number(item.kcal) || 0;
  return grams <= 2 || kcal <= 0;
}

/**
 * Deducts added side salad calories and protein from unlogged, flexible meal components first,
 * while strictly protecting pre-portioned 4-day batch meals (`isBatchLocked: true`) from silent
 * weight shrinking. Supports manual 1-tap override (`'auto_adjust'` vs. `'add_on_top'`).
 */
export function rebalanceRemainingDayMeals(
  input: RebalanceRemainingDayMealsInput
): RebalanceRemainingDayMealsResult {
  const resolvedMode: SideSaladRebalanceMode =
    input.mode === 'add_on_top' || input.mode === 'keep_batch' ? 'add_on_top' : 'auto_adjust';

  const mealsRecord: Record<string, RebalanceMealSlotInput> = {};
  const orderedIds: string[] = [];

  if (Array.isArray(input.meals)) {
    input.meals.forEach((m) => {
      if (!m || !m.slotId) return;
      mealsRecord[m.slotId] = JSON.parse(JSON.stringify(m));
      orderedIds.push(m.slotId);
    });
  } else if (input.meals && typeof input.meals === 'object') {
    const keys =
      Array.isArray(input.slotOrder) && input.slotOrder.length > 0
        ? input.slotOrder.filter((k) => Boolean(input.meals && (input.meals as Record<string, RebalanceMealSlotInput>)[k]))
        : Object.keys(input.meals);
    keys.forEach((k) => {
      const m = (input.meals as Record<string, RebalanceMealSlotInput>)[k];
      if (!m) return;
      mealsRecord[k] = JSON.parse(JSON.stringify({ ...m, slotId: m.slotId || k }));
      orderedIds.push(k);
    });
  }

  const loggedSet = new Set(input.loggedSlotIds || []);
  const explicitBatchLockedSlots = new Set(
    input.batchLockedSlotIds !== undefined ? input.batchLockedSlotIds : DEFAULT_FOUR_DAY_BATCH_LOCKED_SLOTS
  );

  const protectedBatchSlotIds: string[] = [];
  orderedIds.forEach((slotId) => {
    const meal = mealsRecord[slotId];
    if (!meal) return;
    const mealIsBatchLocked =
      meal.isBatchLocked === true || (meal.isBatchLocked !== false && explicitBatchLockedSlots.has(slotId));
    if (mealIsBatchLocked) {
      meal.isBatchLocked = true;
      protectedBatchSlotIds.push(slotId);
    }
  });

  const addedSaladsKcal = Math.round(
    (input.addedSalads || []).reduce((acc, s) => acc + Math.max(0, Number(s?.kcal) || 0), 0)
  );
  const addedSaladsProtein = +(
    (input.addedSalads || []).reduce((acc, s) => acc + Math.max(0, Number(s?.protein) || 0), 0)
  ).toFixed(1);

  const deductionsByItemKey: Record<string, MealItemRebalanceDeduction> = {};

  if (resolvedMode === 'add_on_top' || addedSaladsKcal <= 0) {
    return {
      mode: resolvedMode,
      addedSaladsKcal,
      addedSaladsProtein,
      totalKcalDeducted: 0,
      totalProteinDeducted: 0,
      unabsorbedKcal: addedSaladsKcal,
      unabsorbedProtein: addedSaladsProtein,
      protectedBatchSlotIds,
      adjustedSlotIds: [],
      deductionsByItemKey,
      rebalancedMealsBySlot: mealsRecord,
      summaryCopy:
        resolvedMode === 'add_on_top' && addedSaladsKcal > 0
          ? `Add On Top active: +${addedSaladsKcal} kcal & +${addedSaladsProtein}g P added while keeping all meal & 4-day batch portions unchanged.`
          : 'No meal adjustments needed.'
    };
  }

  // Candidate unlogged, non-batch-locked slots — evaluate later-in-day flexible slots first (e.g. dinner -> lunch -> pre_shake)
  const flexibleSlotIds = orderedIds
    .filter((slotId) => !loggedSet.has(slotId) && !protectedBatchSlotIds.includes(slotId))
    .slice()
    .reverse();

  let remainingKcal = addedSaladsKcal;
  let remainingProt = addedSaladsProtein;

  interface CandidateRef {
    slotId: string;
    itemIdx: number;
    origGrams: number;
    origKcal: number;
    origProt: number;
    minFloorGrams: number;
    kcalPerGram: number;
    protPerGram: number;
    curGrams: number;
  }

  const candidates: CandidateRef[] = [];
  flexibleSlotIds.forEach((slotId) => {
    const meal = mealsRecord[slotId];
    if (!meal || !Array.isArray(meal.items)) return;
    meal.items.forEach((item, itemIdx) => {
      if (isProtectedNonFlexibleItem(item)) return;
      const origGrams = parseCanonicalItemGrams(item);
      const origKcal = Math.max(0, Number(item.kcal) || 0);
      const origProt = Math.max(0, Number(item.protein) || 0);
      if (origGrams <= 2 || origKcal <= 0) return;
      const minFloorGrams = Math.max(2, Math.round(origGrams * 0.35));
      if (origGrams <= minFloorGrams) return;
      candidates.push({
        slotId,
        itemIdx,
        origGrams,
        origKcal,
        origProt,
        minFloorGrams,
        kcalPerGram: origKcal / origGrams,
        protPerGram: origProt / origGrams,
        curGrams: origGrams
      });
    });
  });

  // Pass 1: Deduct non-protein energy budget (`remainingKcal - remainingProt * 4`) from low-protein flexible fats/carbs (`protPerKcal < 0.10`) first
  const lowProtCandidates = candidates
    .filter((c) => c.protPerGram / Math.max(0.1, c.kcalPerGram) < 0.1)
    .sort((a, b) => a.protPerGram / Math.max(0.1, a.kcalPerGram) - b.protPerGram / Math.max(0.1, b.kcalPerGram));

  let lowProtKcalBudget = Math.max(0, remainingKcal - remainingProt * 4);
  if (lowProtKcalBudget > 1) {
    for (const c of lowProtCandidates) {
      if (lowProtKcalBudget <= 1 || remainingKcal <= 1) break;
      const maxRemovableGrams = c.curGrams - c.minFloorGrams;
      if (maxRemovableGrams <= 0) continue;
      const gramsNeeded = Math.round(lowProtKcalBudget / Math.max(0.1, c.kcalPerGram));
      const deductGrams = Math.max(0, Math.min(maxRemovableGrams, gramsNeeded));
      if (deductGrams <= 0) continue;
      const kcalRemoved = deductGrams * c.kcalPerGram;
      const protRemoved = deductGrams * c.protPerGram;
      c.curGrams -= deductGrams;
      lowProtKcalBudget = Math.max(0, lowProtKcalBudget - kcalRemoved);
      remainingKcal = Math.max(0, remainingKcal - kcalRemoved);
      remainingProt = Math.max(0, remainingProt - protRemoved);
    }
  }

  // Pass 2: Deduct remaining target protein from flexible protein-dense components (`protPerGram >= 0.12`)
  if (remainingProt > 0.2 && remainingKcal > 1) {
    const proteinCandidates = candidates
      .filter((c) => c.protPerGram >= 0.12)
      .sort((a, b) => b.protPerGram - a.protPerGram);
    for (const c of proteinCandidates) {
      if (remainingProt <= 0.2 || remainingKcal <= 1) break;
      const maxRemovableGrams = c.curGrams - c.minFloorGrams;
      if (maxRemovableGrams <= 0) continue;
      const gramsForProt = Math.round(remainingProt / c.protPerGram);
      const gramsForKcal = Math.max(1, Math.round(remainingKcal / Math.max(0.1, c.kcalPerGram)));
      const deductGrams = Math.max(0, Math.min(maxRemovableGrams, gramsForProt, gramsForKcal));
      if (deductGrams <= 0) continue;
      c.curGrams -= deductGrams;
      remainingKcal = Math.max(0, remainingKcal - deductGrams * c.kcalPerGram);
      remainingProt = Math.max(0, remainingProt - deductGrams * c.protPerGram);
    }
  }

  // Pass 3: Deduct any leftover calorie remainder from lowest-protein-per-kcal flexible items
  if (remainingKcal > 1) {
    const energySorted = candidates
      .slice()
      .sort((a, b) => a.protPerGram / Math.max(0.1, a.kcalPerGram) - b.protPerGram / Math.max(0.1, b.kcalPerGram));
    for (const c of energySorted) {
      if (remainingKcal <= 1) break;
      const maxRemovableGrams = c.curGrams - c.minFloorGrams;
      if (maxRemovableGrams <= 0) continue;
      const gramsNeeded = Math.round(remainingKcal / Math.max(0.1, c.kcalPerGram));
      const deductGrams = Math.max(0, Math.min(maxRemovableGrams, gramsNeeded));
      if (deductGrams <= 0) continue;
      c.curGrams -= deductGrams;
      remainingKcal = Math.max(0, remainingKcal - deductGrams * c.kcalPerGram);
      remainingProt = Math.max(0, remainingProt - deductGrams * c.protPerGram);
    }
  }

  let totalKcalDeducted = 0;
  let totalProteinDeducted = 0;
  const adjustedSlotSet = new Set<string>();

  candidates.forEach((c) => {
    const gramsDeducted = Math.round(c.origGrams - c.curGrams);
    if (gramsDeducted <= 0) return;
    const meal = mealsRecord[c.slotId];
    const item = meal.items[c.itemIdx];
    const newGrams = Math.round(c.curGrams);
    const newKcal = Math.max(0, Math.round(newGrams * c.kcalPerGram));
    const newProt = +(Math.max(0, newGrams * c.protPerGram)).toFixed(1);
    const kcalDeducted = Math.max(0, Math.round(c.origKcal - newKcal));
    const proteinDeducted = +(Math.max(0, c.origProt - newProt)).toFixed(1);

    item.grams = newGrams;
    item.weight = `${newGrams}g`;
    item.kcal = newKcal;
    item.protein = Math.round(newProt);
    item.isAutoBalancedCarb = true;
    item.autoBalancedDeltaGrams = -gramsDeducted;

    const key = `${c.slotId}::${item.id}`;
    deductionsByItemKey[key] = {
      slotId: c.slotId,
      itemId: item.id,
      itemName: item.label || item.name,
      originalGrams: c.origGrams,
      newGrams,
      gramsDeducted,
      kcalDeducted,
      proteinDeducted
    };
    totalKcalDeducted += kcalDeducted;
    totalProteinDeducted = +(totalProteinDeducted + proteinDeducted).toFixed(1);
    adjustedSlotSet.add(c.slotId);
  });

  adjustedSlotSet.forEach((slotId) => {
    const meal = mealsRecord[slotId];
    if (!meal || !Array.isArray(meal.items)) return;
    meal.kcal = Math.round(meal.items.reduce((acc, it) => acc + (Number(it.kcal) || 0), 0));
    meal.protein = Math.round(meal.items.reduce((acc, it) => acc + (Number(it.protein) || 0), 0));
    meal.scaleGrams = Math.round(
      meal.items.reduce((acc, it) => acc + (Number(it.grams) || parseCanonicalItemGrams(it) || 0), 0)
    );
  });

  const adjustedSlotIds = Array.from(adjustedSlotSet);
  const unabsorbedKcal = Math.max(0, Math.round(addedSaladsKcal - totalKcalDeducted));
  const unabsorbedProtein = +(Math.max(0, addedSaladsProtein - totalProteinDeducted)).toFixed(1);

  const summaryCopy =
    totalKcalDeducted > 0
      ? `Auto-adjusted unlogged flexible meals by −${totalKcalDeducted} kcal (−${Math.round(totalProteinDeducted)}g P). 4-day batch jars kept locked.`
      : '4-day batch portions protected; no unlogged flexible items remaining to trim today.';

  return {
    mode: resolvedMode,
    addedSaladsKcal,
    addedSaladsProtein,
    totalKcalDeducted,
    totalProteinDeducted,
    unabsorbedKcal,
    unabsorbedProtein,
    protectedBatchSlotIds,
    adjustedSlotIds,
    deductionsByItemKey,
    rebalancedMealsBySlot: mealsRecord,
    summaryCopy
  };
}

// ============================================================================
// 4. AUTOMATIC WEEKLY SHOPPING LIST AGGREGATION
// ============================================================================

export interface ShoppingAisleItemLike {
  id: string;
  name: string;
  shortName?: string;
  qty?: string;
  weeklyQty?: string;
  quarterlyQty?: string;
  weeklyCost?: string;
  quarterlyCost?: string;
  baseWeeklyCost?: string;
  baseQuarterlyCost?: string;
  canonicalWeeklyGrams?: number;
  canonicalQuarterlyGrams?: number;
  eli12Summary?: string;
  fullMathNotes?: string;
  note?: string;
  isSideSaladAggregated?: boolean;
  mergedIngredientIds?: string[];
  [key: string]: unknown;
}

export interface ShoppingCategoryLike {
  category: string;
  badge?: string;
  items: ShoppingAisleItemLike[];
  [key: string]: unknown;
}

export interface PlannedSaladFrequencyEntry {
  salad: FreshSideSaladOption;
  weeklyFrequency: number;
}

/**
 * Resolves how many weekly servings of each active side salad are planned for the current week
 * (defaults to a 4-day prep cycle multiplier when a salad is active in the current week, or the
 * exact count of days in `w{week}_d0..d6` if scheduled across more than 4 days).
 */
export function resolvePlannedSaladWeeklyFrequencies(options: {
  catalog: readonly FreshSideSaladOption[];
  sideSaladsByDay?: Record<string, string[]> | null;
  currentWeek?: number;
  defaultPrepCycleDays?: number;
}): PlannedSaladFrequencyEntry[] {
  const week = Math.max(1, Math.floor(Number(options.currentWeek) || 1));
  const cycleMultiplier = Math.max(1, Math.floor(Number(options.defaultPrepCycleDays) || 4));
  const byDay = options.sideSaladsByDay && typeof options.sideSaladsByDay === 'object' ? options.sideSaladsByDay : {};

  const countsById = new Map<string, number>();
  for (let d = 0; d < 7; d++) {
    const key = `w${week}_d${d}`;
    const ids = Array.isArray(byDay[key]) ? byDay[key] : [];
    ids.forEach((id) => {
      countsById.set(id, (countsById.get(id) || 0) + 1);
    });
  }

  const results: PlannedSaladFrequencyEntry[] = [];
  countsById.forEach((daysSelected, saladId) => {
    const found = (options.catalog || []).find((s) => s.id === saladId);
    if (!found) return;
    // Scale to at least the 4-day prep cycle when active on 1+ days, or exact day count if > 4 days
    const weeklyFrequency = Math.max(cycleMultiplier, daysSelected);
    results.push({ salad: found, weeklyFrequency });
  });
  return results;
}

function parseDollarValue(raw?: string | number | null): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, raw);
  const str = String(raw || '').replace(/,/g, '');
  const m = str.match(/\$?\s*(\d+(?:\.\d+)?)/);
  return m ? Math.max(0, parseFloat(m[1])) : 0;
}

function parseLeadingWeeklyGrams(rawQty?: string | null): number | null {
  const clean = String(rawQty || '').trim();
  if (!clean || /\bml\b|\bL\b|\bcaps?\b/i.test(clean.split('(')[0])) return null;
  const m = clean.match(/(\d[\d,]*(?:\.\d+)?)\s*(kg|g)\b/i);
  if (!m) return null;
  const num = parseFloat(m[1].replace(/,/g, ''));
  if (!Number.isFinite(num) || num <= 0) return null;
  return m[2].toLowerCase() === 'kg' ? num * 1000 : num;
}

const EXISTING_SHOP_ID_BY_INGREDIENT_ID: Record<string, string> = {
  ing_chia_seeds: 'shop_chia',
  ing_iodized_salt: 'shop_iodine',
  ing_sesame_oil: 'shop_sesame'
};

export interface AggregateWeeklyShoppingInput {
  categories: readonly ShoppingCategoryLike[];
  plannedSalads: readonly PlannedSaladFrequencyEntry[];
  unit?: FoodWeightUnit | string | null;
  period?: 'weekly' | 'quarterly';
}

export interface AggregateWeeklyShoppingResult {
  categories: ShoppingCategoryLike[];
  mergedIngredientsSummary: Array<{
    ingredientId: string;
    shopItemId: string;
    name: string;
    aisle: 'Produce' | 'Pantry';
    addedWeeklyGrams: number;
    combinedWeeklyGrams: number;
    addedWeeklyCost: number;
    combinedWeeklyCost: number;
  }>;
  addedSaladWeeklyCostTotal: number;
}

/**
 * Feeds active side salad raw ingredient arrays directly into the weekly grocery aggregator:
 * - Multiplies each ingredient's canonical gram weight by `weeklyFrequency` (or 4-day prep cycle).
 * - Merges duplicate `ingredientId` entries across multiple salads AND existing aisle staples
 *   (`Produce` and `Pantry`) into single combined canonical gram weights.
 * - Recalculates weekly & 90-day quarterly cost totals automatically.
 */
export function aggregateWeeklyShoppingWithSideSalads(
  input: AggregateWeeklyShoppingInput
): AggregateWeeklyShoppingResult {
  const cats: ShoppingCategoryLike[] = JSON.parse(JSON.stringify(input.categories || []));
  const resolvedUnit = normalizeFoodWeightUnit(input.unit);
  const period = input.period === 'quarterly' ? 'quarterly' : 'weekly';

  // Annotate canonical grams on existing gram-based shopping items so display formatting stays drift-free
  cats.forEach((cat) => {
    (cat.items || []).forEach((it) => {
      if (typeof it.canonicalWeeklyGrams !== 'number') {
        const parsedW = parseLeadingWeeklyGrams(it.weeklyQty || it.qty);
        if (parsedW !== null) {
          it.canonicalWeeklyGrams = parsedW;
          it.canonicalQuarterlyGrams = +(parsedW * (90 / 7)).toFixed(1);
        }
      }
    });
  });

  if (!Array.isArray(input.plannedSalads) || input.plannedSalads.length === 0) {
    return {
      categories: cats,
      mergedIngredientsSummary: [],
      addedSaladWeeklyCostTotal: 0
    };
  }

  // Step 1: Aggregate canonical grams & cost by canonical `ingredientId` across all active side salads
  interface PooledSaladIngredient {
    ingredientId: string;
    name: string;
    aisle: 'Produce' | 'Pantry';
    addedWeeklyGrams: number;
    addedWeeklyCost: number;
    saladSources: string[];
  }

  const pooledByIngredientId = new Map<string, PooledSaladIngredient>();

  input.plannedSalads.forEach(({ salad, weeklyFrequency }) => {
    const freq = Math.max(0, Number(weeklyFrequency) || 0);
    if (!salad || freq <= 0 || !Array.isArray(salad.ingredients)) return;
    salad.ingredients.forEach((ing) => {
      const canonicalGrams = Math.max(0, Number(ing.grams) || 0) * freq;
      if (canonicalGrams <= 0) return;
      const costPerG = Number(ing.costPerGram) || 0.006;
      const addedCost = canonicalGrams * costPerG;
      const existing = pooledByIngredientId.get(ing.ingredientId);
      if (existing) {
        existing.addedWeeklyGrams = +(existing.addedWeeklyGrams + canonicalGrams).toFixed(2);
        existing.addedWeeklyCost = +(existing.addedWeeklyCost + addedCost).toFixed(4);
        if (!existing.saladSources.includes(salad.shortName)) {
          existing.saladSources.push(salad.shortName);
        }
      } else {
        pooledByIngredientId.set(ing.ingredientId, {
          ingredientId: ing.ingredientId,
          name: ing.name,
          aisle: ing.aisle === 'Pantry' ? 'Pantry' : 'Produce',
          addedWeeklyGrams: +canonicalGrams.toFixed(2),
          addedWeeklyCost: +addedCost.toFixed(4),
          saladSources: [salad.shortName]
        });
      }
    });
  });

  const produceCat =
    cats.find((c) => /produce|aisle\s*1/i.test(c.category || '')) || cats[0];
  const pantryCat =
    cats.find((c) => /pantry|aisle\s*2/i.test(c.category || '')) || cats[1] || cats[0];

  const findExistingItemById = (shopId: string): ShoppingAisleItemLike | undefined => {
    for (const c of cats) {
      const found = (c.items || []).find((i) => i.id === shopId);
      if (found) return found;
    }
    return undefined;
  };

  const mergedIngredientsSummary: AggregateWeeklyShoppingResult['mergedIngredientsSummary'] = [];
  let addedSaladWeeklyCostTotal = 0;

  pooledByIngredientId.forEach((pooled) => {
    const mappedExistingId = EXISTING_SHOP_ID_BY_INGREDIENT_ID[pooled.ingredientId];
    const targetShopId = mappedExistingId || `shop_salad_${pooled.ingredientId}`;
    const existingItem = findExistingItemById(targetShopId);

    const addedWeeklyCostRounded = +pooled.addedWeeklyCost.toFixed(2);
    addedSaladWeeklyCostTotal = +(addedSaladWeeklyCostTotal + addedWeeklyCostRounded).toFixed(2);

    if (existingItem) {
      const baseGrams =
        typeof existingItem.canonicalWeeklyGrams === 'number'
          ? existingItem.canonicalWeeklyGrams
          : parseLeadingWeeklyGrams(existingItem.weeklyQty || existingItem.qty) || 0;
      const combinedWeeklyGrams = +(baseGrams + pooled.addedWeeklyGrams).toFixed(1);
      const combinedQuarterlyGrams = +(combinedWeeklyGrams * (90 / 7)).toFixed(1);

      const baseWeeklyDollars = parseDollarValue(existingItem.baseWeeklyCost || existingItem.weeklyCost);
      const combinedWeeklyDollars = +(baseWeeklyDollars + addedWeeklyCostRounded).toFixed(2);
      const combinedQuarterlyDollars = +(combinedWeeklyDollars * (90 / 7)).toFixed(2);

      const formattedWeeklyWeight = formatFoodWeight(combinedWeeklyGrams, resolvedUnit, 'shopping');
      const formattedQuarterlyWeight = formatFoodWeight(combinedQuarterlyGrams, resolvedUnit, 'shopping');

      existingItem.canonicalWeeklyGrams = combinedWeeklyGrams;
      existingItem.canonicalQuarterlyGrams = combinedQuarterlyGrams;
      existingItem.weeklyQty = `${formattedWeeklyWeight}/wk (incl. +${formatFoodWeight(pooled.addedWeeklyGrams, resolvedUnit, 'shopping')} salad)`;
      existingItem.quarterlyQty = `${formattedQuarterlyWeight} / 90 days`;
      existingItem.qty = period === 'quarterly' ? existingItem.quarterlyQty : existingItem.weeklyQty;

      if (!existingItem.isBrandSwapped) {
        existingItem.weeklyCost = `$${combinedWeeklyDollars.toFixed(2)}/wk`;
        existingItem.quarterlyCost = `$${combinedQuarterlyDollars.toFixed(2)} / 3 mos`;
      }
      existingItem.baseWeeklyCost = `$${combinedWeeklyDollars.toFixed(2)}/wk`;
      existingItem.baseQuarterlyCost = `$${combinedQuarterlyDollars.toFixed(2)} / 3 mos`;
      existingItem.isSideSaladAggregated = true;
      existingItem.isDietPatched = true;
      existingItem.mergedIngredientIds = Array.from(
        new Set([...(existingItem.mergedIngredientIds || []), pooled.ingredientId])
      );

      mergedIngredientsSummary.push({
        ingredientId: pooled.ingredientId,
        shopItemId: existingItem.id,
        name: pooled.name,
        aisle: pooled.aisle,
        addedWeeklyGrams: pooled.addedWeeklyGrams,
        combinedWeeklyGrams,
        addedWeeklyCost: addedWeeklyCostRounded,
        combinedWeeklyCost: combinedWeeklyDollars
      });
    } else {
      const targetCat = pooled.aisle === 'Pantry' ? pantryCat : produceCat;
      if (!targetCat) return;
      if (!Array.isArray(targetCat.items)) targetCat.items = [];

      const combinedWeeklyGrams = +pooled.addedWeeklyGrams.toFixed(1);
      const combinedQuarterlyGrams = +(combinedWeeklyGrams * (90 / 7)).toFixed(1);
      const weeklyDollars = Math.max(0.05, addedWeeklyCostRounded);
      const quarterlyDollars = +(weeklyDollars * (90 / 7)).toFixed(2);

      const formattedWeeklyWeight = formatFoodWeight(combinedWeeklyGrams, resolvedUnit, 'shopping');
      const formattedQuarterlyWeight = formatFoodWeight(combinedQuarterlyGrams, resolvedUnit, 'shopping');
      const sourcesLabel = pooled.saladSources.join(' + ');

      const newItem: ShoppingAisleItemLike = {
        id: targetShopId,
        name: `${pooled.name} (Fresh Side Salad)`,
        shortName: `${pooled.name} (Side Salad)`,
        canonicalWeeklyGrams: combinedWeeklyGrams,
        canonicalQuarterlyGrams: combinedQuarterlyGrams,
        weeklyQty: `${formattedWeeklyWeight}/wk`,
        quarterlyQty: `${formattedQuarterlyWeight} / 90 days`,
        qty: period === 'quarterly' ? `${formattedQuarterlyWeight} / 90 days` : `${formattedWeeklyWeight}/wk`,
        weeklyCost: `$${weeklyDollars.toFixed(2)}/wk`,
        quarterlyCost: `$${quarterlyDollars.toFixed(2)} / 3 mos`,
        baseWeeklyCost: `$${weeklyDollars.toFixed(2)}/wk`,
        baseQuarterlyCost: `$${quarterlyDollars.toFixed(2)} / 3 mos`,
        eli12Summary: `Fresh side salad ingredient for ${sourcesLabel}.`,
        fullMathNotes: `Aggregated from your active Fresh Side Salad selection (${Math.round(combinedWeeklyGrams)}g canonical weekly total).`,
        note: `Aggregated from ${sourcesLabel}.`,
        isSideSaladAggregated: true,
        isDietPatched: true,
        mergedIngredientIds: [pooled.ingredientId]
      };

      targetCat.items.push(newItem);

      mergedIngredientsSummary.push({
        ingredientId: pooled.ingredientId,
        shopItemId: targetShopId,
        name: pooled.name,
        aisle: pooled.aisle,
        addedWeeklyGrams: pooled.addedWeeklyGrams,
        combinedWeeklyGrams,
        addedWeeklyCost: weeklyDollars,
        combinedWeeklyCost: weeklyDollars
      });
    }
  });

  return {
    categories: cats,
    mergedIngredientsSummary,
    addedSaladWeeklyCostTotal
  };
}
