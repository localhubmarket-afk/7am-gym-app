import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SEQUENTIAL_SET_COLOR_PALETTE,
  buildSameFamilyDividerHtml,
  evaluateConsecutiveCardSeparation,
  isTrainingSetPullupSession,
  resolveBoundPullupSetReps,
  resolveSequentialSetVisualSpec,
  syncTrainingSetRepsAcrossUnloggedPullups,
  verifySequentialSetPaletteWcagContrast
} from './visualHierarchyAndPullupBinding';
import { resolveExerciseVisualProfile } from './cardDifferentiationAndWeekWrapUp';

test('1. Consecutive same-equipment exercise cards trigger bigger gap, thicker border class, and subtle divider', () => {
  const ex3 = resolveExerciseVisualProfile({ id: 'fri_inc_curl', name: 'Incline Dumbbell Curls' });
  const ex4 = resolveExerciseVisualProfile({ id: 'fri_hammer', name: 'Hammer Curls', equipType: 'dumbbells' });
  const ex5 = resolveExerciseVisualProfile({ id: 'fri_face_pull', name: 'Cable Face Pulls', equipType: 'cable' });

  // Verify accurate Isolation · Arms classification for both curl moves
  assert.equal(ex3.family, 'dumbbell');
  assert.equal(ex3.unboxedKickerText, 'Dumbbell · Isolation · Arms');
  assert.equal(ex4.family, 'dumbbell');
  assert.equal(ex4.unboxedKickerText, 'Dumbbell · Isolation · Arms');
  assert.equal(ex5.family, 'cable_machine');

  // Exercise #3 -> Exercise #4 (Dumbbell -> Dumbbell) triggers strong separation
  const sep3to4 = evaluateConsecutiveCardSeparation({
    prevFamily: ex3.family,
    currentFamily: ex4.family,
    familyLabel: ex4.familyLabel
  });
  assert.equal(sep3to4.isSameFamilyAsPrev, true);
  assert.equal(sep3to4.cardExtraClass, 'ex-card-same-family-next');
  assert.equal(sep3to4.showSubtleDivider, true);
  assert.equal(sep3to4.dataSameFamilyAttr, 'true');

  const dividerHtml = buildSameFamilyDividerHtml(ex4.family, ex4.familyLabel);
  assert.match(dividerHtml, /ex-card-same-family-divider/);
  assert.match(dividerHtml, /data-same-family-divider="dumbbell"/);
  assert.match(dividerHtml, /Next Dumbbell/);

  // Exercise #4 -> Exercise #5 (Dumbbell -> Cable) does NOT trigger same-family divider
  const sep4to5 = evaluateConsecutiveCardSeparation({
    prevFamily: ex4.family,
    currentFamily: ex5.family
  });
  assert.equal(sep4to5.isSameFamilyAsPrev, false);
  assert.equal(sep4to5.cardExtraClass, '');
  assert.equal(sep4to5.showSubtleDivider, false);
  assert.equal(sep4to5.dataSameFamilyAttr, 'false');
});

test('2. Deterministic 6-color sequential set palette follows Sky -> Indigo -> Amber -> Teal -> Blue -> Violet with zero adjacent collisions', () => {
  const expectedOrder = ['Sky', 'Indigo', 'Amber', 'Teal', 'Blue', 'Violet'];
  assert.equal(SEQUENTIAL_SET_COLOR_PALETTE.length, 6);

  const resolvedSets = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((setIndex) =>
    resolveSequentialSetVisualSpec({ setIndex })
  );

  // Exact confirmed 6-step order
  for (let i = 0; i < 6; i++) {
    assert.equal(resolvedSets[i].colorName, expectedOrder[i]);
    assert.equal(resolvedSets[i].slot, i + 1);
    assert.equal(resolvedSets[i].tierClass, `workout-set-tier workout-set-tier-${i + 1}`);
    assert.equal(resolvedSets[i].badgeClass, `workout-set-badge workout-set-badge-${i + 1}`);
  }

  // Set 4 (Teal) and Set 5 (Blue) must have distinct dark & light borders
  assert.equal(resolvedSets[3].colorName, 'Teal');
  assert.equal(resolvedSets[4].colorName, 'Blue');
  assert.notEqual(resolvedSets[3].darkBorder, resolvedSets[4].darkBorder);
  assert.notEqual(resolvedSets[3].lightBorder, resolvedSets[4].lightBorder);

  // Set 7 cycles cleanly back to Sky (distinct from Set 6 Violet)
  assert.equal(resolvedSets[6].colorName, 'Sky');
  assert.notEqual(resolvedSets[5].darkBorder, resolvedSets[6].darkBorder);

  // No two consecutive sets from Set 1 to Set 9 ever share the same border color
  for (let i = 1; i < resolvedSets.length; i++) {
    assert.notEqual(resolvedSets[i].darkBorder, resolvedSets[i - 1].darkBorder);
    assert.notEqual(resolvedSets[i].lightBorder, resolvedSets[i - 1].lightBorder);
  }

  // Done & Skipped states remain authoritative
  const doneSpec = resolveSequentialSetVisualSpec({ setIndex: 4, isDone: true });
  assert.equal(doneSpec.status, 'done');
  assert.equal(doneSpec.tierClass, 'workout-set-tier workout-set-tier-done');

  const skippedSpec = resolveSequentialSetVisualSpec({ setIndex: 5, isSkipped: true });
  assert.equal(skippedSpec.status, 'skipped');
  assert.equal(skippedSpec.tierClass, 'workout-set-tier workout-set-tier-skipped');
});

test('3. All 6 sequential set palette tokens pass strict WCAG 2.2 AA contrast in Dark and Light modes', () => {
  const report = verifySequentialSetPaletteWcagContrast();
  assert.equal(report.passed, true, `WCAG contrast failures: ${report.failures.join(', ')}`);
  assert.ok(report.minTextContrast >= 4.5, `minTextContrast=${report.minTextContrast}`);
  assert.ok(report.minBadgeContrast >= 4.5, `minBadgeContrast=${report.minBadgeContrast}`);
  assert.ok(report.minBorderContrast >= 3.0, `minBorderContrast=${report.minBorderContrast}`);
});

test('4. Pull-Up Training Set inputs bind directly to pullupTrainingSetReps (4 reps -> "4", never stale "1") while honoring done & manual overrides', () => {
  assert.equal(isTrainingSetPullupSession({ dayNum: 1 }), false);
  assert.equal(isTrainingSetPullupSession({ dayNum: 2 }), false);
  assert.equal(isTrainingSetPullupSession({ dayNum: 3 }), true);
  assert.equal(isTrainingSetPullupSession({ dayNum: 4 }), true);
  assert.equal(isTrainingSetPullupSession({ dayNum: 5, day5SelectedSessionNum: 4 }), true);
  assert.equal(isTrainingSetPullupSession({ dayNum: 5, day5SelectedSessionNum: 2 }), false);

  // Fresh unlogged Set 1 on Day 4 with target 4 reps -> binds to "4"
  assert.equal(
    resolveBoundPullupSetReps({
      dayNum: 4,
      setIndex: 1,
      trainingSetReps: 4,
      isPyramidSession: false,
      isTrainingSetSession: true,
      savedEntry: { reps: '', done: false }
    }),
    '4'
  );

  // Stale unlogged "1" without manualRepOverride -> overrides cleanly to bound target "4"
  assert.equal(
    resolveBoundPullupSetReps({
      dayNum: 4,
      setIndex: 4,
      trainingSetReps: 4,
      isPyramidSession: false,
      isTrainingSetSession: true,
      savedEntry: { reps: '1', done: false }
    }),
    '4'
  );

  // Explicit per-set manual override while unlogged -> preserved until header target changes
  assert.equal(
    resolveBoundPullupSetReps({
      dayNum: 4,
      setIndex: 2,
      trainingSetReps: 4,
      isPyramidSession: false,
      isTrainingSetSession: true,
      savedEntry: { reps: '5', done: false, manualRepOverride: true }
    }),
    '5'
  );

  // Completed set (done: true) -> ALWAYS preserves logged reps even when header target changes
  assert.equal(
    resolveBoundPullupSetReps({
      dayNum: 4,
      setIndex: 1,
      trainingSetReps: 5,
      isPyramidSession: false,
      isTrainingSetSession: true,
      savedEntry: { reps: '4', done: true }
    }),
    '4'
  );

  // Pyramid Day 2 stays 1, 2, 3, ... unaffected by Training Set Reps
  assert.equal(
    resolveBoundPullupSetReps({
      dayNum: 2,
      setIndex: 3,
      trainingSetReps: 4,
      isPyramidSession: true,
      isTrainingSetSession: false,
      savedEntry: { reps: '', done: false }
    }),
    '3'
  );
});

test('5. Changing Your Training Set Reps updates all unlogged sets right away while keeping completed sets untouched', () => {
  const workoutLogs: Record<string, any> = {
    // Set 1 already completed at 3 reps -> MUST remain 3 & done: true
    w4_3_fri_pullups_1: { weight: '0', reps: '3', done: true, unit: 'lbs' },
    // Set 2 had stale unlogged '1' -> MUST update to '4'
    w4_3_fri_pullups_2: { weight: '0', reps: '1', done: false, unit: 'lbs' },
    // Set 3 had manual override '5' while unlogged -> MUST update to new header target '4'
    w4_3_fri_pullups_3: { weight: '0', reps: '5', done: false, manualRepOverride: true, unit: 'lbs' }
  };
  const pullupLogs: Record<string, any> = {
    w4_day_4_set_1: { weight: '0', reps: '3', done: true },
    w4_day_4_set_2: { weight: '0', reps: '1', done: false }
  };

  const result = syncTrainingSetRepsAcrossUnloggedPullups({
    week: 4,
    trainingSetReps: 4,
    workoutLogs,
    pullupLogs,
    trainingSessions: [{ dayNum: 4, dayIdx: 3, exId: 'fri_pullups', setsCount: 5 }]
  });

  assert.equal(result.targetRepsStr, '4');
  assert.equal(result.preservedDoneCount, 1);
  assert.equal(result.updatedSetCount, 4);

  // Set 1 preserved
  assert.equal(workoutLogs.w4_3_fri_pullups_1.reps, '3');
  assert.equal(workoutLogs.w4_3_fri_pullups_1.done, true);

  // Sets 2..5 updated immediately to '4'
  for (const s of [2, 3, 4, 5]) {
    assert.equal(workoutLogs[`w4_3_fri_pullups_${s}`].reps, '4');
    assert.equal(workoutLogs[`w4_3_fri_pullups_${s}`].done, false);
    assert.equal(workoutLogs[`w4_3_fri_pullups_${s}`].manualRepOverride, false);
    assert.equal(pullupLogs[`w4_day_4_set_${s}`].reps, '4');
  }
});
