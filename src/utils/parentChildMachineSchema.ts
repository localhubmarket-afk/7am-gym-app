/**
 * Phase 1: Parent-Child Exercise & Machine Variant Database Architecture
 *
 * Restructures flat exercise records into:
 * 1. Parent Slot (`ParentSlotRecord`): Defines the programmed movement pattern and
 *    target muscle (e.g., Hip Thrust / Glutes) plus prescription defaults.
 * 2. Child Variant (`ChildVariantRecord`): Nested under `parentSlot.childVariants[childVariantId]`,
 *    representing a specific machine or equipment type with its own isolated media and load mode.
 * 3. Non-Destructive Media Migration: Migrates existing `machinePhoto` and `videoUrl` into a
 *    "Default Child Variant" (`var_<exerciseId>__default`) for every existing exercise without
 *    deleting or overwriting the original exercise media fields.
 * 4. Strict Child-Variant-Bound Logging: Historical and new set logs (`sets`, `reps`, `weight`)
 *    bind strictly to `childVariantId` (never `parentSlotId`), preventing cross-machine
 *    progression corruption when an athlete alternates between equipment variants.
 */

import { MACHINE_PHOTO_PATHS, resolveMachinePhotoAsset } from './workoutInterfaceUpgrades';

export const PARENT_CHILD_SCHEMA_VERSION = 1 as const;

export type PrimaryMovementPattern =
  | 'horizontal_push'
  | 'incline_push'
  | 'vertical_push'
  | 'vertical_pull'
  | 'horizontal_pull'
  | 'knee_dominant_squat'
  | 'hip_hinge'
  | 'hip_thrust_bridge'
  | 'unilateral_leg'
  | 'knee_extension_isolation'
  | 'knee_flexion_isolation'
  | 'chest_fly_adduction'
  | 'shoulder_abduction_external_rotation'
  | 'elbow_flexion'
  | 'elbow_extension'
  | 'hip_abduction'
  | 'plantarflexion_calf'
  | 'spinal_flexion_core'
  | 'anti_extension_isometric_core'
  | 'mobility_recovery';

export type VariantEquipmentType =
  | 'barbell'
  | 'dumbbell'
  | 'pin_stack_machine'
  | 'plate_loaded_machine'
  | 'cable_machine'
  | 'smith_machine'
  | 'bodyweight'
  | 'resistance_band'
  | 'cardio_machine';

export type VariantLoadMode =
  | 'barbell_plates'
  | 'dumbbell_pair'
  | 'pin_stack'
  | 'plate_2sides'
  | 'cable_stack'
  | 'bodyweight';

export interface ChildVariantMedia {
  machinePhoto: string;
  videoUrl: string;
  originalMediaPreserved: true;
}

/**
 * Child Variant Schema (nested under `ParentSlotRecord.childVariants[childVariantId]`).
 * Represents a concrete machine or equipment station (e.g., Barbell Hip Thrust vs.
 * Plate-Loaded Glute Drive Machine) with isolated media and progression logs.
 */
export interface ChildVariantRecord {
  childVariantId: string;
  parentSlotId: string;
  variantName: string;
  equipmentType: VariantEquipmentType;
  equipmentLabel: string;
  loadMode: VariantLoadMode;
  gymLocation: string;
  isDefaultVariant: boolean;
  machinePhoto: string;
  videoUrl: string;
  media: ChildVariantMedia;
  createdAt: string;
  updatedAt: string;
}

/**
 * Parent Slot Schema.
 * Defines the primary movement pattern and target muscle (e.g., Hip Thrust / Glutes)
 * and nests one or more `ChildVariantRecord` items under `childVariants`.
 */
export interface ParentSlotRecord {
  parentSlotId: string;
  legacyExerciseId: string;
  slotName: string;
  movementPattern: PrimaryMovementPattern;
  movementPatternLabel: string;
  targetMuscle: string;
  secondaryMuscles: string[];
  prescribedSets: number;
  prescribedReps: string;
  restSec: number;
  defaultChildVariantId: string;
  activeChildVariantId: string;
  childVariants: Record<string, ChildVariantRecord>;
  createdAt: string;
  updatedAt: string;
}

/**
 * Set log record strictly bound to `childVariantId` (NEVER `parentSlotId`).
 */
export interface ChildVariantSetLog {
  logKey: string;
  childVariantId: string;
  week: number;
  dayIdx: number;
  setNumber: number;
  weight: string;
  reps: string;
  unit: 'lbs' | 'kg';
  done: boolean;
  rir?: number | null;
  loggedAt: string;
  legacySourceKey?: string;
}

export interface ChildVariantSessionHistory {
  childVariantId: string;
  week: number;
  dayIdx: number;
  timestamp: number;
  sets: Array<{
    setIdx: number;
    weight: string;
    reps: string;
    unit: 'lbs' | 'kg';
    done: boolean;
  }>;
}

export interface ParentChildArchitectureState {
  schemaVersion: typeof PARENT_CHILD_SCHEMA_VERSION;
  migratedAt: string;
  parentSlotsById: Record<string, ParentSlotRecord>;
  parentSlotIdByLegacyExerciseId: Record<string, string>;
  variantWorkoutLogs: Record<string, ChildVariantSetLog>;
  variantHistoryByChildId: Record<string, ChildVariantSessionHistory[]>;
}

export interface LegacyExerciseCatalogItem {
  id: string;
  name: string;
  sets?: number;
  reps?: string;
  restSec?: number;
  machinePhoto?: string;
  videoUrl?: string;
  equipType?: string;
  equipLabel?: string;
  isBodyweightRepsOnly?: boolean;
  isBandExercise?: boolean;
  isTimedHold?: boolean;
}

export class ParentSlotLoggingForbiddenError extends Error {
  constructor(attemptedId: string) {
    super(
      `Progression logging error: "${attemptedId}" is a Parent Slot ID. Sets, reps, and weight must be strictly bound to a Child Variant ID (var_*).`
    );
    this.name = 'ParentSlotLoggingForbiddenError';
  }
}

export function normalizeExerciseSlug(rawId: string): string {
  return String(rawId || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'unknown_exercise';
}

export function buildParentSlotId(legacyExerciseId: string): string {
  const clean = normalizeExerciseSlug(legacyExerciseId).replace(/^slot_/, '');
  return `slot_${clean}`;
}

export function buildDefaultChildVariantId(legacyExerciseId: string): string {
  const clean = normalizeExerciseSlug(legacyExerciseId)
    .replace(/^slot_/, '')
    .replace(/^var_/, '')
    .replace(/__default$/, '');
  return `var_${clean}__default`;
}

export function buildCustomChildVariantId(legacyExerciseId: string, variantSlug: string): string {
  const baseClean = normalizeExerciseSlug(legacyExerciseId)
    .replace(/^slot_/, '')
    .replace(/^var_/, '')
    .replace(/__default$/, '');
  const subClean = normalizeExerciseSlug(variantSlug) || 'variant';
  return `var_${baseClean}__${subClean}`;
}

export function isParentSlotId(candidateId: string): boolean {
  return /^slot_[a-z0-9_]+$/i.test(String(candidateId || '').trim());
}

export function isChildVariantId(candidateId: string): boolean {
  const clean = String(candidateId || '').trim();
  return /^var_[a-z0-9_]+__[a-z0-9_]+$/i.test(clean) && !isParentSlotId(clean);
}

/**
 * Runtime guard enforcing that historical and live workout logs bind strictly to a
 * Child Variant ID and never to a Parent Slot ID.
 */
export function assertStrictlyBoundToChildVariant(
  targetId: string,
  parentSlotsById?: Record<string, ParentSlotRecord>
): string {
  const clean = String(targetId || '').trim();
  if (!clean) {
    throw new Error('Child Variant ID is required for set/rep/weight logging.');
  }
  if (isParentSlotId(clean) || (parentSlotsById && Object.prototype.hasOwnProperty.call(parentSlotsById, clean))) {
    throw new ParentSlotLoggingForbiddenError(clean);
  }
  if (!isChildVariantId(clean)) {
    throw new Error(
      `Invalid Child Variant ID "${clean}". Expected canonical child variant format "var_<slot>__<variant>".`
    );
  }
  return clean;
}

export function buildVariantSetLogKey(
  week: number,
  dayIdx: number,
  childVariantId: string,
  setNumber: number
): string {
  const verifiedChildId = assertStrictlyBoundToChildVariant(childVariantId);
  const w = Math.max(1, Math.floor(Number(week) || 1));
  const d = Math.max(0, Math.floor(Number(dayIdx) || 0));
  const s = Math.max(1, Math.floor(Number(setNumber) || 1));
  return `w${w}_d${d}__${verifiedChildId}__s${s}`;
}

interface ParentSlotTaxonomySeed {
  slotName: string;
  movementPattern: PrimaryMovementPattern;
  movementPatternLabel: string;
  targetMuscle: string;
  secondaryMuscles: string[];
  equipmentType: VariantEquipmentType;
  equipmentLabel: string;
  loadMode: VariantLoadMode;
  defaultVideoUrl: string;
  defaultMachinePhoto: string;
  prescribedSets: number;
  prescribedReps: string;
  restSec: number;
}

export const PROGRAMMED_EXERCISE_SLOT_TAXONOMY: Readonly<Record<string, ParentSlotTaxonomySeed>> = {
  day1_pullups: {
    slotName: 'Vertical Pull-Up (Day 1 Max Effort)',
    movementPattern: 'vertical_pull',
    movementPatternLabel: 'Vertical Pull',
    targetMuscle: 'Lats & Upper Back',
    secondaryMuscles: ['Biceps', 'Forearms', ' Scapular Stabilizers'],
    equipmentType: 'bodyweight',
    equipmentLabel: 'Overhead Pull-Up Bar',
    loadMode: 'bodyweight',
    defaultVideoUrl: 'https://youtu.be/w_yuTRQd6HA',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.pullup_station,
    prescribedSets: 5,
    prescribedReps: 'Max Reps',
    restSec: 90
  },
  day2_pullups: {
    slotName: 'Vertical Pull-Up (Day 2 Pyramid)',
    movementPattern: 'vertical_pull',
    movementPatternLabel: 'Vertical Pull',
    targetMuscle: 'Lats & Upper Back',
    secondaryMuscles: ['Biceps', 'Forearms'],
    equipmentType: 'bodyweight',
    equipmentLabel: 'Overhead Pull-Up Bar',
    loadMode: 'bodyweight',
    defaultVideoUrl: 'https://youtu.be/w_yuTRQd6HA',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.pullup_station,
    prescribedSets: 5,
    prescribedReps: 'Pyramid 1->Max',
    restSec: 60
  },
  day3_pullups: {
    slotName: 'Vertical Pull-Up (Day 3 Multi-Grip)',
    movementPattern: 'vertical_pull',
    movementPatternLabel: 'Vertical Pull',
    targetMuscle: 'Lats & Upper Back',
    secondaryMuscles: ['Biceps', 'Brachialis'],
    equipmentType: 'bodyweight',
    equipmentLabel: 'Overhead Pull-Up Bar',
    loadMode: 'bodyweight',
    defaultVideoUrl: 'https://youtu.be/w_yuTRQd6HA',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.pullup_station,
    prescribedSets: 9,
    prescribedReps: 'Training Set',
    restSec: 60
  },
  fri_pullups: {
    slotName: 'Vertical Pull-Up (Day 4 Training Sets)',
    movementPattern: 'vertical_pull',
    movementPatternLabel: 'Vertical Pull',
    targetMuscle: 'Lats & Upper Back',
    secondaryMuscles: ['Biceps', 'Forearms'],
    equipmentType: 'bodyweight',
    equipmentLabel: 'Overhead Pull-Up Bar',
    loadMode: 'bodyweight',
    defaultVideoUrl: 'https://youtu.be/w_yuTRQd6HA',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.pullup_station,
    prescribedSets: 5,
    prescribedReps: '6-12 / TS',
    restSec: 120
  },
  day5_pullups: {
    slotName: 'Vertical Pull-Up (Day 5 Repeat Hardest)',
    movementPattern: 'vertical_pull',
    movementPatternLabel: 'Vertical Pull',
    targetMuscle: 'Lats & Upper Back',
    secondaryMuscles: ['Biceps', 'Forearms'],
    equipmentType: 'bodyweight',
    equipmentLabel: 'Overhead Pull-Up Bar',
    loadMode: 'bodyweight',
    defaultVideoUrl: 'https://youtu.be/w_yuTRQd6HA',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.pullup_station,
    prescribedSets: 5,
    prescribedReps: 'Max / TS',
    restSec: 90
  },
  mon_bench: {
    slotName: 'Horizontal Chest Press',
    movementPattern: 'horizontal_push',
    movementPatternLabel: 'Horizontal Push',
    targetMuscle: 'Chest',
    secondaryMuscles: ['Anterior Deltoids', 'Triceps'],
    equipmentType: 'barbell',
    equipmentLabel: 'Flat Bench + Barbell Rack',
    loadMode: 'barbell_plates',
    defaultVideoUrl: 'https://youtu.be/pCGVSBk0bIQ',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.barbell_rack,
    prescribedSets: 3,
    prescribedReps: '8-10',
    restSec: 150
  },
  mon_cs_row: {
    slotName: 'Chest-Supported Upper-Back Row',
    movementPattern: 'horizontal_pull',
    movementPatternLabel: 'Horizontal Pull',
    targetMuscle: 'Mid & Upper Back',
    secondaryMuscles: ['Rear Deltoids', 'Biceps'],
    equipmentType: 'dumbbell',
    equipmentLabel: 'Incline Bench (30°) + Dumbbells',
    loadMode: 'dumbbell_pair',
    defaultVideoUrl: 'https://youtu.be/kNvy2_9Ji2w',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.press_machine,
    prescribedSets: 3,
    prescribedReps: '10-12',
    restSec: 120
  },
  mon_ohp: {
    slotName: 'Vertical Shoulder Press',
    movementPattern: 'vertical_push',
    movementPatternLabel: 'Vertical Push',
    targetMuscle: 'Shoulders (Anterior & Lateral Deltoids)',
    secondaryMuscles: ['Triceps', 'Upper Chest'],
    equipmentType: 'barbell',
    equipmentLabel: 'Squat/Power Rack + Barbell',
    loadMode: 'barbell_plates',
    defaultVideoUrl: 'https://youtu.be/S3kYKH32VqI',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.barbell_rack,
    prescribedSets: 3,
    prescribedReps: '6-8',
    restSec: 150
  },
  mon_lat_pd: {
    slotName: 'Lat Pulldown',
    movementPattern: 'vertical_pull',
    movementPatternLabel: 'Vertical Pull',
    targetMuscle: 'Lats',
    secondaryMuscles: ['Biceps', 'Teres Major'],
    equipmentType: 'cable_machine',
    equipmentLabel: 'Lat Pulldown Cable Machine',
    loadMode: 'cable_stack',
    defaultVideoUrl: 'https://youtu.be/AvYZZhEl7Xk',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.cable_pulldown,
    prescribedSets: 3,
    prescribedReps: '8-10',
    restSec: 120
  },
  mon_cable_fly: {
    slotName: 'High-to-Low Chest Fly',
    movementPattern: 'chest_fly_adduction',
    movementPatternLabel: 'Horizontal Adduction / Fly',
    targetMuscle: 'Lower & Mid Chest',
    secondaryMuscles: ['Anterior Deltoids'],
    equipmentType: 'cable_machine',
    equipmentLabel: 'Dual Cable Tower (High Pulleys)',
    loadMode: 'cable_stack',
    defaultVideoUrl: 'https://youtu.be/JfZjng7jAKs',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.cable_pulldown,
    prescribedSets: 3,
    prescribedReps: '10-15',
    restSec: 105
  },
  mon_lat_raise: {
    slotName: 'Unilateral Lateral Raise',
    movementPattern: 'shoulder_abduction_external_rotation',
    movementPatternLabel: 'Shoulder Abduction',
    targetMuscle: 'Lateral Deltoids',
    secondaryMuscles: ['Upper Traps'],
    equipmentType: 'cable_machine',
    equipmentLabel: 'Single Low Cable Pulley',
    loadMode: 'cable_stack',
    defaultVideoUrl: 'https://youtu.be/1muit9qEctY',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.cable_pulldown,
    prescribedSets: 3,
    prescribedReps: '15-20',
    restSec: 105
  },
  mon_face_pull: {
    slotName: 'Face Pull (Day 1)',
    movementPattern: 'shoulder_abduction_external_rotation',
    movementPatternLabel: ' Scapular Retraction & External Rotation',
    targetMuscle: 'Rear Deltoids & Rotator Cuff',
    secondaryMuscles: ['Mid Traps', 'Rhomboids'],
    equipmentType: 'cable_machine',
    equipmentLabel: 'High Cable Pulley + Double Rope',
    loadMode: 'cable_stack',
    defaultVideoUrl: 'https://youtu.be/02g7XtSRXug',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.cable_pulldown,
    prescribedSets: 2,
    prescribedReps: '10',
    restSec: 60
  },
  tue_squat: {
    slotName: 'Bilateral Squat',
    movementPattern: 'knee_dominant_squat',
    movementPatternLabel: 'Knee-Dominant Squat',
    targetMuscle: 'Quadriceps',
    secondaryMuscles: ['Glutes', 'Adductors', 'Core'],
    equipmentType: 'barbell',
    equipmentLabel: 'Squat Rack + Barbell',
    loadMode: 'barbell_plates',
    defaultVideoUrl: 'https://youtu.be/AWo-q7P-HZ0',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.barbell_rack,
    prescribedSets: 3,
    prescribedReps: '8-10',
    restSec: 150
  },
  tue_rdl: {
    slotName: 'Romanian Deadlift',
    movementPattern: 'hip_hinge',
    movementPatternLabel: 'Hip Hinge',
    targetMuscle: 'Hamstrings',
    secondaryMuscles: ['Glutes', 'Spinal Erectors'],
    equipmentType: 'dumbbell',
    equipmentLabel: 'Pair of Dumbbells',
    loadMode: 'dumbbell_pair',
    defaultVideoUrl: 'https://youtu.be/Xu4DxwKWzl4',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.leg_machine,
    prescribedSets: 3,
    prescribedReps: '8-10',
    restSec: 60
  },
  tue_leg_ext: {
    slotName: 'Seated Leg Extension',
    movementPattern: 'knee_extension_isolation',
    movementPatternLabel: 'Knee Extension Isolation',
    targetMuscle: 'Quadriceps',
    secondaryMuscles: [],
    equipmentType: 'pin_stack_machine',
    equipmentLabel: 'Seated Leg Extension Machine',
    loadMode: 'pin_stack',
    defaultVideoUrl: 'https://youtu.be/nIalczfM8es',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.leg_machine,
    prescribedSets: 3,
    prescribedReps: '10-15',
    restSec: 60
  },
  tue_lunges: {
    slotName: 'Quad-Focused Walking Lunge',
    movementPattern: 'unilateral_leg',
    movementPatternLabel: 'Unilateral Knee-Dominant Lunge',
    targetMuscle: 'Quadriceps',
    secondaryMuscles: ['Glutes', 'Calves'],
    equipmentType: 'dumbbell',
    equipmentLabel: 'Pair of Dumbbells',
    loadMode: 'dumbbell_pair',
    defaultVideoUrl: 'https://youtu.be/JB20RuTOaFc',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.leg_machine,
    prescribedSets: 3,
    prescribedReps: '8-10 / leg',
    restSec: 120
  },
  tue_calf: {
    slotName: 'Straight-Leg Standing Calf Raise',
    movementPattern: 'plantarflexion_calf',
    movementPatternLabel: 'Straight-Knee Plantarflexion',
    targetMuscle: 'Calves (Gastrocnemius)',
    secondaryMuscles: ['Soleus'],
    equipmentType: 'dumbbell',
    equipmentLabel: 'Pair of Dumbbells + Elevation Plate',
    loadMode: 'dumbbell_pair',
    defaultVideoUrl: 'https://youtu.be/q2Eigaa9dKU',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.leg_machine,
    prescribedSets: 3,
    prescribedReps: '10-15',
    restSec: 90
  },
  tue_side_plank: {
    slotName: 'Side Plank Isometric Hold',
    movementPattern: 'anti_extension_isometric_core',
    movementPatternLabel: 'Lateral Core Stabilization',
    targetMuscle: 'Obliques & Lateral Core',
    secondaryMuscles: ['Gluteus Medius'],
    equipmentType: 'bodyweight',
    equipmentLabel: 'Floor Mat',
    loadMode: 'bodyweight',
    defaultVideoUrl: 'https://youtu.be/o4LGPtKjbhU',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.press_machine,
    prescribedSets: 2,
    prescribedReps: '30s / side',
    restSec: 60
  },
  thu_inc_db: {
    slotName: 'Low Incline Chest Press',
    movementPattern: 'incline_push',
    movementPatternLabel: 'Incline Push',
    targetMuscle: 'Upper Chest',
    secondaryMuscles: ['Anterior Deltoids', 'Triceps'],
    equipmentType: 'dumbbell',
    equipmentLabel: 'Low Incline Bench (15-30°) + Dumbbells',
    loadMode: 'dumbbell_pair',
    defaultVideoUrl: 'https://youtu.be/kpzUeELReEA',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.press_machine,
    prescribedSets: 3,
    prescribedReps: '8-10',
    restSec: 150
  },
  thu_mid_fly: {
    slotName: 'Seated Mid-Chest Fly',
    movementPattern: 'chest_fly_adduction',
    movementPatternLabel: 'Horizontal Adduction / Fly',
    targetMuscle: 'Mid Chest',
    secondaryMuscles: ['Anterior Deltoids'],
    equipmentType: 'cable_machine',
    equipmentLabel: 'Dual Cable Tower + 75° Bench',
    loadMode: 'cable_stack',
    defaultVideoUrl: 'https://youtu.be/Y8E3dHNsSTU',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.cable_pulldown,
    prescribedSets: 3,
    prescribedReps: '10-15',
    restSec: 105
  },
  thu_flat_db: {
    slotName: 'Flat Chest Press (Dumbbell Slot)',
    movementPattern: 'horizontal_push',
    movementPatternLabel: 'Horizontal Push',
    targetMuscle: 'Chest',
    secondaryMuscles: ['Triceps', 'Anterior Deltoids'],
    equipmentType: 'dumbbell',
    equipmentLabel: 'Flat Bench + Pair of Dumbbells',
    loadMode: 'dumbbell_pair',
    defaultVideoUrl: 'https://youtu.be/g14dhC5KYBM',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.press_machine,
    prescribedSets: 3,
    prescribedReps: '8-10',
    restSec: 120
  },
  thu_db_lat: {
    slotName: 'Bilateral Lateral Raise',
    movementPattern: 'shoulder_abduction_external_rotation',
    movementPatternLabel: 'Shoulder Abduction',
    targetMuscle: 'Lateral Deltoids',
    secondaryMuscles: ['Upper Traps'],
    equipmentType: 'dumbbell',
    equipmentLabel: 'Pair of Dumbbells',
    loadMode: 'dumbbell_pair',
    defaultVideoUrl: 'https://youtu.be/zcO3sgAeLA0',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.press_machine,
    prescribedSets: 3,
    prescribedReps: '15-20',
    restSec: 105
  },
  thu_oh_ext: {
    slotName: 'Overhead Triceps Extension',
    movementPattern: 'elbow_extension',
    movementPatternLabel: 'Overhead Elbow Extension',
    targetMuscle: 'Triceps (Long Head)',
    secondaryMuscles: [],
    equipmentType: 'cable_machine',
    equipmentLabel: 'Cable Pulley + Rope Attachment',
    loadMode: 'cable_stack',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=7yoTblFCUQM',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.cable_pulldown,
    prescribedSets: 3,
    prescribedReps: '10-15',
    restSec: 105
  },
  thu_pushdown: {
    slotName: 'Triceps Cable Pushdown',
    movementPattern: 'elbow_extension',
    movementPatternLabel: 'Elbow Extension',
    targetMuscle: 'Triceps (Lateral & Medial Heads)',
    secondaryMuscles: [],
    equipmentType: 'cable_machine',
    equipmentLabel: 'High Cable Pulley + Double Rope',
    loadMode: 'cable_stack',
    defaultVideoUrl: 'https://youtu.be/MlfCS_7ZLXA',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.cable_pulldown,
    prescribedSets: 3,
    prescribedReps: '8-10',
    restSec: 105
  },
  fri_lat_row: {
    slotName: 'Lat-Focused Horizontal Row',
    movementPattern: 'horizontal_pull',
    movementPatternLabel: 'Horizontal Pull',
    targetMuscle: 'Lats',
    secondaryMuscles: ['Mid Back', 'Biceps'],
    equipmentType: 'cable_machine',
    equipmentLabel: 'Seated Cable Row Machine (Neutral Handle)',
    loadMode: 'cable_stack',
    defaultVideoUrl: 'https://youtu.be/ZaEnZ47cDTk',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.cable_pulldown,
    prescribedSets: 3,
    prescribedReps: '10-12',
    restSec: 120
  },
  fri_rear_row: {
    slotName: 'Wide-Grip Rear Delt Row',
    movementPattern: 'horizontal_pull',
    movementPatternLabel: 'Wide-Elbow Horizontal Pull',
    targetMuscle: 'Rear Deltoids & Upper Back',
    secondaryMuscles: ['Rhomboids', 'Mid Traps'],
    equipmentType: 'cable_machine',
    equipmentLabel: 'Seated Cable Row Machine (Wide Bar)',
    loadMode: 'cable_stack',
    defaultVideoUrl: 'https://youtu.be/k9G7BykDD4o',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.cable_pulldown,
    prescribedSets: 3,
    prescribedReps: '12-15',
    restSec: 105
  },
  fri_inc_curl: {
    slotName: 'Incline Biceps Curl',
    movementPattern: 'elbow_flexion',
    movementPatternLabel: 'Stretched-Position Elbow Flexion',
    targetMuscle: 'Biceps (Long Head)',
    secondaryMuscles: ['Forearms'],
    equipmentType: 'dumbbell',
    equipmentLabel: 'Incline Bench (60°) + Dumbbells',
    loadMode: 'dumbbell_pair',
    defaultVideoUrl: 'https://youtu.be/3D56VDVkQnM',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.press_machine,
    prescribedSets: 3,
    prescribedReps: '8-10',
    restSec: 105
  },
  fri_hammer: {
    slotName: 'Neutral-Grip Hammer Curl',
    movementPattern: 'elbow_flexion',
    movementPatternLabel: 'Neutral-Grip Elbow Flexion',
    targetMuscle: 'Brachialis & Brachioradialis',
    secondaryMuscles: ['Biceps'],
    equipmentType: 'dumbbell',
    equipmentLabel: 'Pair of Dumbbells',
    loadMode: 'dumbbell_pair',
    defaultVideoUrl: 'https://youtu.be/OrGL-ymYREg',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.press_machine,
    prescribedSets: 3,
    prescribedReps: '8-10',
    restSec: 105
  },
  fri_face_pull: {
    slotName: 'Face Pull (Day 4)',
    movementPattern: 'shoulder_abduction_external_rotation',
    movementPatternLabel: 'Scapular Retraction & External Rotation',
    targetMuscle: 'Rear Deltoids & Rotator Cuff',
    secondaryMuscles: ['Mid Traps', 'Rhomboids'],
    equipmentType: 'cable_machine',
    equipmentLabel: 'High Cable Pulley + Double Rope',
    loadMode: 'cable_stack',
    defaultVideoUrl: 'https://youtu.be/02g7XtSRXug',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.cable_pulldown,
    prescribedSets: 2,
    prescribedReps: '10',
    restSec: 60
  },
  sat_deadlift: {
    slotName: 'Floor Deadlift',
    movementPattern: 'hip_hinge',
    movementPatternLabel: 'Hip Hinge',
    targetMuscle: 'Posterior Chain (Glutes & Hamstrings)',
    secondaryMuscles: ['Spinal Erectors', 'Lats', 'Forearms'],
    equipmentType: 'barbell',
    equipmentLabel: 'Barbell on Floor (Bumper Plates)',
    loadMode: 'barbell_plates',
    defaultVideoUrl: 'https://youtu.be/JL1tJTEmxfw',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.barbell_rack,
    prescribedSets: 3,
    prescribedReps: '6-8',
    restSec: 150
  },
  sat_bss: {
    slotName: 'Bulgarian Split Squat',
    movementPattern: 'unilateral_leg',
    movementPatternLabel: 'Unilateral Split Squat',
    targetMuscle: 'Glutes & Quadriceps',
    secondaryMuscles: ['Adductors', 'Core'],
    equipmentType: 'dumbbell',
    equipmentLabel: 'Flat Bench + Pair of Dumbbells',
    loadMode: 'dumbbell_pair',
    defaultVideoUrl: 'https://youtu.be/sqadB2rroz0',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.leg_machine,
    prescribedSets: 3,
    prescribedReps: '8-10 / leg',
    restSec: 60
  },
  sat_hip_thrust: {
    slotName: 'Hip Thrust',
    movementPattern: 'hip_thrust_bridge',
    movementPatternLabel: 'Hip Thrust / Glute Bridge',
    targetMuscle: 'Glutes',
    secondaryMuscles: ['Hamstrings', 'Core'],
    equipmentType: 'barbell',
    equipmentLabel: 'Flat Bench + Padded Barbell',
    loadMode: 'barbell_plates',
    defaultVideoUrl: 'https://youtu.be/_vBMijiZoxE',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.barbell_rack,
    prescribedSets: 3,
    prescribedReps: '10-15',
    restSec: 120
  },
  sat_leg_curl: {
    slotName: 'Hamstring Leg Curl',
    movementPattern: 'knee_flexion_isolation',
    movementPatternLabel: 'Knee Flexion Isolation',
    targetMuscle: 'Hamstrings',
    secondaryMuscles: ['Gastrocnemius'],
    equipmentType: 'pin_stack_machine',
    equipmentLabel: 'Lying Leg Curl Machine',
    loadMode: 'pin_stack',
    defaultVideoUrl: 'https://youtu.be/aYy3alWRDmk',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.leg_machine,
    prescribedSets: 3,
    prescribedReps: '10-15',
    restSec: 105
  },
  sat_abduction: {
    slotName: 'Hip Abduction',
    movementPattern: 'hip_abduction',
    movementPatternLabel: 'Hip Abduction',
    targetMuscle: 'Gluteus Medius & Upper Glutes',
    secondaryMuscles: ['TFL'],
    equipmentType: 'resistance_band',
    equipmentLabel: 'Mini Resistance Band + Bench',
    loadMode: 'bodyweight',
    defaultVideoUrl: 'https://youtu.be/CA0ALPgTkxw',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.resistance_bands,
    prescribedSets: 3,
    prescribedReps: '12',
    restSec: 60
  },
  sat_seated_calf: {
    slotName: 'Bent-Knee Seated Calf Raise',
    movementPattern: 'plantarflexion_calf',
    movementPatternLabel: 'Bent-Knee Plantarflexion',
    targetMuscle: 'Calves (Soleus)',
    secondaryMuscles: ['Gastrocnemius'],
    equipmentType: 'dumbbell',
    equipmentLabel: 'Bench + Elevation Plates + Dumbbells',
    loadMode: 'dumbbell_pair',
    defaultVideoUrl: 'https://youtu.be/2TkLMol2bCo',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.leg_machine,
    prescribedSets: 3,
    prescribedReps: '8-10',
    restSec: 60
  },
  cable_ab_crunch: {
    slotName: 'Weighted Spinal Flexion Crunch',
    movementPattern: 'spinal_flexion_core',
    movementPatternLabel: 'Weighted Spinal Flexion',
    targetMuscle: 'Abdominals (Rectus Abdominis)',
    secondaryMuscles: ['Obliques'],
    equipmentType: 'cable_machine',
    equipmentLabel: 'High Cable Pulley + Rope Attachment',
    loadMode: 'cable_stack',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=aBd6T01PBqw',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.cable_pulldown,
    prescribedSets: 3,
    prescribedReps: '10-15',
    restSec: 90
  },
  wed_dead_bug: {
    slotName: 'Dynamic Mobility & Dead Bug',
    movementPattern: 'anti_extension_isometric_core',
    movementPatternLabel: 'Anti-Extension Core & Mobility',
    targetMuscle: 'Deep Core & Hip Stabilizers',
    secondaryMuscles: ['Shoulders'],
    equipmentType: 'bodyweight',
    equipmentLabel: 'Floor Mat',
    loadMode: 'bodyweight',
    defaultVideoUrl: 'https://youtu.be/WHE90NWlCKI',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.press_machine,
    prescribedSets: 2,
    prescribedReps: '5-8 / side',
    restSec: 60
  },
  sun_cardio: {
    slotName: 'Active Recovery / Zone 2 Cardio',
    movementPattern: 'mobility_recovery',
    movementPatternLabel: 'Aerobic Recovery & Mobility',
    targetMuscle: 'Cardiovascular & Full-Body Recovery',
    secondaryMuscles: [],
    equipmentType: 'cardio_machine',
    equipmentLabel: 'Treadmill, Bike, or Floor Stretching',
    loadMode: 'bodyweight',
    defaultVideoUrl: 'https://youtu.be/WHE90NWlCKI',
    defaultMachinePhoto: MACHINE_PHOTO_PATHS.press_machine,
    prescribedSets: 1,
    prescribedReps: '10-15 min',
    restSec: 60
  }
};

function inferTaxonomyForAdHocExercise(ex: LegacyExerciseCatalogItem): ParentSlotTaxonomySeed {
  const known = PROGRAMMED_EXERCISE_SLOT_TAXONOMY[ex.id];
  if (known) return known;

  const text = `${ex.id || ''} ${ex.name || ''} ${ex.equipType || ''} ${ex.equipLabel || ''}`.toLowerCase();
  const resolvedPhoto = resolveMachinePhotoAsset({
    exerciseId: ex.id,
    exerciseName: ex.name,
    equipType: ex.equipType,
    equipLabel: ex.equipLabel
  });

  let movementPattern: PrimaryMovementPattern = 'horizontal_push';
  let movementPatternLabel = 'Compound Resistance Movement';
  let targetMuscle = 'Full Body';

  if (/\b(hip\s*thrust|glute\s*bridge|glute\s*drive)\b/.test(text)) {
    movementPattern = 'hip_thrust_bridge';
    movementPatternLabel = 'Hip Thrust / Glute Bridge';
    targetMuscle = 'Glutes';
  } else if (/\b(deadlift|rdl|romanian|good\s*morning|hinge)\b/.test(text)) {
    movementPattern = 'hip_hinge';
    movementPatternLabel = 'Hip Hinge';
    targetMuscle = 'Hamstrings & Glutes';
  } else if (/\b(split\s*squat|lunge|step[- ]?up)\b/.test(text)) {
    movementPattern = 'unilateral_leg';
    movementPatternLabel = 'Unilateral Leg';
    targetMuscle = 'Quadriceps & Glutes';
  } else if (/\b(leg\s*ext)\b/.test(text)) {
    movementPattern = 'knee_extension_isolation';
    movementPatternLabel = 'Knee Extension Isolation';
    targetMuscle = 'Quadriceps';
  } else if (/\b(leg\s*curl|hamstring\s*curl)\b/.test(text)) {
    movementPattern = 'knee_flexion_isolation';
    movementPatternLabel = 'Knee Flexion Isolation';
    targetMuscle = 'Hamstrings';
  } else if (/\b(squat|leg\s*press|hack)\b/.test(text)) {
    movementPattern = 'knee_dominant_squat';
    movementPatternLabel = 'Knee-Dominant Squat';
    targetMuscle = 'Quadriceps';
  } else if (/\b(abduct)\b/.test(text)) {
    movementPattern = 'hip_abduction';
    movementPatternLabel = 'Hip Abduction';
    targetMuscle = 'Gluteus Medius & Upper Glutes';
  } else if (/\b(calf|calves)\b/.test(text)) {
    movementPattern = 'plantarflexion_calf';
    movementPatternLabel = 'Plantarflexion';
    targetMuscle = 'Calves';
  } else if (/\b(pull[- ]?up|chin[- ]?up|pulldown)\b/.test(text)) {
    movementPattern = 'vertical_pull';
    movementPatternLabel = 'Vertical Pull';
    targetMuscle = 'Lats & Upper Back';
  } else if (/\b(row)\b/.test(text)) {
    movementPattern = 'horizontal_pull';
    movementPatternLabel = 'Horizontal Pull';
    targetMuscle = 'Mid & Upper Back';
  } else if (/\b(incline)\b/.test(text) && /\b(press)\b/.test(text)) {
    movementPattern = 'incline_push';
    movementPatternLabel = 'Incline Push';
    targetMuscle = 'Upper Chest';
  } else if (/\b(ohp|overhead\s*press|shoulder\s*press)\b/.test(text)) {
    movementPattern = 'vertical_push';
    movementPatternLabel = 'Vertical Push';
    targetMuscle = 'Shoulders';
  } else if (/\b(fly|flye|pec\s*deck)\b/.test(text)) {
    movementPattern = 'chest_fly_adduction';
    movementPatternLabel = 'Horizontal Adduction / Fly';
    targetMuscle = 'Chest';
  } else if (/\b(lateral\s*raise|face\s*pull|rear\s*delt)\b/.test(text)) {
    movementPattern = 'shoulder_abduction_external_rotation';
    movementPatternLabel = 'Shoulder Isolation';
    targetMuscle = 'Deltoids';
  } else if (/\b(curl)\b/.test(text)) {
    movementPattern = 'elbow_flexion';
    movementPatternLabel = 'Elbow Flexion';
    targetMuscle = 'Biceps';
  } else if (/\b(tricep|pushdown|extension|skull)\b/.test(text)) {
    movementPattern = 'elbow_extension';
    movementPatternLabel = 'Elbow Extension';
    targetMuscle = 'Triceps';
  } else if (/\b(crunch|ab|core|sit[- ]?up)\b/.test(text)) {
    movementPattern = 'spinal_flexion_core';
    movementPatternLabel = 'Spinal Flexion';
    targetMuscle = 'Abdominals';
  } else if (/\b(plank|dead\s*bug)\b/.test(text)) {
    movementPattern = 'anti_extension_isometric_core';
    movementPatternLabel = 'Isometric Core Stabilization';
    targetMuscle = 'Core';
  }

  let equipmentType: VariantEquipmentType = 'pin_stack_machine';
  let loadMode: VariantLoadMode = 'pin_stack';
  if (ex.isBandExercise || /\b(band)\b/.test(text)) {
    equipmentType = 'resistance_band';
    loadMode = 'bodyweight';
  } else if (ex.isBodyweightRepsOnly || ex.isTimedHold || /\b(pull[- ]?up|plank|dead\s*bug|bodyweight)\b/.test(text)) {
    equipmentType = 'bodyweight';
    loadMode = 'bodyweight';
  } else if (/\b(barbell)\b/.test(text)) {
    equipmentType = 'barbell';
    loadMode = 'barbell_plates';
  } else if (/\b(dumbbell|\bdb\b)\b/.test(text)) {
    equipmentType = 'dumbbell';
    loadMode = 'dumbbell_pair';
  } else if (/\b(cable|rope|pulldown|pulley)\b/.test(text)) {
    equipmentType = 'cable_machine';
    loadMode = 'cable_stack';
  } else if (/\b(plate[- ]?loaded|hammer\s*strength|iso[- ]?lateral)\b/.test(text)) {
    equipmentType = 'plate_loaded_machine';
    loadMode = 'plate_2sides';
  }

  return {
    slotName: String(ex.name || ex.id || 'Programmed Exercise').trim(),
    movementPattern,
    movementPatternLabel,
    targetMuscle,
    secondaryMuscles: [],
    equipmentType,
    equipmentLabel: String(ex.equipLabel || ex.name || 'Default Equipment').trim(),
    loadMode,
    defaultVideoUrl:
      String(ex.videoUrl || '').trim() ||
      `https://www.youtube.com/results?search_query=${encodeURIComponent((ex.name || ex.id) + ' proper form tutorial')}`,
    defaultMachinePhoto: String(ex.machinePhoto || '').trim() || resolvedPhoto.photoUrl,
    prescribedSets: Math.max(1, Number(ex.sets) || 3),
    prescribedReps: String(ex.reps || '8-12'),
    restSec: Math.max(15, Number(ex.restSec) || 90)
  };
}

/**
 * Resolves existing `machinePhoto` and `videoUrl` for an exercise without mutating,
 * deleting, or overwriting any original media properties on the input state or catalog.
 */
function resolveExistingExerciseMediaNonDestructive(
  ex: LegacyExerciseCatalogItem,
  seed: ParentSlotTaxonomySeed,
  rawState: Record<string, any>
): { machinePhoto: string; videoUrl: string } {
  const exId = ex.id;
  const machineMediaMap =
    rawState && typeof rawState.machineMediaByEx === 'object' && rawState.machineMediaByEx
      ? rawState.machineMediaByEx
      : {};
  const prepNotesMap =
    rawState && typeof rawState.prepNotes === 'object' && rawState.prepNotes ? rawState.prepNotes : {};
  const exerciseNotesMap =
    rawState && typeof rawState.exerciseNotes === 'object' && rawState.exerciseNotes
      ? rawState.exerciseNotes
      : {};
  const customVideoMap =
    rawState && typeof rawState.customVideoUrlByEx === 'object' && rawState.customVideoUrlByEx
      ? rawState.customVideoUrlByEx
      : {};

  const existingPhoto =
    (machineMediaMap[exId] &&
      typeof machineMediaMap[exId].photoDataUrl === 'string' &&
      machineMediaMap[exId].photoDataUrl.trim()) ||
    (prepNotesMap[exId] &&
      typeof prepNotesMap[exId].photoDataUrl === 'string' &&
      prepNotesMap[exId].photoDataUrl.trim()) ||
    (exerciseNotesMap[exId] &&
      typeof exerciseNotesMap[exId].photoDataUrl === 'string' &&
      exerciseNotesMap[exId].photoDataUrl.trim()) ||
    (typeof ex.machinePhoto === 'string' && ex.machinePhoto.trim()) ||
    seed.defaultMachinePhoto;

  const existingVideo =
    (typeof customVideoMap[exId] === 'string' && customVideoMap[exId].trim()) ||
    (machineMediaMap[exId] &&
      typeof machineMediaMap[exId].tutorialVideoUrl === 'string' &&
      machineMediaMap[exId].tutorialVideoUrl.trim()) ||
    (typeof ex.videoUrl === 'string' && ex.videoUrl.trim()) ||
    seed.defaultVideoUrl;

  return {
    machinePhoto: existingPhoto,
    videoUrl: existingVideo
  };
}

export function buildDefaultCatalogExercises(): LegacyExerciseCatalogItem[] {
  return Object.entries(PROGRAMMED_EXERCISE_SLOT_TAXONOMY).map(([id, seed]) => ({
    id,
    name: seed.slotName,
    sets: seed.prescribedSets,
    reps: seed.prescribedReps,
    restSec: seed.restSec,
    machinePhoto: seed.defaultMachinePhoto,
    videoUrl: seed.defaultVideoUrl,
    equipLabel: seed.equipmentLabel
  }));
}

export interface MigrationReport {
  schemaVersion: number;
  parentSlotCount: number;
  childVariantCount: number;
  migratedSetLogCount: number;
  migratedHistorySessionCount: number;
  originalMediaPreserved: boolean;
  allLogsStrictlyBoundToChildVariant: boolean;
}

/**
 * Phase 1 Idempotent Data Migration Engine.
 *
 * - Creates a Parent Slot (`slot_<exId>`) for every exercise in the catalog + any
 *   additional exercise IDs discovered in historical `workoutLogs` or `exerciseHistory`.
 * - Nests a Default Child Variant (`var_<exId>__default`) under each Parent Slot containing
 *   the exercise's existing `machinePhoto` and `videoUrl`.
 * - Preserves 100% of original media fields (`ex.machinePhoto`, `ex.videoUrl`,
 *   `state.machineMediaByEx`, `state.customVideoUrlByEx`, `state.prepNotes`) untouched.
 * - Re-binds all historical set/rep/weight logs into `variantWorkoutLogs` and
 *   `variantHistoryByChildId` keyed strictly by `childVariantId` (never `parentSlotId`).
 */
export function migrateDatabaseToParentChildArchitecture<T extends Record<string, any>>(
  inputState: T,
  explicitExercises?: readonly LegacyExerciseCatalogItem[],
  nowIso: string = new Date().toISOString()
): { migratedState: T & { parentChildArchitecture: ParentChildArchitectureState }; report: MigrationReport } {
  const clonedState: Record<string, any> = JSON.parse(JSON.stringify(inputState || {}));

  const existingArch: Partial<ParentChildArchitectureState> =
    clonedState.parentChildArchitecture && typeof clonedState.parentChildArchitecture === 'object'
      ? clonedState.parentChildArchitecture
      : {};

  const parentSlotsById: Record<string, ParentSlotRecord> = {};
  const parentSlotIdByLegacyExerciseId: Record<string, string> = {};

  // Preserve any previously created child variants on re-run (idempotency)
  if (existingArch.parentSlotsById && typeof existingArch.parentSlotsById === 'object') {
    for (const [slotId, slotObj] of Object.entries(existingArch.parentSlotsById)) {
      if (slotObj && typeof slotObj === 'object' && slotObj.parentSlotId) {
        parentSlotsById[slotId] = JSON.parse(JSON.stringify(slotObj));
        if (slotObj.legacyExerciseId) {
          parentSlotIdByLegacyExerciseId[slotObj.legacyExerciseId] = slotObj.parentSlotId;
        }
      }
    }
  }

  // Gather complete exercise list: default catalog + explicit exercises + customDayExercises + historical log keys
  const catalogById = new Map<string, LegacyExerciseCatalogItem>();
  for (const baseItem of buildDefaultCatalogExercises()) {
    catalogById.set(baseItem.id, baseItem);
  }
  if (Array.isArray(explicitExercises)) {
    for (const item of explicitExercises) {
      if (item && item.id) {
        catalogById.set(item.id, { ...catalogById.get(item.id), ...item });
      }
    }
  }
  if (clonedState.customDayExercises && typeof clonedState.customDayExercises === 'object') {
    for (const dayList of Object.values(clonedState.customDayExercises)) {
      if (Array.isArray(dayList)) {
        for (const ex of dayList) {
          if (ex && typeof ex === 'object' && ex.id) {
            catalogById.set(String(ex.id), {
              ...catalogById.get(String(ex.id)),
              id: String(ex.id),
              name: String(ex.name || ex.id),
              sets: Number(ex.sets) || 3,
              reps: String(ex.reps || '8-12'),
              restSec: Number(ex.restSec) || 90,
              machinePhoto: ex.machinePhoto,
              videoUrl: ex.videoUrl
            });
          }
        }
      }
    }
  }

  // Discover any ad-hoc exercise IDs present in historical workoutLogs
  const workoutLogs =
    clonedState.workoutLogs && typeof clonedState.workoutLogs === 'object' ? clonedState.workoutLogs : {};
  for (const rawKey of Object.keys(workoutLogs)) {
    const parsed = parseLegacyWorkoutLogKey(rawKey);
    if (parsed && !catalogById.has(parsed.exerciseId)) {
      catalogById.set(parsed.exerciseId, {
        id: parsed.exerciseId,
        name: parsed.exerciseId.replace(/_/g, ' ')
      });
    }
  }

  // Discover any ad-hoc exercise IDs in exerciseHistory
  const exerciseHistory =
    clonedState.exerciseHistory && typeof clonedState.exerciseHistory === 'object'
      ? clonedState.exerciseHistory
      : {};
  for (const histKey of Object.keys(exerciseHistory)) {
    if (!catalogById.has(histKey)) {
      catalogById.set(histKey, {
        id: histKey,
        name: histKey.replace(/^ex_/, '').replace(/_/g, ' ')
      });
    }
  }

  // Step 1, 2, 3: Build Parent Slots + Nested Default Child Variants (Non-Destructive Media Migration)
  for (const ex of catalogById.values()) {
    const seed = inferTaxonomyForAdHocExercise(ex);
    const parentSlotId = buildParentSlotId(ex.id);
    const defaultChildVariantId = buildDefaultChildVariantId(ex.id);
    const media = resolveExistingExerciseMediaNonDestructive(ex, seed, clonedState);
    const gymLocMap =
      clonedState.gymLocationByEx && typeof clonedState.gymLocationByEx === 'object'
        ? clonedState.gymLocationByEx
        : {};
    const gymLocation = String(gymLocMap[ex.id] || 'default');

    const existingSlot = parentSlotsById[parentSlotId];
    const existingDefaultChild = existingSlot?.childVariants?.[defaultChildVariantId];

    const defaultChildVariant: ChildVariantRecord = {
      childVariantId: defaultChildVariantId,
      parentSlotId,
      variantName: existingDefaultChild?.variantName || String(ex.name || seed.slotName),
      equipmentType: existingDefaultChild?.equipmentType || seed.equipmentType,
      equipmentLabel: existingDefaultChild?.equipmentLabel || String(ex.equipLabel || seed.equipmentLabel),
      loadMode: existingDefaultChild?.loadMode || seed.loadMode,
      gymLocation: existingDefaultChild?.gymLocation || gymLocation,
      isDefaultVariant: true,
      machinePhoto: existingDefaultChild?.machinePhoto || media.machinePhoto,
      videoUrl: existingDefaultChild?.videoUrl || media.videoUrl,
      media: {
        machinePhoto: existingDefaultChild?.media?.machinePhoto || media.machinePhoto,
        videoUrl: existingDefaultChild?.media?.videoUrl || media.videoUrl,
        originalMediaPreserved: true
      },
      createdAt: existingDefaultChild?.createdAt || nowIso,
      updatedAt: existingDefaultChild?.updatedAt || nowIso
    };

    const mergedVariants: Record<string, ChildVariantRecord> = {
      ...(existingSlot?.childVariants || {}),
      [defaultChildVariantId]: defaultChildVariant
    };

    const activeChildId =
      existingSlot?.activeChildVariantId && mergedVariants[existingSlot.activeChildVariantId]
        ? existingSlot.activeChildVariantId
        : defaultChildVariantId;

    parentSlotsById[parentSlotId] = {
      parentSlotId,
      legacyExerciseId: ex.id,
      slotName: existingSlot?.slotName || seed.slotName,
      movementPattern: existingSlot?.movementPattern || seed.movementPattern,
      movementPatternLabel: existingSlot?.movementPatternLabel || seed.movementPatternLabel,
      targetMuscle: existingSlot?.targetMuscle || seed.targetMuscle,
      secondaryMuscles: existingSlot?.secondaryMuscles || [...seed.secondaryMuscles],
      prescribedSets: existingSlot?.prescribedSets || Math.max(1, Number(ex.sets) || seed.prescribedSets),
      prescribedReps: existingSlot?.prescribedReps || String(ex.reps || seed.prescribedReps),
      restSec: existingSlot?.restSec || Math.max(15, Number(ex.restSec) || seed.restSec),
      defaultChildVariantId,
      activeChildVariantId: activeChildId,
      childVariants: mergedVariants,
      createdAt: existingSlot?.createdAt || nowIso,
      updatedAt: existingSlot?.updatedAt || nowIso
    };
    parentSlotIdByLegacyExerciseId[ex.id] = parentSlotId;
  }

  // Step 4: Migrate Historical Logging Data Strictly Bound to Child Variant ID
  const variantWorkoutLogs: Record<string, ChildVariantSetLog> = {
    ...(existingArch.variantWorkoutLogs || {})
  };
  const variantHistoryByChildId: Record<string, ChildVariantSessionHistory[]> = {};
  if (existingArch.variantHistoryByChildId && typeof existingArch.variantHistoryByChildId === 'object') {
    for (const [cid, list] of Object.entries(existingArch.variantHistoryByChildId)) {
      assertStrictlyBoundToChildVariant(cid, parentSlotsById);
      if (Array.isArray(list)) {
        variantHistoryByChildId[cid] = JSON.parse(JSON.stringify(list));
      }
    }
  }

  // 4A. Migrate `workoutLogs` (`w1_4_sat_hip_thrust_1` AND legacy unprefixed `4_sat_hip_thrust_1`)
  // Prefer `w{week}_` keys over unprefixed Week-1 mirror keys when both exist
  const sortedLogKeys = Object.keys(workoutLogs).sort((a, b) => {
    const aHasWeek = /^w\d+_/i.test(a) ? 0 : 1;
    const bHasWeek = /^w\d+_/i.test(b) ? 0 : 1;
    return aHasWeek - bHasWeek;
  });

  for (const rawKey of sortedLogKeys) {
    const entry = workoutLogs[rawKey];
    if (!entry || typeof entry !== 'object') continue;
    const parsed = parseLegacyWorkoutLogKey(rawKey);
    if (!parsed) continue;

    const assignedChildVariantId =
      typeof entry.childVariantId === 'string' && isChildVariantId(entry.childVariantId)
        ? entry.childVariantId
        : buildDefaultChildVariantId(parsed.exerciseId);

    assertStrictlyBoundToChildVariant(assignedChildVariantId, parentSlotsById);

    // Non-destructively annotate legacy workoutLog entry with its bound childVariantId
    entry.childVariantId = assignedChildVariantId;

    const variantLogKey = buildVariantSetLogKey(
      parsed.week,
      parsed.dayIdx,
      assignedChildVariantId,
      parsed.setNumber
    );

    if (!variantWorkoutLogs[variantLogKey]) {
      variantWorkoutLogs[variantLogKey] = {
        logKey: variantLogKey,
        childVariantId: assignedChildVariantId,
        week: parsed.week,
        dayIdx: parsed.dayIdx,
        setNumber: parsed.setNumber,
        weight: String(entry.weight ?? '0'),
        reps: String(entry.reps ?? '0'),
        unit: entry.unit === 'kg' ? 'kg' : 'lbs',
        done: Boolean(entry.done),
        rir: typeof entry.rir === 'number' ? entry.rir : null,
        loggedAt:
          typeof entry.updatedAt === 'string'
            ? entry.updatedAt
            : typeof entry.updatedAt === 'number'
              ? new Date(entry.updatedAt).toISOString()
              : nowIso,
        legacySourceKey: rawKey
      };
    }

    upsertSessionHistoryForChildVariant(variantHistoryByChildId, {
      childVariantId: assignedChildVariantId,
      week: parsed.week,
      dayIdx: parsed.dayIdx,
      timestamp:
        typeof entry.updatedAt === 'number'
          ? entry.updatedAt
          : Date.parse(String(entry.updatedAt || nowIso)) || Date.now(),
      setEntry: {
        setIdx: parsed.setNumber,
        weight: String(entry.weight ?? '0'),
        reps: String(entry.reps ?? '0'),
        unit: entry.unit === 'kg' ? 'kg' : 'lbs',
        done: Boolean(entry.done)
      }
    });
  }

  // 4B. Migrate `exerciseHistory` sessions strictly to their Child Variant ID
  for (const [legacyExKey, sessions] of Object.entries(exerciseHistory)) {
    if (!Array.isArray(sessions)) continue;
    for (const sess of sessions) {
      if (!sess || typeof sess !== 'object' || !Array.isArray(sess.sets)) continue;
      const boundChildId =
        typeof sess.childVariantId === 'string' && isChildVariantId(sess.childVariantId)
          ? sess.childVariantId
          : buildDefaultChildVariantId(legacyExKey);
      assertStrictlyBoundToChildVariant(boundChildId, parentSlotsById);
      sess.childVariantId = boundChildId;

      for (const st of sess.sets) {
        if (!st || typeof st !== 'object') continue;
        const setIdx = Math.max(1, Math.floor(Number(st.setIdx) || 1));
        const weekNum = Math.max(1, Math.floor(Number(sess.week) || 1));
        const dayIdx = Math.max(0, Math.floor(Number(sess.dayIdx) || 0));
        const unit = st.unit === 'kg' ? 'kg' : 'lbs';
        const done = st.done !== false;

        upsertSessionHistoryForChildVariant(variantHistoryByChildId, {
          childVariantId: boundChildId,
          week: weekNum,
          dayIdx,
          timestamp: Number(sess.timestamp) || Date.parse(nowIso) || Date.now(),
          setEntry: {
            setIdx,
            weight: String(st.weight ?? '0'),
            reps: String(st.reps ?? '0'),
            unit,
            done
          }
        });

        const variantLogKey = buildVariantSetLogKey(weekNum, dayIdx, boundChildId, setIdx);
        if (!variantWorkoutLogs[variantLogKey]) {
          variantWorkoutLogs[variantLogKey] = {
            logKey: variantLogKey,
            childVariantId: boundChildId,
            week: weekNum,
            dayIdx,
            setNumber: setIdx,
            weight: String(st.weight ?? '0'),
            reps: String(st.reps ?? '0'),
            unit,
            done,
            rir: null,
            loggedAt: sess.timestamp ? new Date(Number(sess.timestamp)).toISOString() : nowIso,
            legacySourceKey: `exerciseHistory:${legacyExKey}`
          };
        }
      }
    }
  }

  // 4C. Annotate `personalRecords1RM` non-destructively with `childVariantId`
  if (Array.isArray(clonedState.personalRecords1RM)) {
    for (const pr of clonedState.personalRecords1RM) {
      if (pr && typeof pr === 'object' && pr.canonicalExerciseId && !pr.childVariantId) {
        pr.childVariantId = buildDefaultChildVariantId(String(pr.canonicalExerciseId));
      }
    }
  }

  const architecture: ParentChildArchitectureState = {
    schemaVersion: PARENT_CHILD_SCHEMA_VERSION,
    migratedAt: existingArch.migratedAt || nowIso,
    parentSlotsById,
    parentSlotIdByLegacyExerciseId,
    variantWorkoutLogs,
    variantHistoryByChildId
  };

  clonedState.parentChildArchitecture = architecture;

  let childVariantCount = 0;
  for (const slot of Object.values(parentSlotsById)) {
    childVariantCount += Object.keys(slot.childVariants || {}).length;
  }

  let migratedHistorySessionCount = 0;
  for (const sessList of Object.values(variantHistoryByChildId)) {
    migratedHistorySessionCount += sessList.length;
  }

  const allLogsStrictlyBoundToChildVariant = Object.values(variantWorkoutLogs).every(
    (log) =>
      isChildVariantId(log.childVariantId) &&
      !isParentSlotId(log.childVariantId) &&
      !Object.prototype.hasOwnProperty.call(log, 'parentSlotId')
  );

  return {
    migratedState: clonedState as T & { parentChildArchitecture: ParentChildArchitectureState },
    report: {
      schemaVersion: PARENT_CHILD_SCHEMA_VERSION,
      parentSlotCount: Object.keys(parentSlotsById).length,
      childVariantCount,
      migratedSetLogCount: Object.keys(variantWorkoutLogs).length,
      migratedHistorySessionCount,
      originalMediaPreserved: true,
      allLogsStrictlyBoundToChildVariant
    }
  };
}

export function parseLegacyWorkoutLogKey(
  rawKey: string
): { week: number; dayIdx: number; exerciseId: string; setNumber: number } | null {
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
  const legacyNoWeek = /^(\d+)_([a-z0-9_]+)_(\d+)$/i.exec(clean);
  if (legacyNoWeek) {
    return {
      week: 1,
      dayIdx: Math.max(0, parseInt(legacyNoWeek[1], 10)),
      exerciseId: legacyNoWeek[2],
      setNumber: Math.max(1, parseInt(legacyNoWeek[3], 10))
    };
  }
  return null;
}

function upsertSessionHistoryForChildVariant(
  historyMap: Record<string, ChildVariantSessionHistory[]>,
  params: {
    childVariantId: string;
    week: number;
    dayIdx: number;
    timestamp: number;
    setEntry: {
      setIdx: number;
      weight: string;
      reps: string;
      unit: 'lbs' | 'kg';
      done: boolean;
    };
  }
): void {
  const { childVariantId, week, dayIdx, timestamp, setEntry } = params;
  assertStrictlyBoundToChildVariant(childVariantId);
  if (!Array.isArray(historyMap[childVariantId])) {
    historyMap[childVariantId] = [];
  }
  const list = historyMap[childVariantId];
  let sess = list.find((s) => s.week === week && s.dayIdx === dayIdx);
  if (!sess) {
    sess = {
      childVariantId,
      week,
      dayIdx,
      timestamp,
      sets: []
    };
    list.push(sess);
  } else if (timestamp > sess.timestamp) {
    sess.timestamp = timestamp;
  }
  const existingIdx = sess.sets.findIndex((st) => st.setIdx === setEntry.setIdx);
  if (existingIdx >= 0) {
    sess.sets[existingIdx] = setEntry;
  } else {
    sess.sets.push(setEntry);
    sess.sets.sort((a, b) => a.setIdx - b.setIdx);
  }
}

/**
 * Registers a new isolated Child Variant under an existing Parent Slot without touching
 * the Default Child Variant's media or historical logs.
 */
export function registerChildVariantUnderParentSlot(
  arch: ParentChildArchitectureState,
  input: {
    parentSlotId: string;
    variantSlug: string;
    variantName: string;
    equipmentType: VariantEquipmentType;
    equipmentLabel: string;
    loadMode: VariantLoadMode;
    machinePhoto: string;
    videoUrl: string;
    gymLocation?: string;
    makeActive?: boolean;
    nowIso?: string;
  }
): { updatedArch: ParentChildArchitectureState; createdVariant: ChildVariantRecord } {
  const slot = arch.parentSlotsById[input.parentSlotId];
  if (!slot) {
    throw new Error(`Parent Slot "${input.parentSlotId}" does not exist.`);
  }
  const nowIso = input.nowIso || new Date().toISOString();
  const childVariantId = buildCustomChildVariantId(slot.legacyExerciseId, input.variantSlug);
  assertStrictlyBoundToChildVariant(childVariantId, arch.parentSlotsById);

  const createdVariant: ChildVariantRecord = {
    childVariantId,
    parentSlotId: slot.parentSlotId,
    variantName: input.variantName,
    equipmentType: input.equipmentType,
    equipmentLabel: input.equipmentLabel,
    loadMode: input.loadMode,
    gymLocation: input.gymLocation || 'default',
    isDefaultVariant: false,
    machinePhoto: input.machinePhoto,
    videoUrl: input.videoUrl,
    media: {
      machinePhoto: input.machinePhoto,
      videoUrl: input.videoUrl,
      originalMediaPreserved: true
    },
    createdAt: nowIso,
    updatedAt: nowIso
  };

  const updatedSlot: ParentSlotRecord = {
    ...slot,
    activeChildVariantId: input.makeActive ? childVariantId : slot.activeChildVariantId,
    childVariants: {
      ...slot.childVariants,
      [childVariantId]: createdVariant
    },
    updatedAt: nowIso
  };

  return {
    updatedArch: {
      ...arch,
      parentSlotsById: {
        ...arch.parentSlotsById,
        [slot.parentSlotId]: updatedSlot
      }
    },
    createdVariant
  };
}

/**
 * Logs a set strictly against a `childVariantId` (rejects any `parentSlotId`).
 */
export function logSetForChildVariant(
  arch: ParentChildArchitectureState,
  input: {
    childVariantId: string;
    week: number;
    dayIdx: number;
    setNumber: number;
    weight: string | number;
    reps: string | number;
    unit?: 'lbs' | 'kg';
    done?: boolean;
    rir?: number | null;
    nowIso?: string;
  }
): ParentChildArchitectureState {
  const verifiedChildId = assertStrictlyBoundToChildVariant(input.childVariantId, arch.parentSlotsById);
  const nowIso = input.nowIso || new Date().toISOString();
  const unit: 'lbs' | 'kg' = input.unit === 'kg' ? 'kg' : 'lbs';
  const done = input.done !== undefined ? Boolean(input.done) : true;
  const logKey = buildVariantSetLogKey(input.week, input.dayIdx, verifiedChildId, input.setNumber);

  const nextLogs: Record<string, ChildVariantSetLog> = {
    ...arch.variantWorkoutLogs,
    [logKey]: {
      logKey,
      childVariantId: verifiedChildId,
      week: Math.max(1, Math.floor(Number(input.week) || 1)),
      dayIdx: Math.max(0, Math.floor(Number(input.dayIdx) || 0)),
      setNumber: Math.max(1, Math.floor(Number(input.setNumber) || 1)),
      weight: String(input.weight ?? '0'),
      reps: String(input.reps ?? '0'),
      unit,
      done,
      rir: input.rir ?? null,
      loggedAt: nowIso
    }
  };

  const nextHistory: Record<string, ChildVariantSessionHistory[]> = JSON.parse(
    JSON.stringify(arch.variantHistoryByChildId || {})
  );
  upsertSessionHistoryForChildVariant(nextHistory, {
    childVariantId: verifiedChildId,
    week: Math.max(1, Math.floor(Number(input.week) || 1)),
    dayIdx: Math.max(0, Math.floor(Number(input.dayIdx) || 0)),
    timestamp: Date.parse(nowIso) || Date.now(),
    setEntry: {
      setIdx: Math.max(1, Math.floor(Number(input.setNumber) || 1)),
      weight: String(input.weight ?? '0'),
      reps: String(input.reps ?? '0'),
      unit,
      done
    }
  });

  return {
    ...arch,
    variantWorkoutLogs: nextLogs,
    variantHistoryByChildId: nextHistory
  };
}

/**
 * Retrieves isolated progression history strictly for a single `childVariantId`
 * (rejects any `parentSlotId`).
 */
export function getIsolatedProgressionForChildVariant(
  arch: ParentChildArchitectureState,
  childVariantId: string
): ChildVariantSetLog[] {
  const verifiedChildId = assertStrictlyBoundToChildVariant(childVariantId, arch.parentSlotsById);
  return Object.values(arch.variantWorkoutLogs || {})
    .filter((log) => log.childVariantId === verifiedChildId)
    .sort((a, b) => a.week - b.week || a.dayIdx - b.dayIdx || a.setNumber - b.setNumber);
}
