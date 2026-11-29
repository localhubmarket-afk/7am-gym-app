import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  applyIngredientSwapToGymState,
  resetIngredientSwapInGymState,
  resolveIngredientImageUrl,
  type GymStateWithIngredientSwaps,
  type MealIngredientItem,
  type MealSlotPlanShape,
  type SwapIngredientOption
} from '../utils/ingredientSwapEngine';
import {
  applyNutritionalNudgeWithBudgetProtection,
  resolveSuggestedNudgeForSlot,
  sumMealItemsDynamic,
  type NutritionalNudgeOption
} from '../utils/reactiveMacroRecalculation';
import { SwapIngredientModal } from './SwapIngredientModal';

export interface MealIngredientSwapListProps {
  meal: MealSlotPlanShape;
  allDayMeals?: Record<string, MealSlotPlanShape>;
  dailyCalorieLimit?: number;
  eatenKcalBefore?: number;
  nudgeOption?: NutritionalNudgeOption;
  gymState: GymStateWithIngredientSwaps;
  isAutoSyncEnabled?: boolean;
  onGymStateUpdated: (nextState: GymStateWithIngredientSwaps, toastMessage: string) => void;
  onMealNudgeApplied?: (payload: {
    updatedMeal: MealSlotPlanShape;
    updatedAllMeals: Record<string, MealSlotPlanShape>;
    remainingCalories: number;
    toastMessage: string;
  }) => void;
  pushToSupabase?: (nextState: GymStateWithIngredientSwaps, reason: string) => Promise<unknown> | void;
}

/**
 * Accessible Reactive Meal Display component with:
 * - Dynamic array summation via `useMemo` (meal kcal & protein always equal sum of `items`).
 * - Instant reactive Daily Remaining Calories counter (`useMemo` + `useEffect` flash/tick).
 * - Large >=48x48px 1-tap Nutritional Nudge (`+`) button with Automated Budget Protection
 *   and non-intrusive status toast (WCAG 2.2 AA & COGA compliant).
 */
export const MealIngredientSwapList: React.FC<MealIngredientSwapListProps> = ({
  meal,
  allDayMeals,
  dailyCalorieLimit = 1325,
  eatenKcalBefore = 0,
  nudgeOption,
  gymState,
  isAutoSyncEnabled = false,
  onGymStateUpdated,
  onMealNudgeApplied,
  pushToSupabase
}) => {
  const [activeIngredient, setActiveIngredient] = useState<MealIngredientItem | null>(null);
  const [localItems, setLocalItems] = useState<MealIngredientItem[]>(() => (meal.items || []).slice());
  const [addedNudgeKcal, setAddedNudgeKcal] = useState(0);
  const [flashHighlight, setFlashHighlight] = useState(false);
  const [toastNotice, setToastNotice] = useState<string | null>(null);
  const isFirstRender = useRef(true);

  // Sync local items whenever parent meal prop changes
  useEffect(() => {
    setLocalItems((meal.items || []).slice());
  }, [meal.items]);

  // Dynamic Array Summation via useMemo: meal kcal & protein auto-sum all nested items
  const computedTotals = useMemo(() => {
    return sumMealItemsDynamic(localItems);
  }, [localItems]);

  // Reactive Daily Remaining Calorie Counter: drops the exact millisecond + is tapped
  const dailyRemainingCalories = useMemo(() => {
    return Math.max(0, Math.round(dailyCalorieLimit - (eatenKcalBefore + addedNudgeKcal)));
  }, [dailyCalorieLimit, eatenKcalBefore, addedNudgeKcal]);

  const suggestedNudge = useMemo(() => {
    return nudgeOption || resolveSuggestedNudgeForSlot(meal.slotId, localItems);
  }, [nudgeOption, meal.slotId, localItems]);

  // Visual Feedback Loop via useEffect: brief green highlight flash when totals change
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    setFlashHighlight(true);
    const timer = setTimeout(() => setFlashHighlight(false), 650);
    return () => clearTimeout(timer);
  }, [computedTotals.kcal, computedTotals.protein, dailyRemainingCalories]);

  useEffect(() => {
    if (!toastNotice) return;
    const timer = setTimeout(() => setToastNotice(null), 3200);
    return () => clearTimeout(timer);
  }, [toastNotice]);

  const handleTriggerNutritionalNudge = () => {
    const baseMealsMap: Record<string, MealSlotPlanShape> = allDayMeals
      ? { ...allDayMeals, [meal.slotId]: { ...meal, items: localItems } }
      : { [meal.slotId]: { ...meal, items: localItems } };

    const calc = applyNutritionalNudgeWithBudgetProtection({
      meals: baseMealsMap,
      targetSlotId: meal.slotId,
      nudgeOption: suggestedNudge,
      dailyCalorieLimit,
      eatenKcalBeforeTap: eatenKcalBefore + addedNudgeKcal
    });

    setLocalItems(calc.updatedTargetMeal.items);
    setAddedNudgeKcal((prev) => prev + suggestedNudge.kcal);
    setToastNotice(calc.toastMessage);

    if (onMealNudgeApplied) {
      onMealNudgeApplied({
        updatedMeal: calc.updatedTargetMeal,
        updatedAllMeals: calc.meals,
        remainingCalories: calc.remainingCaloriesAfterTap,
        toastMessage: calc.toastMessage
      });
    }
    onGymStateUpdated(gymState, calc.toastMessage);
  };

  const handleUndoLastNudge = () => {
    const idx = [...localItems].reverse().findIndex((it) => Boolean(it.isNutritionalNudge));
    if (idx < 0) return;
    const removePos = localItems.length - 1 - idx;
    const removed = localItems[removePos];
    const nextList = localItems.filter((_, i) => i !== removePos);
    setLocalItems(nextList);
    setAddedNudgeKcal((prev) => Math.max(0, prev - (Number(removed.kcal) || 0)));
    setToastNotice(`Removed ${removed.name}. Meal totals updated.`);
  };

  const handleSelectReplacement = (option: SwapIngredientOption) => {
    if (!activeIngredient) return;
    const result = applyIngredientSwapToGymState({
      gymState,
      slotId: meal.slotId,
      itemId: activeIngredient.id,
      originalItem: activeIngredient,
      replacement: option,
      isAutoSyncEnabled,
      pushToSupabase
    });
    setActiveIngredient(null);
    onGymStateUpdated(
      result.nextState,
      `Swapped to ${option.shortName}. Calories, protein, and cost updated.`
    );
  };

  const handleReset = () => {
    if (!activeIngredient) return;
    const result = resetIngredientSwapInGymState({
      gymState,
      slotId: meal.slotId,
      itemId: activeIngredient.id,
      isAutoSyncEnabled,
      pushToSupabase
    });
    setActiveIngredient(null);
    onGymStateUpdated(result.nextState, 'Switched back to your original ingredient.');
  };

  const hasAddedNudge = localItems.some((it) => Boolean(it.isNutritionalNudge));

  return (
    <section
      aria-label={`${meal.title || meal.slotId} ingredients`}
      className="rounded-2xl border border-slate-700 bg-slate-900 p-3.5 space-y-2.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-extrabold text-white">{meal.title || meal.slotId}</h3>
          <p
            data-testid={`meal-reactive-totals-${meal.slotId}`}
            aria-live="polite"
            className={`text-xs font-extrabold tabular-nums rounded-md px-1.5 py-0.5 -mx-1.5 transition-colors duration-300 ${
              flashHighlight
                ? 'macro-flash-update bg-emerald-500/25 text-emerald-200'
                : 'text-amber-300'
            }`}
          >
            {computedTotals.kcal} Calories | {Math.round(computedTotals.protein)}g Protein
            {typeof meal.mealCost === 'number' ? ` | $${meal.mealCost.toFixed(2)} / meal` : ''}
          </p>
        </div>
        <div
          data-testid="daily-remaining-kcal-pill"
          role="status"
          aria-live="polite"
          className={`rounded-lg border px-2.5 py-1 text-xs font-extrabold tabular-nums transition-colors duration-300 ${
            flashHighlight
              ? 'macro-flash-update border-emerald-400 bg-emerald-500/25 text-emerald-100'
              : 'border-slate-600 bg-slate-950 text-slate-200'
          }`}
        >
          {dailyRemainingCalories.toLocaleString()} kcal left today
        </div>
      </div>

      {/* 1-Tap Nutritional Nudge Row (WCAG 2.2 >=48x48px touch target + clear ELI12 label) */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-500/50 bg-slate-950/90 p-2.5">
        <div className="min-w-0 flex-1">
          <div className="text-xs font-extrabold text-emerald-300">1-Tap Nutritional Nudge</div>
          <p className="text-xs text-slate-200 leading-relaxed">
            Add {suggestedNudge.weight} {suggestedNudge.shortName} (+{suggestedNudge.kcal} kcal • +{suggestedNudge.protein}g protein)
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleTriggerNutritionalNudge}
            aria-label={`Add ${suggestedNudge.weight} ${suggestedNudge.shortName} (${suggestedNudge.kcal} calories, ${suggestedNudge.protein} grams protein) to ${meal.title || meal.slotId}`}
            className="min-h-[48px] min-w-[120px] rounded-xl border border-emerald-400 bg-emerald-700 hover:bg-emerald-600 px-3.5 py-2 text-xs font-extrabold text-white transition"
          >
            + Add {suggestedNudge.shortName}
          </button>
          {hasAddedNudge && (
            <button
              type="button"
              onClick={handleUndoLastNudge}
              aria-label={`Remove added vegetable from ${meal.title || meal.slotId}`}
              className="min-h-[48px] min-w-[48px] rounded-xl border border-slate-600 bg-slate-800 hover:bg-slate-700 px-3 py-2 text-xs font-bold text-slate-100 transition"
            >
              Undo
            </button>
          )}
        </div>
      </div>

      {toastNotice && (
        <div
          role="status"
          aria-live="polite"
          data-testid="nudge-non-intrusive-toast"
          className="rounded-xl border border-emerald-400/70 bg-emerald-950/80 px-3 py-2 text-xs font-bold text-emerald-100 leading-relaxed"
        >
          {toastNotice}
        </div>
      )}

      <div className="space-y-2">
        {localItems.map((item) => {
          const thumbUrl = resolveIngredientImageUrl(item);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveIngredient(item)}
              aria-label={`Swap ${item.label || item.name}, ${item.weight}, ${item.kcal} calories, ${item.protein} grams protein`}
              className="w-full min-h-[56px] text-left rounded-xl border border-slate-700 hover:border-emerald-400 bg-slate-950/90 hover:bg-slate-800/90 px-3 py-2 flex items-center justify-between gap-3 transition focus:outline-none focus:ring-2 focus:ring-emerald-400"
            >
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <img
                  src={thumbUrl}
                  alt=""
                  aria-hidden="true"
                  width={40}
                  height={40}
                  className="w-10 h-10 rounded-lg border border-slate-700 object-cover shrink-0 bg-slate-900"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-bold text-white leading-snug break-words">
                    {item.label || item.name}
                  </div>
                  <div className="text-xs font-semibold text-slate-300 tabular-nums">
                    {item.weight} • {item.kcal} kcal • {item.protein}g P
                  </div>
                </div>
              </div>
              <span className="shrink-0 min-h-[44px] px-3 py-1.5 rounded-lg border border-emerald-400/60 bg-emerald-500/15 text-emerald-200 text-xs font-extrabold inline-flex items-center">
                Swap ⇄
              </span>
            </button>
          );
        })}
      </div>

      <SwapIngredientModal
        isOpen={Boolean(activeIngredient)}
        mealTitle={meal.title || meal.slotId}
        slotId={meal.slotId}
        ingredient={activeIngredient}
        onSelectReplacement={handleSelectReplacement}
        onResetToOriginal={activeIngredient?.isSwapped ? handleReset : undefined}
        onClose={() => setActiveIngredient(null)}
      />
    </section>
  );
};

export default MealIngredientSwapList;
