import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  FRESH_SIDE_SALAD_CATALOG,
  GYM_LOCATION_PRESETS,
  PROTEIN_TIMING_2026_GUIDANCE,
  STANDARDIZED_LOCAL_LOOP_DEMOS,
  getFourDayBatchPrepCycleStatus,
  resolveDefaultSaladCategoryForDiet,
  getSideSaladsForCategory,
  computeGoalAlignedMacroState,
  validateProteinTiming2026Copy,
  convertWeightSmartWholeKg,
  computeExerciseCompletionVolumeSummary,
  isStackBasedExercise,
  normalizeGymLocationSlug,
  formatExerciseNameWithLocation,
  buildLocationScopedExerciseId,
  createLocationTaggedExerciseDuplicate,
  inferMovementLoopKey,
  extractYouTubeVideoId,
  resolveExerciseMediaPresentation,
  evaluateFinalDayWeekMomentum
} from './deepReviewNutritionWorkoutMedia';

const ROOT_DIR = path.resolve(process.cwd());
const INDEX_HTML_PATH = path.join(ROOT_DIR, 'index.html');
const ACCESSIBILITY_CSS_PATH = path.join(ROOT_DIR, 'src/styles/accessibility.css');
const SW_JS_PATH = path.join(ROOT_DIR, 'public/sw.js');

test('Action 1: 4-day batch-prep side salad catalog provides Vegan, Vegetarian, and Mixed options', () => {
  assert.ok(FRESH_SIDE_SALAD_CATALOG.length >= 6);
  const vegan = getSideSaladsForCategory('vegan');
  const veg = getSideSaladsForCategory('vegetarian');
  const mixed = getSideSaladsForCategory('mixed');
  assert.ok(vegan.length >= 2);
  assert.ok(veg.length >= 2);
  assert.ok(mixed.length >= 2);

  assert.equal(resolveDefaultSaladCategoryForDiet('Vegan'), 'vegan');
  assert.equal(resolveDefaultSaladCategoryForDiet('Vegetarian'), 'vegetarian');
  assert.equal(resolveDefaultSaladCategoryForDiet('Omnivore'), 'mixed');

  assert.deepEqual(getFourDayBatchPrepCycleStatus(0), {
    batchCycleDay: 1,
    batchNumber: 1,
    label: '4-Day Prep · Day 1 of 4',
    needsFreshGreensSupplement: true
  });
  assert.equal(getFourDayBatchPrepCycleStatus(3).batchCycleDay, 4);
  assert.equal(getFourDayBatchPrepCycleStatus(4).batchCycleDay, 1);
  assert.equal(getFourDayBatchPrepCycleStatus(4).batchNumber, 2);
});

test('Action 1: computeGoalAlignedMacroState recalculates targets & remaining macros instantly for side salads and goals', () => {
  const baseRecomp = computeGoalAlignedMacroState({
    goalType: 'Recomp / Lean Mass',
    mealMode: 'recomp_6pack',
    bodyWeightKg: 69,
    basePlanKcal: 1325,
    basePlanProtein: 139,
    loggedMealsKcal: 565,
    loggedMealsProtein: 62,
    addedSideSaladsKcal: 0,
    addedSideSaladsProtein: 0
  });
  assert.equal(baseRecomp.primaryGoalMode, 'recomp');
  assert.equal(baseRecomp.totalConsumedKcal, 565);
  assert.equal(baseRecomp.remainingKcal, 760);
  assert.equal(baseRecomp.remainingProtein, 77);

  const withSalad = computeGoalAlignedMacroState({
    goalType: 'Recomp / Lean Mass',
    mealMode: 'recomp_6pack',
    bodyWeightKg: 69,
    basePlanKcal: 1325,
    basePlanProtein: 139,
    loggedMealsKcal: 565,
    loggedMealsProtein: 62,
    addedSideSaladsKcal: 85,
    addedSideSaladsProtein: 4
  });
  assert.equal(withSalad.totalConsumedKcal, 650);
  assert.equal(withSalad.totalConsumedProtein, 66);
  assert.equal(withSalad.remainingKcal, 675);
  assert.equal(withSalad.remainingProtein, 73);

  const bulkMode = computeGoalAlignedMacroState({
    goalType: 'Lean Bulk',
    mealMode: '',
    bodyWeightKg: 75,
    basePlanKcal: 2000,
    basePlanProtein: 110,
    loggedMealsKcal: 800,
    loggedMealsProtein: 50
  });
  assert.equal(bulkMode.primaryGoalMode, 'muscle_building');
  assert.equal(bulkMode.dailyCalorieTarget, 2250);
  assert.equal(bulkMode.dailyProteinTarget, 120); // >= 75 * 1.6 = 120g

  const cutMode = computeGoalAlignedMacroState({
    goalType: 'Cut / Fat Loss',
    mealMode: '',
    bodyWeightKg: 70,
    basePlanKcal: 2200,
    basePlanProtein: 140,
    isRestDay: true,
    restDayCarbMode: 'reduce_20',
    loggedMealsKcal: 500,
    loggedMealsProtein: 45
  });
  assert.equal(cutMode.primaryGoalMode, 'fat_loss');
  assert.equal(cutMode.dailyCalorieTarget, 1755); // (2200 - 250) * 0.9
});

test('Action 1: 2026 sports science protein timing copy passes ELI12 readability and avoids 30-min anabolic urgency myth', () => {
  assert.equal(validateProteinTiming2026Copy(), true);
  assert.match(PROTEIN_TIMING_2026_GUIDANCE.shortSummary, /1\.6 to 2\.2g/i);
  assert.match(PROTEIN_TIMING_2026_GUIDANCE.bullets.join(' '), /4 to 6 hours?/i);
  assert.match(PROTEIN_TIMING_2026_GUIDANCE.bullets.join(' '), /casein/i);
});

test('Action 2: convertWeightSmartWholeKg rounds to whole kg and preserves exact fixed barbell weights', () => {
  const randomKg = convertWeightSmartWholeKg(32.34, 'lbs');
  assert.ok(randomKg);
  assert.equal(randomKg.rounded, 15);
  assert.equal(Number.isInteger(randomKg.rounded), true);
  assert.equal(randomKg.label, '≈ 15 kg');

  const bar45 = convertWeightSmartWholeKg(45, 'lbs', { isFixedBarbell: true });
  assert.equal(bar45?.rounded, 20);
  assert.equal(bar45?.label, '20 kg');

  const bar20 = convertWeightSmartWholeKg(20, 'kg', { isFixedBarbell: true });
  assert.equal(bar20?.rounded, 45);
  assert.equal(bar20?.label, '45 lbs');

  const bar35 = convertWeightSmartWholeKg(35, 'lbs', { isFixedBarbell: true });
  assert.equal(bar35?.rounded, 15);

  const bar25 = convertWeightSmartWholeKg(25, 'lbs', { isFixedBarbell: true });
  assert.equal(bar25?.rounded, 10);

  const bar15 = convertWeightSmartWholeKg(15, 'lbs', { isFixedBarbell: true });
  assert.equal(bar15?.rounded, 7);
});

test('Action 2: computeExerciseCompletionVolumeSummary summarizes weighted, bodyweight, and pin/plate sets', () => {
  const weighted = computeExerciseCompletionVolumeSummary({
    sets: [
      { weight: '135', reps: '8', done: true },
      { weight: '135', reps: '8', done: true },
      { weight: '135', reps: '7', done: true }
    ],
    unit: 'lbs'
  });
  assert.equal(weighted.completedSets, 3);
  assert.equal(weighted.totalReps, 23);
  assert.equal(weighted.totalVolume, 3105);
  assert.match(weighted.summaryText, /3 sets complete/i);
  assert.match(weighted.summaryText, /3,105 lbs total lifted/i);

  const bw = computeExerciseCompletionVolumeSummary({
    sets: [
      { weight: '0', reps: '6', done: true },
      { weight: '0', reps: '6', done: true }
    ],
    isBodyweightOnly: true
  });
  assert.equal(bw.completedSets, 2);
  assert.equal(bw.totalReps, 12);
  assert.match(bw.summaryText, /12 total reps/i);

  const pinMode = computeExerciseCompletionVolumeSummary({
    sets: [
      { weight: '7', reps: '12', done: true },
      { weight: '8', reps: '12', done: true }
    ],
    stackMode: 'pin_plate'
  });
  assert.equal(pinMode.unitLabel, 'plates');
  assert.match(pinMode.summaryText, /Pin \/ Plate Stack logged/i);
});

test('Action 2: Hevy-method cable detection, location tagging, and Gym B duplication isolate exercise IDs', () => {
  assert.ok(GYM_LOCATION_PRESETS.includes('Gym A'));
  assert.ok(GYM_LOCATION_PRESETS.includes('Gym B'));
  assert.equal(isStackBasedExercise({ id: 'tricep_pushdown', name: 'Cable Tricep Pushdown' }), true);
  assert.equal(isStackBasedExercise({ id: 'cable_ab_crunch', name: 'Cable Ab Crunch' }), true);
  assert.equal(isStackBasedExercise({ id: 'barbell_squat', name: 'Back Squat', equipType: 'barbell' }), false);

  assert.equal(normalizeGymLocationSlug('Gym B'), 'gym_b');
  assert.equal(formatExerciseNameWithLocation('Cable Row - Gym A', 'Gym B'), 'Cable Row - Gym B');
  assert.equal(buildLocationScopedExerciseId('tricep_pushdown', 'Gym B'), 'tricep_pushdown__gym_b');

  const orig = {
    id: 'tricep_pushdown',
    exerciseID: 'tricep_pushdown',
    name: 'Cable Tricep Pushdown - Gym A',
    sets: 3
  };
  const dup = createLocationTaggedExerciseDuplicate(orig, 'Gym B');
  assert.equal(dup.id, 'tricep_pushdown__gym_b');
  assert.equal(dup.exerciseID, 'tricep_pushdown__gym_b');
  assert.equal(dup.name, 'Cable Tricep Pushdown - Gym B');
  assert.equal(dup.gymLocationTag, 'Gym B');
  assert.equal(dup.isLocationDuplicate, true);
  assert.notEqual(dup.id, orig.id);
});

test('Action 3: Local looping demo GIF assets exist as valid GIF89a files and custom_video_url takes priority', () => {
  const keys = Object.keys(STANDARDIZED_LOCAL_LOOP_DEMOS) as Array<keyof typeof STANDARDIZED_LOCAL_LOOP_DEMOS>;
  assert.equal(keys.length, 5);
  for (const k of keys) {
    const assetRel = STANDARDIZED_LOCAL_LOOP_DEMOS[k].loopUrl.replace(/^\//, '');
    const fullPath = path.join(ROOT_DIR, 'public', assetRel);
    assert.equal(fs.existsSync(fullPath), true, `Missing local demo GIF: ${fullPath}`);
    const bytes = fs.readFileSync(fullPath);
    assert.ok(bytes.length > 500, `Demo GIF too small: ${fullPath}`);
    assert.equal(bytes.subarray(0, 6).toString('ascii'), 'GIF89a', `Invalid GIF89a header in ${fullPath}`);
  }

  assert.equal(inferMovementLoopKey({ name: 'Incline Bench Press' }), 'push');
  assert.equal(inferMovementLoopKey({ name: 'Assisted Pull-Ups' }), 'pull');
  assert.equal(inferMovementLoopKey({ name: 'Romanian Deadlift' }), 'squat');
  assert.equal(inferMovementLoopKey({ name: 'Cable Tricep Pushdown' }), 'isolation');
  assert.equal(inferMovementLoopKey({ name: 'Stationary Bike' }), 'cardio');

  assert.equal(extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeVideoId('https://youtu.be/dQw4w9WgXcQ?t=12'), 'dQw4w9WgXcQ');
  assert.equal(extractYouTubeVideoId('https://www.youtube.com/shorts/abc123XYZ99'), 'abc123XYZ99');
  assert.equal(extractYouTubeVideoId('not-a-url'), null);

  const defaultMedia = resolveExerciseMediaPresentation({ id: 'bench', name: 'Bench Press' }, {});
  assert.equal(defaultMedia.mode, 'standardized_local_loop');
  assert.equal(defaultMedia.hasCustomOverride, false);
  assert.equal(defaultMedia.localLoopGifUrl, '/assets/demos/push-press-loop.gif');

  const customMedia = resolveExerciseMediaPresentation(
    { id: 'bench', name: 'Bench Press' },
    { bench: 'https://youtu.be/dQw4w9WgXcQ' }
  );
  assert.equal(customMedia.mode, 'custom_youtube_embed');
  assert.equal(customMedia.hasCustomOverride, true);
  assert.equal(customMedia.embedUrl, 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1');
});

test('Action 4: evaluateFinalDayWeekMomentum triggers when Day 7 is logged OR all 7 days finish', () => {
  const midWeek = evaluateFinalDayWeekMomentum({
    activeWeek: 1,
    selectedDayIdx: 2,
    isSelectedDayComplete: true,
    completedDaysCount: 3
  });
  assert.equal(midWeek.shouldShowStartNextWeekCta, false);

  const day7Logged = evaluateFinalDayWeekMomentum({
    activeWeek: 1,
    selectedDayIdx: 6,
    isSelectedDayComplete: true,
    completedDaysCount: 4
  });
  assert.equal(day7Logged.shouldShowStartNextWeekCta, true);
  assert.equal(day7Logged.nextWeek, 2);
  assert.equal(day7Logged.buttonLabel, 'Start Next Week (Week 2) →');

  const allSeven = evaluateFinalDayWeekMomentum({
    activeWeek: 2,
    selectedDayIdx: 4,
    isSelectedDayComplete: true,
    completedDaysCount: 7
  });
  assert.equal(allSeven.shouldShowStartNextWeekCta, true);
  assert.equal(allSeven.nextWeek, 3);
  assert.match(allSeven.congratulatoryHeadline, /All 7 Days of Week 2/i);
});

test('Integration wiring & Zero Feature Deletion checks in index.html, accessibility.css, and sw.js', () => {
  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  const css = fs.readFileSync(ACCESSIBILITY_CSS_PATH, 'utf8');
  const sw = fs.readFileSync(SW_JS_PATH, 'utf8');

  // Action 1 hooks
  assert.match(html, /id="fuel-fresh-side-salad-slot"/);
  assert.match(html, /id="fuel-protein-science-2026-card"/);
  assert.match(html, /computeGoalAlignedMacroState/);
  assert.match(html, /getFourDayBatchPrepCycleStatus/);

  // Action 2 hooks
  assert.match(html, /exercise-card-distinct-shell/);
  assert.match(html, /exercise-completion-volume-banner/);
  assert.match(html, /cable-hevy-control-strip/);
  assert.match(html, /duplicate-gym-location-btn/);
  assert.match(html, /convertWeightSmartWholeKg/);

  // Action 3 hooks
  assert.match(html, /standardized-loop-demo-box/);
  assert.match(html, /open-custom-video-form-btn/);
  assert.match(html, /save-custom-video-btn/);
  assert.match(html, /customVideoUrlByEx/);

  // Action 4 hooks
  assert.match(html, /evaluateFinalDayWeekMomentum/);
  assert.match(html, /id="unlock-start-next-week-btn"/);
  assert.match(html, /id="congrats-banner-start-next-week-btn"/);

  // Zero Feature Deletion checks (existing tools intact)
  assert.match(html, /id="pinned-pullups-gym-hub"/);
  assert.match(html, /id="day-management-interception-panel"/);
  assert.match(html, /STEP 1 · Warm-Up/);
  assert.match(html, /id="batch-recipe-cards-container"/);

  // CSS & SW checks
  assert.match(css, /\.exercise-card-distinct-shell/);
  assert.match(css, /\.fresh-side-salad-bar/);
  assert.match(css, /\.cable-hevy-control-strip/);
  assert.match(css, /\.standardized-loop-demo-box/);
  assert.match(sw, /\/assets\/demos\/push-press-loop\.gif/);
  assert.match(sw, /\/assets\/demos\/pull-row-loop\.gif/);
});
