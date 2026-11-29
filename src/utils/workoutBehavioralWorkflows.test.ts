import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  GLOBAL_PULLUP_WARMUP_DRILLS,
  PULLUP_WEIGHT_UNLOCK_REP_THRESHOLD,
  TIMER_STOP_SAFEGUARD_WINDOW_MS,
  buildGloballyAdaptedWarmupDrills,
  buildPersistentRestTimerSnapshot,
  cascadeSet2ToSet3AndBackfillOutOfOrder,
  computeExerciseFlowTransition,
  evaluatePullupWeightLogic,
  evaluateTimerStopSafeguard,
  evaluateWeightliftingCompletionStatus,
  isBandBasedExercise,
  isExcludedFromWeightliftingCompletion,
  propagateStepperEditToSubsequentSets,
  resolveRemainingPersistentTimerState,
  resolveSetVisualTier,
  shouldRemoveWeightInputForExercise,
  verifySetHierarchyContrastCompliance
} from './workoutBehavioralWorkflows';
import {
  MACHINE_PHOTO_PATHS,
  inferMachineEquipmentFamily,
  resolveMachinePhotoAsset,
  validateMachinePhotoRegistry
} from './workoutInterfaceUpgrades';
import { validateEli12Readability } from './contentValidationProtocol';

test('Workflow 1: Set 2 weight & reps automatically cascade to Set 3, and logging Set 3 before Set 2 automatically logs Set 2', () => {
  // Real-time stepper edit on Set 2 -> updates Set 3 automatically
  const stepperCascade = propagateStepperEditToSubsequentSets({
    editedSetIdx: 2,
    totalSets: 3,
    newWeight: '145',
    newReps: '9',
    unit: 'lbs',
    currentSetsByIndex: {
      1: { weight: '135', reps: '10', done: true, unit: 'lbs' },
      2: { weight: '145', reps: '9', done: false, unit: 'lbs' },
      3: { weight: '135', reps: '10', done: false, unit: 'lbs' }
    }
  });
  assert.equal(stepperCascade.updatedSetsByIndex[3]?.weight, '145');
  assert.equal(stepperCascade.updatedSetsByIndex[3]?.reps, '9');
  assert.deepEqual(stepperCascade.updatedIndices, [3]);

  // Logging Set 2 -> updates unlogged Set 3 automatically
  const set2LogResult = cascadeSet2ToSet3AndBackfillOutOfOrder({
    targetSetIdx: 2,
    totalSets: 3,
    unit: 'lbs',
    loggedWeight: '150',
    loggedReps: '8',
    currentSetsByIndex: {
      1: { weight: '145', reps: '10', done: true, unit: 'lbs' },
      2: { weight: '150', reps: '8', done: false, unit: 'lbs' }
    }
  });
  assert.equal(set2LogResult.updatedSetsByIndex[2]?.done, true);
  assert.equal(set2LogResult.updatedSetsByIndex[3]?.weight, '150');
  assert.equal(set2LogResult.updatedSetsByIndex[3]?.reps, '8');
  assert.equal(set2LogResult.updatedSetsByIndex[3]?.done, false);

  // Out-of-order: User logs Set 3 BEFORE Set 2 (while Set 1 is done) -> Set 2 automatically logs too!
  const outOfOrderResult = cascadeSet2ToSet3AndBackfillOutOfOrder({
    targetSetIdx: 3,
    totalSets: 3,
    unit: 'lbs',
    loggedWeight: '155',
    loggedReps: '8',
    currentSetsByIndex: {
      1: { weight: '155', reps: '8', done: true, unit: 'lbs' },
      2: { weight: '155', reps: '8', done: false, unit: 'lbs' }
    }
  });
  assert.deepEqual(outOfOrderResult.autoLoggedSetIndices, [2]);
  assert.equal(outOfOrderResult.updatedSetsByIndex[2]?.done, true);
  assert.equal(outOfOrderResult.updatedSetsByIndex[2]?.weight, '155');
  assert.equal(outOfOrderResult.updatedSetsByIndex[2]?.reps, '8');
  assert.equal(outOfOrderResult.updatedSetsByIndex[3]?.done, true);
  assert.ok(outOfOrderResult.toastNotice?.includes('Set 2'));
});

test('Workflow 2: Exercise Flow & Auto-Scroll focuses Set 2 after Set 1 and closes/opens next exercise when all sets finish', () => {
  const afterSet1 = computeExerciseFlowTransition({
    exerciseId: 'mon_bench',
    loggedSetIdx: 1,
    isLoggedDone: true,
    completedSetsInExercise: 1,
    resolvedSetsInExercise: 1,
    totalSetsInExercise: 3,
    orderedExerciseIds: ['mon_bench', 'mon_cs_row', 'mon_ohp'],
    completedExerciseIds: []
  });
  assert.equal(afterSet1.action, 'focus_next_set');
  assert.equal(afterSet1.targetSetIdx, 2);
  assert.equal(afterSet1.focusSetRowSelector, '[data-set-focus-id="mon_bench_2"]');
  assert.equal(afterSet1.shouldSmoothScroll, true);

  const afterAllSets = computeExerciseFlowTransition({
    exerciseId: 'mon_bench',
    loggedSetIdx: 3,
    isLoggedDone: true,
    completedSetsInExercise: 3,
    resolvedSetsInExercise: 3,
    totalSetsInExercise: 3,
    orderedExerciseIds: ['mon_bench', 'mon_cs_row', 'mon_ohp'],
    completedExerciseIds: []
  });
  assert.equal(afterAllSets.action, 'collapse_and_open_next_exercise');
  assert.equal(afterAllSets.collapseExerciseId, 'mon_bench');
  assert.equal(afterAllSets.openNextExerciseId, 'mon_cs_row');
  assert.equal(afterAllSets.shouldSmoothScroll, true);
});

test('Workflow 3: Visual Hierarchy separates Set 1, Set 2, and Set 3 with distinct WCAG 2.2 AA compliant colors', () => {
  const tier1 = resolveSetVisualTier(1);
  const tier2 = resolveSetVisualTier(2);
  const tier3 = resolveSetVisualTier(3);
  const tierDone = resolveSetVisualTier(2, { isDone: true });

  assert.notEqual(tier1.darkBorder, tier2.darkBorder);
  assert.notEqual(tier2.darkBorder, tier3.darkBorder);
  assert.notEqual(tier1.darkBorder, tier3.darkBorder);
  assert.equal(tierDone.tierKey, 'done');

  const contrastReport = verifySetHierarchyContrastCompliance();
  assert.equal(contrastReport.passed, true);
  assert.ok(contrastReport.minimumTextRatio >= 4.5);
  assert.ok(contrastReport.minimumBorderRatio >= 3.0);
});

test('Workflow 4: Pull-Up Logic hides weight fields below 9 reps and unlocks + recommends adding weight at 9+ reps', () => {
  assert.equal(PULLUP_WEIGHT_UNLOCK_REP_THRESHOLD, 9);

  const underNine = evaluatePullupWeightLogic({
    workoutLogs: {
      w1_0_day1_pullups_1: { reps: '7', weight: '0', done: true },
      w1_0_day1_pullups_2: { reps: '8', weight: '0', done: true }
    },
    pullupLogs: {}
  });
  assert.equal(underNine.maxCompletedReps, 8);
  assert.equal(underNine.showWeightFields, false);
  assert.equal(underNine.shouldRecommendAddingWeight, false);

  const ninePlus = evaluatePullupWeightLogic({
    workoutLogs: {
      w1_0_day1_pullups_1: { reps: '9', weight: '0', done: true }
    },
    pullupLogs: {},
    unit: 'lbs'
  });
  assert.equal(ninePlus.maxCompletedReps, 9);
  assert.equal(ninePlus.showWeightFields, true);
  assert.equal(ninePlus.shouldRecommendAddingWeight, true);
  assert.ok(ninePlus.recommendationBody.includes('+2.5 lbs'));
  assert.equal(validateEli12Readability(ninePlus.recommendationBody).passed, true);
});

test('Workflow 5: Warm-Up Logic includes pull-up warm-ups even on lower-body days when pull-ups are active', () => {
  const adaptedLower = buildGloballyAdaptedWarmupDrills({
    warmupType: 'lower',
    hasPullupsInGlobalWarmup: true,
    upperDrills: [{ id: 'arm_circles', name: 'Arm Circles', reps: '10', videoUrl: 'https://youtu.be/x', notes: 'Easy' }],
    lowerDrills: [{ id: 'leg_swings', name: 'Forward Leg Swings', reps: '5 / side', videoUrl: 'https://youtu.be/y', notes: 'Smooth' }]
  });

  assert.equal(adaptedLower.includesPullupPrepOnLowerDay, true);
  assert.ok(adaptedLower.titleLabel.includes('Lower Body + Pull-Up Warm-Up'));
  GLOBAL_PULLUP_WARMUP_DRILLS.forEach((prep) => {
    assert.ok(adaptedLower.drills.some((d) => d.id === prep.id));
  });
});

test('Workflow 6: Band Exercises show actual resistance bands photo and weightless exercises omit weight fields', () => {
  assert.equal(
    isBandBasedExercise({
      id: 'sat_abduction',
      name: 'Banded Hip Abductions',
      equipType: 'mini_band',
      equipLabel: 'Mini Resistance Band + Bench'
    }),
    true
  );

  const family = inferMachineEquipmentFamily({
    exerciseId: 'sat_abduction',
    exerciseName: 'Banded Hip Abductions',
    equipType: 'mini_band',
    equipLabel: 'Mini Resistance Band + Bench'
  });
  assert.equal(family, 'resistance_bands');

  const asset = resolveMachinePhotoAsset({
    exerciseId: 'sat_abduction',
    exerciseName: 'Banded Hip Abductions',
    equipType: 'mini_band',
    equipLabel: 'Mini Resistance Band + Bench'
  });
  assert.equal(asset.photoUrl, '/assets/machines/resistance-bands.jpg');

  const bandPhotoOnDisk = path.resolve(process.cwd(), 'public', MACHINE_PHOTO_PATHS.resistance_bands.replace(/^\//, ''));
  assert.equal(fs.existsSync(bandPhotoOnDisk), true);

  const registryReport = validateMachinePhotoRegistry([
    { id: 'sat_abduction', name: 'Banded Hip Abductions', equipType: 'mini_band', equipLabel: 'Mini Resistance Band' }
  ]);
  assert.equal(registryReport.passed, true);

  // Weight inputs removed on bands, dead bugs, cardio, and <9 rep pull-ups, but kept on weighted lifts
  assert.equal(
    shouldRemoveWeightInputForExercise({ id: 'sat_abduction', name: 'Banded Hip Abductions', equipType: 'mini_band' }),
    true
  );
  assert.equal(
    shouldRemoveWeightInputForExercise({ id: 'wed_dead_bug', name: 'Dynamic Hip/Shoulder Mobility & Dead Bugs', isBodyweightRepsOnly: true }),
    true
  );
  assert.equal(
    shouldRemoveWeightInputForExercise({ id: 'day1_pullups', name: 'Overhand Pull-Ups', isPullup: true, pullupShowWeightFields: false }),
    true
  );
  assert.equal(
    shouldRemoveWeightInputForExercise({ id: 'day1_pullups', name: 'Overhand Pull-Ups', isPullup: true, pullupShowWeightFields: true }),
    false
  );
  assert.equal(
    shouldRemoveWeightInputForExercise({ id: 'mon_bench', name: 'Barbell Bench Press', defaultWeightLbs: 135 }),
    false
  );
});

test('Workflow 7, 8 & 9: Dedicated Cardio separation, Persistent Timer with 2-tap stop safeguard, and Weightlifting Completion message', () => {
  // Timer persistence across exercise close/reopen or account switch
  const t0 = 1_700_000_000_000;
  const snap = buildPersistentRestTimerSnapshot({
    timerRunning: true,
    timerEndTime: t0 + 90_000,
    timerTotalSeconds: 90,
    timerContextLabel: 'Rest: Barbell Bench Press',
    nowMs: t0
  });
  const after30s = resolveRemainingPersistentTimerState(snap, t0 + 30_000);
  assert.equal(after30s.isStillRunning, true);
  assert.equal(after30s.remainingSeconds, 60);
  assert.equal(after30s.progressPercent, 67);

  // Accidental timer stop safeguard: 1st tap arms, 2nd tap within 2.5s stops
  const firstTap = evaluateTimerStopSafeguard({
    timerRunning: true,
    action: 'pause',
    nowMs: t0,
    armedAction: null,
    armedUntilMs: null
  });
  assert.equal(firstTap.allowImmediateStop, false);
  assert.equal(firstTap.nextArmedAction, 'pause');
  assert.equal(firstTap.nextArmedUntilMs, t0 + TIMER_STOP_SAFEGUARD_WINDOW_MS);

  const secondTapWithinWindow = evaluateTimerStopSafeguard({
    timerRunning: true,
    action: 'pause',
    nowMs: t0 + 900,
    armedAction: firstTap.nextArmedAction,
    armedUntilMs: firstTap.nextArmedUntilMs
  });
  assert.equal(secondTapWithinWindow.allowImmediateStop, true);

  // Weightlifting Completion excludes Cardio and CC (cable_ab_crunch)
  assert.equal(isExcludedFromWeightliftingCompletion({ id: 'cable_ab_crunch', name: 'Cable Abdominal Crunch (Daily Core)', sets: 3 }), true);
  assert.equal(isExcludedFromWeightliftingCompletion({ id: 'biking_0', name: 'Biking', sets: 1, isCardio: true }), true);
  assert.equal(isExcludedFromWeightliftingCompletion({ id: 'mon_bench', name: 'Barbell Bench Press', sets: 3 }), false);

  const completion = evaluateWeightliftingCompletionStatus({
    isRestDay: false,
    exercises: [
      { id: 'day1_pullups', name: 'Overhand Pull-Ups', sets: 5 },
      { id: 'mon_bench', name: 'Barbell Bench Press', sets: 3 },
      { id: 'cable_ab_crunch', name: 'Cable Abdominal Crunch (Daily Core)', sets: 3 },
      { id: 'biking_0', name: 'Biking', sets: 1, isCardio: true }
    ],
    isExerciseDoneFn: (ex) => ex.id === 'day1_pullups' || ex.id === 'mon_bench'
  });
  assert.equal(completion.allWeightliftingCompleted, true);
  assert.equal(completion.completedExercisesCount, 2);
  assert.equal(completion.totalWeightliftingExercisesCount, 2);
  assert.deepEqual(completion.excludedCardioOrCcIds, ['cable_ab_crunch', 'biking_0']);
  assert.equal(validateEli12Readability(completion.headline + ' ' + completion.subheadline).passed, true);
});

test('DOM & CSS Guardrails: Dedicated Cardio section, Weightlifting Congrats slot, and Mobile Header anti-crush CSS exist', () => {
  const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
  const css = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/accessibility.css'), 'utf8');

  assert.ok(html.includes('id="dedicated-cardio-section"'));
  assert.ok(html.includes('id="weightlifting-complete-congrats-slot"'));
  assert.ok(css.includes('#header-brand-title'));
  assert.ok(css.includes('white-space: nowrap !important;'));
});
