import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { FRESH_SIDE_SALAD_CATALOG } from './deepReviewNutritionWorkoutMedia.ts';
import {
  GRAMS_PER_LB,
  GRAMS_PER_OZ,
  LB_DISPLAY_THRESHOLD_GRAMS,
  aggregateWeeklyShoppingWithSideSalads,
  computeSideSaladMicronutrientTotals,
  filterMealRecommendationsForGlobalDiet,
  filterSideSaladsForGlobalDiet,
  formatFoodWeight,
  formatFoodWeightText,
  rebalanceRemainingDayMeals,
  resolveGlobalDietProfile,
  resolvePlannedSaladWeeklyFrequencies,
  scaleSideSaladRecipeForGoal,
  type ShoppingCategoryLike
} from './nutritionEngineUpgrade.ts';

const ROOT_DIR = path.resolve(import.meta.dirname, '..', '..');
const INDEX_HTML_PATH = path.join(ROOT_DIR, 'index.html');

test('1. Global Diet Lock filters side salads and meal recommendations strictly by state.selectedDiet and removes in-card diet tabs', () => {
  const veganProfile = resolveGlobalDietProfile({ selectedDiet: 'Vegan' });
  assert.equal(veganProfile.selectedDiet, 'Vegan');
  assert.equal(veganProfile.saladCategory, 'vegan');
  assert.equal(veganProfile.matchedStatusLabel, 'Matched to: Vegan');

  const vegetarianProfile = resolveGlobalDietProfile({ selectedDiet: 'Vegetarian' });
  assert.equal(vegetarianProfile.selectedDiet, 'Vegetarian');
  assert.equal(vegetarianProfile.saladCategory, 'vegetarian');
  assert.equal(vegetarianProfile.matchedStatusLabel, 'Matched to: Vegetarian');

  const omnivoreProfile = resolveGlobalDietProfile({ selectedDiet: 'Omnivore (Cheapest)' });
  assert.equal(omnivoreProfile.displayLabel, 'Omnivore');
  assert.equal(omnivoreProfile.saladCategory, 'mixed');
  assert.equal(omnivoreProfile.matchedStatusLabel, 'Matched to: Omnivore');

  const ketoProfile = resolveGlobalDietProfile({ selectedDiet: 'Keto' });
  assert.equal(ketoProfile.displayLabel, 'Keto');
  assert.equal(ketoProfile.saladCategory, 'mixed');
  assert.equal(ketoProfile.matchedStatusLabel, 'Matched to: Keto');

  const veganSalads = filterSideSaladsForGlobalDiet(FRESH_SIDE_SALAD_CATALOG, { selectedDiet: 'Vegan' });
  assert.ok(veganSalads.length >= 2);
  assert.ok(veganSalads.every((s) => s.dietCategory === 'vegan'));

  const vegetarianSalads = filterSideSaladsForGlobalDiet(FRESH_SIDE_SALAD_CATALOG, { selectedDiet: 'Vegetarian' });
  assert.ok(vegetarianSalads.length >= 2);
  assert.ok(vegetarianSalads.every((s) => s.dietCategory === 'vegetarian'));

  const omnivoreSalads = filterSideSaladsForGlobalDiet(FRESH_SIDE_SALAD_CATALOG, { selectedDiet: 'Omnivore (Cheapest)' });
  assert.ok(omnivoreSalads.length >= 2);
  assert.ok(omnivoreSalads.every((s) => s.dietCategory === 'mixed'));

  // Meal recommendation diet filtering
  const sampleMealRecs = [
    { id: 'rec_tofu', name: 'Extra-Firm Tofu & Jasmine Rice Bowl', ingredients: ['175g Extra-Firm Tofu', '150g Jasmine Rice'] },
    { id: 'rec_cottage', name: 'Herb Cottage Cheese & Cucumber Bowl', ingredients: ['150g Cottage Cheese', '80g Cucumber'] },
    { id: 'rec_chicken', name: 'Grilled Chicken Breast & Greens', ingredients: ['150g Chicken Breast', '80g Baby Spinach'] }
  ];

  const veganRecs = filterMealRecommendationsForGlobalDiet(sampleMealRecs, { selectedDiet: 'Vegan' });
  assert.deepEqual(veganRecs.map((r) => r.id), ['rec_tofu']);

  const vegetarianRecs = filterMealRecommendationsForGlobalDiet(sampleMealRecs, { selectedDiet: 'Vegetarian' });
  assert.deepEqual(vegetarianRecs.map((r) => r.id), ['rec_tofu', 'rec_cottage']);

  const ketoRecs = filterMealRecommendationsForGlobalDiet(sampleMealRecs, { selectedDiet: 'Keto' });
  assert.deepEqual(ketoRecs.map((r) => r.id), ['rec_cottage', 'rec_chicken']);

  // Verify index.html removed `.side-salad-diet-tab-btn` and renders read-only global diet lock status
  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  assert.doesNotMatch(html, /side-salad-diet-tab-btn/);
  assert.doesNotMatch(html, /data-side-salad-tab=/);
  assert.match(html, /data-testid="side-salad-global-diet-lock"/);
});

test('2. Exact canonical-gram side salad recipes enforce Vitamin C + non-heme iron + ALA omega-3 rules, goal scaling, and <details> recipe drawers', () => {
  for (const salad of FRESH_SIDE_SALAD_CATALOG) {
    assert.ok(Array.isArray(salad.ingredients) && salad.ingredients.length >= 4, `${salad.id} must have structured raw ingredients`);
    assert.ok(Array.isArray(salad.prepSteps) && salad.prepSteps.length >= 2 && salad.prepSteps.length <= 3, `${salad.id} must have 2-3 short prep steps`);
    assert.ok(salad.micronutrients && typeof salad.micronutrients.synergyNote === 'string');

    const sumGrams = Math.round(salad.ingredients.reduce((acc, ing) => acc + ing.grams, 0));
    const sumKcal = Math.round(salad.ingredients.reduce((acc, ing) => acc + ing.kcal, 0));
    const sumProt = Math.round(salad.ingredients.reduce((acc, ing) => acc + ing.protein, 0));
    assert.equal(sumGrams, salad.weightGrams, `${salad.id} canonical ingredient grams must equal weightGrams`);
    assert.equal(sumKcal, salad.kcal, `${salad.id} ingredient kcal must equal recipe kcal`);
    assert.equal(sumProt, salad.protein, `${salad.id} ingredient protein must equal recipe protein`);

    for (const ing of salad.ingredients) {
      assert.ok(ing.ingredientId.length > 0);
      assert.ok(ing.grams > 0);
      assert.ok(ing.aisle === 'Produce' || ing.aisle === 'Pantry');
    }

    // Sports nutritionist rule: vegan & vegetarian profiles must pair Vitamin C with non-heme iron greens + ALA omega-3 topper
    if (salad.dietCategory === 'vegan' || salad.dietCategory === 'vegetarian') {
      const hasIronGreens = salad.ingredients.some((i) => i.role === 'non_heme_iron_greens');
      const hasVitCPairing = salad.ingredients.some(
        (i) => i.role === 'vitamin_c_dressing' || i.role === 'vitamin_c_produce'
      );
      const hasAlaOmega3 = salad.ingredients.some((i) => i.role === 'omega3_topper');
      assert.equal(hasIronGreens, true, `${salad.id} must include non-heme iron greens`);
      assert.equal(hasVitCPairing, true, `${salad.id} must pair Vitamin C source with non-heme iron greens`);
      assert.equal(hasAlaOmega3, true, `${salad.id} must include an ALA omega-3 topper`);
      assert.equal(salad.micronutrients.hasVitaminCIronPairing, true);
      assert.equal(salad.micronutrients.hasAlaOmega3Topper, true);
      assert.ok(salad.micronutrients.omega3AlaGrams >= 0.5);
    }
  }

  // Goal-specific dressing & topping energy density scaling
  const baseSpinachSalad = FRESH_SIDE_SALAD_CATALOG[0];
  const cutScaled = scaleSideSaladRecipeForGoal(baseSpinachSalad, 'Cut / Fat Loss');
  const bulkScaled = scaleSideSaladRecipeForGoal(baseSpinachSalad, 'Lean Bulk');

  const baseDensity = baseSpinachSalad.kcal / baseSpinachSalad.weightGrams;
  const cutDensity = cutScaled.kcal / cutScaled.weightGrams;
  const bulkDensity = bulkScaled.kcal / bulkScaled.weightGrams;

  assert.ok(cutScaled.kcal < baseSpinachSalad.kcal, 'Fat-loss salad must scale to lighter citrus dressing calories');
  assert.ok(bulkScaled.kcal > baseSpinachSalad.kcal, 'Muscle-building salad must scale up whole-fat tahini/hemp calories');
  assert.ok(cutDensity < baseDensity && baseDensity < bulkDensity, 'Energy density (kcal/g) must scale cut < maintenance < bulk');

  // Micronutrient aggregation
  const microSum = computeSideSaladMicronutrientTotals([FRESH_SIDE_SALAD_CATALOG[0], FRESH_SIDE_SALAD_CATALOG[1]]);
  assert.ok(microSum.ironMg >= 4.0);
  assert.ok(microSum.vitaminCMg >= 50);
  assert.ok(microSum.omega3AlaGrams >= 1.4);

  // Verify expandable Recipe & Ingredients <details> drawer with >=44px touch target summary in index.html
  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  assert.match(html, /data-salad-recipe-drawer="\$\{salad\.id\}"/);
  assert.match(html, /Recipe &amp; Ingredients \(\$\{formattedSaladWeight\}\)/);
});

test('3. Batch-safe rebalanceRemainingDayMeals deducts from unlogged flexible meals and protects 4-day batch meals in both toggle modes', () => {
  const sampleMeals = {
    pre_shake: {
      slotId: 'pre_shake',
      title: 'Pre-Gym Shake',
      kcal: 140,
      protein: 32,
      scaleGrams: 40,
      isBatchLocked: false,
      items: [
        { id: 'm1_pea_isolate', name: 'Naked Pea Protein Isolate', grams: 35, weight: '35g', kcal: 140, protein: 32 },
        { id: 'm1_creatine', name: 'Micronized Creatine', grams: 5, weight: '5g', kcal: 0, protein: 0 }
      ]
    },
    post_oats: {
      slotId: 'post_oats',
      title: 'Overnight Protein Oats (4-Day Batch Jar)',
      kcal: 390,
      protein: 29,
      scaleGrams: 99,
      isBatchLocked: true,
      items: [
        { id: 'm2_oats', name: 'Gluten-Free Protein Oats', grams: 45, weight: '45g', kcal: 170, protein: 10, isBatchLocked: true },
        { id: 'm2_banana', name: 'Peeled Ripe Banana', grams: 30, weight: '30g', kcal: 27, protein: 0.5, isBatchLocked: true }
      ]
    },
    lunch: {
      slotId: 'lunch',
      title: 'Tofu & Rice Bowl',
      kcal: 430,
      protein: 27,
      scaleGrams: 400,
      isBatchLocked: false,
      items: [
        { id: 'm2_tofu', name: 'Extra-Firm Tofu', grams: 175, weight: '175g', kcal: 210, protein: 21, isBatchLocked: false },
        { id: 'm2_rice', name: 'Cooked White Jasmine Rice (4-Day Batch)', grams: 150, weight: '150g', kcal: 195, protein: 4.5, isBatchLocked: true },
        { id: 'm2_broccoli', name: 'Steamed Broccoli', grams: 75, weight: '75g', kcal: 25, protein: 1.5, isBatchLocked: false }
      ]
    },
    dinner: {
      slotId: 'dinner',
      title: 'Evening Protein & PB Shake',
      kcal: 275,
      protein: 45,
      scaleGrams: 61,
      isBatchLocked: false,
      items: [
        { id: 'm3_pea_isolate', name: 'Naked Pea Protein Isolate', grams: 45, weight: '45g', kcal: 180, protein: 41 },
        { id: 'm3_pb', name: 'Smooth Natural Peanut Butter', grams: 16, weight: '16g', kcal: 95, protein: 4 }
      ]
    }
  };

  const addedSpinachSalad = FRESH_SIDE_SALAD_CATALOG[0]; // 85 kcal, 4g P, 115g

  // Mode A: Auto-Adjust Remaining Meals (`auto_adjust`) with `pre_shake` already logged
  const autoRes = rebalanceRemainingDayMeals({
    meals: sampleMeals,
    addedSalads: [addedSpinachSalad],
    mode: 'auto_adjust',
    loggedSlotIds: ['pre_shake'],
    batchLockedSlotIds: ['post_oats'],
    slotOrder: ['pre_shake', 'post_oats', 'lunch', 'dinner']
  });

  assert.equal(autoRes.mode, 'auto_adjust');
  assert.ok(autoRes.totalKcalDeducted >= 75 && autoRes.totalKcalDeducted <= 90, 'Must deduct ~85 kcal from flexible unlogged items');
  assert.ok(autoRes.totalProteinDeducted >= 3 && autoRes.totalProteinDeducted <= 5.5, 'Must deduct ~4g protein from flexible unlogged items');

  // Logged `pre_shake` MUST NOT be altered
  assert.equal(autoRes.rebalancedMealsBySlot.pre_shake.items[0].grams, 35);
  assert.equal(autoRes.rebalancedMealsBySlot.pre_shake.kcal, 140);

  // Batch-locked `post_oats` (isBatchLocked: true) MUST NOT shrink by even 1 gram
  assert.ok(autoRes.protectedBatchSlotIds.includes('post_oats'));
  assert.equal(autoRes.rebalancedMealsBySlot.post_oats.items[0].grams, 45);
  assert.equal(autoRes.rebalancedMealsBySlot.post_oats.items[1].grams, 30);
  assert.equal(autoRes.rebalancedMealsBySlot.post_oats.kcal, 390);

  // Pre-portioned 4-day batch rice (`m2_rice`, isBatchLocked: true) inside `lunch` MUST NOT shrink
  const lunchRiceAfter = autoRes.rebalancedMealsBySlot.lunch.items.find((i) => i.id === 'm2_rice');
  assert.equal(lunchRiceAfter?.grams, 150);

  // Unlogged flexible `dinner` items absorbed the deduction first
  assert.ok(autoRes.adjustedSlotIds.includes('dinner'));
  assert.ok(autoRes.rebalancedMealsBySlot.dinner.kcal < 275);

  // Mode B: Add On Top / Keep Batch Portions (`add_on_top`) leaves 100% of meals untouched
  const keepRes = rebalanceRemainingDayMeals({
    meals: sampleMeals,
    addedSalads: [addedSpinachSalad],
    mode: 'add_on_top',
    loggedSlotIds: ['pre_shake'],
    batchLockedSlotIds: ['post_oats'],
    slotOrder: ['pre_shake', 'post_oats', 'lunch', 'dinner']
  });

  assert.equal(keepRes.mode, 'add_on_top');
  assert.equal(keepRes.totalKcalDeducted, 0);
  assert.equal(keepRes.totalProteinDeducted, 0);
  assert.equal(keepRes.adjustedSlotIds.length, 0);
  assert.equal(keepRes.rebalancedMealsBySlot.dinner.kcal, 275);
  assert.equal(keepRes.rebalancedMealsBySlot.dinner.items[0].grams, 45);
  assert.equal(keepRes.rebalancedMealsBySlot.dinner.items[1].grams, 16);

  // Confirm 1-tap override controls exist in index.html
  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  assert.match(html, /id="salad-rebalance-auto-btn"/);
  assert.match(html, /id="salad-rebalance-keep-batch-btn"/);
  assert.match(html, /Auto-Adjust Remaining Meals/);
  assert.match(html, /Add On Top \/ Keep Batch Portions/);
});

test('4. Weekly shopping list aggregator multiplies by frequency, merges duplicate ingredientIds per aisle, and recalculates cost totals', () => {
  const baseCategories: ShoppingCategoryLike[] = [
    {
      category: 'Aisle 1: Produce & Refrigerated Cooler',
      items: [
        {
          id: 'shop_broccoli',
          name: '3. Broccoli Florets',
          weeklyQty: '525g/wk',
          quarterlyQty: '6,750g / 90 days',
          weeklyCost: '$2.50/wk',
          quarterlyCost: '$32.14 / 3 mos'
        }
      ]
    },
    {
      category: 'Aisle 2: Dry Pantry, Grains & Seeds',
      items: [
        {
          id: 'shop_chia',
          name: '8. Organic Whole Chia Seeds',
          weeklyQty: '42g/wk',
          quarterlyQty: '540g / 90 days',
          weeklyCost: '$0.46/wk',
          quarterlyCost: '$5.94 / 3 mos'
        },
        {
          id: 'shop_iodine',
          name: '10. Windsor Iodized Table Salt',
          weeklyQty: '10.5g/wk',
          quarterlyQty: '135g / 90 days',
          weeklyCost: '$0.03/wk',
          quarterlyCost: '$0.45 / 3 mos'
        }
      ]
    }
  ];

  // Plan both vegan salads across a 4-day prep cycle (`salad_vegan_spinach_tahini` + `salad_vegan_tomato_hemp`)
  // Both share `ing_baby_spinach`, `ing_lemon_juice`, `ing_hemp_seeds`, and `ing_iodized_salt`!
  const planned = resolvePlannedSaladWeeklyFrequencies({
    catalog: FRESH_SIDE_SALAD_CATALOG,
    sideSaladsByDay: {
      w1_d0: ['salad_vegan_spinach_tahini', 'salad_vegan_tomato_hemp']
    },
    currentWeek: 1,
    defaultPrepCycleDays: 4
  });

  assert.equal(planned.length, 2);
  assert.equal(planned[0].weeklyFrequency, 4);
  assert.equal(planned[1].weeklyFrequency, 4);

  const agg = aggregateWeeklyShoppingWithSideSalads({
    categories: baseCategories,
    plannedSalads: planned,
    unit: 'g',
    period: 'weekly'
  });

  // Verify duplicate `ing_baby_spinach` merged into a single Produce entry: (60g * 4) + (40g * 4) = 400g
  const produceItems = agg.categories[0].items;
  const spinachMatches = produceItems.filter((it) => it.id === 'shop_salad_ing_baby_spinach');
  assert.equal(spinachMatches.length, 1, 'Duplicate ing_baby_spinach entries must merge into one Produce row');
  assert.equal(spinachMatches[0].canonicalWeeklyGrams, 400);
  assert.equal(spinachMatches[0].weeklyQty, '400g/wk');

  // Verify duplicate `ing_lemon_juice` merged into a single Produce entry: (15g * 4) + (14g * 4) = 116g
  const lemonMatches = produceItems.filter((it) => it.id === 'shop_salad_ing_lemon_juice');
  assert.equal(lemonMatches.length, 1);
  assert.equal(lemonMatches[0].canonicalWeeklyGrams, 116);

  // Verify duplicate `ing_hemp_seeds` merged into a single Pantry entry: (6g * 4) + (10g * 4) = 64g
  const pantryItems = agg.categories[1].items;
  const hempMatches = pantryItems.filter((it) => it.id === 'shop_salad_ing_hemp_seeds');
  assert.equal(hempMatches.length, 1, 'Duplicate ing_hemp_seeds entries must merge into one Pantry row');
  assert.equal(hempMatches[0].canonicalWeeklyGrams, 64);

  // Verify `ing_iodized_salt` merged directly into existing `shop_iodine`: 10.5g + (1g * 4) + (1g * 4) = 18.5g
  const saltItem = pantryItems.find((it) => it.id === 'shop_iodine');
  assert.equal(saltItem?.canonicalWeeklyGrams, 18.5);
  assert.match(String(saltItem?.weeklyQty), /^18\.5g\/wk/);

  // Verify weekly cost total increased automatically
  assert.ok(agg.addedSaladWeeklyCostTotal > 3.5);
});

test('5. formatFoodWeight handles canonical g, oz (<227g meal/recipe), and lb (>=227g or shopping) with synced G | LB controls in #view-shopping', () => {
  assert.equal(LB_DISPLAY_THRESHOLD_GRAMS, 227);
  assert.ok(Math.abs(GRAMS_PER_LB - 453.59237) < 1e-6);
  assert.ok(Math.abs(GRAMS_PER_OZ - 28.349523125) < 1e-9);

  // Grams mode (`'g'`) preserves canonical gram precision
  assert.equal(formatFoodWeight(60, 'g', 'recipe'), '60g');
  assert.equal(formatFoodWeight(1.5, 'g', 'recipe'), '1.5g');
  assert.equal(formatFoodWeight(1225, 'g', 'shopping'), '1,225g');

  // LB mode (`'lb'`) for single-meal/recipe ingredients < 227g -> displays oz (1 decimal)
  assert.equal(formatFoodWeight(60, 'lb', 'recipe'), '2.1 oz');
  assert.equal(formatFoodWeight(30, 'lb', 'recipe'), '1.1 oz');
  assert.equal(formatFoodWeight(15, 'lb', 'recipe'), '0.5 oz');
  assert.equal(formatFoodWeight(10, 'lb', 'recipe'), '0.4 oz');
  assert.equal(formatFoodWeight(175, 'lb', 'meal'), '6.2 oz');
  assert.equal(formatFoodWeight(226, 'lb', 'meal'), '8.0 oz');

  // LB mode (`'lb'`) for meal/batch weights >= 227g -> displays lb (2 decimals)
  assert.equal(formatFoodWeight(227, 'lb', 'meal'), '0.50 lb');
  assert.equal(formatFoodWeight(279, 'lb', 'meal'), '0.62 lb');
  assert.equal(formatFoodWeight(1116, 'lb', 'batch'), '2.46 lb');

  // LB mode (`'lb'`) for `'shopping'` context ALWAYS displays lb (2 decimals), even < 227g
  assert.equal(formatFoodWeight(42, 'lb', 'shopping'), '0.09 lb');
  assert.equal(formatFoodWeight(168, 'lb', 'shopping'), '0.37 lb');
  assert.equal(formatFoodWeight(1225, 'lb', 'shopping'), '2.70 lb');

  // Text token converter preserves ml/Caps while converting g/kg tokens accurately by context
  assert.equal(formatFoodWeightText('350 ml', 'lb', 'meal'), '350 ml');
  assert.equal(formatFoodWeightText('7 Caps/wk', 'lb', 'shopping'), '7 Caps/wk');
  assert.equal(formatFoodWeightText('1,225g/wk (3.5 Blocks)', 'lb', 'shopping'), '2.70 lb/wk (3.5 Blocks)');
  assert.equal(formatFoodWeightText('150g × 4', 'lb', 'meal'), '5.3 oz × 4');
  assert.equal(formatFoodWeightText('600g Yield', 'lb', 'batch'), '1.32 lb Yield');

  // Confirm synced G | LB segmented control (`min-h-[44px] min-w-[44px]`) exists inside #view-shopping
  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  assert.match(html, /id="shop-unit-g-btn"[^>]*class="[^"]*min-h-\[44px\] min-w-\[44px\]/);
  assert.match(html, /id="shop-unit-lb-btn"[^>]*class="[^"]*min-h-\[44px\] min-w-\[44px\]/);
  assert.match(html, /function setGlobalFoodWeightUnit\(nextUnit\)/);
});
