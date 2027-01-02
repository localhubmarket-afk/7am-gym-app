import assert from 'node:assert/strict';
import test from 'node:test';

import {
  BATCH_PRODUCE_ROTATIONS,
  DAILY_FIBER_TARGET_GRAMS,
  DEFAULT_MAX_POWDER_SCOOPS_PER_DAY,
  PRODUCE_AMBER_FLOOR_GRAMS,
  WEEKLY_PLANT_VARIETY_TARGET,
  WHO_DAILY_PRODUCE_TARGET_GRAMS,
  classifyMealCulinaryProfile,
  computeDailyProduceAndFiber,
  computeRecommendedProteinRange,
  computeWeeklyPlantDiversity,
  estimateMifflinStJeorBmr,
  evaluateHonestMicronutrientStatus,
  evaluateNutritionSafetyGuardrails,
  getValidMealBoosts,
  resolveActiveProduceBatch,
  syncActiveBatchToShoppingCategories
} from './nutritionHealth.ts';

test('(a) getValidMealBoosts enforces culinary safety for sweet_shake and sweet_oats', () => {
  // Standard Shaker mode: ZERO raw vegetables, NEVER broccoli
  const shakerBoosts = getValidMealBoosts('sweet_shake');
  assert.equal(shakerBoosts.length, 0, 'Standard Shaker sweet_shake must suggest zero raw vegetables');
  assert.equal(
    shakerBoosts.some((b) => /broccoli/i.test(`${b.name} ${b.buttonLabel}`)),
    false,
    'sweet_shake must never suggest broccoli'
  );

  // Explicit Blender mode: ONLY +40g Baby Spinach, still NEVER broccoli
  const blenderBoosts = getValidMealBoosts('sweet_shake', { blenderMode: true });
  assert.equal(blenderBoosts.length, 1);
  assert.equal(blenderBoosts[0].plantId, 'baby_spinach');
  assert.equal(blenderBoosts[0].grams, 40);
  assert.equal(
    blenderBoosts.some((b) => /broccoli/i.test(`${b.name} ${b.buttonLabel}`)),
    false
  );

  // Sweet Oats: Frozen Berries, Ground Flaxseed, Pumpkin Seeds ONLY — strictly blocks spinach & broccoli
  const oatsBoosts = getValidMealBoosts('sweet_oats');
  assert.equal(oatsBoosts.length, 3);
  const oatsPlantIds = oatsBoosts.map((b) => b.plantId);
  assert.ok(oatsPlantIds.includes('frozen_berries'), 'sweet_oats must suggest Frozen Berries');
  assert.ok(oatsPlantIds.includes('flaxseed'), 'sweet_oats must suggest Ground Flaxseed');
  assert.ok(oatsPlantIds.includes('pumpkin_seeds'), 'sweet_oats must suggest Pumpkin Seeds');
  assert.equal(
    oatsBoosts.some((b) => /spinach|broccoli/i.test(`${b.name} ${b.plantId} ${b.buttonLabel}`)),
    false,
    'sweet_oats must never suggest raw spinach or broccoli'
  );

  // Profile classification check
  assert.equal(classifyMealCulinaryProfile('pre_shake', 'Pre-Workout Shake'), 'sweet_shake');
  assert.equal(classifyMealCulinaryProfile('dinner', 'Evening Protein & PB Shake'), 'sweet_shake');
  assert.equal(classifyMealCulinaryProfile('post_oats', 'Overnight Protein Oats'), 'sweet_oats');
  assert.equal(classifyMealCulinaryProfile('lunch', 'Tofu & Rice Bowl'), 'savory_bowl');
  assert.equal(classifyMealCulinaryProfile('side_salad', 'Fresh Side Salad'), 'side_salad');
});

test('(b) getValidMealBoosts concentrates leafy greens and cruciferous boosts on savory_bowl and side_salad', () => {
  for (const profile of ['savory_bowl', 'side_salad'] as const) {
    const boostsBatchA = getValidMealBoosts(profile, { activeBatchId: 'batch_a' });
    assert.ok(boostsBatchA.length >= 3, `${profile} must offer >= 3 produce boosts`);
    assert.ok(
      boostsBatchA.some((b) => b.plantId === 'baby_spinach' && b.grams >= 100),
      `${profile} must include +100g leafy greens (spinach)`
    );
    assert.ok(
      boostsBatchA.some((b) => b.plantId === 'broccoli' && b.grams >= 100),
      `${profile} must include +100g cruciferous veg (broccoli)`
    );
    assert.ok(
      boostsBatchA.some((b) => b.plantId === 'red_bell_pepper' && b.grams >= 80),
      `${profile} must include +80g colorful veg (bell pepper / carrots / tomatoes)`
    );

    const boostsBatchB = getValidMealBoosts(profile, { activeBatchId: 'batch_b' });
    assert.ok(
      boostsBatchB.some((b) => b.plantId === 'bok_choy' && b.grams >= 100),
      `${profile} in Batch B must rotate cruciferous boost to Bok Choy`
    );
  }
});

test('(c) daily produce gram sum, fiber estimator, and weekly unique plant count across Batch A + Batch B reach >= 20 unique plants', () => {
  // Base low-produce plan (~105g: 75g broccoli + 30g banana)
  const baseDay = computeDailyProduceAndFiber({
    meals: [
      {
        slotId: 'post_oats',
        items: [
          { name: 'Gluten-Free Protein Oats', grams: 45 },
          { name: 'Peeled Ripe Banana', grams: 30 },
          { name: 'Chia Seeds', grams: 6 }
        ]
      },
      {
        slotId: 'lunch',
        items: [
          { name: 'Extra-Firm Tofu', grams: 175 },
          { name: 'Cooked White Jasmine Rice', grams: 150 },
          { name: 'Steamed Broccoli', grams: 75 }
        ]
      },
      {
        slotId: 'dinner',
        items: [
          { name: 'Naked Pea Protein Isolate', grams: 45 },
          { name: 'Smooth Natural Peanut Butter', grams: 16 }
        ]
      }
    ]
  });

  assert.equal(baseDay.produceGrams, 105);
  assert.equal(baseDay.produceTargetGrams, WHO_DAILY_PRODUCE_TARGET_GRAMS);
  assert.equal(baseDay.fiberTargetGrams, DAILY_FIBER_TARGET_GRAMS);
  assert.ok(baseDay.fiberGrams > 10 && baseDay.fiberGrams < 20);

  // Boosted day hitting 400g+ WHO target with savory greens + berries + salad
  const boostedDay = computeDailyProduceAndFiber({
    meals: [
      {
        slotId: 'post_oats',
        items: [
          { name: 'Oats', grams: 45 },
          { name: 'Banana', grams: 30 },
          { name: 'Frozen Berries', grams: 60 },
          { name: 'Ground Flaxseed', grams: 10 },
          { name: 'Chia Seeds', grams: 6 }
        ]
      },
      {
        slotId: 'lunch',
        items: [
          { name: 'Extra-Firm Tofu', grams: 175 },
          { name: 'Steamed Broccoli', grams: 175 },
          { name: 'Fresh Baby Spinach', grams: 100 },
          { name: 'Red Bell Pepper', grams: 80 }
        ]
      }
    ],
    addedSideSalads: [
      {
        id: 'salad_crunch',
        ingredients: [
          { name: 'Cucumber', grams: 80 },
          { name: 'Lemon Juice', grams: 15 },
          { name: 'Hemp Hearts', grams: 10 }
        ]
      }
    ]
  });

  assert.ok(boostedDay.produceGrams >= 400, `Expected >= 400g produce, got ${boostedDay.produceGrams}g`);
  assert.equal(boostedDay.producePercent, 100);
  assert.ok(boostedDay.fiberGrams >= 20);
  assert.ok(boostedDay.categoryBreakdown.leafyGreensGrams >= 100);
  assert.ok(boostedDay.categoryBreakdown.cruciferousGrams >= 175);

  // 2-Batch Rotation auto-switch (Days 1-4 = Batch A, Days 5-7 = Batch B)
  assert.equal(resolveActiveProduceBatch(0, 'auto').id, 'batch_a');
  assert.equal(resolveActiveProduceBatch(3, 'auto').id, 'batch_a');
  assert.equal(resolveActiveProduceBatch(4, 'auto').id, 'batch_b');
  assert.equal(resolveActiveProduceBatch(6, 'auto').id, 'batch_b');
  assert.equal(resolveActiveProduceBatch(0, 'batch_b').id, 'batch_b');
  assert.equal(resolveActiveProduceBatch(5, 'batch_a').id, 'batch_a');

  // Weekly unique plant diversity across Batch A + Batch B
  const diversity = computeWeeklyPlantDiversity({
    includeBatchA: true,
    includeBatchB: true,
    weeklyMeals: [
      {
        slotId: 'dinner',
        items: [
          { name: 'Natural Peanut Butter', grams: 16 },
          { name: 'Ground Flaxseed', grams: 10 }
        ]
      }
    ]
  });

  assert.equal(diversity.targetPlantsPerWeek, WEEKLY_PLANT_VARIETY_TARGET);
  assert.ok(
    diversity.uniquePlantsCount >= 20,
    `Expected >= 20 unique plants across Batch A + Batch B, got ${diversity.uniquePlantsCount}`
  );
  assert.equal(BATCH_PRODUCE_ROTATIONS.batch_a.plantIds.length, 9);
  assert.ok(BATCH_PRODUCE_ROTATIONS.batch_b.plantIds.length >= 11);

  // Sync active batch to shopping categories
  const syncedShop = syncActiveBatchToShoppingCategories({
    categories: [
      { category: 'Aisle 1: Produce & Fridge', items: [{ id: 'shop_broccoli', name: 'Broccoli' }] },
      { category: 'Aisle 2: Pantry & Dry Goods', items: [{ id: 'shop_oats', name: 'Oats' }] }
    ],
    rotationMode: 'auto',
    dayIndex: 4,
    period: 'weekly'
  });
  assert.equal(syncedShop.activeBatch.id, 'batch_b');
  assert.ok(syncedShop.addedItemIds.includes('shop_batch_a_spinach'));
  assert.ok(syncedShop.addedItemIds.includes('shop_batch_b_bok_choy_kale'));
  assert.ok(syncedShop.addedItemIds.includes('shop_batch_b_berries'));
});

test('(d) protein defaults to 1.6–2.2 g/kg and calm amber notices trigger below BMR or <250g produce (never red)', () => {
  const prot69 = computeRecommendedProteinRange(69);
  assert.equal(prot69.minGrams, 110);
  assert.equal(prot69.maxGrams, 152);
  assert.ok(prot69.defaultTargetGrams >= 110 && prot69.defaultTargetGrams <= 152);
  assert.equal(prot69.defaultMaxPowderScoopsPerDay, DEFAULT_MAX_POWDER_SCOOPS_PER_DAY);

  const bmr69 = estimateMifflinStJeorBmr({ weightKg: 69, heightCm: 173, ageYears: 30, sex: 'male' });
  assert.ok(bmr69 >= 1500 && bmr69 <= 1700);

  // Low calories (1325 < BMR) + low produce (105 < 250) + excessive protein (177 > 152) + 3 scoops
  const evalWarn = evaluateNutritionSafetyGuardrails({
    dailyCalorieTarget: 1325,
    dailyProteinTarget: 177,
    dailyProduceGrams: 105,
    weightKg: 69,
    heightCm: 173,
    ageYears: 30,
    powderScoopsPerDay: 3,
    manualProteinOverride: false
  });

  assert.equal(evalWarn.isBelowRestingCalorieFloor, true);
  assert.equal(evalWarn.isProduceBelowAmberFloor, true);
  assert.ok(evalWarn.notices.some((n) => n.id === 'calorie_below_bmr'));
  assert.ok(evalWarn.notices.some((n) => n.id === 'produce_under_250g'));
  assert.ok(evalWarn.notices.some((n) => n.id === 'protein_above_range'));
  assert.ok(evalWarn.notices.some((n) => n.id === 'powder_scoops_high'));

  // Every notice MUST be calm amber and NEVER block manual edits
  for (const notice of evalWarn.notices) {
    assert.equal(notice.tone, 'amber');
    assert.equal(notice.blocksManualEdit, false);
  }

  // Healthy day above BMR & >= 250g produce & protein inside 110-152g & <= 2 scoops -> zero notices
  const evalOk = evaluateNutritionSafetyGuardrails({
    dailyCalorieTarget: 2100,
    dailyProteinTarget: 135,
    dailyProduceGrams: PRODUCE_AMBER_FLOOR_GRAMS + 160,
    weightKg: 69,
    heightCm: 173,
    ageYears: 30,
    powderScoopsPerDay: 2,
    manualProteinOverride: false
  });
  assert.equal(evalOk.isBelowRestingCalorieFloor, false);
  assert.equal(evalOk.isProduceBelowAmberFloor, false);
  assert.equal(evalOk.notices.length, 0);
});

test('(e) micronutrient status separates Verified in Plan from Needs Produce / Optional Supplement without claiming 100% coverage', () => {
  const lowProduceStatus = evaluateHonestMicronutrientStatus({
    dailyProduceGrams: 105,
    vegCitrusServingCount: 1,
    hasAlaSeedsToday: true
  });

  const serializedLow = JSON.stringify(lowProduceStatus);
  assert.equal(/100%\s*micronutrient/i.test(serializedLow), false, 'Must never claim 100% Micronutrient Coverage');

  assert.deepEqual(
    lowProduceStatus.verifiedInPlan.map((i) => i.nutrient),
    ['Vitamin B12', 'Vitamin D3', 'Iodine']
  );
  assert.deepEqual(
    lowProduceStatus.needsProduceOrSupplement.map((i) => i.nutrient),
    ['Vitamin C & Folate', 'Omega-3 EPA/DHA']
  );

  const vitCLow = lowProduceStatus.needsProduceOrSupplement.find((i) => i.id === 'micro_vitc_folate');
  assert.equal(vitCLow?.status, 'needs_produce');

  const highProduceStatus = evaluateHonestMicronutrientStatus({
    dailyProduceGrams: 420,
    vegCitrusServingCount: 4,
    hasAlaSeedsToday: true
  });
  const vitCHigh = highProduceStatus.needsProduceOrSupplement.find((i) => i.id === 'micro_vitc_folate');
  assert.equal(vitCHigh?.status, 'met_today');

  const omega3 = highProduceStatus.needsProduceOrSupplement.find((i) => i.id === 'micro_omega3_epa_dha');
  assert.equal(omega3?.status, 'optional_supplement');
  assert.match(omega3?.sourceNote || '', /algae/i);
});
