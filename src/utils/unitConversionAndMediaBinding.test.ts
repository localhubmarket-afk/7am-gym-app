import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  applyUserUnitPreferences,
  cmToFeetInches,
  feetInchesToCm,
  formatHeightSummary,
  kgToLbs,
  lbsToKg,
  readUserHeightUnit,
  readUserWeightUnit,
  resolveBiometricProfileDisplay,
  saveBiometricProfileInputs,
  selectOnboardingHeightUnit,
  selectOnboardingWeightUnit
} from './unitConversion';
import {
  STRICT_VERIFIED_EXERCISE_MEDIA_WHITELIST,
  resolveMachinePhotoAsset,
  shouldRenderEquipmentReferenceImageCard
} from './workoutInterfaceUpgrades';
import {
  PROGRAMMED_EXERCISE_SLOT_TAXONOMY,
  migrateDatabaseToParentChildArchitecture
} from './parentChildMachineSchema';
import {
  DEFAULT_PARENT_SLOT_REGISTRY,
  ensureParentChildArchitectureOnState
} from '../../api/parentChildMigration.js';

const INDEX_HTML_PATH = path.resolve(process.cwd(), 'index.html');

test('(a) Lossless height & weight conversions convert accurately with zero drift on repeated toggles', () => {
  // Exact height pairs
  assert.deepEqual(cmToFeetInches(178), { feet: 5, inches: 10 });
  assert.equal(feetInchesToCm(5, 10), 178);
  assert.deepEqual(cmToFeetInches(189), { feet: 6, inches: 2 });
  assert.equal(formatHeightSummary(178, 'cm'), '178 cm');
  assert.equal(formatHeightSummary(178, 'ft_in'), `5'10"`);
  assert.equal(formatHeightSummary(189, 'ft_in'), `6'2"`);

  // Exact weight pairs (1 kg = 2.20462 lbs)
  assert.equal(lbsToKg(172), 78);
  assert.equal(kgToLbs(78), 172);
  assert.equal(lbsToKg(135.6), 61.5);
  assert.equal(kgToLbs(61.5), 135.6);
  assert.equal(lbsToKg(162), 73.5);
  assert.equal(kgToLbs(73.5), 162);

  // Repeated toggling on a canonical profile causes zero drift
  const state: Record<string, any> = {
    weightUnit: 'lbs',
    userProfile: {
      name: 'Francois',
      heightCm: 189,
      startWeightLbs: 172,
      currentWeightLbs: 162,
      targetWeightLbs: 135.6,
      unitPreference: 'lbs',
      heightUnitPreference: 'cm'
    }
  };
  for (let i = 0; i < 10; i++) {
    applyUserUnitPreferences(state, { heightUnit: 'ft_in', weightUnit: 'kg' });
    const kgDisp = resolveBiometricProfileDisplay(state.userProfile);
    assert.equal(kgDisp.startWeight, 78);
    assert.equal(kgDisp.currentWeight, 73.5);
    assert.equal(kgDisp.targetWeight, 61.5);
    assert.equal(kgDisp.heightSummary, `6'2"`);

    applyUserUnitPreferences(state, { heightUnit: 'cm', weightUnit: 'lbs' });
    const lbsDisp = resolveBiometricProfileDisplay(state.userProfile);
    assert.equal(lbsDisp.startWeight, 172);
    assert.equal(lbsDisp.currentWeight, 162);
    assert.equal(lbsDisp.targetWeight, 135.6);
    assert.equal(lbsDisp.heightCm, 189);
    assert.equal(lbsDisp.heightSummary, '189 cm');
  }
});

test('(b) Onboarding Step 1 smart unit auto-pairing and independent manual weight override', () => {
  // Initial default state (no manual weight override yet)
  let uState = {
    heightUnit: 'cm' as const,
    weightUnit: 'lbs' as const,
    weightUnitManuallyOverridden: false
  };

  // Picking ft/in auto-selects lbs
  uState = selectOnboardingHeightUnit(uState, 'ft_in');
  assert.equal(uState.heightUnit, 'ft_in');
  assert.equal(uState.weightUnit, 'lbs');
  assert.equal(uState.weightUnitManuallyOverridden, false);

  // Picking cm auto-selects kg while not manually overridden
  uState = selectOnboardingHeightUnit(uState, 'cm');
  assert.equal(uState.heightUnit, 'cm');
  assert.equal(uState.weightUnit, 'kg');
  assert.equal(uState.weightUnitManuallyOverridden, false);

  // Manually overriding weight unit to lbs locks independent mixed mode (cm + lbs)
  uState = selectOnboardingWeightUnit(uState, 'lbs');
  assert.equal(uState.heightUnit, 'cm');
  assert.equal(uState.weightUnit, 'lbs');
  assert.equal(uState.weightUnitManuallyOverridden, true);

  // Subsequent height toggles preserve the user's manual weight override (ft/in + lbs, then cm + lbs)
  uState = selectOnboardingHeightUnit(uState, 'ft_in');
  assert.equal(uState.heightUnit, 'ft_in');
  assert.equal(uState.weightUnit, 'lbs');

  // Manually overriding weight unit to kg while height is ft/in preserves mixed ft/in + kg
  uState = selectOnboardingWeightUnit(uState, 'kg');
  assert.equal(uState.heightUnit, 'ft_in');
  assert.equal(uState.weightUnit, 'kg');
  uState = selectOnboardingHeightUnit(uState, 'cm');
  assert.equal(uState.heightUnit, 'cm');
  assert.equal(uState.weightUnit, 'kg');
});

test('(c) Existing account biometric profile updates START, CURRENT, TARGET, HEIGHT, and summary synced with 4. Account', () => {
  const existingUserState: Record<string, any> = {
    weightUnit: 'lbs',
    userProfile: {
      name: 'Francois',
      displayName: 'Francois',
      email: 'bergeret.francois@gmail.com',
      heightCm: 178,
      startWeightLbs: 172,
      currentWeightLbs: 162,
      targetWeightLbs: 135.6,
      unitPreference: 'lbs',
      heightUnitPreference: 'cm'
    }
  };

  // Switch units via shared helper (representing 4. Account or 2. Body & Photos toggle)
  applyUserUnitPreferences(existingUserState, { heightUnit: 'ft_in', weightUnit: 'kg' });
  assert.equal(readUserHeightUnit(existingUserState), 'ft_in');
  assert.equal(readUserWeightUnit(existingUserState), 'kg');
  assert.equal(existingUserState.weightUnit, 'kg');
  assert.equal(existingUserState.userProfile.unitPreference, 'kg');
  assert.equal(existingUserState.userProfile.heightUnitPreference, 'ft_in');
  assert.equal(existingUserState.userProfile.heightUnit, 'ft_in');

  const imperialHeightMetricWeight = resolveBiometricProfileDisplay(existingUserState.userProfile);
  assert.equal(imperialHeightMetricWeight.heightFt, 5);
  assert.equal(imperialHeightMetricWeight.heightIn, 10);
  assert.equal(imperialHeightMetricWeight.heightSummary, `5'10"`);
  assert.equal(imperialHeightMetricWeight.startWeight, 78);
  assert.equal(imperialHeightMetricWeight.currentWeight, 73.5);
  assert.equal(imperialHeightMetricWeight.targetWeight, 61.5);

  // Save edited ft/in + kg values and verify both canonical kg/cm and legacy lbs stay synced
  saveBiometricProfileInputs(existingUserState.userProfile, {
    heightUnit: 'ft_in',
    weightUnit: 'kg',
    heightFt: 5,
    heightIn: 10,
    startWeight: 78,
    currentWeight: 73.5,
    targetWeight: 61.5
  });
  assert.equal(existingUserState.userProfile.heightCm, 178);
  assert.equal(existingUserState.userProfile.startWeightKg, 78);
  assert.equal(existingUserState.userProfile.startWeightLbs, 172);
  assert.equal(existingUserState.userProfile.currentWeightKg, 73.5);
  assert.equal(existingUserState.userProfile.currentWeightLbs, 162);
  assert.equal(existingUserState.userProfile.targetWeightKg, 61.5);
  assert.equal(existingUserState.userProfile.targetWeightLbs, 135.6);

  // Switch back to cm + lbs and verify summary returns to "178 cm" and weights to lbs
  applyUserUnitPreferences(existingUserState, { heightUnit: 'cm', weightUnit: 'lbs' });
  const backDisp = resolveBiometricProfileDisplay(existingUserState.userProfile);
  assert.equal(backDisp.heightSummary, '178 cm');
  assert.equal(backDisp.startWeight, 172);
  assert.equal(backDisp.currentWeight, 162);
  assert.equal(backDisp.targetWeight, 135.6);

  // Verify index.html wires visible dual-option controls in Onboarding Step 1, 2. Body & Photos, and 4. Account
  const html = fs.readFileSync(INDEX_HTML_PATH, 'utf8');
  assert.match(html, /id="wizard-height-unit-toggle"/);
  assert.match(html, /data-wizard-height-unit="cm"/);
  assert.match(html, /data-wizard-height-unit="ft_in"/);
  assert.match(html, /id="wizard-weight-unit-toggle"/);
  assert.match(html, /data-wizard-weight-unit="kg"/);
  assert.match(html, /data-wizard-weight-unit="lbs"/);
  assert.match(html, /data-testid="bio-height-unit-toggle"/);
  assert.match(html, /data-bio-height-unit="cm"/);
  assert.match(html, /data-bio-height-unit="ft_in"/);
  assert.match(html, /data-testid="bio-weight-unit-toggle"/);
  assert.match(html, /data-bio-weight-unit="kg"/);
  assert.match(html, /data-bio-weight-unit="lbs"/);
  assert.match(html, /data-testid="account-height-unit-toggle"/);
  assert.match(html, /data-account-height-unit="cm"/);
  assert.match(html, /data-account-height-unit="ft_in"/);
  assert.match(html, /data-testid="account-weight-unit-toggle"/);
  assert.match(html, /data-account-weight-unit="kg"/);
  assert.match(html, /data-account-weight-unit="lbs"/);
});

test('(d) Strict 1-to-1 media whitelist blocks mismatched generic photos while keeping exact matches and user-uploaded custom photos', () => {
  const nonWhitelistedExercises = [
    { id: 'mon_cs_row', name: 'Chest-Supported Dumbbell Row', equipType: 'dumbbell' },
    { id: 'fri_hammer', name: 'Hammer Curls', equipType: 'dumbbell' },
    { id: 'mon_lat_raise', name: 'Cable Lateral Raise', equipType: 'cable' },
    { id: 'fri_face_pull', name: 'Face Pulls', equipType: 'cable' },
    { id: 'thu_pushdown', name: 'Triceps Cable Pushdown', equipType: 'cable' },
    { id: 'sat_bss', name: 'Bulgarian Split Squat', equipType: 'dumbbell' },
    { id: 'tue_rdl', name: 'Dumbbell Romanian Deadlift', equipType: 'dumbbell' },
    { id: 'tue_side_plank', name: 'Side Plank', equipType: 'bodyweight' },
    { id: 'plan_abs_cable_crunch_d1', name: 'Cable Crunch', equipType: 'cable' },
    { id: 'ai_imported_db_curl', name: 'Incline Dumbbell Curl', equipType: 'dumbbell' }
  ];

  const forbiddenGenericPhotos = new Set([
    '/assets/machines/chest-shoulder-press.jpg',
    '/assets/machines/cable-lat-pulldown.jpg',
    '/assets/machines/seated-leg-press-curl.jpg',
    '/assets/machines/barbell-bench-rack.jpg',
    '/assets/machines/pullup-bar-station.jpg',
    '/assets/machines/resistance-bands.jpg'
  ]);

  for (const ex of nonWhitelistedExercises) {
    const asset = resolveMachinePhotoAsset({
      exerciseId: ex.id,
      exerciseName: ex.name,
      equipType: ex.equipType
    });
    assert.equal(asset.photoUrl, null, `${ex.id} must NOT receive any generic static photo`);
    assert.equal(asset.hasExactPhotoMatch, false);
    assert.equal(forbiddenGenericPhotos.has(String(asset.photoUrl || '')), false);
    assert.equal(
      shouldRenderEquipmentReferenceImageCard({ resolvedPhoto: asset, hasValidExerciseVideo: true }),
      false
    );

    // Parent-child taxonomy & server migration must also assign machinePhoto: null
    if (PROGRAMMED_EXERCISE_SLOT_TAXONOMY[ex.id]) {
      assert.equal(PROGRAMMED_EXERCISE_SLOT_TAXONOMY[ex.id].defaultMachinePhoto, null);
    }
    if ((DEFAULT_PARENT_SLOT_REGISTRY as Record<string, any>)[ex.id]) {
      assert.equal((DEFAULT_PARENT_SLOT_REGISTRY as Record<string, any>)[ex.id].machinePhoto, null);
    }
  }

  // Exact whitelisted matches still resolve to their exact 1-to-1 verified photo
  const exactExpected: Array<[string, string]> = [
    ['mon_lat_pd', '/assets/machines/cable-lat-pulldown.jpg'],
    ['day1_pullups', '/assets/machines/pullup-bar-station.jpg'],
    ['day2_pullups', '/assets/machines/pullup-bar-station.jpg'],
    ['day3_pullups', '/assets/machines/pullup-bar-station.jpg'],
    ['day5_pullups', '/assets/machines/pullup-bar-station.jpg'],
    ['fri_pullups', '/assets/machines/pullup-bar-station.jpg'],
    ['mon_bench', '/assets/machines/barbell-bench-rack.jpg'],
    ['tue_squat', '/assets/machines/barbell-bench-rack.jpg'],
    ['mon_ohp', '/assets/machines/barbell-bench-rack.jpg'],
    ['sat_deadlift', '/assets/machines/barbell-bench-rack.jpg'],
    ['sat_abduction', '/assets/machines/resistance-bands.jpg'],
    ['tue_leg_ext', '/assets/machines/seated-leg-press-curl.jpg'],
    ['sat_leg_curl', '/assets/machines/seated-leg-press-curl.jpg']
  ];

  for (const [id, expectedPhoto] of exactExpected) {
    assert.ok(STRICT_VERIFIED_EXERCISE_MEDIA_WHITELIST[id]);
    const asset = resolveMachinePhotoAsset({ exerciseId: id, exerciseName: id });
    assert.equal(asset.photoUrl, expectedPhoto);
    assert.equal(asset.hasExactPhotoMatch, true);
    assert.equal(
      shouldRenderEquipmentReferenceImageCard({ resolvedPhoto: asset, hasValidExerciseVideo: true }),
      true
    );
  }

  // User-uploaded custom machine photo (data:image/...) ALWAYS renders even for non-whitelisted exercises
  const customPhotoUri = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==';
  const customAsset = resolveMachinePhotoAsset({
    exerciseId: 'mon_cs_row',
    exerciseName: 'Chest-Supported Row',
    equipType: 'dumbbell',
    customPhotoDataUrl: customPhotoUri
  });
  assert.equal(customAsset.photoUrl, customPhotoUri);
  assert.equal(customAsset.hasExactPhotoMatch, true);
  assert.equal(customAsset.isCustomUserPhoto, true);

  // Server & client parentChildArchitecture migration preserves user-uploaded photos and strips stale generic photos
  const migratedServer = ensureParentChildArchitectureOnState({
    machineMediaByEx: {
      mon_cs_row: { photoDataUrl: customPhotoUri }
    },
    parentChildArchitecture: {
      parentSlotsById: {
        slot_fri_hammer: {
          parentSlotId: 'slot_fri_hammer',
          defaultChildVariantId: 'var_fri_hammer__default',
          activeChildVariantId: 'var_fri_hammer__default',
          childVariants: {
            var_fri_hammer__default: {
              childVariantId: 'var_fri_hammer__default',
              parentSlotId: 'slot_fri_hammer',
              machinePhoto: '/assets/machines/chest-shoulder-press.jpg',
              media: { machinePhoto: '/assets/machines/chest-shoulder-press.jpg' }
            }
          }
        }
      }
    }
  });
  assert.equal(
    migratedServer.parentChildArchitecture.parentSlotsById.slot_mon_cs_row.childVariants.var_mon_cs_row__default.machinePhoto,
    customPhotoUri
  );
  assert.equal(
    migratedServer.parentChildArchitecture.parentSlotsById.slot_fri_hammer.childVariants.var_fri_hammer__default.machinePhoto,
    null
  );

  const migratedClient = migrateDatabaseToParentChildArchitecture({
    machineMediaByEx: {
      mon_cs_row: { photoDataUrl: customPhotoUri }
    }
  }).migratedState;
  assert.equal(
    migratedClient.parentChildArchitecture.parentSlotsById.slot_mon_cs_row.childVariants.var_mon_cs_row__default.machinePhoto,
    customPhotoUri
  );
  assert.equal(
    migratedClient.parentChildArchitecture.parentSlotsById.slot_fri_hammer.childVariants.var_fri_hammer__default.machinePhoto,
    null
  );
});
