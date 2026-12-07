// Shared ESM Parent-Child Migration Helper for /api/state & CLI Migration Runner
// Phase 1: Database Restructure (Parent-Child Architecture)
// Zero original media deletion/overwrite; strict Child-Variant-ID log binding.

export const PARENT_CHILD_SCHEMA_VERSION = 1;

export const DEFAULT_PARENT_SLOT_REGISTRY = {
  day1_pullups: { slotName: 'Vertical Pull-Up (Day 1 Max Effort)', movementPattern: 'vertical_pull', movementPatternLabel: 'Vertical Pull', targetMuscle: 'Lats & Upper Back', equipmentType: 'bodyweight', equipmentLabel: 'Overhead Pull-Up Bar', loadMode: 'bodyweight', machinePhoto: '/assets/machines/pullup-bar-station.jpg', videoUrl: 'https://youtu.be/w_yuTRQd6HA', sets: 5, reps: 'Max Reps', restSec: 90 },
  day2_pullups: { slotName: 'Vertical Pull-Up (Day 2 Pyramid)', movementPattern: 'vertical_pull', movementPatternLabel: 'Vertical Pull', targetMuscle: 'Lats & Upper Back', equipmentType: 'bodyweight', equipmentLabel: 'Overhead Pull-Up Bar', loadMode: 'bodyweight', machinePhoto: '/assets/machines/pullup-bar-station.jpg', videoUrl: 'https://youtu.be/w_yuTRQd6HA', sets: 5, reps: 'Pyramid 1->Max', restSec: 60 },
  day3_pullups: { slotName: 'Vertical Pull-Up (Day 3 Multi-Grip)', movementPattern: 'vertical_pull', movementPatternLabel: 'Vertical Pull', targetMuscle: 'Lats & Upper Back', equipmentType: 'bodyweight', equipmentLabel: 'Overhead Pull-Up Bar', loadMode: 'bodyweight', machinePhoto: '/assets/machines/pullup-bar-station.jpg', videoUrl: 'https://youtu.be/w_yuTRQd6HA', sets: 9, reps: 'Training Set', restSec: 60 },
  fri_pullups: { slotName: 'Vertical Pull-Up (Day 4 Training Sets)', movementPattern: 'vertical_pull', movementPatternLabel: 'Vertical Pull', targetMuscle: 'Lats & Upper Back', equipmentType: 'bodyweight', equipmentLabel: 'Overhead Pull-Up Bar', loadMode: 'bodyweight', machinePhoto: '/assets/machines/pullup-bar-station.jpg', videoUrl: 'https://youtu.be/w_yuTRQd6HA', sets: 5, reps: '6-12 / TS', restSec: 120 },
  day5_pullups: { slotName: 'Vertical Pull-Up (Day 5 Repeat Hardest)', movementPattern: 'vertical_pull', movementPatternLabel: 'Vertical Pull', targetMuscle: 'Lats & Upper Back', equipmentType: 'bodyweight', equipmentLabel: 'Overhead Pull-Up Bar', loadMode: 'bodyweight', machinePhoto: '/assets/machines/pullup-bar-station.jpg', videoUrl: 'https://youtu.be/w_yuTRQd6HA', sets: 5, reps: 'Max / TS', restSec: 90 },
  mon_bench: { slotName: 'Horizontal Chest Press', movementPattern: 'horizontal_push', movementPatternLabel: 'Horizontal Push', targetMuscle: 'Chest', equipmentType: 'barbell', equipmentLabel: 'Flat Bench + Barbell Rack', loadMode: 'barbell_plates', machinePhoto: '/assets/machines/barbell-bench-rack.jpg', videoUrl: 'https://youtu.be/pCGVSBk0bIQ', sets: 3, reps: '8-10', restSec: 150 },
  mon_cs_row: { slotName: 'Chest-Supported Upper-Back Row', movementPattern: 'horizontal_pull', movementPatternLabel: 'Horizontal Pull', targetMuscle: 'Mid & Upper Back', equipmentType: 'dumbbell', equipmentLabel: 'Incline Bench (30°) + Dumbbells', loadMode: 'dumbbell_pair', machinePhoto: '/assets/machines/chest-shoulder-press.jpg', videoUrl: 'https://youtu.be/kNvy2_9Ji2w', sets: 3, reps: '10-12', restSec: 120 },
  mon_ohp: { slotName: 'Vertical Shoulder Press', movementPattern: 'vertical_push', movementPatternLabel: 'Vertical Push', targetMuscle: 'Shoulders (Anterior & Lateral Deltoids)', equipmentType: 'barbell', equipmentLabel: 'Squat/Power Rack + Barbell', loadMode: 'barbell_plates', machinePhoto: '/assets/machines/barbell-bench-rack.jpg', videoUrl: 'https://youtu.be/S3kYKH32VqI', sets: 3, reps: '6-8', restSec: 150 },
  mon_lat_pd: { slotName: 'Lat Pulldown', movementPattern: 'vertical_pull', movementPatternLabel: 'Vertical Pull', targetMuscle: 'Lats', equipmentType: 'cable_machine', equipmentLabel: 'Lat Pulldown Cable Machine', loadMode: 'cable_stack', machinePhoto: '/assets/machines/cable-lat-pulldown.jpg', videoUrl: 'https://youtu.be/AvYZZhEl7Xk', sets: 3, reps: '8-10', restSec: 120 },
  mon_cable_fly: { slotName: 'High-to-Low Chest Fly', movementPattern: 'chest_fly_adduction', movementPatternLabel: 'Horizontal Adduction / Fly', targetMuscle: 'Lower & Mid Chest', equipmentType: 'cable_machine', equipmentLabel: 'Dual Cable Tower (High Pulleys)', loadMode: 'cable_stack', machinePhoto: '/assets/machines/cable-lat-pulldown.jpg', videoUrl: 'https://youtu.be/JfZjng7jAKs', sets: 3, reps: '10-15', restSec: 105 },
  mon_lat_raise: { slotName: 'Unilateral Lateral Raise', movementPattern: 'shoulder_abduction_external_rotation', movementPatternLabel: 'Shoulder Abduction', targetMuscle: 'Lateral Deltoids', equipmentType: 'cable_machine', equipmentLabel: 'Single Low Cable Pulley', loadMode: 'cable_stack', machinePhoto: '/assets/machines/cable-lat-pulldown.jpg', videoUrl: 'https://youtu.be/1muit9qEctY', sets: 3, reps: '15-20', restSec: 105 },
  mon_face_pull: { slotName: 'Face Pull (Day 1)', movementPattern: 'shoulder_abduction_external_rotation', movementPatternLabel: 'Scapular Retraction & External Rotation', targetMuscle: 'Rear Deltoids & Rotator Cuff', equipmentType: 'cable_machine', equipmentLabel: 'High Cable Pulley + Double Rope', loadMode: 'cable_stack', machinePhoto: '/assets/machines/cable-lat-pulldown.jpg', videoUrl: 'https://youtu.be/02g7XtSRXug', sets: 2, reps: '10', restSec: 60 },
  tue_squat: { slotName: 'Bilateral Squat', movementPattern: 'knee_dominant_squat', movementPatternLabel: 'Knee-Dominant Squat', targetMuscle: 'Quadriceps', equipmentType: 'barbell', equipmentLabel: 'Squat Rack + Barbell', loadMode: 'barbell_plates', machinePhoto: '/assets/machines/barbell-bench-rack.jpg', videoUrl: 'https://youtu.be/AWo-q7P-HZ0', sets: 3, reps: '8-10', restSec: 150 },
  tue_rdl: { slotName: 'Romanian Deadlift', movementPattern: 'hip_hinge', movementPatternLabel: 'Hip Hinge', targetMuscle: 'Hamstrings', equipmentType: 'dumbbell', equipmentLabel: 'Pair of Dumbbells', loadMode: 'dumbbell_pair', machinePhoto: '/assets/machines/seated-leg-press-curl.jpg', videoUrl: 'https://youtu.be/Xu4DxwKWzl4', sets: 3, reps: '8-10', restSec: 60 },
  tue_leg_ext: { slotName: 'Seated Leg Extension', movementPattern: 'knee_extension_isolation', movementPatternLabel: 'Knee Extension Isolation', targetMuscle: 'Quadriceps', equipmentType: 'pin_stack_machine', equipmentLabel: 'Seated Leg Extension Machine', loadMode: 'pin_stack', machinePhoto: '/assets/machines/seated-leg-press-curl.jpg', videoUrl: 'https://youtu.be/nIalczfM8es', sets: 3, reps: '10-15', restSec: 60 },
  tue_lunges: { slotName: 'Quad-Focused Walking Lunge', movementPattern: 'unilateral_leg', movementPatternLabel: 'Unilateral Knee-Dominant Lunge', targetMuscle: 'Quadriceps', equipmentType: 'dumbbell', equipmentLabel: 'Pair of Dumbbells', loadMode: 'dumbbell_pair', machinePhoto: '/assets/machines/seated-leg-press-curl.jpg', videoUrl: 'https://youtu.be/JB20RuTOaFc', sets: 3, reps: '8-10 / leg', restSec: 120 },
  tue_calf: { slotName: 'Straight-Leg Standing Calf Raise', movementPattern: 'plantarflexion_calf', movementPatternLabel: 'Straight-Knee Plantarflexion', targetMuscle: 'Calves (Gastrocnemius)', equipmentType: 'dumbbell', equipmentLabel: 'Pair of Dumbbells + Elevation Plate', loadMode: 'dumbbell_pair', machinePhoto: '/assets/machines/seated-leg-press-curl.jpg', videoUrl: 'https://youtu.be/q2Eigaa9dKU', sets: 3, reps: '10-15', restSec: 90 },
  tue_side_plank: { slotName: 'Side Plank Isometric Hold', movementPattern: 'anti_extension_isometric_core', movementPatternLabel: 'Lateral Core Stabilization', targetMuscle: 'Obliques & Lateral Core', equipmentType: 'bodyweight', equipmentLabel: 'Floor Mat', loadMode: 'bodyweight', machinePhoto: '/assets/machines/chest-shoulder-press.jpg', videoUrl: 'https://youtu.be/o4LGPtKjbhU', sets: 2, reps: '30s / side', restSec: 60 },
  thu_inc_db: { slotName: 'Low Incline Chest Press', movementPattern: 'incline_push', movementPatternLabel: 'Incline Push', targetMuscle: 'Upper Chest', equipmentType: 'dumbbell', equipmentLabel: 'Low Incline Bench (15-30°) + Dumbbells', loadMode: 'dumbbell_pair', machinePhoto: '/assets/machines/chest-shoulder-press.jpg', videoUrl: 'https://youtu.be/kpzUeELReEA', sets: 3, reps: '8-10', restSec: 150 },
  thu_mid_fly: { slotName: 'Seated Mid-Chest Fly', movementPattern: 'chest_fly_adduction', movementPatternLabel: 'Horizontal Adduction / Fly', targetMuscle: 'Mid Chest', equipmentType: 'cable_machine', equipmentLabel: 'Dual Cable Tower + 75° Bench', loadMode: 'cable_stack', machinePhoto: '/assets/machines/cable-lat-pulldown.jpg', videoUrl: 'https://youtu.be/Y8E3dHNsSTU', sets: 3, reps: '10-15', restSec: 105 },
  thu_flat_db: { slotName: 'Flat Chest Press (Dumbbell Slot)', movementPattern: 'horizontal_push', movementPatternLabel: 'Horizontal Push', targetMuscle: 'Chest', equipmentType: 'dumbbell', equipmentLabel: 'Flat Bench + Pair of Dumbbells', loadMode: 'dumbbell_pair', machinePhoto: '/assets/machines/chest-shoulder-press.jpg', videoUrl: 'https://youtu.be/g14dhC5KYBM', sets: 3, reps: '8-10', restSec: 120 },
  thu_db_lat: { slotName: 'Bilateral Lateral Raise', movementPattern: 'shoulder_abduction_external_rotation', movementPatternLabel: 'Shoulder Abduction', targetMuscle: 'Lateral Deltoids', equipmentType: 'dumbbell', equipmentLabel: 'Pair of Dumbbells', loadMode: 'dumbbell_pair', machinePhoto: '/assets/machines/chest-shoulder-press.jpg', videoUrl: 'https://youtu.be/zcO3sgAeLA0', sets: 3, reps: '15-20', restSec: 105 },
  thu_oh_ext: { slotName: 'Overhead Triceps Extension', movementPattern: 'elbow_extension', movementPatternLabel: 'Overhead Elbow Extension', targetMuscle: 'Triceps (Long Head)', equipmentType: 'cable_machine', equipmentLabel: 'Cable Pulley + Rope Attachment', loadMode: 'cable_stack', machinePhoto: '/assets/machines/cable-lat-pulldown.jpg', videoUrl: 'https://www.youtube.com/watch?v=7yoTblFCUQM', sets: 3, reps: '10-15', restSec: 105 },
  thu_pushdown: { slotName: 'Triceps Cable Pushdown', movementPattern: 'elbow_extension', movementPatternLabel: 'Elbow Extension', targetMuscle: 'Triceps (Lateral & Medial Heads)', equipmentType: 'cable_machine', equipmentLabel: 'High Cable Pulley + Double Rope', loadMode: 'cable_stack', machinePhoto: '/assets/machines/cable-lat-pulldown.jpg', videoUrl: 'https://youtu.be/MlfCS_7ZLXA', sets: 3, reps: '8-10', restSec: 105 },
  fri_lat_row: { slotName: 'Lat-Focused Horizontal Row', movementPattern: 'horizontal_pull', movementPatternLabel: 'Horizontal Pull', targetMuscle: 'Lats', equipmentType: 'cable_machine', equipmentLabel: 'Seated Cable Row Machine (Neutral Handle)', loadMode: 'cable_stack', machinePhoto: '/assets/machines/cable-lat-pulldown.jpg', videoUrl: 'https://youtu.be/ZaEnZ47cDTk', sets: 3, reps: '10-12', restSec: 120 },
  fri_rear_row: { slotName: 'Wide-Grip Rear Delt Row', movementPattern: 'horizontal_pull', movementPatternLabel: 'Wide-Elbow Horizontal Pull', targetMuscle: 'Rear Deltoids & Upper Back', equipmentType: 'cable_machine', equipmentLabel: 'Seated Cable Row Machine (Wide Bar)', loadMode: 'cable_stack', machinePhoto: '/assets/machines/cable-lat-pulldown.jpg', videoUrl: 'https://youtu.be/k9G7BykDD4o', sets: 3, reps: '12-15', restSec: 105 },
  fri_inc_curl: { slotName: 'Incline Biceps Curl', movementPattern: 'elbow_flexion', movementPatternLabel: 'Stretched-Position Elbow Flexion', targetMuscle: 'Biceps (Long Head)', equipmentType: 'dumbbell', equipmentLabel: 'Incline Bench (60°) + Dumbbells', loadMode: 'dumbbell_pair', machinePhoto: '/assets/machines/chest-shoulder-press.jpg', videoUrl: 'https://youtu.be/3D56VDVkQnM', sets: 3, reps: '8-10', restSec: 105 },
  fri_hammer: { slotName: 'Neutral-Grip Hammer Curl', movementPattern: 'elbow_flexion', movementPatternLabel: 'Neutral-Grip Elbow Flexion', targetMuscle: 'Brachialis & Brachioradialis', equipmentType: 'dumbbell', equipmentLabel: 'Pair of Dumbbells', loadMode: 'dumbbell_pair', machinePhoto: '/assets/machines/chest-shoulder-press.jpg', videoUrl: 'https://youtu.be/OrGL-ymYREg', sets: 3, reps: '8-10', restSec: 105 },
  fri_face_pull: { slotName: 'Face Pull (Day 4)', movementPattern: 'shoulder_abduction_external_rotation', movementPatternLabel: 'Scapular Retraction & External Rotation', targetMuscle: 'Rear Deltoids & Rotator Cuff', equipmentType: 'cable_machine', equipmentLabel: 'High Cable Pulley + Double Rope', loadMode: 'cable_stack', machinePhoto: '/assets/machines/cable-lat-pulldown.jpg', videoUrl: 'https://youtu.be/02g7XtSRXug', sets: 2, reps: '10', restSec: 60 },
  sat_deadlift: { slotName: 'Floor Deadlift', movementPattern: 'hip_hinge', movementPatternLabel: 'Hip Hinge', targetMuscle: 'Posterior Chain (Glutes & Hamstrings)', equipmentType: 'barbell', equipmentLabel: 'Barbell on Floor (Bumper Plates)', loadMode: 'barbell_plates', machinePhoto: '/assets/machines/barbell-bench-rack.jpg', videoUrl: 'https://youtu.be/JL1tJTEmxfw', sets: 3, reps: '6-8', restSec: 150 },
  sat_bss: { slotName: 'Bulgarian Split Squat', movementPattern: 'unilateral_leg', movementPatternLabel: 'Unilateral Split Squat', targetMuscle: 'Glutes & Quadriceps', equipmentType: 'dumbbell', equipmentLabel: 'Flat Bench + Pair of Dumbbells', loadMode: 'dumbbell_pair', machinePhoto: '/assets/machines/seated-leg-press-curl.jpg', videoUrl: 'https://youtu.be/sqadB2rroz0', sets: 3, reps: '8-10 / leg', restSec: 60 },
  sat_hip_thrust: { slotName: 'Hip Thrust', movementPattern: 'hip_thrust_bridge', movementPatternLabel: 'Hip Thrust / Glute Bridge', targetMuscle: 'Glutes', equipmentType: 'barbell', equipmentLabel: 'Flat Bench + Padded Barbell', loadMode: 'barbell_plates', machinePhoto: '/assets/machines/barbell-bench-rack.jpg', videoUrl: 'https://youtu.be/_vBMijiZoxE', sets: 3, reps: '10-15', restSec: 120 },
  sat_leg_curl: { slotName: 'Hamstring Leg Curl', movementPattern: 'knee_flexion_isolation', movementPatternLabel: 'Knee Flexion Isolation', targetMuscle: 'Hamstrings', equipmentType: 'pin_stack_machine', equipmentLabel: 'Lying Leg Curl Machine', loadMode: 'pin_stack', machinePhoto: '/assets/machines/seated-leg-press-curl.jpg', videoUrl: 'https://youtu.be/aYy3alWRDmk', sets: 3, reps: '10-15', restSec: 105 },
  sat_abduction: { slotName: 'Hip Abduction', movementPattern: 'hip_abduction', movementPatternLabel: 'Hip Abduction', targetMuscle: 'Gluteus Medius & Upper Glutes', equipmentType: 'resistance_band', equipmentLabel: 'Mini Resistance Band + Bench', loadMode: 'bodyweight', machinePhoto: '/assets/machines/resistance-bands.jpg', videoUrl: 'https://youtu.be/CA0ALPgTkxw', sets: 3, reps: '12', restSec: 60 },
  sat_seated_calf: { slotName: 'Bent-Knee Seated Calf Raise', movementPattern: 'plantarflexion_calf', movementPatternLabel: 'Bent-Knee Plantarflexion', targetMuscle: 'Calves (Soleus)', equipmentType: 'dumbbell', equipmentLabel: 'Bench + Elevation Plates + Dumbbells', loadMode: 'dumbbell_pair', machinePhoto: '/assets/machines/seated-leg-press-curl.jpg', videoUrl: 'https://youtu.be/2TkLMol2bCo', sets: 3, reps: '8-10', restSec: 60 },
  cable_ab_crunch: { slotName: 'Weighted Spinal Flexion Crunch', movementPattern: 'spinal_flexion_core', movementPatternLabel: 'Weighted Spinal Flexion', targetMuscle: 'Abdominals (Rectus Abdominis)', equipmentType: 'cable_machine', equipmentLabel: 'High Cable Pulley + Rope Attachment', loadMode: 'cable_stack', machinePhoto: '/assets/machines/cable-lat-pulldown.jpg', videoUrl: 'https://www.youtube.com/watch?v=aBd6T01PBqw', sets: 3, reps: '10-15', restSec: 90 },
  wed_dead_bug: { slotName: 'Dynamic Mobility & Dead Bug', movementPattern: 'anti_extension_isometric_core', movementPatternLabel: 'Anti-Extension Core & Mobility', targetMuscle: 'Deep Core & Hip Stabilizers', equipmentType: 'bodyweight', equipmentLabel: 'Floor Mat', loadMode: 'bodyweight', machinePhoto: '/assets/machines/chest-shoulder-press.jpg', videoUrl: 'https://youtu.be/WHE90NWlCKI', sets: 2, reps: '5-8 / side', restSec: 60 },
  sun_cardio: { slotName: 'Active Recovery / Zone 2 Cardio', movementPattern: 'mobility_recovery', movementPatternLabel: 'Aerobic Recovery & Mobility', targetMuscle: 'Cardiovascular & Full-Body Recovery', equipmentType: 'cardio_machine', equipmentLabel: 'Treadmill, Bike, or Floor Stretching', loadMode: 'bodyweight', machinePhoto: '/assets/machines/chest-shoulder-press.jpg', videoUrl: 'https://youtu.be/WHE90NWlCKI', sets: 1, reps: '10-15 min', restSec: 60 }
};

function cleanSlug(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'unknown_exercise';
}

function parseLogKey(rawKey) {
  const clean = String(rawKey || '').trim();
  const withWeek = /^w(\d+)_(\d+)_([a-z0-9_]+)_(\d+)$/i.exec(clean);
  if (withWeek) {
    return {
      week: Math.max(1, parseInt(withWeek[1], 10)),
      dayIdx: Math.max(0, parseInt(withWeek[2], 10)),
      exerciseId: withWeek[3],
      setNumber: Math.max(1, parseInt(withWeek[4], 10))
    };
  }
  const noWeek = /^(\d+)_([a-z0-9_]+)_(\d+)$/i.exec(clean);
  if (noWeek) {
    return {
      week: 1,
      dayIdx: Math.max(0, parseInt(noWeek[1], 10)),
      exerciseId: noWeek[2],
      setNumber: Math.max(1, parseInt(noWeek[3], 10))
    };
  }
  return null;
}

/**
 * Idempotently migrates a `gym_state` JSON payload to Phase 1 Parent-Child Architecture
 * without deleting or overwriting any original media or legacy workout keys.
 */
export function ensureParentChildArchitectureOnState(rawState, nowIso = new Date().toISOString()) {
  if (!rawState || typeof rawState !== 'object') return rawState;
  const stateObj = JSON.parse(JSON.stringify(rawState));
  const existingArch =
    stateObj.parentChildArchitecture && typeof stateObj.parentChildArchitecture === 'object'
      ? stateObj.parentChildArchitecture
      : {};

  const parentSlotsById = { ...(existingArch.parentSlotsById || {}) };
  const parentSlotIdByLegacyExerciseId = { ...(existingArch.parentSlotIdByLegacyExerciseId || {}) };
  const variantWorkoutLogs = { ...(existingArch.variantWorkoutLogs || {}) };
  const variantHistoryByChildId = { ...(existingArch.variantHistoryByChildId || {}) };

  const machineMediaByEx = (stateObj.machineMediaByEx && typeof stateObj.machineMediaByEx === 'object') ? stateObj.machineMediaByEx : {};
  const customVideoUrlByEx = (stateObj.customVideoUrlByEx && typeof stateObj.customVideoUrlByEx === 'object') ? stateObj.customVideoUrlByEx : {};
  const prepNotes = (stateObj.prepNotes && typeof stateObj.prepNotes === 'object') ? stateObj.prepNotes : {};
  const workoutLogs = (stateObj.workoutLogs && typeof stateObj.workoutLogs === 'object') ? stateObj.workoutLogs : {};

  const allExIds = new Set(Object.keys(DEFAULT_PARENT_SLOT_REGISTRY));
  for (const k of Object.keys(workoutLogs)) {
    const p = parseLogKey(k);
    if (p) allExIds.add(p.exerciseId);
  }

  for (const exId of allExIds) {
    const slug = cleanSlug(exId);
    const parentSlotId = `slot_${slug}`;
    const defaultChildVariantId = `var_${slug}__default`;
    const seed = DEFAULT_PARENT_SLOT_REGISTRY[exId] || {
      slotName: exId.replace(/_/g, ' '),
      movementPattern: 'horizontal_push',
      movementPatternLabel: 'Programmed Movement',
      targetMuscle: 'Target Muscle',
      equipmentType: 'pin_stack_machine',
      equipmentLabel: exId.replace(/_/g, ' '),
      loadMode: 'pin_stack',
      machinePhoto: '/assets/machines/chest-shoulder-press.jpg',
      videoUrl: 'https://youtu.be/WHE90NWlCKI',
      sets: 3,
      reps: '8-12',
      restSec: 90
    };

    const resolvedPhoto =
      (machineMediaByEx[exId] && machineMediaByEx[exId].photoDataUrl) ||
      (prepNotes[exId] && prepNotes[exId].photoDataUrl) ||
      seed.machinePhoto;
    const resolvedVideo =
      customVideoUrlByEx[exId] ||
      (machineMediaByEx[exId] && machineMediaByEx[exId].tutorialVideoUrl) ||
      seed.videoUrl;

    const prevSlot = parentSlotsById[parentSlotId];
    const prevDefault = prevSlot && prevSlot.childVariants && prevSlot.childVariants[defaultChildVariantId];

    const defaultVariant = {
      childVariantId: defaultChildVariantId,
      parentSlotId,
      variantName: (prevDefault && prevDefault.variantName) || seed.slotName,
      equipmentType: (prevDefault && prevDefault.equipmentType) || seed.equipmentType,
      equipmentLabel: (prevDefault && prevDefault.equipmentLabel) || seed.equipmentLabel,
      loadMode: (prevDefault && prevDefault.loadMode) || seed.loadMode,
      gymLocation: 'default',
      isDefaultVariant: true,
      machinePhoto: (prevDefault && prevDefault.machinePhoto) || resolvedPhoto,
      videoUrl: (prevDefault && prevDefault.videoUrl) || resolvedVideo,
      media: {
        machinePhoto: (prevDefault && prevDefault.media && prevDefault.media.machinePhoto) || resolvedPhoto,
        videoUrl: (prevDefault && prevDefault.media && prevDefault.media.videoUrl) || resolvedVideo,
        originalMediaPreserved: true
      },
      createdAt: (prevDefault && prevDefault.createdAt) || nowIso,
      updatedAt: (prevDefault && prevDefault.updatedAt) || nowIso
    };

    const childVariants = {
      ...((prevSlot && prevSlot.childVariants) || {}),
      [defaultChildVariantId]: defaultVariant
    };

    parentSlotsById[parentSlotId] = {
      parentSlotId,
      legacyExerciseId: exId,
      slotName: (prevSlot && prevSlot.slotName) || seed.slotName,
      movementPattern: (prevSlot && prevSlot.movementPattern) || seed.movementPattern,
      movementPatternLabel: (prevSlot && prevSlot.movementPatternLabel) || seed.movementPatternLabel,
      targetMuscle: (prevSlot && prevSlot.targetMuscle) || seed.targetMuscle,
      secondaryMuscles: (prevSlot && prevSlot.secondaryMuscles) || [],
      prescribedSets: (prevSlot && prevSlot.prescribedSets) || seed.sets,
      prescribedReps: (prevSlot && prevSlot.prescribedReps) || seed.reps,
      restSec: (prevSlot && prevSlot.restSec) || seed.restSec,
      defaultChildVariantId,
      activeChildVariantId:
        prevSlot && prevSlot.activeChildVariantId && childVariants[prevSlot.activeChildVariantId]
          ? prevSlot.activeChildVariantId
          : defaultChildVariantId,
      childVariants,
      createdAt: (prevSlot && prevSlot.createdAt) || nowIso,
      updatedAt: (prevSlot && prevSlot.updatedAt) || nowIso
    };
    parentSlotIdByLegacyExerciseId[exId] = parentSlotId;
  }

  // Bind all historical workoutLogs strictly to childVariantId (never parentSlotId)
  const orderedKeys = Object.keys(workoutLogs).sort((a, b) => (/^w\d+_/i.test(a) ? 0 : 1) - (/^w\d+_/i.test(b) ? 0 : 1));
  for (const rawKey of orderedKeys) {
    const entry = workoutLogs[rawKey];
    if (!entry || typeof entry !== 'object') continue;
    const parsed = parseLogKey(rawKey);
    if (!parsed) continue;
    const slug = cleanSlug(parsed.exerciseId);
    const childVariantId =
      typeof entry.childVariantId === 'string' && /^var_[a-z0-9_]+__[a-z0-9_]+$/i.test(entry.childVariantId)
        ? entry.childVariantId
        : `var_${slug}__default`;

    entry.childVariantId = childVariantId;
    const variantLogKey = `w${parsed.week}_d${parsed.dayIdx}__${childVariantId}__s${parsed.setNumber}`;
    if (!variantWorkoutLogs[variantLogKey]) {
      variantWorkoutLogs[variantLogKey] = {
        logKey: variantLogKey,
        childVariantId,
        week: parsed.week,
        dayIdx: parsed.dayIdx,
        setNumber: parsed.setNumber,
        weight: String(entry.weight ?? '0'),
        reps: String(entry.reps ?? '0'),
        unit: entry.unit === 'kg' ? 'kg' : 'lbs',
        done: Boolean(entry.done),
        rir: typeof entry.rir === 'number' ? entry.rir : null,
        loggedAt: nowIso,
        legacySourceKey: rawKey
      };
    }

    if (!Array.isArray(variantHistoryByChildId[childVariantId])) {
      variantHistoryByChildId[childVariantId] = [];
    }
    let sess = variantHistoryByChildId[childVariantId].find(
      (s) => s.week === parsed.week && s.dayIdx === parsed.dayIdx
    );
    if (!sess) {
      sess = {
        childVariantId,
        week: parsed.week,
        dayIdx: parsed.dayIdx,
        timestamp: Date.parse(nowIso) || Date.now(),
        sets: []
      };
      variantHistoryByChildId[childVariantId].push(sess);
    }
    if (!sess.sets.some((st) => st.setIdx === parsed.setNumber)) {
      sess.sets.push({
        setIdx: parsed.setNumber,
        weight: String(entry.weight ?? '0'),
        reps: String(entry.reps ?? '0'),
        unit: entry.unit === 'kg' ? 'kg' : 'lbs',
        done: Boolean(entry.done)
      });
      sess.sets.sort((a, b) => a.setIdx - b.setIdx);
    }
  }

  stateObj.parentChildArchitecture = {
    schemaVersion: PARENT_CHILD_SCHEMA_VERSION,
    migratedAt: existingArch.migratedAt || nowIso,
    parentSlotsById,
    parentSlotIdByLegacyExerciseId,
    variantWorkoutLogs,
    variantHistoryByChildId
  };

  return stateObj;
}
