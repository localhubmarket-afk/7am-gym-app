import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildWeeklyWrapUpSummary,
  getMovementFamilyIconSvg,
  resolveExerciseVisualProfile,
  validateCardAndWrapUpEli12Copy,
  verifyMovementFamilyWcagContrast
} from './cardDifferentiationAndWeekWrapUp';
import { transitionStateToNextWeekDayOne } from './endOfWeekTransitionUx';

test('1. Movement family classifier differentiates all 6 exercise types with clean unboxed kickers', () => {
  const bench = resolveExerciseVisualProfile({ id: 'mon_bench', name: 'Barbell Bench Press', isBarbell: true });
  assert.equal(bench.family, 'barbell');
  assert.equal(bench.cardFamilyClass, 'ex-family-barbell');
  assert.equal(bench.unboxedKickerText, 'Barbell · Compound · Upper Push');
  assert.ok(getMovementFamilyIconSvg(bench.iconKey).includes('<svg'));

  const dbRow = resolveExerciseVisualProfile({ id: 'mon_db_row', name: 'Dumbbell Chest Supported Row' });
  assert.equal(dbRow.family, 'dumbbell');
  assert.equal(dbRow.cardFamilyClass, 'ex-family-dumbbell');
  assert.match(dbRow.unboxedKickerText, /Dumbbell .* Upper Pull/);

  const cableLat = resolveExerciseVisualProfile({ id: 'mon_cable_lat', name: 'Cable Lateral Raise' });
  assert.equal(cableLat.family, 'cable_machine');
  assert.equal(cableLat.isUnilateral, true);
  assert.equal(cableLat.unboxedKickerText, 'Cable Stack · Isolation · Shoulders · 1-Side');

  const pullup = resolveExerciseVisualProfile({ id: 'day1_pullups', name: 'Assisted Pull-Ups', isBodyweight: true });
  assert.equal(pullup.family, 'bodyweight');
  assert.equal(pullup.cardFamilyClass, 'ex-family-bodyweight');

  const plank = resolveExerciseVisualProfile({ id: 'tue_side_plank', name: 'Side Plank', isTimedHold: true });
  assert.equal(plank.family, 'timed_hold');
  assert.equal(plank.isUnilateral, true);
  assert.equal(plank.unboxedKickerText, 'Timed Hold · Isometric · Core · 1-Side');

  const bike = resolveExerciseVisualProfile({ id: 'cardio_bike', name: 'Stationary Bike', isCardio: true });
  assert.equal(bike.family, 'cardio');
  assert.equal(bike.unboxedKickerText, 'Cardio · Aerobic · Conditioning');
});

test('2. All 6 movement family palettes pass WCAG 2.2 AA (>= 4.5:1) in Dark and Light modes', () => {
  const audit = verifyMovementFamilyWcagContrast();
  assert.equal(audit.passed, true, `Contrast failures: ${audit.failures.join(', ')}`);
  assert.ok(audit.minTextContrast >= 4.5, `minTextContrast=${audit.minTextContrast}`);
  assert.ok(audit.minIconContrast >= 4.5, `minIconContrast=${audit.minIconContrast}`);
});

test('3. Weekly Wrap-Up computes exact total volume, week-over-week %, PR count, and RIR weight bumps', () => {
  const nowMs = Date.parse('2026-12-02T16:00:00.000Z');
  const summary = buildWeeklyWrapUpSummary({
    activeWeek: 2,
    preferredUnit: 'lbs',
    nowMs,
    nextWeekDay1Title: 'Upper Body 1 • Push & Pull',
    exerciseNamesById: {
      mon_bench: 'Barbell Bench Press',
      tue_calf: 'Standing Calf Raise'
    },
    workoutLogs: {
      // Week 1 baseline: 100 * 10 = 1000 lbs
      w1_0_mon_bench_1: { weight: '100', reps: '10', unit: 'lbs', done: true },
      // Week 2: (110 * 10) + (90 * 10) = 2000 lbs (+100% vs Week 1)
      w2_0_mon_bench_1: { weight: '110', reps: '10', unit: 'lbs', done: true },
      w2_1_tue_calf_1: { weight: '90', reps: '10', unit: 'lbs', done: true },
      // Unlogged set should not count
      w2_1_tue_calf_2: { weight: '95', reps: '10', unit: 'lbs', done: false }
    },
    rirFeedbackBySession: {
      w2_d0_mon_bench: { week: 2, dayIdx: 0, exId: 'mon_bench', rirBucket: '3+', baseWeight: 110, unit: 'lbs' },
      w2_d1_tue_calf: { week: 2, dayIdx: 1, exId: 'tue_calf', rirBucket: '0', baseWeight: 90, unit: 'lbs' }
    },
    personalRecords1RM: [
      {
        id: 'pr1',
        canonicalExerciseId: 'barbell_bench_press',
        exerciseName: 'Barbell Bench Press',
        weightValue: 185,
        unit: 'lbs',
        weightKgWhole: 84,
        performedAtISO: '2026-12-01T12:00:00.000Z',
        displayTimestamp: 'Dec 1, 2026'
      }
    ],
    dayStatuses: [0, 1, 2, 3, 4, 5, 6].map((dayIdx) => ({ dayIdx, status: 'complete' }))
  });

  assert.equal(summary.activeWeek, 2);
  assert.equal(summary.nextWeek, 3);
  assert.equal(summary.allSevenDaysComplete, true);
  assert.equal(summary.completedDaysCount, 7);
  assert.equal(summary.totalCompletedSets, 2);
  assert.equal(summary.totalVolume, 2000);
  assert.equal(summary.previousWeekVolume, 1000);
  assert.equal(summary.volumeDeltaPct, 100);
  assert.match(summary.volumeDeltaLabel, /↑ 100% vs Week 1/);
  assert.equal(summary.newPrsCount, 1);
  assert.equal(summary.topPrLabel, 'Barbell Bench Press: 185 lbs');
  assert.equal(summary.rirBumpsCount, 2);
  assert.equal(summary.nextWeekRirBumps[0].direction, 'up');
  assert.match(summary.nextWeekRirBumps[0].displayLine, /Barbell Bench Press: 110 → 115 lbs/);
  assert.equal(summary.nextWeekRirBumps[1].direction, 'ease');
  assert.match(summary.nextWeekRirBumps[1].displayLine, /Standing Calf Raise: 90 → 87\.5 lbs/);
  assert.equal(summary.primaryCtaLabel, 'Start Week 3 (Day 1) →');
});

test('4. Partial-week Day 7 completion uses encouraging ELI12 copy and transitions cleanly to Week N+1 Day 1', () => {
  const summary = buildWeeklyWrapUpSummary({
    activeWeek: 1,
    preferredUnit: 'lbs',
    workoutLogs: {
      w1_0_mon_bench_1: { weight: '135', reps: '8', unit: 'lbs', done: true }
    },
    dayStatuses: [
      { dayIdx: 0, status: 'complete' },
      { dayIdx: 1, status: 'complete' },
      { dayIdx: 2, status: 'complete' },
      { dayIdx: 3, status: 'partial' },
      { dayIdx: 4, status: 'complete' },
      { dayIdx: 5, status: 'complete' },
      { dayIdx: 6, status: 'complete' }
    ]
  });

  assert.equal(summary.allSevenDaysComplete, false);
  assert.equal(summary.completedDaysCount, 6);
  assert.doesNotMatch(summary.subheadline, /failed|missed|broken|warning/i);
  assert.match(summary.headline, /Finishing Week 1/i);

  const transition = transitionStateToNextWeekDayOne(
    { selectedWeek: 1, currentWeek: 1, selectedDayIndex: 6, maxUnlockedWeek: 1, completedWeeks: {}, workoutLogs: {} },
    1
  );
  assert.equal(transition.nextWeek, 2);
  assert.equal(transition.selectedDayIndex, 0);
  assert.equal(transition.nextState.maxUnlockedWeek, 2);
  assert.equal(transition.nextState.selectedWeek, 2);
});

test('5. All weekly wrap-up and card differentiation copy passes ELI12 readability', () => {
  assert.equal(validateCardAndWrapUpEli12Copy(), true);
});
