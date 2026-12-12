import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  ParentSlotLoggingForbiddenError,
  PROGRAMMED_EXERCISE_SLOT_TAXONOMY,
  assertStrictlyBoundToChildVariant,
  buildDefaultChildVariantId,
  buildParentSlotId,
  getIsolatedProgressionForChildVariant,
  isChildVariantId,
  isParentSlotId,
  logSetForChildVariant,
  migrateDatabaseToParentChildArchitecture,
  registerChildVariantUnderParentSlot
} from './parentChildMachineSchema';

test('Phase 1 Step 1 & 2: Parent Slot defines movement pattern & target muscle and nests Default Child Variant', () => {
  const { migratedState, report } = migrateDatabaseToParentChildArchitecture({});
  const arch = migratedState.parentChildArchitecture;

  assert.ok(report.parentSlotCount >= Object.keys(PROGRAMMED_EXERCISE_SLOT_TAXONOMY).length);
  const hipThrustSlotId = buildParentSlotId('sat_hip_thrust');
  const hipThrustSlot = arch.parentSlotsById[hipThrustSlotId];

  assert.ok(hipThrustSlot, 'Expected Hip Thrust Parent Slot to exist');
  assert.equal(hipThrustSlot.parentSlotId, 'slot_sat_hip_thrust');
  assert.equal(hipThrustSlot.slotName, 'Hip Thrust');
  assert.equal(hipThrustSlot.movementPattern, 'hip_thrust_bridge');
  assert.equal(hipThrustSlot.targetMuscle, 'Glutes');

  const defaultChildId = buildDefaultChildVariantId('sat_hip_thrust');
  assert.equal(defaultChildId, 'var_sat_hip_thrust__default');
  assert.equal(hipThrustSlot.defaultChildVariantId, defaultChildId);
  assert.equal(hipThrustSlot.activeChildVariantId, defaultChildId);

  const defaultChild = hipThrustSlot.childVariants[defaultChildId];
  assert.ok(defaultChild, 'Expected Default Child Variant nested under Parent Slot');
  assert.equal(defaultChild.parentSlotId, 'slot_sat_hip_thrust');
  assert.equal(defaultChild.isDefaultVariant, true);
  assert.equal(defaultChild.equipmentType, 'barbell');
  assert.equal(defaultChild.loadMode, 'barbell_plates');
});

test('Phase 1 Step 3: Migrates existing machinePhoto and videoUrl into Default Child Variant without deleting or overwriting original media', () => {
  const originalExercises = [
    {
      id: 'sat_hip_thrust',
      name: 'Barbell Hip Thrust',
      sets: 3,
      reps: '10-15',
      restSec: 120,
      machinePhoto: '/assets/machines/barbell-bench-rack.jpg',
      videoUrl: 'https://youtu.be/_vBMijiZoxE'
    },
    {
      id: 'custom_leg_press',
      name: '45-Degree Leg Press',
      sets: 4,
      reps: '10-12',
      restSec: 120,
      machinePhoto: 'data:image/jpeg;base64,CUSTOM_GYM_PHOTO',
      videoUrl: 'https://youtu.be/IZxyjW7MPJQ'
    }
  ];

  const sourceState = {
    machineMediaByEx: {
      mon_bench: {
        photoDataUrl: 'data:image/jpeg;base64,USER_BENCH_PHOTO',
        tutorialVideoUrl: 'https://youtu.be/pCGVSBk0bIQ'
      }
    },
    customVideoUrlByEx: {
      mon_lat_pd: 'https://www.youtube.com/watch?v=CAwf7n6Luuc'
    },
    prepNotes: {
      tue_leg_ext: {
        text: 'Seat pin 4',
        photoDataUrl: 'data:image/jpeg;base64,LEG_EXT_PIN_PHOTO'
      }
    }
  };

  const snapshotBefore = JSON.stringify(sourceState);
  const exercisesSnapshotBefore = JSON.stringify(originalExercises);

  const { migratedState } = migrateDatabaseToParentChildArchitecture(sourceState, originalExercises);
  const arch = migratedState.parentChildArchitecture;

  // Source input objects and original media maps remain 100% untouched
  assert.equal(JSON.stringify(sourceState), snapshotBefore);
  assert.equal(JSON.stringify(originalExercises), exercisesSnapshotBefore);
  assert.equal(
    migratedState.machineMediaByEx.mon_bench.photoDataUrl,
    'data:image/jpeg;base64,USER_BENCH_PHOTO'
  );
  assert.equal(
    migratedState.customVideoUrlByEx.mon_lat_pd,
    'https://www.youtube.com/watch?v=CAwf7n6Luuc'
  );
  assert.equal(
    migratedState.prepNotes.tue_leg_ext.photoDataUrl,
    'data:image/jpeg;base64,LEG_EXT_PIN_PHOTO'
  );

  // Default Child Variants carry the exact migrated machinePhoto and videoUrl
  const hipDefault = arch.parentSlotsById.slot_sat_hip_thrust.childVariants.var_sat_hip_thrust__default;
  assert.equal(hipDefault.machinePhoto, '/assets/machines/barbell-bench-rack.jpg');
  assert.equal(hipDefault.videoUrl, 'https://youtu.be/_vBMijiZoxE');
  assert.equal(hipDefault.media.originalMediaPreserved, true);

  const customLpDefault =
    arch.parentSlotsById.slot_custom_leg_press.childVariants.var_custom_leg_press__default;
  assert.equal(customLpDefault.machinePhoto, 'data:image/jpeg;base64,CUSTOM_GYM_PHOTO');
  assert.equal(customLpDefault.videoUrl, 'https://youtu.be/IZxyjW7MPJQ');

  const benchDefault = arch.parentSlotsById.slot_mon_bench.childVariants.var_mon_bench__default;
  assert.equal(benchDefault.machinePhoto, 'data:image/jpeg;base64,USER_BENCH_PHOTO');

  const latPdDefault = arch.parentSlotsById.slot_mon_lat_pd.childVariants.var_mon_lat_pd__default;
  assert.equal(latPdDefault.videoUrl, 'https://www.youtube.com/watch?v=CAwf7n6Luuc');
});

test('Phase 1 Step 4: All historical logs (sets, reps, weight) bind strictly to Child Variant ID and reject Parent Slot IDs', () => {
  // Self-contained fixture (the app no longer ships any seeded owner workout logs).
  const seedWorkoutLogs: Record<string, { weight: string; reps: string; done: boolean; unit: string }> = {};
  for (const week of [1, 2]) {
    for (const slot of [
      '0_mon_bench', '0_mon_ohp', '0_mon_lat_pd', '0_mon_cable_fly', '1_tue_squat', '1_tue_rdl',
      '1_tue_leg_ext', '2_thu_inc_db', '2_thu_flat_db', '3_fri_lat_row', '4_sat_deadlift', '4_sat_hip_thrust'
    ]) {
      for (let setNo = 1; setNo <= 3; setNo += 1) {
        seedWorkoutLogs[`w${week}_${slot}_${setNo}`] = { weight: '135', reps: '8', done: true, unit: 'lbs' };
      }
    }
  }

  const { migratedState, report } = migrateDatabaseToParentChildArchitecture({
    workoutLogs: seedWorkoutLogs,
    exerciseHistory: {
      sat_hip_thrust: [
        {
          exerciseID: 'sat_hip_thrust',
          week: 2,
          dayIdx: 4,
          timestamp: 1762600000000,
          sets: [
            { setIdx: 1, weight: '165', reps: '12', unit: 'lbs', done: true },
            { setIdx: 2, weight: '165', reps: '12', unit: 'lbs', done: true }
          ]
        }
      ]
    }
  });

  assert.equal(report.allLogsStrictlyBoundToChildVariant, true);
  assert.ok(report.migratedSetLogCount > 50);

  const arch = migratedState.parentChildArchitecture;

  for (const log of Object.values(arch.variantWorkoutLogs)) {
    assert.equal(isChildVariantId(log.childVariantId), true);
    assert.equal(isParentSlotId(log.childVariantId), false);
    assert.equal(Object.prototype.hasOwnProperty.call(log, 'parentSlotId'), false);
  }

  // Attempting to log or query progression using a Parent Slot ID is strictly forbidden
  assert.throws(
    () => assertStrictlyBoundToChildVariant('slot_sat_hip_thrust', arch.parentSlotsById),
    ParentSlotLoggingForbiddenError
  );
  assert.throws(
    () =>
      logSetForChildVariant(arch, {
        childVariantId: 'slot_sat_hip_thrust',
        week: 3,
        dayIdx: 4,
        setNumber: 1,
        weight: 185,
        reps: 10
      }),
    ParentSlotLoggingForbiddenError
  );
  assert.throws(
    () => getIsolatedProgressionForChildVariant(arch, 'slot_sat_hip_thrust'),
    ParentSlotLoggingForbiddenError
  );
});

test('Phase 1 Isolated Machine Progression & Idempotency: Child Variant B never corrupts Default Child Variant A history', () => {
  const initial = migrateDatabaseToParentChildArchitecture({
    workoutLogs: {
      w1_4_sat_hip_thrust_1: { weight: '155', reps: '12', done: true, unit: 'lbs' },
      w1_4_sat_hip_thrust_2: { weight: '155', reps: '12', done: true, unit: 'lbs' }
    }
  }).migratedState;

  const { updatedArch, createdVariant } = registerChildVariantUnderParentSlot(
    initial.parentChildArchitecture,
    {
      parentSlotId: 'slot_sat_hip_thrust',
      variantSlug: 'glute_drive_machine',
      variantName: 'Plate-Loaded Glute Drive Machine',
      equipmentType: 'plate_loaded_machine',
      equipmentLabel: 'Nautilus Glute Drive',
      loadMode: 'plate_2sides',
      machinePhoto: '/assets/machines/seated-leg-press-curl.jpg',
      videoUrl: 'https://youtu.be/_vBMijiZoxE',
      makeActive: true
    }
  );

  const archAfterMachineSets = logSetForChildVariant(updatedArch, {
    childVariantId: createdVariant.childVariantId,
    week: 2,
    dayIdx: 4,
    setNumber: 1,
    weight: 90,
    reps: 15,
    unit: 'lbs'
  });

  const barbellLogs = getIsolatedProgressionForChildVariant(
    archAfterMachineSets,
    'var_sat_hip_thrust__default'
  );
  const gluteDriveLogs = getIsolatedProgressionForChildVariant(
    archAfterMachineSets,
    'var_sat_hip_thrust__glute_drive_machine'
  );

  assert.equal(barbellLogs.length, 2);
  assert.equal(barbellLogs[0].weight, '155');
  assert.equal(gluteDriveLogs.length, 1);
  assert.equal(gluteDriveLogs[0].weight, '90');
  assert.equal(gluteDriveLogs[0].reps, '15');

  // Re-running migration is 100% idempotent and preserves both child variants and isolated logs
  const rerun = migrateDatabaseToParentChildArchitecture({
    ...initial,
    parentChildArchitecture: archAfterMachineSets
  }).migratedState;

  assert.equal(
    Object.keys(rerun.parentChildArchitecture.parentSlotsById.slot_sat_hip_thrust.childVariants).length,
    2
  );
  assert.equal(
    getIsolatedProgressionForChildVariant(
      rerun.parentChildArchitecture,
      'var_sat_hip_thrust__default'
    ).length,
    2
  );
  assert.equal(
    getIsolatedProgressionForChildVariant(
      rerun.parentChildArchitecture,
      'var_sat_hip_thrust__glute_drive_machine'
    ).length,
    1
  );
});

test('Phase 1 SQL DDL enforces strict Child Variant FK and zero parent_slot_id on set logs', () => {
  const sql = fs.readFileSync(
    path.resolve(
      process.cwd(),
      'supabase/migrations/20261207_phase1_parent_child_machine_variants.sql'
    ),
    'utf8'
  );
  assert.match(sql, /create table if not exists public\.exercise_parent_slots/i);
  assert.match(sql, /create table if not exists public\.exercise_child_variants/i);
  assert.match(sql, /create table if not exists public\.variant_workout_set_logs/i);
  assert.match(
    sql,
    /child_variant_id text not null references public\.exercise_child_variants\(child_variant_id\)/i
  );
  assert.match(sql, /migrate_gym_state_to_parent_child_v1/i);
});
