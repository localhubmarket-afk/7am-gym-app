import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  ONE_RM_PR_DEFAULT_LIFTS,
  RIR_FEEDBACK_OPTIONS,
  UNILATERAL_SWITCH_SECONDS,
  calculateRirNextSessionWeight,
  computeTotalDailyMealWeightGrams,
  computeWallClockRemainingSeconds,
  createTimestampedOneRmRecord,
  createUnilateralSwitchTimerState,
  getBestOneRmForExercise,
  inferExerciseEquipmentModality,
  isUnilateralExercise,
  reconcileTimerOnWakeOrReload,
  resolveDualMediaExercisePresentation,
  resolveMostRecentChronologicalSession,
  resolveMultiFrequencyFamilyKey,
  resolveRirSegmentSelection,
  resolveWarmupExpandedAfterItemToggle,
  sortOneRmRecordsNewestFirst,
  syncUnilateralSwitchTimer,
  validateAdvancedTrackingEli12Copy
} from './advancedWorkoutTrackingAndNutrition';
import { FRESH_SIDE_SALAD_CATALOG } from './deepReviewNutritionWorkoutMedia';

test('1. Wall-clock rest timer computes exact remaining seconds across sleep, lock, and reload', () => {
  const startMs = 1_700_000_000_000;
  const endMs = startMs + 90_000; // 90s rest

  // 42.3 seconds pass while screen is locked -> 48s remaining
  const mid = computeWallClockRemainingSeconds(endMs, startMs + 42_300);
  assert.equal(mid.isExpired, false);
  assert.equal(mid.remainingSeconds, 48);

  // Reconcile while still running
  const runningRec = reconcileTimerOnWakeOrReload(
    {
      timerRunning: true,
      timerEndTime: endMs,
      timerTotalSeconds: 90,
      timerContextLabel: 'Barbell Bench Press (Set 1)'
    },
    startMs + 60_000
  );
  assert.equal(runningRec.status, 'running');
  assert.equal(runningRec.remainingSeconds, 30);

  // Reconcile 25 seconds AFTER expiry (screen was locked) -> triggers completed_while_away alert
  const expiredRec = reconcileTimerOnWakeOrReload(
    {
      timerRunning: true,
      timerEndTime: endMs,
      timerTotalSeconds: 90,
      timerContextLabel: 'Barbell Bench Press (Set 1)'
    },
    endMs + 25_000
  );
  assert.equal(expiredRec.status, 'completed_while_away');
  assert.equal(expiredRec.remainingSeconds, 0);
  assert.equal(expiredRec.overtimeSeconds, 25);
  assert.ok(expiredRec.toastMessage?.includes('finished'));
});

test('2. Unilateral 10-second transition buffer detects single-side lifts and ticks via wall clock', () => {
  assert.equal(isUnilateralExercise({ id: 'tue_side_plank', name: 'Side Plank' }), true);
  assert.equal(isUnilateralExercise({ id: 'sat_bss', name: 'Bulgarian Split Squat' }), true);
  assert.equal(isUnilateralExercise({ id: 'mon_lat_raise', name: 'Cable Lateral Raise' }), true);
  assert.equal(isUnilateralExercise({ id: 'custom_1', name: 'Single-Arm Dumbbell Row' }), true);
  assert.equal(isUnilateralExercise({ id: 'mon_bench', name: 'Barbell Bench Press' }), false);

  const now = 1_700_000_000_000;
  const timer = createUnilateralSwitchTimerState({
    exId: 'sat_bss',
    exName: 'Bulgarian Split Squat',
    setIdx: 1,
    nowMs: now
  });
  assert.equal(timer.durationSec, UNILATERAL_SWITCH_SECONDS);
  assert.equal(timer.remainingSeconds, 10);

  const at4s = syncUnilateralSwitchTimer(timer, now + 4_200);
  assert.ok(at4s);
  assert.equal(at4s.remainingSeconds, 6);
  assert.equal(at4s.active, true);
  assert.equal(at4s.isComplete, false);

  const at11s = syncUnilateralSwitchTimer(timer, now + 11_000);
  assert.ok(at11s);
  assert.equal(at11s.remainingSeconds, 0);
  assert.equal(at11s.active, false);
  assert.equal(at11s.isComplete, true);
});

test('3. 3-Button RIR progressive overload computes smart weight bumps, holds, and deloads', () => {
  assert.equal(RIR_FEEDBACK_OPTIONS.length, 3);

  // 3+ RIR (Too Light) on compound LBS -> +5 lbs
  const bumpLbs = calculateRirNextSessionWeight({
    lastWeight: 135,
    unit: 'lbs',
    rirBucket: '3+',
    isCompoundOrLower: true
  });
  assert.equal(bumpLbs.suggestedWeight, 140);
  assert.equal(bumpLbs.deltaWeight, 5);
  assert.equal(bumpLbs.actionType, 'increase');

  // 3+ RIR on isolation KG -> +1 kg (whole number!)
  const bumpKg = calculateRirNextSessionWeight({
    lastWeight: 15,
    unit: 'kg',
    rirBucket: '3+',
    isCompoundOrLower: false
  });
  assert.equal(bumpKg.suggestedWeight, 16);
  assert.equal(bumpKg.deltaWeight, 1);

  // 1-2 RIR (Just Right) -> Hold weight
  const hold = calculateRirNextSessionWeight({
    lastWeight: 135,
    unit: 'lbs',
    rirBucket: '1-2',
    isCompoundOrLower: true
  });
  assert.equal(hold.suggestedWeight, 135);
  assert.equal(hold.deltaWeight, 0);
  assert.equal(hold.actionType, 'hold');

  // 0 RIR (Max) on heavy lift -> gentle -5 lbs deload
  const ease = calculateRirNextSessionWeight({
    lastWeight: 185,
    unit: 'lbs',
    rirBucket: '0',
    isCompoundOrLower: true
  });
  assert.equal(ease.suggestedWeight, 180);
  assert.equal(ease.deltaWeight, -5);
  assert.equal(ease.actionType, 'ease');

  // Pin / Plate mode -> +1 pin
  const bumpPin = calculateRirNextSessionWeight({
    lastWeight: 8,
    unit: 'lbs',
    rirBucket: '3+',
    isCablePinMode: true
  });
  assert.equal(bumpPin.suggestedWeight, 9);
  assert.equal(bumpPin.unitLabel, 'pin');
});

test('4. Chronological multi-frequency engine picks earlier same-week session + applies RIR and isolates distinct calf variations & Gym A/B', () => {
  // Distinct calf variations (Standing Calf Raise vs Seated Calf Press) MUST remain strictly isolated
  assert.notEqual(
    resolveMultiFrequencyFamilyKey('tue_calf', 'Standing Dumbbell Calf Raise'),
    resolveMultiFrequencyFamilyKey('sat_seated_calf', 'Seated Calf Press / Extension Machine')
  );
  // Same-exercise multi-frequency lifts (Face Pulls across Day 1 & Day 4) still share a family key, while Gym B stays isolated
  assert.equal(
    resolveMultiFrequencyFamilyKey('mon_face_pull', 'Standing Face Pulls'),
    resolveMultiFrequencyFamilyKey('fri_face_pull', 'Standing Face Pulls')
  );
  assert.notEqual(
    resolveMultiFrequencyFamilyKey('mon_face_pull', 'Standing Face Pulls', 'Gym A'),
    resolveMultiFrequencyFamilyKey('mon_face_pull', 'Standing Face Pulls', 'Gym B')
  );

  const logs = {
    // Prior week Day 1: 45 lbs
    w1_0_mon_face_pull_1: { weight: '45', reps: '15', unit: 'lbs' as const, done: true, updatedAt: 1000 },
    // Same week (Week 2) Day 1 (earlier this week!): 50 lbs with 3+ RIR logged!
    w2_0_mon_face_pull_1: { weight: '50', reps: '15', unit: 'lbs' as const, done: true, updatedAt: 2000 }
  };
  const rirFeedback = {
    w2_d0_mon_face_pull: {
      rirBucket: '3+' as const,
      week: 2,
      dayIdx: 0,
      exId: 'mon_face_pull',
      familyKey: 'family_face_pull',
      loggedAtISO: '2026-12-01T12:00:00.000Z'
    }
  };

  // On Week 2 Day 4 (dayIdx 3), Face Pull should pick Week 2 Day 1 (50 lbs) + 3+ RIR bump (+2.5 lbs -> 52.5 lbs)!
  const res = resolveMostRecentChronologicalSession({
    exId: 'fri_face_pull',
    exName: 'Standing Face Pulls',
    currentWeek: 2,
    currentDayIdx: 3,
    workoutLogs: logs,
    rirFeedbackBySession: rirFeedback,
    targetUnit: 'lbs'
  });

  assert.ok(res);
  assert.equal(res.sourceWeek, 2);
  assert.equal(res.sourceDayIdx, 0);
  assert.equal(res.baseWeight, 50);
  assert.equal(res.rirApplied, '3+');
  assert.equal(res.suggestedWeight, 52.5);
  assert.ok(res.sourceLabel.includes('Earlier This Week'));
});

test('5. Timestamped 1RM PR logger saves exact timestamps, whole-KG conversion, and sorts newest first', () => {
  assert.ok(ONE_RM_PR_DEFAULT_LIFTS.length >= 5);

  const prOld = createTimestampedOneRmRecord({
    canonicalExerciseId: 'sat_deadlift',
    exerciseName: 'Barbell Deadlift',
    weightValue: 225,
    unit: 'lbs',
    performedAtMs: Date.UTC(2026, 10, 15, 14, 30)
  });
  const prNew = createTimestampedOneRmRecord({
    canonicalExerciseId: 'sat_deadlift',
    exerciseName: 'Barbell Deadlift',
    weightValue: 245,
    unit: 'lbs',
    performedAtMs: Date.UTC(2026, 11, 1, 16, 10)
  });
  assert.ok(prOld && prNew);
  assert.equal(prNew.weightLbs, 245);
  assert.equal(Number.isInteger(prNew.weightKg), true);
  assert.ok(prNew.performedAtISO.startsWith('2026-12-01'));
  assert.ok(prNew.performedAtDisplay.length > 5);

  const sorted = sortOneRmRecordsNewestFirst([prOld, prNew]);
  assert.equal(sorted[0].weightValue, 245);
  assert.equal(sorted[1].weightValue, 225);

  const best = getBestOneRmForExercise(sorted, 'sat_deadlift', 'Barbell Deadlift');
  assert.ok(best);
  assert.equal(best.weightValue, 245);
});

test('6. Warm-up checklist invariant keeps panel visually expanded when toggling items', () => {
  const midToggle = resolveWarmupExpandedAfterItemToggle({
    wasOpen: true,
    checkedCount: 3,
    totalCount: 8
  });
  assert.equal(midToggle.keepOpen, true);
  assert.equal(midToggle.allChecked, false);

  const finalToggle = resolveWarmupExpandedAfterItemToggle({
    wasOpen: true,
    checkedCount: 8,
    totalCount: 8
  });
  // Even when all items are checked, tapping a checkbox NEVER auto-collapses the warm-up checklist!
  assert.equal(finalToggle.keepOpen, true);
  assert.equal(finalToggle.allChecked, true);
});

test('7. Total combined daily meal weight (g) calculates meals + side salads and excludes plain shaker water', () => {
  const meals = [
    {
      slotId: 'meal_1',
      isChecked: true,
      items: [
        { id: 'pea', name: 'Pea Protein Isolate', grams: 35 },
        { id: 'creatine', name: 'Creatine', grams: 5 },
        { id: 'water', name: 'Cold Water (Shaker Bottle)', grams: 350 } // excluded
      ]
    },
    {
      slotId: 'meal_2',
      isChecked: false,
      items: [
        { id: 'tofu', name: 'Extra-Firm Tofu', grams: 175 },
        { id: 'rice', name: 'Cooked Jasmine Rice', grams: 150 },
        { id: 'broccoli', name: 'Steamed Broccoli', grams: 75 }
      ]
    }
  ];

  const baseWeight = computeTotalDailyMealWeightGrams({ mealSlots: meals, addedSideSalads: [] });
  assert.equal(baseWeight.totalPlannedGrams, 440);
  assert.equal(baseWeight.totalCombinedTargetGrams, 440);
  assert.equal(baseWeight.totalLoggedGrams, 40);
  assert.equal(baseWeight.formattedCombinedLabel, '440 g');

  // Add a 115g Fresh Side Salad -> jumps immediately to 555 g!
  const spinachSalad = FRESH_SIDE_SALAD_CATALOG[0];
  const withSalad = computeTotalDailyMealWeightGrams({
    mealSlots: meals,
    addedSideSalads: [spinachSalad]
  });
  assert.equal(withSalad.sideSaladsGrams, 115);
  assert.equal(withSalad.totalCombinedTargetGrams, 555);
  assert.equal(withSalad.totalLoggedGrams, 155);
  assert.equal(withSalad.formattedCombinedLabel, '555 g');
});

test('8. Equipment-accurate Dual-Media resolver keeps silent loop on top and expandable custom/default tutorial below', () => {
  assert.equal(inferExerciseEquipmentModality({ id: 'mon_bench', name: 'Barbell Bench Press' }).modality, 'barbell');
  assert.equal(inferExerciseEquipmentModality({ id: 'thu_flat_db', name: 'Flat Dumbbell Press' }).modality, 'dumbbell');
  assert.equal(inferExerciseEquipmentModality({ id: 'mon_cable_fly', name: 'Standing Cable Flyes' }).modality, 'cable');
  assert.equal(inferExerciseEquipmentModality({ id: 'tue_leg_ext', name: 'Seated Leg Extensions' }).modality, 'machine');
  assert.equal(inferExerciseEquipmentModality({ id: 'day1_pullups', name: 'Overhand Pull-Ups' }).modality, 'bodyweight');

  // Without custom override: silent Barbell loop on top + default YouTube tutorial embed below
  const defaultDual = resolveDualMediaExercisePresentation({
    exercise: { id: 'mon_bench', name: 'Barbell Bench Press', videoUrl: 'https://www.youtube.com/watch?v=rT7DgCr-3pg' },
    customVideosByEx: {}
  });
  assert.equal(defaultDual.topLoopDemo.equipmentModality, 'barbell');
  assert.equal(defaultDual.topLoopDemo.isMuted, true);
  assert.equal(defaultDual.topLoopDemo.gifUrl, '/assets/demos/push-press-loop.gif');
  assert.equal(defaultDual.expandableVideoTutorial.hasCustomOverride, false);
  assert.equal(
    defaultDual.expandableVideoTutorial.embedUrl,
    'https://www.youtube-nocookie.com/embed/rT7DgCr-3pg?rel=0&modestbranding=1'
  );

  // With global custom_video_url override: STILL keeps silent loop on top, and swaps expandable tutorial below to custom URL!
  const customDual = resolveDualMediaExercisePresentation({
    exercise: { id: 'mon_bench', name: 'Barbell Bench Press', videoUrl: 'https://www.youtube.com/watch?v=rT7DgCr-3pg' },
    customVideosByEx: { mon_bench: 'https://youtu.be/dQw4w9WgXcQ' }
  });
  assert.equal(customDual.topLoopDemo.gifUrl, '/assets/demos/push-press-loop.gif');
  assert.equal(customDual.expandableVideoTutorial.hasCustomOverride, true);
  assert.equal(
    customDual.expandableVideoTutorial.embedUrl,
    'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&modestbranding=1'
  );

  assert.equal(validateAdvancedTrackingEli12Copy(), true);
});

test('10. Compact horizontal RIR segmented control uses concise labels, supports instant 1-tap overwrite & clear, and Active Set Logger has zero duplicate media', () => {
  assert.deepEqual(
    RIR_FEEDBACK_OPTIONS.map((o) => o.shortLabel),
    ['Max', 'Just Right', 'Too Light']
  );

  // Tap Too Light -> selected (+5 lbs on 135 lbs compound)
  const step1 = resolveRirSegmentSelection(null, '3+');
  assert.equal(step1.action, 'selected');
  assert.equal(step1.nextBucket, '3+');
  const w1 = calculateRirNextSessionWeight({ lastWeight: 135, unit: 'lbs', rirBucket: step1.nextBucket!, isCompoundOrLower: true });
  assert.equal(w1.suggestedWeight, 140);

  // Accidental tap recovery: tap Just Right directly -> instant overwrite & recalculate cleanly from 135 (not 140!)
  const step2 = resolveRirSegmentSelection(step1.nextBucket, '1-2');
  assert.equal(step2.action, 'overwritten');
  assert.equal(step2.nextBucket, '1-2');
  const w2 = calculateRirNextSessionWeight({ lastWeight: 135, unit: 'lbs', rirBucket: step2.nextBucket!, isCompoundOrLower: true });
  assert.equal(w2.suggestedWeight, 135);
  assert.equal(w2.deltaWeight, 0);

  // Tap active Just Right again -> cleanly clears without requiring a separate Undo button
  const step3 = resolveRirSegmentSelection(step2.nextBucket, '1-2');
  assert.equal(step3.action, 'cleared');
  assert.equal(step3.nextBucket, null);

  // Verify index.html structure: zero duplicate media inside #sets-wrap, single-row horizontal RIR segmented control without subtext
  const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
  const setsWrapStart = html.indexOf('id="sets-wrap-${panelKey}"');
  const rirStripStart = html.indexOf('data-rir-strip-ex="${ex.id}"');
  assert.ok(setsWrapStart > 0 && rirStripStart > setsWrapStart);
  const activeSetLoggerSnippet = html.slice(setsWrapStart, rirStripStart);
  assert.equal(
    activeSetLoggerSnippet.includes('renderOpenCardDualMediaBlockHtml'),
    false,
    'Active Set Logger must NOT duplicate open-card media controls'
  );
  assert.equal(
    activeSetLoggerSnippet.includes('toggle-img-btn'),
    false,
    'Active Set Logger must NOT render duplicate Machine Photo button'
  );
  assert.equal(
    activeSetLoggerSnippet.includes('open-media-demo-btn'),
    false,
    'Active Set Logger must NOT render duplicate Demo Loop button'
  );

  // Parent Exercise Overview Card retains Machine Photo & Demo Loop + consolidated on-demand media drawer
  assert.ok(html.includes('toggle-img-btn'), 'Parent Exercise Overview Card must keep Machine Photo button');
  assert.ok(html.includes('open-media-demo-btn'), 'Parent Exercise Overview Card must keep Demo Loop button');
  assert.ok(html.includes('renderOpenCardDualMediaBlockHtml(ex, meta,'), 'On-demand parent media drawer must preserve Match Machine & Loop controls');

  // RIR segmented control renders horizontal track without subLabel paragraph bloat
  const rirEnd = html.indexOf('data-exercise-gear-card="${ex.id}"', rirStripStart);
  assert.ok(rirEnd > rirStripStart);
  const rirSnippet = html.slice(rirStripStart, rirEnd);
  assert.ok(rirSnippet.includes('rir-segmented-track'), 'RIR module must use horizontal .rir-segmented-track');
  assert.ok(rirSnippet.includes('rir-segment-pill'), 'RIR buttons must use .rir-segment-pill');
  assert.equal(rirSnippet.includes('opt.subLabel'), false, 'RIR segmented buttons must NOT render verbose subtext in default view');
});

