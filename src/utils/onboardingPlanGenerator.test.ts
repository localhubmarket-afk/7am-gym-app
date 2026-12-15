import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  CABLE_CRUNCH_FORM_CUE,
  generateOnboardingWorkoutPlan,
  isUnassistedPullUpExercise,
  type GeneratedWorkoutDay
} from './onboardingPlanGenerator';
import { shouldShowPullupsInActiveDay } from './chronologicalWorkoutUx';
import { reconcileGuestAndCloudStateByUpdatedAt } from './loginGateAndAuthFlow';
import {
  applyOnboardingSubmissionToState,
  createNeutralDefaultGymState,
  shouldTriggerNewUserOnboarding
} from './workoutSyncEngine';

const DIRECT_ABS_NAMES = new Set([
  'cable crunch',
  'reverse crunch',
  'hanging leg raise',
  'plank / dead bug',
  'ab wheel rollout'
]);

function extractLiftDaysFromWeekSchedule(
  weekSchedule: Array<GeneratedWorkoutDay | 5 | 6>
): GeneratedWorkoutDay[] {
  return weekSchedule.filter(
    (slot): slot is GeneratedWorkoutDay =>
      Boolean(slot && typeof slot === 'object' && Array.isArray(slot.exercises))
  );
}

test('(a) Selecting 3 days generates 3 distinct workout days; selecting 5 days generates 5 distinct days with zero duplicate exercises on Day 1', () => {
  for (const days of [2, 3, 4, 5, 6] as const) {
    const plan = generateOnboardingWorkoutPlan({
      daysPerWeek: days,
      experienceLevel: 'intermediate',
      includeAbs: false
    });
    assert.equal(plan.daysPerWeek, days);
    assert.equal(plan.workoutDays.length, days);
    assert.equal(plan.weekSchedule.length, 7);

    const scheduledWorkouts = extractLiftDaysFromWeekSchedule(plan.weekSchedule);
    assert.equal(scheduledWorkouts.length, days);
    assert.equal(typeof plan.weekSchedule[0], 'object', 'Day 1 slot is always Workout 1');

    // Every workout day has distinct daySub/title and distinct exercise signature
    const daySignatures = new Set<string>();
    for (const day of plan.workoutDays) {
      const namesLower = day.exercises.map((ex) => ex.name.toLowerCase());
      const uniqueNames = new Set(namesLower);
      assert.equal(
        uniqueNames.size,
        namesLower.length,
        `Day ${day.dayNumber} (${day.title}) must have zero duplicate exercises`
      );
      const signature = namesLower.join('|');
      assert.equal(
        daySignatures.has(signature),
        false,
        `Each generated day in a ${days}-day split must have a distinct exercise lineup`
      );
      daySignatures.add(signature);
    }
  }

  // Explicit 3-day and 5-day assertions
  const threeDayPlan = generateOnboardingWorkoutPlan({
    daysPerWeek: 3,
    experienceLevel: 'intermediate'
  });
  assert.equal(threeDayPlan.workoutDays.length, 3);
  assert.equal(
    new Set(threeDayPlan.workoutDays.map((d) => d.daySub)).size,
    3,
    '3-day plan produces 3 distinct workout days'
  );

  const fiveDayPlan = generateOnboardingWorkoutPlan({
    daysPerWeek: 5,
    experienceLevel: 'intermediate'
  });
  assert.equal(fiveDayPlan.workoutDays.length, 5);
  assert.equal(
    new Set(fiveDayPlan.workoutDays.map((d) => d.daySub)).size,
    5,
    '5-day plan produces 5 distinct workout days'
  );
  const day1Names = fiveDayPlan.workoutDays[0].exercises.map((e) => e.name.toLowerCase());
  assert.equal(new Set(day1Names).size, day1Names.length, 'Zero duplicate exercises on Day 1');

  // Custom onboarding plans hide the legacy 5-day pinned Pull-Ups hub so Day 1 never renders duplicate pull-up cards
  assert.equal(
    shouldShowPullupsInActiveDay({
      isRestDay: false,
      pullupViewMode: 'selected',
      hasPullupProgramSession: false
    }),
    false
  );
  assert.equal(
    shouldShowPullupsInActiveDay({
      isRestDay: false,
      pullupViewMode: 'all',
      hasPullupProgramSession: false
    }),
    false
  );
});

test('(b) Beginner level never assigns unassisted Pull-Ups on Day 1 (uses Lat Pulldown or Assisted Pull-Up), while Intermediate/Advanced allow Pull-Ups', () => {
  for (const days of [2, 3, 4, 5, 6] as const) {
    for (const equip of [
      'full_gym',
      'machines_cables',
      'dumbbells_only',
      'home_bodyweight'
    ] as const) {
      const beginnerPlan = generateOnboardingWorkoutPlan({
        daysPerWeek: days,
        experienceLevel: 'beginner',
        equipment: equip,
        includeAbs: true
      });

      const day1Exercises = beginnerPlan.workoutDays[0].exercises;
      assert.equal(
        day1Exercises.some((ex) => isUnassistedPullUpExercise(ex)),
        false,
        `Beginner Day 1 (${days}d, ${equip}) must never include unassisted Pull-Ups`
      );

      for (const day of beginnerPlan.workoutDays) {
        assert.equal(
          day.exercises.some((ex) => isUnassistedPullUpExercise(ex)),
          false,
          `Beginner Day ${day.dayNumber} (${days}d, ${equip}) must not assign unassisted Pull-Ups`
        );
      }
    }
  }

  const beginnerFullGym3d = generateOnboardingWorkoutPlan({
    daysPerWeek: 3,
    experienceLevel: 'beginner',
    equipment: 'full_gym'
  });
  assert.ok(
    beginnerFullGym3d.workoutDays[0].exercises.some((ex) =>
      /lat pulldown|assisted pull-up/i.test(ex.name)
    ),
    'Beginner full-gym Day 1 uses Lat Pulldown or Assisted Pull-Up'
  );

  // Intermediate and Advanced allow unassisted Pull-Ups without duplicates
  const intermediate4d = generateOnboardingWorkoutPlan({
    daysPerWeek: 4,
    experienceLevel: 'intermediate',
    equipment: 'full_gym'
  });
  assert.ok(
    intermediate4d.workoutDays.some((d) =>
      d.exercises.some((ex) => isUnassistedPullUpExercise(ex))
    ),
    'Intermediate full-gym plan includes Pull-Ups on a vertical pull session'
  );

  const advanced4d = generateOnboardingWorkoutPlan({
    daysPerWeek: 4,
    experienceLevel: 'advanced',
    equipment: 'full_gym'
  });
  assert.ok(
    advanced4d.workoutDays.some((d) =>
      d.exercises.some((ex) => isUnassistedPullUpExercise(ex))
    ),
    'Advanced full-gym plan includes Pull-Ups'
  );
});

test('(c) Abs / Core mapping works accurately across default Cable Crunch, Bodyweight Flexion, Core Stability, Mix, frequencies, and No', () => {
  // 1. Enabled with default option -> Cable Crunch (with exact form cue) at 2x/week default
  const defaultAbsPlan = generateOnboardingWorkoutPlan({
    daysPerWeek: 4,
    experienceLevel: 'intermediate',
    includeAbs: true
  });
  assert.equal(defaultAbsPlan.absPreference, 'cable_crunch');
  assert.equal(defaultAbsPlan.absFrequency, '2x_week');

  const daysWithDefaultAbs = defaultAbsPlan.workoutDays.filter((d) =>
    d.exercises.some((ex) => ex.isAbsCore)
  );
  assert.equal(daysWithDefaultAbs.length, 2, 'Default 2x/week adds abs to exactly 2 workout days');
  for (const day of daysWithDefaultAbs) {
    const lastEx = day.exercises[day.exercises.length - 1];
    assert.equal(lastEx.name, 'Cable Crunch', 'Abs exercise is inserted at the end of the workout');
    assert.equal(lastEx.formCue, CABLE_CRUNCH_FORM_CUE);
    assert.equal(lastEx.instructions, CABLE_CRUNCH_FORM_CUE);
    assert.equal(lastEx.notes, CABLE_CRUNCH_FORM_CUE);
  }

  // Every workout frequency inserts abs at the end of every scheduled workout day
  const everyWorkoutAbsPlan = generateOnboardingWorkoutPlan({
    daysPerWeek: 5,
    experienceLevel: 'beginner',
    includeAbs: true,
    absPreference: 'cable_crunch',
    absFrequency: 'every_workout'
  });
  assert.equal(
    everyWorkoutAbsPlan.workoutDays.every(
      (d) => d.exercises[d.exercises.length - 1]?.name === 'Cable Crunch'
    ),
    true
  );

  // 2. Enabled with No Cable / Bodyweight Flexion -> Reverse Crunch (Beginner) vs Hanging Leg Raise (Intermediate / Advanced)
  const bwBeginner = generateOnboardingWorkoutPlan({
    daysPerWeek: 3,
    experienceLevel: 'beginner',
    includeAbs: true,
    absPreference: 'bodyweight_flexion',
    absFrequency: 'every_workout'
  });
  for (const day of bwBeginner.workoutDays) {
    assert.equal(day.exercises[day.exercises.length - 1].name, 'Reverse Crunch');
  }

  for (const lvl of ['intermediate', 'advanced'] as const) {
    const bwUpper = generateOnboardingWorkoutPlan({
      daysPerWeek: 3,
      experienceLevel: lvl,
      includeAbs: true,
      absPreference: 'bodyweight_flexion',
      absFrequency: 'every_workout'
    });
    for (const day of bwUpper.workoutDays) {
      assert.equal(day.exercises[day.exercises.length - 1].name, 'Hanging Leg Raise');
    }
  }

  // 3. Enabled with Back-Sensitive / Core Stability -> Plank / Dead Bug (Beginner) vs Ab Wheel Rollout (Intermediate / Advanced)
  const stabBeginner = generateOnboardingWorkoutPlan({
    daysPerWeek: 3,
    experienceLevel: 'beginner',
    includeAbs: true,
    absPreference: 'core_stability',
    absFrequency: 'every_workout'
  });
  for (const day of stabBeginner.workoutDays) {
    assert.equal(day.exercises[day.exercises.length - 1].name, 'Plank / Dead Bug');
  }

  for (const lvl of ['intermediate', 'advanced'] as const) {
    const stabUpper = generateOnboardingWorkoutPlan({
      daysPerWeek: 3,
      experienceLevel: lvl,
      includeAbs: true,
      absPreference: 'core_stability',
      absFrequency: 'every_workout'
    });
    for (const day of stabUpper.workoutDays) {
      assert.equal(day.exercises[day.exercises.length - 1].name, 'Ab Wheel Rollout');
    }
  }

  // 4. Mix alternates Cable Crunch with experience-appropriate bodyweight flexion or stability across the week
  const mixBeginner4d = generateOnboardingWorkoutPlan({
    daysPerWeek: 4,
    experienceLevel: 'beginner',
    includeAbs: true,
    absPreference: 'mix',
    absFrequency: 'every_workout'
  });
  assert.deepEqual(
    mixBeginner4d.workoutDays.map((d) => d.exercises[d.exercises.length - 1].name),
    ['Cable Crunch', 'Reverse Crunch', 'Cable Crunch', 'Plank / Dead Bug']
  );

  const mixAdvanced4d = generateOnboardingWorkoutPlan({
    daysPerWeek: 4,
    experienceLevel: 'advanced',
    includeAbs: true,
    absPreference: 'mix',
    absFrequency: 'every_workout'
  });
  assert.deepEqual(
    mixAdvanced4d.workoutDays.map((d) => d.exercises[d.exercises.length - 1].name),
    ['Cable Crunch', 'Hanging Leg Raise', 'Cable Crunch', 'Ab Wheel Rollout']
  );

  // 5. Disabled (`includeAbs: false`) omits all direct ab exercises
  const noAbsPlan = generateOnboardingWorkoutPlan({
    daysPerWeek: 5,
    experienceLevel: 'intermediate',
    includeAbs: false,
    absPreference: 'cable_crunch',
    absFrequency: 'every_workout'
  });
  for (const day of noAbsPlan.workoutDays) {
    assert.equal(
      day.exercises.some(
        (ex) => ex.isAbsCore || DIRECT_ABS_NAMES.has(ex.name.toLowerCase())
      ),
      false,
      `Day ${day.dayNumber} must omit direct abs when includeAbs is false`
    );
  }

  // Verify onboarding submission persists generated plan & marks onboarding complete on user state
  const targetState = createNeutralDefaultGymState('newlifter@gmail.com');
  const saved = applyOnboardingSubmissionToState({
    stateObj: targetState,
    email: 'newlifter@gmail.com',
    name: 'Sam',
    diet: 'Omnivore (Cheapest)',
    workoutPlan: defaultAbsPlan.weekSchedule,
    customDaySchedule: defaultAbsPlan.weekSchedule,
    weeklyWorkoutTarget: defaultAbsPlan.daysPerWeek,
    programWizardConfig: {
      daysPerWeek: defaultAbsPlan.daysPerWeek,
      experienceLevel: defaultAbsPlan.experienceLevel,
      difficulty: defaultAbsPlan.difficulty,
      includeAbs: defaultAbsPlan.includeAbs,
      absPreference: defaultAbsPlan.absPreference,
      absFrequency: defaultAbsPlan.absFrequency,
      baseDiet: 'Omnivore (Cheapest)',
      intolerances: []
    }
  });
  assert.equal(saved.onboardingCompleted, true);
  assert.equal(shouldTriggerNewUserOnboarding(saved, true), false);
  assert.equal(saved.customDayScheduleByWeek['1'].length, 7);

  // Verify index.html wires all required onboarding UI controls and settings regeneration triggers
  const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
  for (const d of [2, 3, 4, 5, 6]) {
    assert.match(html, new RegExp(`data-wizard-days="${d}"`));
  }
  assert.match(html, /data-wizard-level="beginner"/);
  assert.match(html, /data-wizard-level="intermediate"/);
  assert.match(html, /data-wizard-level="advanced"/);
  assert.match(html, /data-wizard-abs-include="yes"/);
  assert.match(html, /data-wizard-abs-include="no"/);
  assert.match(html, /data-wizard-abs-pref="cable_crunch"/);
  assert.match(html, /data-wizard-abs-pref="bodyweight_flexion"/);
  assert.match(html, /data-wizard-abs-pref="core_stability"/);
  assert.match(html, /data-wizard-abs-pref="mix"/);
  assert.match(html, /data-wizard-abs-freq="2x_week"/);
  assert.match(html, /data-wizard-abs-freq="every_workout"/);
  assert.match(html, /id="account-edit-regenerate-plan-btn"/);
  assert.match(html, /id="open-program-wizard-btn"/);
});

test('(d) Existing populated cloud state for legacy accounts loads unchanged and skips onboarding', () => {
  const legacyEmail = 'bergeret.francois@gmail.com';
  const legacySchedule = [0, 1, 2, 3, 4, 5, 6];
  const legacyCloudData = {
    currentWeek: 4,
    selectedWeek: 4,
    maxUnlockedWeek: 4,
    selectedDayIndex: 0,
    diet: 'Vegan',
    baseDiet: 'Vegan',
    selectedDiet: 'Vegan',
    customDayScheduleByWeek: {
      '1': legacySchedule,
      '4': legacySchedule
    },
    workoutLogs: {
      w4_0_day1_pullups_1: { reps: '9', done: true },
      w4_0_mon_bench_1: { weight: '195', reps: '8', done: true, unit: 'lbs' }
    },
    pullupLogs: {
      w4_day_1_set_1: { reps: '9', done: true }
    },
    userProfile: {
      name: 'François',
      displayName: 'François',
      email: legacyEmail,
      diet: 'Vegan',
      heightCm: 178
    },
    updatedAt: '2026-12-15T07:00:00.000Z',
    last_updated: '2026-12-15T07:00:00.000Z'
  };

  const reconciled = reconcileGuestAndCloudStateByUpdatedAt({
    sessionUser: { email: legacyEmail, user_metadata: { given_name: 'François' } },
    localState: createNeutralDefaultGymState(legacyEmail),
    wasGuestSession: false,
    cloudPayload: {
      configured: true,
      ok: true,
      id: `user_${legacyEmail}`,
      updatedAt: '2026-12-15T07:00:00.000Z',
      last_updated: '2026-12-15T07:00:00.000Z',
      data: legacyCloudData
    }
  });

  assert.equal(reconciled.winner, 'cloud');
  assert.equal(reconciled.requiresOnboarding, false);
  assert.equal(reconciled.reconciledState.onboardingCompleted, true);
  assert.equal(shouldTriggerNewUserOnboarding(reconciled.reconciledState, true), false);
  assert.deepEqual(
    reconciled.reconciledState.customDayScheduleByWeek['4'],
    legacySchedule
  );
  assert.equal(
    reconciled.reconciledState.workoutLogs.w4_0_mon_bench_1.weight,
    '195'
  );
  assert.equal(
    reconciled.reconciledState.pullupLogs.w4_day_1_set_1.reps,
    '9'
  );
  // Legacy 5-day pull-up program sessions continue to show in the active day view
  assert.equal(
    shouldShowPullupsInActiveDay({
      isRestDay: false,
      pullupViewMode: 'selected',
      hasPullupProgramSession: true
    }),
    true
  );
});
