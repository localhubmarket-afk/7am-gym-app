import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { calculateWcagContrastRatio } from './themeProvider.ts';
import {
  NUTRITIONAL_NUDGE_CATALOG,
  applyNutritionalNudgeToGymState,
  applyNutritionalNudgeWithBudgetProtection,
  computeReactiveDailyMacroSummary,
  recalculateMealFromItems,
  removeLastNutritionalNudgeFromGymState,
  sumMealItemsDynamic
} from './reactiveMacroRecalculation.ts';
import type { MealSlotPlanShape } from './ingredientSwapEngine.ts';

function createSampleMeals(): Record<string, MealSlotPlanShape> {
  return {
    pre_shake: {
      slotId: 'pre_shake',
      title: 'Pre-Workout Shake',
      kcal: 140,
      protein: 32,
      items: [
        { id: 'm1_pea', name: 'Naked Pea Protein Isolate', weight: '35g', grams: 35, kcal: 140, protein: 32 }
      ]
    },
    post_oats: {
      slotId: 'post_oats',
      title: 'Overnight Protein Oats',
      kcal: 390,
      protein: 29,
      items: [
        { id: 'm2_oats', name: 'Gluten-Free Protein Oats', weight: '45g', grams: 45, kcal: 170, protein: 10 },
        { id: 'm2_pea', name: 'Pea Protein', weight: '10g', grams: 10, kcal: 40, protein: 9 },
        { id: 'm2_milk', name: 'Almond Milk', weight: '180 ml', grams: 180, kcal: 24, protein: 1 },
        { id: 'm2_banana', name: 'Ripe Banana', weight: '30g', grams: 30, kcal: 27, protein: 1 },
        { id: 'm2_pb', name: 'Natural Peanut Butter', weight: '8g', grams: 8, kcal: 94, protein: 6 },
        { id: 'm2_chia', name: 'Chia Seeds', weight: '6g', grams: 6, kcal: 35, protein: 2 }
      ]
    },
    lunch: {
      slotId: 'lunch',
      title: 'Midday Tofu Bowl',
      kcal: 325,
      protein: 29,
      items: [
        { id: 'm3_tofu', name: 'Extra-Firm Tofu', weight: '175g', grams: 175, kcal: 210, protein: 21 },
        { id: 'm3_broc', name: 'Steamed Broccoli', weight: '75g', grams: 75, kcal: 25, protein: 2 },
        { id: 'm3_nooch', name: 'Fortified Nutritional Yeast', weight: '12g', grams: 12, kcal: 45, protein: 6 },
        { id: 'm3_oil', name: 'Sesame Oil', weight: '5g', grams: 5, kcal: 45, protein: 0 }
      ]
    },
    dinner: {
      slotId: 'dinner',
      title: 'Evening Tofu & Jasmine Rice Plate',
      kcal: 470,
      protein: 34,
      items: [
        { id: 'm4_tofu', name: 'Baked Tofu', weight: '175g', grams: 175, kcal: 275, protein: 29 },
        {
          id: 'm4_rice',
          name: 'Cooked White Jasmine Rice',
          weight: '150g',
          grams: 150,
          kcal: 195,
          protein: 5
        }
      ]
    }
  };
}

describe('Dynamic Array Summation & Instant Remaining Calorie Reactivity', () => {
  it('automatically sums all nested meal items when a 1-tap Nutritional Nudge is appended and drops remaining calories immediately', () => {
    const meals = createSampleMeals();
    // Baseline day sums to 140 + 390 + 325 + 470 = 1,325 kcal. Give user a generous 1,500 kcal limit first (under budget).
    const res = applyNutritionalNudgeWithBudgetProtection({
      meals,
      slotOrder: ['pre_shake', 'post_oats', 'lunch', 'dinner'],
      targetSlotId: 'lunch',
      nudgeOption: NUTRITIONAL_NUDGE_CATALOG.broccoli, // +20 kcal, +2g P, 65g
      dailyCalorieLimit: 1500,
      eatenKcalBeforeTap: 530
    });

    // Lunch had 4 items (325 kcal, 29g P) -> now 5 items (345 kcal, 31g P)
    assert.equal(res.updatedTargetMeal.items.length, 5);
    const dynamicSum = sumMealItemsDynamic(res.updatedTargetMeal.items);
    assert.equal(res.updatedTargetMeal.kcal, dynamicSum.kcal);
    assert.equal(res.updatedTargetMeal.kcal, 345);
    assert.equal(res.updatedTargetMeal.protein, 31);

    // Remaining calories decreased immediately by 20 kcal (970 -> 950)
    assert.equal(res.remainingCaloriesBeforeTap, 970);
    assert.equal(res.remainingCaloriesAfterTap, 950);

    // Under 1,500 kcal limit -> no carb deduction needed
    assert.equal(res.autoBalance.applied, false);
    assert.match(res.toastMessage, /Broccoli added!/);
  });

  it('recalculates meal header totals strictly from nested items even if prior meal header was stale', () => {
    const staleMeal: MealSlotPlanShape = {
      slotId: 'lunch',
      kcal: 999, // intentionally stale
      protein: 99, // intentionally stale
      items: [
        { id: 'i1', name: 'Tofu', weight: '150g', grams: 150, kcal: 180, protein: 20 },
        { id: 'i2', name: 'Broccoli', weight: '65g', grams: 65, kcal: 20, protein: 2 }
      ]
    };
    const fixed = recalculateMealFromItems(staleMeal);
    assert.equal(fixed.kcal, 200);
    assert.equal(fixed.protein, 22);
    assert.equal(fixed.scaleGrams, 215);
  });
});

describe('Automated Budget Protection & Non-Intrusive Toast Notification', () => {
  it('automatically deducts equivalent calories (-15g) from future evening rice when Broccoli pushes the day over dailyCalorieLimit', () => {
    const meals = createSampleMeals(); // Sum = 1,325 kcal
    const res = applyNutritionalNudgeWithBudgetProtection({
      meals,
      slotOrder: ['pre_shake', 'post_oats', 'lunch', 'dinner'],
      targetSlotId: 'lunch',
      nudgeOption: NUTRITIONAL_NUDGE_CATALOG.broccoli, // +20 kcal
      dailyCalorieLimit: 1325,
      eatenKcalBeforeTap: 530
    });

    // Target meal (lunch) increased by +20 kcal and +2g P
    assert.equal(res.meals.lunch.kcal, 345);
    assert.equal(res.meals.lunch.protein, 31);

    // Future meal (dinner) rice was 150g / 195 kcal (1.3 kcal/g) -> reduced by -15g (-20 kcal) to 135g / 175 kcal!
    assert.equal(res.autoBalance.applied, true);
    assert.equal(res.autoBalance.futureSlotId, 'dinner');
    assert.equal(res.autoBalance.carbShortName, 'rice');
    assert.equal(res.autoBalance.gramsDeducted, 15);
    assert.equal(res.autoBalance.kcalDeducted, 20);

    const updatedRice = res.meals.dinner.items.find((it) => it.id === 'm4_rice')!;
    assert.equal(updatedRice.grams, 135);
    assert.equal(updatedRice.weight, '135g');
    assert.equal(updatedRice.kcal, 175);

    // Dinner meal total dynamically re-summed (275 + 175 = 450 kcal) & full-day budget stays right on 1,325 kcal!
    assert.equal(res.meals.dinner.kcal, 450);
    assert.equal(res.plannedDailyKcal, 1325);

    // Exact non-intrusive toast format without requiring user confirmation
    assert.equal(
      res.toastMessage,
      'Broccoli added! Evening rice adjusted by -15g to keep you on target.'
    );
  });

  it('persists nudges & budget adjustments in gymState and supports 1-tap Undo override', () => {
    const meals = createSampleMeals();
    const applied = applyNutritionalNudgeToGymState({
      gymState: {},
      dayKey: 'w1_d0',
      targetSlotId: 'post_oats',
      currentMeals: meals,
      slotOrder: ['pre_shake', 'post_oats', 'lunch', 'dinner'],
      nudgeOption: NUTRITIONAL_NUDGE_CATALOG.broccoli,
      dailyCalorieLimit: 1325,
      eatenKcalBeforeTap: 140
    });

    assert.equal(applied.nextState.nutritionalNudgesByDay?.w1_d0?.post_oats?.length, 1);
    assert.ok(applied.nextState.macroBudgetAdjustmentsByDay?.w1_d0?.['dinner::m4_rice']);
    assert.equal(applied.calc.remainingCaloriesAfterTap, 1325 - 160);

    const summary = computeReactiveDailyMacroSummary({
      meals: applied.calc.meals,
      slotOrder: ['pre_shake', 'post_oats', 'lunch', 'dinner'],
      checkedMeals: { w1_d0_pre_shake: true },
      checkedIngredients: applied.nextState.checkedMealIngredients,
      dayKey: 'w1_d0',
      dailyCalorieLimit: 1325,
      dailyProteinTarget: 124
    });
    assert.equal(summary.eatenKcal, 160);
    assert.equal(summary.remainingKcal, 1165);
    assert.equal(summary.plannedKcal, 1325);

    const undone = removeLastNutritionalNudgeFromGymState({
      gymState: applied.nextState,
      dayKey: 'w1_d0',
      targetSlotId: 'post_oats'
    });
    assert.equal(undone.removedItem?.name, 'Steamed Broccoli Florets');
    assert.equal(undone.nextState.nutritionalNudgesByDay?.w1_d0?.post_oats?.length, 0);
    assert.equal(undone.nextState.macroBudgetAdjustmentsByDay?.w1_d0, undefined);
  });
});

describe('WCAG 2.2 AA, COGA, & Reactive UI Wiring Verification', () => {
  it('enforces >= 4.5:1 button contrast in Dark & Light modes, >= 48px touch targets, useMemo/useEffect reactivity, and prefers-reduced-motion', () => {
    // Dark mode button: #FFFFFF on #15803D
    const darkBtnContrast = calculateWcagContrastRatio('#FFFFFF', '#15803D');
    assert.ok(darkBtnContrast >= 4.5, `Expected Dark Mode nudge button contrast >= 4.5, got ${darkBtnContrast}`);

    // Light mode button: #FFFFFF on #14532D
    const lightBtnContrast = calculateWcagContrastRatio('#FFFFFF', '#14532D');
    assert.ok(lightBtnContrast >= 4.5, `Expected Light Mode nudge button contrast >= 4.5, got ${lightBtnContrast}`);

    const reactSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/MealIngredientSwapList.tsx'),
      'utf8'
    );
    assert.equal(reactSrc.includes('useMemo'), true);
    assert.equal(reactSrc.includes('useEffect'), true);
    assert.equal(reactSrc.includes('sumMealItemsDynamic'), true);
    assert.equal(reactSrc.includes('applyNutritionalNudgeWithBudgetProtection'), true);
    assert.equal(reactSrc.includes('min-h-[48px]'), true);

    const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    assert.equal(html.includes('id="macro-remaining-kcal-text"'), true);
    assert.equal(html.includes('nutritional-nudge-add-btn'), true);
    assert.equal(html.includes('macro-flash-update'), true);
    assert.equal(html.includes('prefers-reduced-motion: reduce'), true);
  });
});
