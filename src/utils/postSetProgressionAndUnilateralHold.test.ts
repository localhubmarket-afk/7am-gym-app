import test from 'node:test';
import assert from 'node:assert/strict';
import {
  POST_SET_RIR_QUICK_OPTIONS,
  advanceThreePhaseUnilateralHold,
  applyPostSetRirAdjustmentToRemainingSets,
  createThreePhaseUnilateralHoldSession,
  detectManualOverrideRepFallback,
  formatChronologicalSourceContext,
  pauseThreePhaseUnilateralHold,
  resumeThreePhaseUnilateralHold,
  revertPostSetWeightAdjustment,
  skipUnilateralHoldSwitchPhase,
  validatePostSetAndHoldEli12Copy,
  type MutableSetLogEntry
} from './postSetProgressionAndUnilateralHold';
import { resolveMostRecentChronologicalSession } from './advancedWorkoutTrackingAndNutrition';

test('1. Post-set 3-tap Too Light bumps remaining unlogged sets today + supports exact 1-tap Undo', () => {
  assert.equal(POST_SET_RIR_QUICK_OPTIONS.length, 3);

  const workoutLogs: Record<string, MutableSetLogEntry> = {
    w2_0_mon_bench_1: { weight: '135', reps: '8', unit: 'lbs', done: true },
    w2_0_mon_bench_2: { weight: '135', reps: '8', unit: 'lbs', done: false }
    // Set 3 not yet created
  };

  const res = applyPostSetRirAdjustmentToRemainingSets({
    workoutLogs,
    week: 2,
    slotIdx: 0,
    dayIdx: 0,
    exId: 'mon_bench',
    exName: 'Barbell Bench Press',
    completedSetIdx: 1,
    totalSets: 3,
    baseWeight: 135,
    unit: 'lbs',
    rirBucket: '3+'
  });

  assert.deepEqual(res.changedSetIndices, [2, 3]);
  assert.equal(res.newWeight, 140);
  assert.equal(res.deltaWeight, 5);
  assert.equal(workoutLogs.w2_0_mon_bench_1.weight, '135'); // Set 1 untouched
  assert.equal(workoutLogs.w2_0_mon_bench_1.rirBucket, '3+');
  assert.equal(workoutLogs.w2_0_mon_bench_2.weight, '140');
  assert.equal(workoutLogs.w2_0_mon_bench_3.weight, '140');
  assert.equal(workoutLogs.w2_0_mon_bench_2.autoAdjustedFrom, 135);
  assert.equal(workoutLogs.w2_0_mon_bench_2.autoAdjustedTarget, 140);

  // 1-tap Undo restores Set 2 to 135 and deletes newly created Set 3 cleanly
  const undo = revertPostSetWeightAdjustment({
    workoutLogs,
    undoSnapshot: res.undoSnapshot
  });
  assert.equal(undo.revertedCount, 2);
  assert.equal(workoutLogs.w2_0_mon_bench_2.weight, '135');
  assert.equal(workoutLogs.w2_0_mon_bench_3, undefined);
});

test('2. Post-set Too Heavy eases remaining sets in whole KG and cable pins cleanly', () => {
  const kgLogs: Record<string, MutableSetLogEntry> = {
    w2_1_tue_squat_1: { weight: '80', reps: '6', unit: 'kg', done: true }
  };
  const kgRes = applyPostSetRirAdjustmentToRemainingSets({
    workoutLogs: kgLogs,
    week: 2,
    slotIdx: 1,
    dayIdx: 1,
    exId: 'tue_squat',
    exName: 'Barbell Back Squat',
    completedSetIdx: 1,
    totalSets: 3,
    baseWeight: 80,
    unit: 'kg',
    rirBucket: '0'
  });
  assert.equal(kgRes.newWeight, 78);
  assert.equal(Number.isInteger(kgRes.newWeight), true);
  assert.equal(kgLogs.w2_1_tue_squat_2.weight, '78');
  assert.equal(kgLogs.w2_1_tue_squat_3.weight, '78');

  const pinLogs: Record<string, MutableSetLogEntry> = {
    w2_0_mon_lat_raise_1: { weight: '5', reps: '15', unit: 'lbs', done: true }
  };
  const pinRes = applyPostSetRirAdjustmentToRemainingSets({
    workoutLogs: pinLogs,
    week: 2,
    slotIdx: 0,
    dayIdx: 0,
    exId: 'mon_lat_raise',
    exName: 'Cable Lateral Raise',
    completedSetIdx: 1,
    totalSets: 3,
    baseWeight: 5,
    unit: 'lbs',
    rirBucket: '3+',
    isCablePinMode: true
  });
  assert.equal(pinRes.newWeight, 6);
  assert.equal(pinRes.unitLabel, 'pin');
  assert.equal(pinLogs.w2_0_mon_lat_raise_2.weight, '6');
});

test('3. RP Hypertrophy smart rep fallback triggers when user steps an auto-bumped weight back down', () => {
  const fallback = detectManualOverrideRepFallback({
    autoAdjustedFrom: 25,
    autoAdjustedTarget: 30,
    manualNewWeight: 25,
    unit: 'lbs'
  });
  assert.equal(fallback.shouldSuggestExtraRep, true);
  assert.ok(fallback.nudgeText?.includes('+1 extra rep'));

  // Stepping UP higher than auto-target does NOT trigger rep fallback
  const steppedUp = detectManualOverrideRepFallback({
    autoAdjustedFrom: 25,
    autoAdjustedTarget: 30,
    manualNewWeight: 35,
    unit: 'lbs'
  });
  assert.equal(steppedUp.shouldSuggestExtraRep, false);
  assert.equal(steppedUp.nudgeText, null);
});

test('4. Multi-frequency chronological source formatter outputs clean unboxed context', () => {
  const res = resolveMostRecentChronologicalSession({
    exId: 'fri_face_pull',
    exName: 'Standing Face Pulls',
    currentWeek: 2,
    currentDayIdx: 3,
    workoutLogs: {
      w1_0_mon_face_pull_1: { weight: '45', reps: '15', unit: 'lbs', done: true, updatedAt: 1000 },
      w2_0_mon_face_pull_1: { weight: '50', reps: '15', unit: 'lbs', done: true, updatedAt: 2000 }
    },
    rirFeedbackBySession: {
      w2_d0_mon_face_pull: {
        rirBucket: '3+',
        week: 2,
        dayIdx: 0,
        exId: 'mon_face_pull',
        familyKey: 'family_face_pull',
        loggedAtISO: '2026-12-01T12:00:00.000Z'
      }
    },
    targetUnit: 'lbs'
  });

  const label = formatChronologicalSourceContext(res, false);
  assert.ok(label.includes('Day 1 (Earlier This Week)'));
  assert.ok(label.includes('52.5 lbs × 15'));
  assert.ok(label.includes('+2.5 lbs from 3+ RIR'));
});

test('5. Hands-free 3-phase unilateral hold transitions Left -> 10s Switch -> Right -> Complete via wall clock', () => {
  const t0 = 1_700_000_000_000;
  let session = createThreePhaseUnilateralHoldSession({
    logKey: 'w2_1_tue_side_plank_1',
    exId: 'tue_side_plank',
    exName: 'Side Plank',
    setIdx: 1,
    holdSeconds: 30,
    switchSeconds: 10,
    nowMs: t0
  });
  assert.equal(session.phase, 'left_hold');
  assert.equal(session.remainingSeconds, 30);

  // Mid Left hold (12s elapsed -> 18s left)
  const midLeft = advanceThreePhaseUnilateralHold(session, t0 + 12_000);
  assert.equal(midLeft.transitioned, false);
  assert.equal(midLeft.session.phase, 'left_hold');
  assert.equal(midLeft.session.remainingSeconds, 18);

  // Left finishes at 30.2s -> auto-starts 10s Switch Sides buffer!
  const enterSwitch = advanceThreePhaseUnilateralHold(midLeft.session, t0 + 30_200);
  assert.equal(enterSwitch.transitioned, true);
  assert.equal(enterSwitch.transitionedFrom, 'left_hold');
  assert.equal(enterSwitch.transitionedTo, 'switch_buffer');
  assert.equal(enterSwitch.shouldChime, true);
  assert.equal(enterSwitch.session.phase, 'switch_buffer');
  assert.equal(enterSwitch.session.remainingSeconds, 10);

  // 4s into Switch buffer -> 6s left
  const midSwitch = advanceThreePhaseUnilateralHold(enterSwitch.session, t0 + 34_200);
  assert.equal(midSwitch.session.phase, 'switch_buffer');
  assert.equal(midSwitch.session.remainingSeconds, 6);

  // Switch finishes at 40.3s -> auto-starts Right side hold HANDS-FREE!
  const enterRight = advanceThreePhaseUnilateralHold(midSwitch.session, t0 + 40_300);
  assert.equal(enterRight.transitioned, true);
  assert.equal(enterRight.transitionedFrom, 'switch_buffer');
  assert.equal(enterRight.transitionedTo, 'right_hold');
  assert.equal(enterRight.shouldChime, true);
  assert.equal(enterRight.session.phase, 'right_hold');
  assert.equal(enterRight.session.remainingSeconds, 30);

  // Pause & Resume preserves remaining time accurately
  const paused = pauseThreePhaseUnilateralHold(enterRight.session, t0 + 50_300); // 20s left
  assert.equal(paused.paused, true);
  assert.equal(paused.remainingSeconds, 20);
  const resumed = resumeThreePhaseUnilateralHold(paused, t0 + 80_300); // paused 30s -> still 20s left!
  assert.equal(resumed.paused, false);
  assert.equal(resumed.remainingSeconds, 20);

  // Right hold finishes 20.5s after resume -> Complete!
  const done = advanceThreePhaseUnilateralHold(resumed, t0 + 100_800);
  assert.equal(done.transitioned, true);
  assert.equal(done.transitionedTo, 'complete');
  assert.equal(done.session.phase, 'complete');
  assert.equal(done.session.remainingSeconds, 0);

  // Test 1-tap Skip during Switch buffer jumps straight to Right hold
  const skipped = skipUnilateralHoldSwitchPhase(enterSwitch.session, t0 + 33_000);
  assert.equal(skipped.phase, 'right_hold');
  assert.equal(skipped.remainingSeconds, 30);
});

test('6. ELI12 copy validation passes for all post-set and unilateral hold messages', () => {
  assert.equal(validatePostSetAndHoldEli12Copy(), true);
});
