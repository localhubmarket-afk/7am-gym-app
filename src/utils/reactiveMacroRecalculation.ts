/**
 * Reactive Macro Recalculation & Automated Calorie Budget Protection Engine
 * (WCAG 2.2 AA & COGA Compliant • ELI12 Copy • Zero Secondary API Calls)
 *
 * Capabilities:
 * 1. Dynamic Array Summation: Always computes meal kcal, protein, and grams
 *    directly by summing nested items inside `meal.items`.
 * 2. Instant Reactive Totals: Computes eaten calories, planned calories, and
 *    daily remaining calories in-memory on the exact millisecond `+` is tapped.
 * 3. Automated Budget Protection: When a 1-tap Nutritional Nudge pushes the day
 *    over `dailyCalorieLimit`, automatically deducts equivalent calories/grams
 *    from a flexible carbohydrate (like rice or oats) in a future meal.
 * 4. Non-Intrusive Notification: Generates brief ELI12 toast copy
 *    (e.g., "Broccoli added! Evening rice adjusted by -15g to keep you on target.")
 *    without requiring a confirmation modal.
 */

import {
  PRODUCT_THUMBNAILS,
  estimateIngredientServingCost,
  resolveIngredientImageUrl,
  type IngredientCategory,
  type MealIngredientItem,
  type MealSlotPlanShape
} from './ingredientSwapEngine';

export interface NutritionalNudgeOption {
  id: string;
  name: string;
  shortName: string;
  weight: string;
  grams: number;
  kcal: number;
  protein: number;
  costPerServing: number;
  category: IngredientCategory;
  benefitLabel: string;
  imageUrl: string;
}

export interface StoredNutritionalNudgeItem extends MealIngredientItem {
  nudgeOptionId: string;
  isNutritionalNudge: true;
  addedAt: string;
}

export interface StoredCarbBudgetAdjustment {
  slotId: string;
  itemId: string;
  carbShortName: string;
  timingLabel: string;
  gramsDeducted: number;
  kcalDeducted: number;
  proteinDeducted: number;
  updatedAt: string;
}

export interface AutoBalanceAdjustmentSummary {
  applied: boolean;
  futureSlotId: string | null;
  itemId: string | null;
  carbShortName: string | null;
  timingLabel: string | null;
  gramsDeducted: number;
  kcalDeducted: number;
}

export interface ReactiveMealTotals {
  kcal: number;
  protein: number;
  grams: number;
  cost: number;
}

export interface ApplyNutritionalNudgeParams {
  meals: Record<string, MealSlotPlanShape>;
  slotOrder?: string[];
  targetSlotId: string;
  nudgeOption?: NutritionalNudgeOption;
  dailyCalorieLimit: number;
  eatenKcalBeforeTap?: number;
  quickAddKcalToday?: number;
  loggedSlotIds?: string[];
  nowIso?: string;
}

export interface ApplyNutritionalNudgeResult {
  meals: Record<string, MealSlotPlanShape>;
  addedItem: StoredNutritionalNudgeItem;
  updatedTargetMeal: MealSlotPlanShape;
  plannedDailyKcal: number;
  plannedDailyProtein: number;
  eatenKcalAfterTap: number;
  remainingCaloriesBeforeTap: number;
  remainingCaloriesAfterTap: number;
  autoBalance: AutoBalanceAdjustmentSummary;
  toastMessage: string;
}

export const DEFAULT_MEAL_SLOT_ORDER = ['pre_shake', 'post_oats', 'lunch', 'dinner'] as const;

export const NUTRITIONAL_NUDGE_CATALOG: Record<string, NutritionalNudgeOption> = {
  broccoli: {
    id: 'nudge_steamed_broccoli',
    name: 'Steamed Broccoli Florets',
    shortName: 'Broccoli',
    weight: '65g',
    grams: 65,
    kcal: 20,
    protein: 2,
    costPerServing: 0.31,
    category: 'produce',
    benefitLabel: 'Fiber + Vitamin C boost',
    imageUrl: PRODUCT_THUMBNAILS.broccoli
  },
  spinach: {
    id: 'nudge_baby_spinach',
    name: 'Fresh Baby Spinach',
    shortName: 'Spinach',
    weight: '65g',
    grams: 65,
    kcal: 15,
    protein: 2,
    costPerServing: 0.28,
    category: 'produce',
    benefitLabel: 'Dark greens + Iron boost',
    imageUrl: PRODUCT_THUMBNAILS.spinach
  },
  green_beans: {
    id: 'nudge_green_beans',
    name: 'Crisp Steamed Green Beans',
    shortName: 'Green Beans',
    weight: '80g',
    grams: 80,
    kcal: 25,
    protein: 2,
    costPerServing: 0.34,
    category: 'produce',
    benefitLabel: 'Extra volume + Fiber',
    imageUrl: PRODUCT_THUMBNAILS.greenBeans
  },
  blueberries: {
    id: 'nudge_wild_blueberries',
    name: 'Wild Blueberries',
    shortName: 'Blueberries',
    weight: '55g',
    grams: 55,
    kcal: 30,
    protein: 1,
    costPerServing: 0.38,
    category: 'produce',
    benefitLabel: 'Antioxidants + Fiber',
    imageUrl: PRODUCT_THUMBNAILS.blueberries
  }
};

const FLEXIBLE_CARB_PATTERN =
  /\b(rice|oats|oatmeal|sweet\s+potato|potato|quinoa|buckwheat|cream\s+of\s+rice|pasta|banana)\b/i;

const MIN_SAFE_CARB_GRAMS = 15;

/**
 * Dynamically sums all nested item values inside a meal's `items` array.
 * Never relies on stale cached meal headers.
 */
export function sumMealItemsDynamic(items: Array<Partial<MealIngredientItem>> | null | undefined): ReactiveMealTotals {
  const list = Array.isArray(items) ? items : [];
  let rawKcal = 0;
  let rawProtein = 0;
  let rawGrams = 0;
  let rawCost = 0;

  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    rawKcal += Math.max(0, Number(item.kcal) || 0);
    rawProtein += Math.max(0, Number(item.protein) || 0);
    rawGrams += Math.max(0, Number(item.grams) || parseFloat(String(item.weight || '0')) || 0);
    rawCost += Math.max(0, estimateIngredientServingCost(item));
  }

  return {
    kcal: Math.round(rawKcal),
    protein: Math.round(rawProtein * 10) / 10,
    grams: Math.round(rawGrams),
    cost: +rawCost.toFixed(2)
  };
}

/**
 * Returns a cloned meal with `kcal`, `protein`, and `scaleGrams` dynamically
 * recomputed from `meal.items`.
 */
export function recalculateMealFromItems<T extends MealSlotPlanShape>(meal: T): T {
  const safeItems = Array.isArray(meal?.items) ? meal.items.map((it) => ({ ...it })) : [];
  const totals = sumMealItemsDynamic(safeItems);
  return {
    ...meal,
    items: safeItems,
    kcal: totals.kcal,
    protein: Math.round(totals.protein),
    scaleGrams: totals.grams,
    mealCost: typeof meal?.mealCost === 'number' ? meal.mealCost : totals.cost
  };
}

/**
 * Picks a contextual 1-tap vegetable / micronutrient nudge for a meal slot.
 */
export function resolveSuggestedNudgeForSlot(
  slotId: string,
  items?: Array<Partial<MealIngredientItem>> | null
): NutritionalNudgeOption {
  const list = Array.isArray(items) ? items : [];
  const hay = list.map((it) => `${it?.name || ''} ${it?.label || ''}`.toLowerCase()).join(' ');

  if (slotId === 'pre_shake') {
    return NUTRITIONAL_NUDGE_CATALOG.spinach;
  }
  if (slotId === 'post_oats') {
    return hay.includes('spinach') ? NUTRITIONAL_NUDGE_CATALOG.blueberries : NUTRITIONAL_NUDGE_CATALOG.spinach;
  }
  if (hay.includes('broccoli') && hay.includes('nudge')) {
    return NUTRITIONAL_NUDGE_CATALOG.spinach;
  }
  return NUTRITIONAL_NUDGE_CATALOG.broccoli;
}

function resolveSlotTimingWord(slotId: string, slotIndex: number, totalSlots: number): string {
  const lower = String(slotId || '').toLowerCase();
  if (lower.includes('dinner') || lower.includes('evening') || slotIndex === totalSlots - 1) {
    return 'Evening';
  }
  if (lower.includes('lunch') || lower.includes('midday')) {
    return 'Lunch';
  }
  if (lower.includes('post_oats') || lower.includes('breakfast') || lower.includes('morning')) {
    return 'Morning';
  }
  return 'Later';
}

function resolveShortCarbName(item: Partial<MealIngredientItem>): string {
  const lower = `${item.label || ''} ${item.name || ''}`.toLowerCase();
  if (lower.includes('rice')) return 'rice';
  if (lower.includes('oats') || lower.includes('oatmeal')) return 'oats';
  if (lower.includes('sweet potato')) return 'sweet potato';
  if (lower.includes('quinoa')) return 'quinoa';
  if (lower.includes('buckwheat')) return 'buckwheat';
  if (lower.includes('pasta')) return 'pasta';
  if (lower.includes('potato')) return 'potato';
  if (lower.includes('banana')) return 'banana';
  return 'carbs';
}

export function isFlexibleCarbItem(item: Partial<MealIngredientItem> | null | undefined): boolean {
  if (!item || typeof item !== 'object') return false;
  if ((item as any).isNutritionalNudge) return false;
  const grams = Number(item.grams) || parseFloat(String(item.weight || '0')) || 0;
  const kcal = Number(item.kcal) || 0;
  if (grams <= MIN_SAFE_CARB_GRAMS || kcal <= 10) return false;
  if (item.category === 'rice_carbs' || item.category === 'oats_grains') return true;
  const text = `${item.id || ''} ${item.label || ''} ${item.name || ''}`;
  return FLEXIBLE_CARB_PATTERN.test(text);
}

/**
 * Pure reactive calculation for a 1-tap Nutritional Nudge:
 * 1. Appends the nudge food to `meals[targetSlotId].items`.
 * 2. Dynamically sums all nested item values for every meal.
 * 3. Updates `remainingCaloriesAfterTap` immediately (`-nudge.kcal`).
 * 4. If planned daily calories exceed `dailyCalorieLimit`, automatically deducts
 *    the overflow calories from a flexible carb (e.g., rice or oats) in a future meal
 *    and builds a non-intrusive toast message.
 */
export function applyNutritionalNudgeWithBudgetProtection(
  params: ApplyNutritionalNudgeParams
): ApplyNutritionalNudgeResult {
  const slotOrder =
    Array.isArray(params.slotOrder) && params.slotOrder.length > 0
      ? params.slotOrder.slice()
      : Object.keys(params.meals || {});

  const clonedMeals: Record<string, MealSlotPlanShape> = {};
  for (const key of Object.keys(params.meals || {})) {
    clonedMeals[key] = recalculateMealFromItems(JSON.parse(JSON.stringify(params.meals[key])));
  }

  const targetSlotId = params.targetSlotId;
  if (!clonedMeals[targetSlotId]) {
    clonedMeals[targetSlotId] = {
      slotId: targetSlotId,
      title: targetSlotId,
      kcal: 0,
      protein: 0,
      scaleGrams: 0,
      items: []
    };
    if (!slotOrder.includes(targetSlotId)) slotOrder.push(targetSlotId);
  }

  const chosenNudge =
    params.nudgeOption || resolveSuggestedNudgeForSlot(targetSlotId, clonedMeals[targetSlotId].items);
  const nowIso = params.nowIso || new Date().toISOString();
  const existingNudgeCount = (clonedMeals[targetSlotId].items || []).filter(
    (it: any) => Boolean(it && it.isNutritionalNudge)
  ).length;

  const addedItem: StoredNutritionalNudgeItem = {
    id: `${chosenNudge.id}_${existingNudgeCount + 1}`,
    nudgeOptionId: chosenNudge.id,
    name: chosenNudge.name,
    label: chosenNudge.name,
    weight: chosenNudge.weight,
    grams: chosenNudge.grams,
    kcal: chosenNudge.kcal,
    protein: chosenNudge.protein,
    costPerServing: chosenNudge.costPerServing,
    category: chosenNudge.category,
    imageUrl: resolveIngredientImageUrl({ name: chosenNudge.name, imageUrl: chosenNudge.imageUrl }),
    isNutritionalNudge: true,
    addedAt: nowIso
  };

  // 1. Append to target meal's items array & dynamically recompute meal totals
  clonedMeals[targetSlotId].items = [...clonedMeals[targetSlotId].items, addedItem];
  clonedMeals[targetSlotId] = recalculateMealFromItems(clonedMeals[targetSlotId]);

  const dailyLimit = Math.max(0, Math.round(Number(params.dailyCalorieLimit) || 0));
  const quickAddKcal = Math.max(0, Math.round(Number(params.quickAddKcalToday) || 0));
  const eatenBefore = Math.max(0, Math.round(Number(params.eatenKcalBeforeTap) || 0));
  const eatenAfter = eatenBefore + chosenNudge.kcal;

  const remainingBefore = Math.max(0, dailyLimit - eatenBefore);
  const remainingAfter = Math.max(0, dailyLimit - eatenAfter);

  // 2. Sum all meals across the day to check whether adding this vegetable exceeds dailyCalorieLimit
  let rawPlannedKcal = quickAddKcal;
  for (const sId of slotOrder) {
    if (clonedMeals[sId]) {
      rawPlannedKcal += clonedMeals[sId].kcal;
    }
  }

  const loggedSet = new Set(params.loggedSlotIds || []);
  const targetIdx = slotOrder.indexOf(targetSlotId);

  let autoBalance: AutoBalanceAdjustmentSummary = {
    applied: false,
    futureSlotId: null,
    itemId: null,
    carbShortName: null,
    timingLabel: null,
    gramsDeducted: 0,
    kcalDeducted: 0
  };

  const overflowKcal = dailyLimit > 0 ? rawPlannedKcal - dailyLimit : 0;

  if (overflowKcal > 0) {
    // Prioritize future unlogged meals in reverse order (Evening/Dinner first, then Lunch, etc.)
    const futureSlots =
      targetIdx >= 0 ? slotOrder.slice(targetIdx + 1).reverse() : slotOrder.slice().reverse();
    const fallbackUnloggedSlots = slotOrder
      .filter((sId) => sId !== targetSlotId && !loggedSet.has(sId) && !futureSlots.includes(sId))
      .reverse();
    const candidateSlots = [
      ...futureSlots.filter((sId) => !loggedSet.has(sId)),
      ...fallbackUnloggedSlots
    ];

    for (const candSlotId of candidateSlots) {
      const candMeal = clonedMeals[candSlotId];
      if (!candMeal || !Array.isArray(candMeal.items)) continue;

      const carbIdx = candMeal.items.findIndex((it) => isFlexibleCarbItem(it));
      if (carbIdx < 0) continue;

      const carbItem = candMeal.items[carbIdx];
      const origGrams = Math.max(1, Number(carbItem.grams) || parseFloat(String(carbItem.weight || '0')) || 100);
      const origKcal = Math.max(1, Number(carbItem.kcal) || 100);
      const origProtein = Math.max(0, Number(carbItem.protein) || 0);

      const kcalPerGram = origKcal / origGrams;
      const proteinPerGram = origProtein / origGrams;
      const maxRemovableGrams = Math.max(0, origGrams - MIN_SAFE_CARB_GRAMS);
      if (maxRemovableGrams <= 0) continue;

      const desiredGramsToCut = Math.max(1, Math.round(overflowKcal / kcalPerGram));
      const gramsDeducted = Math.min(maxRemovableGrams, desiredGramsToCut);
      const kcalDeducted = Math.min(
        origKcal - Math.round(MIN_SAFE_CARB_GRAMS * kcalPerGram),
        Math.min(overflowKcal, Math.max(1, Math.round(gramsDeducted * kcalPerGram)))
      );
      const nextGrams = Math.max(MIN_SAFE_CARB_GRAMS, Math.round(origGrams - gramsDeducted));
      const nextKcal = Math.max(1, Math.round(origKcal - kcalDeducted));
      const proteinDeducted = Math.max(0, Math.round(gramsDeducted * proteinPerGram));
      const nextProtein = Math.max(0, Math.round(origProtein - proteinDeducted));

      candMeal.items[carbIdx] = {
        ...carbItem,
        grams: nextGrams,
        weight: `${nextGrams}g`,
        kcal: nextKcal,
        protein: nextProtein
      };

      // Dynamically re-sum the future meal after deducting flexible carbs
      clonedMeals[candSlotId] = recalculateMealFromItems(candMeal);

      const slotPos = slotOrder.indexOf(candSlotId);
      const timingLabel = resolveSlotTimingWord(candSlotId, slotPos, slotOrder.length);
      const carbShortName = resolveShortCarbName(carbItem);

      autoBalance = {
        applied: true,
        futureSlotId: candSlotId,
        itemId: carbItem.id,
        carbShortName,
        timingLabel,
        gramsDeducted,
        kcalDeducted
      };
      break;
    }
  }

  let plannedDailyKcal = quickAddKcal;
  let plannedDailyProtein = 0;
  for (const sId of slotOrder) {
    if (clonedMeals[sId]) {
      plannedDailyKcal += clonedMeals[sId].kcal;
      plannedDailyProtein += clonedMeals[sId].protein;
    }
  }

  const toastMessage = autoBalance.applied
    ? `${chosenNudge.shortName} added! ${autoBalance.timingLabel} ${autoBalance.carbShortName} adjusted by -${autoBalance.gramsDeducted}g to keep you on target.`
    : `${chosenNudge.shortName} added! +${chosenNudge.kcal} kcal and +${chosenNudge.protein}g protein logged.`;

  return {
    meals: clonedMeals,
    addedItem,
    updatedTargetMeal: clonedMeals[targetSlotId],
    plannedDailyKcal: Math.round(plannedDailyKcal),
    plannedDailyProtein: Math.round(plannedDailyProtein),
    eatenKcalAfterTap: eatenAfter,
    remainingCaloriesBeforeTap: remainingBefore,
    remainingCaloriesAfterTap: remainingAfter,
    autoBalance,
    toastMessage
  };
}

/**
 * Pure computed selector for reactive UI layers (`useMemo` in React & `renderVeganView` in DOM).
 */
export function computeReactiveDailyMacroSummary(params: {
  meals: Record<string, MealSlotPlanShape>;
  slotOrder?: string[];
  checkedMeals?: Record<string, boolean>;
  checkedIngredients?: Record<string, boolean>;
  dayKey: string;
  week?: number;
  dayIdx?: number;
  flexOverrides?: Record<string, { isFlexMeal?: boolean; calories?: number; protein?: number }>;
  quickAddKcal?: number;
  dailyCalorieLimit: number;
  dailyProteinTarget: number;
}): {
  eatenKcal: number;
  eatenProtein: number;
  remainingKcal: number;
  plannedKcal: number;
  plannedProtein: number;
  mealTotalsBySlot: Record<string, ReactiveMealTotals>;
} {
  const slots =
    Array.isArray(params.slotOrder) && params.slotOrder.length > 0
      ? params.slotOrder
      : Object.keys(params.meals || {});
  const checkedMeals = params.checkedMeals || {};
  const checkedIngs = params.checkedIngredients || {};
  const flexMap = params.flexOverrides || {};

  let eatenKcal = Math.max(0, Math.round(Number(params.quickAddKcal) || 0));
  let eatenProtein = 0;
  let plannedKcal = Math.max(0, Math.round(Number(params.quickAddKcal) || 0));
  let plannedProtein = 0;
  const mealTotalsBySlot: Record<string, ReactiveMealTotals> = {};

  for (const slotId of slots) {
    const meal = params.meals[slotId];
    if (!meal) continue;
    const dyn = sumMealItemsDynamic(meal.items);
    mealTotalsBySlot[slotId] = dyn;

    const flex = flexMap[slotId];
    if (flex && flex.isFlexMeal) {
      const fKcal = Math.max(0, Math.round(Number(flex.calories) || 0));
      const fProt = Math.max(0, Number(flex.protein) || 0);
      eatenKcal += fKcal;
      eatenProtein += fProt;
      plannedKcal += fKcal;
      plannedProtein += fProt;
      continue;
    }

    plannedKcal += dyn.kcal;
    plannedProtein += dyn.protein;

    const fullMealChecked = Boolean(
      checkedMeals[`${params.dayKey}_${slotId}`] ||
        (params.week === 1 && params.dayIdx === 0 && checkedMeals[slotId])
    );

    if (fullMealChecked) {
      eatenKcal += dyn.kcal;
      eatenProtein += dyn.protein;
    } else if (Array.isArray(meal.items)) {
      for (const item of meal.items) {
        if (checkedIngs[`${params.dayKey}_${slotId}_${item.id}`]) {
          eatenKcal += Math.max(0, Number(item.kcal) || 0);
          eatenProtein += Math.max(0, Number(item.protein) || 0);
        }
      }
    }
  }

  const limit = Math.max(0, Math.round(Number(params.dailyCalorieLimit) || 0));
  const roundedEatenKcal = Math.round(eatenKcal);

  return {
    eatenKcal: roundedEatenKcal,
    eatenProtein: +eatenProtein.toFixed(1),
    remainingKcal: Math.max(0, limit - roundedEatenKcal),
    plannedKcal: Math.round(plannedKcal),
    plannedProtein: Math.round(plannedProtein),
    mealTotalsBySlot
  };
}

export interface GymStateWithNutritionalNudges {
  nutritionalNudgesByDay?: Record<string, Record<string, StoredNutritionalNudgeItem[]>>;
  macroBudgetAdjustmentsByDay?: Record<string, Record<string, StoredCarbBudgetAdjustment>>;
  dailyCalorieLimitByDay?: Record<string, number>;
  checkedMealIngredients?: Record<string, boolean>;
  lastUpdated?: string;
  [key: string]: unknown;
}

/**
 * Mutates a cloned `gymState` for a 1-tap Nutritional Nudge so state changes
 * persist cleanly across local state, IndexedDB, and cloud sync without extra API calls.
 */
export function applyNutritionalNudgeToGymState(params: {
  gymState: GymStateWithNutritionalNudges;
  dayKey: string;
  targetSlotId: string;
  currentMeals: Record<string, MealSlotPlanShape>;
  slotOrder?: string[];
  nudgeOption?: NutritionalNudgeOption;
  dailyCalorieLimit: number;
  eatenKcalBeforeTap?: number;
  quickAddKcalToday?: number;
  loggedSlotIds?: string[];
  nowIso?: string;
}): {
  nextState: GymStateWithNutritionalNudges;
  calc: ApplyNutritionalNudgeResult;
} {
  const nowIso = params.nowIso || new Date().toISOString();
  const dayKey = params.dayKey || 'w1_d0';
  const prevLimits = { ...(params.gymState?.dailyCalorieLimitByDay || {}) };
  const effectiveLimit =
    typeof prevLimits[dayKey] === 'number' && prevLimits[dayKey] > 0
      ? prevLimits[dayKey]
      : Math.max(0, Math.round(Number(params.dailyCalorieLimit) || 0));
  prevLimits[dayKey] = effectiveLimit;

  const calc = applyNutritionalNudgeWithBudgetProtection({
    meals: params.currentMeals,
    slotOrder: params.slotOrder,
    targetSlotId: params.targetSlotId,
    nudgeOption: params.nudgeOption,
    dailyCalorieLimit: effectiveLimit,
    eatenKcalBeforeTap: params.eatenKcalBeforeTap,
    quickAddKcalToday: params.quickAddKcalToday,
    loggedSlotIds: params.loggedSlotIds,
    nowIso
  });

  const nextNudgesByDay = JSON.parse(
    JSON.stringify(params.gymState?.nutritionalNudgesByDay || {})
  ) as Record<string, Record<string, StoredNutritionalNudgeItem[]>>;
  if (!nextNudgesByDay[dayKey]) nextNudgesByDay[dayKey] = {};
  const prevSlotNudges = Array.isArray(nextNudgesByDay[dayKey][params.targetSlotId])
    ? nextNudgesByDay[dayKey][params.targetSlotId]
    : [];
  nextNudgesByDay[dayKey][params.targetSlotId] = [...prevSlotNudges, calc.addedItem];

  const nextCheckedIngs = { ...(params.gymState?.checkedMealIngredients || {}) };
  nextCheckedIngs[`${dayKey}_${params.targetSlotId}_${calc.addedItem.id}`] = true;

  const nextAdjustmentsByDay = JSON.parse(
    JSON.stringify(params.gymState?.macroBudgetAdjustmentsByDay || {})
  ) as Record<string, Record<string, StoredCarbBudgetAdjustment>>;
  if (!nextAdjustmentsByDay[dayKey]) nextAdjustmentsByDay[dayKey] = {};

  if (calc.autoBalance.applied && calc.autoBalance.futureSlotId && calc.autoBalance.itemId) {
    const adjKey = `${calc.autoBalance.futureSlotId}::${calc.autoBalance.itemId}`;
    const existingAdj = nextAdjustmentsByDay[dayKey][adjKey];
    const prevGramsCut = existingAdj ? Number(existingAdj.gramsDeducted) || 0 : 0;
    const prevKcalCut = existingAdj ? Number(existingAdj.kcalDeducted) || 0 : 0;

    nextAdjustmentsByDay[dayKey][adjKey] = {
      slotId: calc.autoBalance.futureSlotId,
      itemId: calc.autoBalance.itemId,
      carbShortName: calc.autoBalance.carbShortName || 'carbs',
      timingLabel: calc.autoBalance.timingLabel || 'Later',
      gramsDeducted: prevGramsCut + calc.autoBalance.gramsDeducted,
      kcalDeducted: prevKcalCut + calc.autoBalance.kcalDeducted,
      proteinDeducted: 0,
      updatedAt: nowIso
    };
  }

  const nextState: GymStateWithNutritionalNudges = {
    ...params.gymState,
    dailyCalorieLimitByDay: prevLimits,
    nutritionalNudgesByDay: nextNudgesByDay,
    macroBudgetAdjustmentsByDay: nextAdjustmentsByDay,
    checkedMealIngredients: nextCheckedIngs,
    lastUpdated: nowIso
  };

  return { nextState, calc };
}

/**
 * Lets the user undo/remove the most recent Nutritional Nudge on a meal slot
 * (AGENTS.md: always let the user override suggested numbers).
 */
export function removeLastNutritionalNudgeFromGymState(params: {
  gymState: GymStateWithNutritionalNudges;
  dayKey: string;
  targetSlotId: string;
  nowIso?: string;
}): { nextState: GymStateWithNutritionalNudges; removedItem: StoredNutritionalNudgeItem | null } {
  const dayKey = params.dayKey || 'w1_d0';
  const nowIso = params.nowIso || new Date().toISOString();
  const nextNudgesByDay = JSON.parse(
    JSON.stringify(params.gymState?.nutritionalNudgesByDay || {})
  ) as Record<string, Record<string, StoredNutritionalNudgeItem[]>>;

  const slotList = nextNudgesByDay[dayKey]?.[params.targetSlotId];
  if (!Array.isArray(slotList) || slotList.length === 0) {
    return { nextState: { ...params.gymState }, removedItem: null };
  }

  const removedItem = slotList.pop() || null;
  const nextCheckedIngs = { ...(params.gymState?.checkedMealIngredients || {}) };
  if (removedItem) {
    delete nextCheckedIngs[`${dayKey}_${params.targetSlotId}_${removedItem.id}`];
  }

  // If no nudges remain on this day, clear any auto-balance carb deductions for the day too
  const anyRemainingOnDay = Object.values(nextNudgesByDay[dayKey] || {}).some(
    (arr) => Array.isArray(arr) && arr.length > 0
  );
  const nextAdjustmentsByDay = JSON.parse(
    JSON.stringify(params.gymState?.macroBudgetAdjustmentsByDay || {})
  ) as Record<string, Record<string, StoredCarbBudgetAdjustment>>;
  if (!anyRemainingOnDay && nextAdjustmentsByDay[dayKey]) {
    delete nextAdjustmentsByDay[dayKey];
  }

  return {
    nextState: {
      ...params.gymState,
      nutritionalNudgesByDay: nextNudgesByDay,
      macroBudgetAdjustmentsByDay: nextAdjustmentsByDay,
      checkedMealIngredients: nextCheckedIngs,
      lastUpdated: nowIso
    },
    removedItem
  };
}
