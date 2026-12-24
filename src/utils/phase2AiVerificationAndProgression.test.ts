import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import verifyMachineHandler from '../../api/verify-machine.js';
import {
  applyAiVerifiedMachineVariantToSlot,
  computeIsolatedChildVariantProgression,
  resetParentSlotToDefaultChildVariant,
  switchActiveChildVariantForParentSlot
} from './isolatedVariantProgression';
import {
  ParentSlotLoggingForbiddenError,
  logSetForChildVariant,
  migrateDatabaseToParentChildArchitecture
} from './parentChildMachineSchema';

function createMockRes() {
  const res: any = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: null as any,
    setHeader(k: string, v: string) {
      res.headers[k] = v;
    },
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(payload: any) {
      res.body = payload;
      return res;
    }
  };
  return res;
}

function createMockGeminiClient(responseObject: Record<string, any>) {
  return {
    models: {
      async generateContent() {
        return {
          text: JSON.stringify(responseObject)
        };
      }
    }
  };
}

test('Phase 2 API: /api/verify-machine verifies biomechanically aligned machine photo against Parent Slot', async () => {
  const missingImgReq: any = {
    method: 'POST',
    body: { parentSlotId: 'slot_sat_hip_thrust', imageBase64: '' },
    __testGeminiClient: createMockGeminiClient({})
  };
  const missingImgRes = createMockRes();
  await verifyMachineHandler(missingImgReq, missingImgRes);
  assert.equal(missingImgRes.statusCode, 400);
  assert.equal(missingImgRes.body.ok, false);

  const validReq: any = {
    method: 'POST',
    body: {
      parentSlotId: 'slot_sat_hip_thrust',
      legacyExerciseId: 'sat_hip_thrust',
      exerciseName: 'Barbell Hip Thrust',
      imageBase64: 'data:image/jpeg;base64,FAKE_GLUTE_DRIVE_IMAGE'
    },
    __testGeminiClient: createMockGeminiClient({
      isValidGymEquipment: true,
      matchesParentSlot: true,
      matchedCatalogKey: '',
      machineName: 'Plate-Loaded Glute Drive Machine',
      equipmentType: 'plate_loaded_machine',
      loadMode: 'plate_2sides',
      detectedMovementPattern: 'Hip Thrust / Glute Bridge',
      detectedTargetMuscle: 'Glutes',
      confidenceScore: 0.94,
      setupCue: 'Buckle the padded hip belt snug across your hips and drive through your heels.',
      verificationMessage: 'Verified: Plate-Loaded Glute Drive Machine matches Hip Thrust (Glutes).'
    })
  };
  const validRes = createMockRes();
  await verifyMachineHandler(validReq, validRes);

  assert.equal(validRes.statusCode, 200);
  assert.equal(validRes.body.ok, true);
  assert.equal(validRes.body.verification.parentSlotId, 'slot_sat_hip_thrust');
  assert.equal(validRes.body.verification.verificationStatus, 'verified');
  assert.equal(validRes.body.verification.matchesParentSlot, true);
  assert.equal(
    validRes.body.verification.proposedChildVariantId,
    'var_sat_hip_thrust__plate_loaded_glute_drive_machine'
  );
  assert.notEqual(
    validRes.body.verification.proposedChildVariantId,
    'var_sat_hip_thrust__default'
  );
});

test('Phase 2 API: Deterministic biomechanical guard catches wrong-muscle machines and invalid non-equipment photos', async () => {
  // Even if LLM claims matchesParentSlot: true for a Lat Pulldown under Hip Thrust (Glutes),
  // deterministic muscle-family verification catches the mismatch!
  const mismatchReq: any = {
    method: 'POST',
    body: {
      parentSlotId: 'slot_sat_hip_thrust',
      legacyExerciseId: 'sat_hip_thrust',
      imageBase64: 'data:image/jpeg;base64,FAKE_LAT_PULLDOWN_IMAGE'
    },
    __testGeminiClient: createMockGeminiClient({
      isValidGymEquipment: true,
      matchesParentSlot: true,
      matchedCatalogKey: 'lat_pulldown_cable_machine',
      machineName: 'Lat Pulldown Cable Machine',
      equipmentType: 'cable_machine',
      loadMode: 'cable_stack',
      detectedMovementPattern: 'Vertical Pull',
      detectedTargetMuscle: 'Lats',
      confidenceScore: 0.91,
      setupCue: 'Lock thighs under knee pad and pull bar to upper chest.',
      verificationMessage: 'Detected Lat Pulldown.'
    })
  };
  const mismatchRes = createMockRes();
  await verifyMachineHandler(mismatchReq, mismatchRes);

  assert.equal(mismatchRes.statusCode, 200);
  assert.equal(mismatchRes.body.verification.matchesParentSlot, false);
  assert.equal(mismatchRes.body.verification.verificationStatus, 'mismatch_warning');
  assert.equal(mismatchRes.body.verification.allowManualOverride, true);
  assert.match(mismatchRes.body.verification.verificationMessage, /does not match Hip Thrust/i);

  // Non-equipment photo (e.g., water bottle / floor)
  const invalidReq: any = {
    method: 'POST',
    body: {
      parentSlotId: 'slot_mon_bench',
      imageBase64: 'data:image/jpeg;base64,BLURRY_FLOOR'
    },
    __testGeminiClient: createMockGeminiClient({
      isValidGymEquipment: false,
      matchesParentSlot: false,
      matchedCatalogKey: '',
      machineName: 'None',
      equipmentType: 'bodyweight',
      loadMode: 'bodyweight',
      detectedMovementPattern: 'None',
      detectedTargetMuscle: 'None',
      confidenceScore: 0.12,
      setupCue: '',
      verificationMessage: 'No gym machine detected.'
    })
  };
  const invalidRes = createMockRes();
  await verifyMachineHandler(invalidReq, invalidRes);

  assert.equal(invalidRes.statusCode, 200);
  assert.equal(invalidRes.body.verification.isValidGymEquipment, false);
  assert.equal(invalidRes.body.verification.verificationStatus, 'invalid_image');
  assert.equal(invalidRes.body.verification.allowManualOverride, false);
});

test('Phase 2 Gatekeeper: Blocks silent mismatch activation, supports explicit manual override, and preserves Default Variant media', () => {
  const { migratedState } = migrateDatabaseToParentChildArchitecture({
    workoutLogs: {
      w1_4_sat_hip_thrust_1: { weight: '155', reps: '12', done: true, unit: 'lbs' },
      w1_4_sat_hip_thrust_2: { weight: '155', reps: '12', done: true, unit: 'lbs' },
      w1_4_sat_hip_thrust_3: { weight: '155', reps: '12', done: true, unit: 'lbs' }
    }
  });
  const arch0 = migratedState.parentChildArchitecture;

  // 1. Invalid image is rejected cleanly
  const invalidAttempt = applyAiVerifiedMachineVariantToSlot(arch0, {
    parentSlotIdOrExerciseId: 'slot_sat_hip_thrust',
    machinePhoto: 'data:image/jpeg;base64,FLOOR',
    verification: {
      isValidGymEquipment: false,
      matchesParentSlot: false,
      verificationStatus: 'invalid_image',
      confidenceScore: 0.1,
      machineName: 'Floor',
      equipmentType: 'bodyweight',
      loadMode: 'bodyweight',
      detectedMovementPattern: 'None',
      detectedTargetMuscle: 'None',
      verificationMessage: 'No gym machine detected.'
    }
  });
  assert.equal(invalidAttempt.applied, false);
  assert.equal(invalidAttempt.rejectedInvalidImage, true);

  // 2. Biomechanical mismatch blocks silent activation until user confirms manual override
  const mismatchVerification = {
    isValidGymEquipment: true,
    matchesParentSlot: false,
    verificationStatus: 'mismatch_warning' as const,
    confidenceScore: 0.88,
    machineName: 'Seated Leg Extension Machine',
    equipmentType: 'pin_stack_machine' as const,
    loadMode: 'pin_stack' as const,
    detectedMovementPattern: 'Knee Extension Isolation',
    detectedTargetMuscle: 'Quadriceps',
    verificationMessage: 'Mismatch: Quadriceps vs Glutes.'
  };

  const blockedMismatch = applyAiVerifiedMachineVariantToSlot(arch0, {
    parentSlotIdOrExerciseId: 'slot_sat_hip_thrust',
    machinePhoto: 'data:image/jpeg;base64,LEG_EXT',
    verification: mismatchVerification
  });
  assert.equal(blockedMismatch.applied, false);
  assert.equal(blockedMismatch.requiresUserOverrideConfirmation, true);
  assert.equal(
    blockedMismatch.updatedArch.parentSlotsById.slot_sat_hip_thrust.activeChildVariantId,
    'var_sat_hip_thrust__default'
  );

  // Explicit manual override (AGENTS.md Rule #4) succeeds and records audit badge
  const overridden = applyAiVerifiedMachineVariantToSlot(arch0, {
    parentSlotIdOrExerciseId: 'slot_sat_hip_thrust',
    machinePhoto: 'data:image/jpeg;base64,LEG_EXT',
    verification: mismatchVerification,
    forceManualOverride: true
  });
  assert.equal(overridden.applied, true);
  assert.equal(overridden.activatedVariant?.verificationAudit?.badge, 'mismatch_overridden');

  // Default Child Variant original media remains 100% untouched (strict 1-to-1 whitelist: sat_hip_thrust has null static photo)
  const defaultChild =
    overridden.updatedArch.parentSlotsById.slot_sat_hip_thrust.childVariants
      .var_sat_hip_thrust__default;
  assert.equal(defaultChild.machinePhoto, null);
  assert.equal(defaultChild.videoUrl, 'https://youtu.be/_vBMijiZoxE');
});

test('Phase 2 Isolated Machine Progression: Cold-start calibration, independent Double Progression, and zero cross-variant weight bleed', () => {
  const { migratedState } = migrateDatabaseToParentChildArchitecture({
    workoutLogs: {
      w1_4_sat_hip_thrust_1: { weight: '155', reps: '12', done: true, unit: 'lbs' },
      w1_4_sat_hip_thrust_2: { weight: '155', reps: '12', done: true, unit: 'lbs' },
      w1_4_sat_hip_thrust_3: { weight: '155', reps: '12', done: true, unit: 'lbs' }
    }
  });

  // Activate an AI-verified Plate-Loaded Glute Drive Machine under Hip Thrust / Glutes
  const verifiedApply = applyAiVerifiedMachineVariantToSlot(migratedState.parentChildArchitecture, {
    parentSlotIdOrExerciseId: 'sat_hip_thrust',
    machinePhoto: 'data:image/jpeg;base64,GLUTE_DRIVE_PHOTO',
    verification: {
      isValidGymEquipment: true,
      matchesParentSlot: true,
      verificationStatus: 'verified',
      confidenceScore: 0.96,
      machineName: 'Nautilus Glute Drive',
      equipmentType: 'plate_loaded_machine',
      loadMode: 'plate_2sides',
      detectedMovementPattern: 'Hip Thrust / Glute Bridge',
      detectedTargetMuscle: 'Glutes',
      verificationMessage: 'Verified Glute Drive match.'
    }
  });
  assert.equal(verifiedApply.applied, true);
  let arch = verifiedApply.updatedArch;
  const gluteDriveId = verifiedApply.activatedVariant!.childVariantId;
  assert.equal(gluteDriveId, 'var_sat_hip_thrust__nautilus_glute_drive');

  // Rejects Parent Slot IDs on progression queries
  assert.throws(
    () =>
      computeIsolatedChildVariantProgression(arch, {
        childVariantId: 'slot_sat_hip_thrust',
        currentWeek: 2,
        currentDayIdx: 4
      }),
    ParentSlotLoggingForbiddenError
  );

  // 1. Brand-new Glute Drive variant starts in cold_start_calibration (zero 155 lb barbell bleed!)
  const coldStart = computeIsolatedChildVariantProgression(arch, {
    childVariantId: gluteDriveId,
    currentWeek: 2,
    currentDayIdx: 4
  });
  assert.equal(coldStart.hasPriorHistory, false);
  assert.equal(coldStart.decision, 'cold_start_calibration');
  assert.equal(coldStart.suggestedWeight, null);
  assert.equal(coldStart.suggestedReps, 10);
  assert.equal(coldStart.manualOverrideAllowed, true);

  // 2. Log 3 sets at top of rep range (90 lbs x 15, 15, 15) on Glute Drive in Week 2
  for (const s of [1, 2, 3]) {
    arch = logSetForChildVariant(arch, {
      childVariantId: gluteDriveId,
      week: 2,
      dayIdx: 4,
      setNumber: s,
      weight: 90,
      reps: 15,
      unit: 'lbs'
    });
  }

  // Week 3 progression for Glute Drive bumps independently from 90 -> 95 lbs x 10
  const week3GluteDrive = computeIsolatedChildVariantProgression(arch, {
    childVariantId: gluteDriveId,
    currentWeek: 3,
    currentDayIdx: 4
  });
  assert.equal(week3GluteDrive.hasPriorHistory, true);
  assert.equal(week3GluteDrive.decision, 'increase_weight');
  assert.equal(week3GluteDrive.suggestedWeight, 95);
  assert.equal(week3GluteDrive.suggestedReps, 10);

  // Meanwhile, switching back to Default Barbell Hip Thrust preserves its 155 lb x 12 -> 155 lb x 13 progression untouched!
  arch = resetParentSlotToDefaultChildVariant(arch, 'slot_sat_hip_thrust');
  assert.equal(
    arch.parentSlotsById.slot_sat_hip_thrust.activeChildVariantId,
    'var_sat_hip_thrust__default'
  );
  const week3Barbell = computeIsolatedChildVariantProgression(arch, {
    childVariantId: 'var_sat_hip_thrust__default',
    currentWeek: 3,
    currentDayIdx: 4
  });
  assert.equal(week3Barbell.decision, 'build_reps');
  assert.equal(week3Barbell.suggestedWeight, 155);
  assert.equal(week3Barbell.suggestedReps, 13);

  // Switching back to Glute Drive immediately reconnects to its 95 lb progression
  arch = switchActiveChildVariantForParentSlot(arch, 'slot_sat_hip_thrust', gluteDriveId);
  assert.equal(arch.parentSlotsById.slot_sat_hip_thrust.activeChildVariantId, gluteDriveId);
});

test('Phase 2 SQL migration defines verification metadata columns and isolated progression RPC guard', () => {
  const sql = fs.readFileSync(
    path.resolve(
      process.cwd(),
      'supabase/migrations/20261207_phase2_ai_verification_and_isolated_progression.sql'
    ),
    'utf8'
  );
  assert.match(sql, /add column if not exists verification_status/i);
  assert.match(sql, /add column if not exists ai_verification jsonb/i);
  assert.match(sql, /create or replace function public\.get_isolated_variant_progression/i);
  assert.match(sql, /Parent Slot IDs are forbidden/i);
});
