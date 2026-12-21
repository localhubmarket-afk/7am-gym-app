import {
  CABLE_CRUNCH_FORM_CUE,
  normalizeAbsFrequency,
  normalizeAbsPreference,
  normalizeExperienceLevel,
  normalizeTrainingDaysPerWeek,
  resolveAbsExerciseForWorkout,
  resolveAbsWorkoutDayIndices,
  type OnboardingAbsFrequency,
  type OnboardingAbsPreference,
  type OnboardingExperienceLevel
} from './onboardingPlanGenerator';

export const MAX_IMPORT_RAW_FILE_BYTES = 3 * 1024 * 1024; // Strict 3 MB raw file cap

export const ALLOWED_IMPORT_EXTENSIONS = [
  '.pdf',
  '.docx',
  '.xlsx',
  '.csv',
  '.txt',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp'
] as const;

export type MuscleGroup =
  | 'chest'
  | 'back'
  | 'shoulders'
  | 'quads'
  | 'hamstrings'
  | 'glutes'
  | 'biceps'
  | 'triceps'
  | 'calves'
  | 'core';

export type MovementPattern =
  | 'horizontal_push'
  | 'vertical_push'
  | 'horizontal_pull'
  | 'vertical_pull'
  | 'squat'
  | 'hinge'
  | 'core'
  | 'isolation'
  | 'mobility';

export type PostImportProgressionMode = 'keep_exact' | 'progressive_overload';

export type MissingExerciseField =
  | 'sets'
  | 'reps'
  | 'holdSeconds'
  | 'restSeconds'
  | 'weight';

export interface LibraryExerciseSpec {
  id: string;
  name: string;
  aliases: string[];
  primaryMuscles: MuscleGroup[];
  secondaryMuscles: MuscleGroup[];
  movementPattern: MovementPattern;
  equipType: 'barbell' | 'dumbbell' | 'cable' | 'machine' | 'bodyweight' | 'mobility';
  defaultVideoUrl: string;
  isUnassistedPullUp?: boolean;
  isMobilityOrPhysio?: boolean;
}

export interface ImportedExerciseItem {
  id: string;
  rawName: string;
  name: string;
  matchedLibraryId: string | null;
  matchedLibraryName: string | null;
  matchConfidence: number;
  needsConfirmation: boolean;
  suggestedMatches: string[];
  sets: number | null;
  reps: string | null;
  holdSeconds: number | null;
  restSeconds: number | null;
  weight: number | null;
  weightUnit: 'lbs' | 'kg' | null;
  rir: number | null;
  supersetGroup: string | null;
  notes: string;
  videoUrl: string | null;
  isPhysioOrMobility: boolean;
  missingFields: MissingExerciseField[];
  primaryMuscles: MuscleGroup[];
  secondaryMuscles: MuscleGroup[];
  movementPattern: MovementPattern;
}

export interface ImportedWorkoutDay {
  id: string;
  dayNumber: number;
  title: string;
  focusLabel: string;
  exercises: ImportedExerciseItem[];
}

export interface ImportedMobilityItem {
  id: string;
  rawName: string;
  name: string;
  sets: number | null;
  reps: string | null;
  holdSeconds: number | null;
  frequencyNote: string;
  notes: string;
  videoUrl: string | null;
  isPhysioOrMobility: true;
  missingFields: MissingExerciseField[];
}

export interface ImportedPlanDraft {
  planName: string;
  sourceType: 'pasted_text' | 'uploaded_file';
  sourceFileName: string | null;
  days: ImportedWorkoutDay[];
  mobilityItems: ImportedMobilityItem[];
  warnings: string[];
}

export interface PlanAuditUserTargets {
  daysPerWeek?: number;
  experienceLevel?: OnboardingExperienceLevel | 'easy' | 'medium' | 'hard' | string | null;
  includeAbs?: boolean;
  absPreference?: OnboardingAbsPreference | string | null;
  absFrequency?: OnboardingAbsFrequency | string | null;
}

export type PlanAuditIssueCode =
  | 'beginner_unassisted_pullup'
  | 'missing_abs_goal'
  | 'day_count_mismatch'
  | 'excessive_session_volume'
  | 'duplicate_exercise_same_day'
  | 'missing_pull_balance'
  | 'missing_lower_body_pattern';

export type PlanAuditPatchSpec =
  | {
      kind: 'swap_exercise';
      dayIndex: number;
      exerciseId: string;
      replacementName: string;
      replacementLibraryId: string;
      replacementSets: number;
      replacementReps: string;
      replacementRestSeconds: number;
      replacementNotes: string;
    }
  | {
      kind: 'add_abs_across_week';
      absPreference: OnboardingAbsPreference;
      absFrequency: OnboardingAbsFrequency;
      experienceLevel: OnboardingExperienceLevel;
    }
  | {
      kind: 'align_days_target';
      importedDaysCount: number;
    }
  | {
      kind: 'cap_session_sets';
      dayIndex: number;
      maxSetsPerExercise: number;
    }
  | {
      kind: 'remove_duplicate_exercise';
      dayIndex: number;
      duplicateExerciseId: string;
    }
  | {
      kind: 'append_exercise_to_day';
      dayIndex: number;
      exerciseName: string;
      libraryId: string;
      sets: number;
      reps: string;
      restSeconds: number;
      notes: string;
    };

export interface PlanAuditIssue {
  id: string;
  code: PlanAuditIssueCode;
  severity: 'recommended' | 'info' | 'warning';
  title: string;
  plainExplanation: string;
  fixLabel: string;
  defaultChecked: boolean;
  patch: PlanAuditPatchSpec;
}

export interface PlanAuditReport {
  weeklyMuscleSets: Record<MuscleGroup, number>;
  movementPatternSets: Record<MovementPattern, number>;
  directAbsSetsPerWeek: number;
  importedTrainingDaysCount: number;
  targetTrainingDaysCount: number;
  protectedMobilityItemsCount: number;
  overallSummary: string;
  issues: PlanAuditIssue[];
}

export interface FileValidationResult {
  valid: boolean;
  extension: string;
  errorMessage: string | null;
}

const ALL_MUSCLE_GROUPS: MuscleGroup[] = [
  'chest',
  'back',
  'shoulders',
  'quads',
  'hamstrings',
  'glutes',
  'biceps',
  'triceps',
  'calves',
  'core'
];

const ALL_MOVEMENT_PATTERNS: MovementPattern[] = [
  'horizontal_push',
  'vertical_push',
  'horizontal_pull',
  'vertical_pull',
  'squat',
  'hinge',
  'core',
  'isolation',
  'mobility'
];

export const GYM_EXERCISE_LIBRARY: LibraryExerciseSpec[] = [
  {
    id: 'lib_bb_bench_press',
    name: 'Barbell Flat Bench Press',
    aliases: ['bench press', 'barbell bench press', 'flat bench press', 'bb bench press', 'bb bench'],
    primaryMuscles: ['chest'],
    secondaryMuscles: ['triceps', 'shoulders'],
    movementPattern: 'horizontal_push',
    equipType: 'barbell',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=rT7DgCr-3pg'
  },
  {
    id: 'lib_db_bench_press',
    name: 'Dumbbell Flat Bench Press',
    aliases: ['dumbbell bench press', 'db bench press', 'flat dumbbell press', 'db chest press'],
    primaryMuscles: ['chest'],
    secondaryMuscles: ['triceps', 'shoulders'],
    movementPattern: 'horizontal_push',
    equipType: 'dumbbell',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=VmB1G1K7v94'
  },
  {
    id: 'lib_incline_db_press',
    name: 'Incline Dumbbell Bench Press',
    aliases: ['incline dumbbell press', 'incline db bench', 'incline db press', 'incline bench press'],
    primaryMuscles: ['chest'],
    secondaryMuscles: ['shoulders', 'triceps'],
    movementPattern: 'horizontal_push',
    equipType: 'dumbbell',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=8iPEnn-ltC8'
  },
  {
    id: 'lib_chest_press_machine',
    name: 'Seated Chest Press Machine',
    aliases: ['chest press machine', 'seated chest press', 'machine chest press'],
    primaryMuscles: ['chest'],
    secondaryMuscles: ['triceps', 'shoulders'],
    movementPattern: 'horizontal_push',
    equipType: 'machine',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=xUm0BiZCWlQ'
  },
  {
    id: 'lib_push_up',
    name: 'Push-Up',
    aliases: ['push up', 'push-ups', 'pushups', 'tempo push-ups'],
    primaryMuscles: ['chest'],
    secondaryMuscles: ['triceps', 'shoulders'],
    movementPattern: 'horizontal_push',
    equipType: 'bodyweight',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=IODxDxX7oi4'
  },
  {
    id: 'lib_cable_chest_fly',
    name: 'Cable Chest Fly',
    aliases: ['cable fly', 'cable crossover', 'pec deck', 'pec deck machine fly', 'chest fly', 'dumbbell fly'],
    primaryMuscles: ['chest'],
    secondaryMuscles: ['shoulders'],
    movementPattern: 'isolation',
    equipType: 'cable',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=Iwe6AmxVf7o'
  },
  {
    id: 'lib_overhead_press',
    name: 'Standing Barbell Overhead Press',
    aliases: ['overhead press', 'ohp', 'military press', 'barbell overhead press', 'barbell shoulder press'],
    primaryMuscles: ['shoulders'],
    secondaryMuscles: ['triceps'],
    movementPattern: 'vertical_push',
    equipType: 'barbell',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=2yjwXTZQDDI'
  },
  {
    id: 'lib_db_shoulder_press',
    name: 'Seated Dumbbell Shoulder Press',
    aliases: ['dumbbell shoulder press', 'db shoulder press', 'seated shoulder press', 'shoulder press machine'],
    primaryMuscles: ['shoulders'],
    secondaryMuscles: ['triceps'],
    movementPattern: 'vertical_push',
    equipType: 'dumbbell',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=qEwKCR5JCog'
  },
  {
    id: 'lib_lateral_raise',
    name: 'Lateral Raise',
    aliases: ['dumbbell lateral raise', 'cable lateral raise', 'side lateral raise', 'lat raise'],
    primaryMuscles: ['shoulders'],
    secondaryMuscles: [],
    movementPattern: 'isolation',
    equipType: 'dumbbell',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=3VcKaXpzqRo'
  },
  {
    id: 'lib_overhand_pullup',
    name: 'Overhand Pull-Up',
    aliases: ['pull-up', 'pull-ups', 'pull up', 'pullups', 'overhand pull-ups', 'weighted pull-up', 'chin-up', 'chin-ups', 'chinups'],
    primaryMuscles: ['back'],
    secondaryMuscles: ['biceps'],
    movementPattern: 'vertical_pull',
    equipType: 'bodyweight',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=eGo4IYlbE5g',
    isUnassistedPullUp: true
  },
  {
    id: 'lib_assisted_pullup',
    name: 'Assisted Pull-Up Machine',
    aliases: ['assisted pull-up', 'assisted pull-ups', 'assisted pullup', 'band-assisted pull-up', 'machine assisted pull-up'],
    primaryMuscles: ['back'],
    secondaryMuscles: ['biceps'],
    movementPattern: 'vertical_pull',
    equipType: 'machine',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=wFj808u2HWU',
    isUnassistedPullUp: false
  },
  {
    id: 'lib_lat_pulldown',
    name: 'Lat Pulldown',
    aliases: ['lat pulldown', 'wide-grip lat pulldown', 'cable lat pulldown', 'close-grip lat pulldown', 'pulldown'],
    primaryMuscles: ['back'],
    secondaryMuscles: ['biceps'],
    movementPattern: 'vertical_pull',
    equipType: 'cable',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=CAwf7n6Luuc'
  },
  {
    id: 'lib_seated_cable_row',
    name: 'Seated Cable Row',
    aliases: ['seated cable row', 'cable row', 'low pulley row'],
    primaryMuscles: ['back'],
    secondaryMuscles: ['biceps'],
    movementPattern: 'horizontal_pull',
    equipType: 'cable',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=GZbfZ033f74'
  },
  {
    id: 'lib_barbell_row',
    name: 'Barbell Bent-Over Row',
    aliases: ['barbell row', 'bent over row', 'bent-over row', 'pendlay row', 'bb row'],
    primaryMuscles: ['back'],
    secondaryMuscles: ['biceps'],
    movementPattern: 'horizontal_pull',
    equipType: 'barbell',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=FWJR5Ve8bnQ'
  },
  {
    id: 'lib_db_row',
    name: 'Chest-Supported Dumbbell Row',
    aliases: ['dumbbell row', 'one-arm dumbbell row', 'db row', 'chest-supported row', 'chest supported row machine', 't-bar row'],
    primaryMuscles: ['back'],
    secondaryMuscles: ['biceps'],
    movementPattern: 'horizontal_pull',
    equipType: 'dumbbell',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=kNvy2_9Ji2w'
  },
  {
    id: 'lib_face_pull',
    name: 'Cable Face Pull',
    aliases: ['face pull', 'face pulls', 'rear delt face pull', 'reverse pec deck', 'rear delt fly'],
    primaryMuscles: ['shoulders'],
    secondaryMuscles: ['back'],
    movementPattern: 'horizontal_pull',
    equipType: 'cable',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=rep-qVOkqgk'
  },
  {
    id: 'lib_bb_back_squat',
    name: 'Barbell Back Squat',
    aliases: ['squat', 'back squat', 'barbell squat', 'bb squat', 'front squat', 'barbell front squat'],
    primaryMuscles: ['quads'],
    secondaryMuscles: ['glutes'],
    movementPattern: 'squat',
    equipType: 'barbell',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=ultWZbUMPL8'
  },
  {
    id: 'lib_leg_press',
    name: '45-Degree Leg Press Machine',
    aliases: ['leg press', 'leg press machine', 'hack squat', 'hack squat machine', 'goblet squat', 'dumbbell goblet squat'],
    primaryMuscles: ['quads'],
    secondaryMuscles: ['glutes'],
    movementPattern: 'squat',
    equipType: 'machine',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=IZxyjW7MPJQ'
  },
  {
    id: 'lib_split_squat',
    name: 'Dumbbell Bulgarian Split Squat',
    aliases: ['bulgarian split squat', 'split squat', 'walking lunge', 'lunges', 'reverse lunge', 'step-up'],
    primaryMuscles: ['quads', 'glutes'],
    secondaryMuscles: ['hamstrings'],
    movementPattern: 'squat',
    equipType: 'dumbbell',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=2C-uNgKwPLE'
  },
  {
    id: 'lib_romanian_deadlift',
    name: 'Romanian Deadlift',
    aliases: ['rdl', 'romanian deadlift', 'barbell rdl', 'dumbbell rdl', 'barbell romanian deadlift', 'dumbbell romanian deadlift'],
    primaryMuscles: ['hamstrings'],
    secondaryMuscles: ['glutes', 'back'],
    movementPattern: 'hinge',
    equipType: 'barbell',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=JCXUYuzwNrM'
  },
  {
    id: 'lib_deadlift',
    name: 'Conventional Barbell Deadlift',
    aliases: ['deadlift', 'barbell deadlift', 'conventional deadlift', 'sumo deadlift', 'trap bar deadlift'],
    primaryMuscles: ['hamstrings', 'glutes'],
    secondaryMuscles: ['back', 'quads'],
    movementPattern: 'hinge',
    equipType: 'barbell',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=op9kVnSso6Q'
  },
  {
    id: 'lib_hip_thrust',
    name: 'Barbell Hip Thrust',
    aliases: ['hip thrust', 'glute bridge', 'glute drive', 'hip thrust machine'],
    primaryMuscles: ['glutes'],
    secondaryMuscles: ['hamstrings'],
    movementPattern: 'hinge',
    equipType: 'barbell',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=SEdqd1n0cvg'
  },
  {
    id: 'lib_leg_curl',
    name: 'Seated Leg Curl Machine',
    aliases: ['leg curl', 'seated leg curl', 'lying leg curl', 'hamstring curl'],
    primaryMuscles: ['hamstrings'],
    secondaryMuscles: [],
    movementPattern: 'isolation',
    equipType: 'machine',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=Orxowest56U'
  },
  {
    id: 'lib_leg_extension',
    name: 'Leg Extension Machine',
    aliases: ['leg extension', 'quad extension'],
    primaryMuscles: ['quads'],
    secondaryMuscles: [],
    movementPattern: 'isolation',
    equipType: 'machine',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=YyvSfVjQeL0'
  },
  {
    id: 'lib_calf_raise',
    name: 'Standing Calf Raise Machine',
    aliases: ['calf raise', 'standing calf raise', 'seated calf raise', 'calf press'],
    primaryMuscles: ['calves'],
    secondaryMuscles: [],
    movementPattern: 'isolation',
    equipType: 'machine',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=gwLzBJYoWlI'
  },
  {
    id: 'lib_bicep_curl',
    name: 'Bicep Curl',
    aliases: ['bicep curl', 'dumbbell curl', 'barbell curl', 'ez-bar curl', 'cable bicep curl', 'incline dumbbell curl', 'hammer curl', 'preacher curl'],
    primaryMuscles: ['biceps'],
    secondaryMuscles: [],
    movementPattern: 'isolation',
    equipType: 'dumbbell',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=soxrZlIl35U'
  },
  {
    id: 'lib_tricep_pushdown',
    name: 'Cable Rope Tricep Pushdown',
    aliases: ['tricep pushdown', 'rope pushdown', 'triceps pushdown', 'overhead tricep extension', 'skullcrusher', 'tricep extension', 'tricep dip', 'dips'],
    primaryMuscles: ['triceps'],
    secondaryMuscles: [],
    movementPattern: 'isolation',
    equipType: 'cable',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=2-LAMcpzODU'
  },
  {
    id: 'lib_cable_crunch',
    name: 'Cable Crunch',
    aliases: ['cable crunch', 'cable abdominal crunch', 'kneeling cable crunch', 'ab crunch machine'],
    primaryMuscles: ['core'],
    secondaryMuscles: [],
    movementPattern: 'core',
    equipType: 'cable',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=aBd6T01PBqw'
  },
  {
    id: 'lib_reverse_crunch',
    name: 'Reverse Crunch',
    aliases: ['reverse crunch', 'crunch', 'sit-up', 'bicycle crunch'],
    primaryMuscles: ['core'],
    secondaryMuscles: [],
    movementPattern: 'core',
    equipType: 'bodyweight',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=hyv14e2QDq0'
  },
  {
    id: 'lib_hanging_leg_raise',
    name: 'Hanging Leg Raise',
    aliases: ['hanging leg raise', 'hanging knee raise', 'captain chair leg raise', 'leg raise'],
    primaryMuscles: ['core'],
    secondaryMuscles: [],
    movementPattern: 'core',
    equipType: 'bodyweight',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=hdng3Nm1x_E'
  },
  {
    id: 'lib_plank_dead_bug',
    name: 'Plank / Dead Bug',
    aliases: ['plank', 'dead bug', 'plank / dead bug', 'side plank', 'pallof press', 'bird dog'],
    primaryMuscles: ['core'],
    secondaryMuscles: [],
    movementPattern: 'core',
    equipType: 'bodyweight',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=o4GKiEoYClI'
  },
  {
    id: 'lib_ab_wheel',
    name: 'Ab Wheel Rollout',
    aliases: ['ab wheel', 'ab wheel rollout', 'ab rollout'],
    primaryMuscles: ['core'],
    secondaryMuscles: ['shoulders'],
    movementPattern: 'core',
    equipType: 'bodyweight',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=rqiTPdK1c_I'
  },
  {
    id: 'lib_physio_mobility',
    name: 'Physio / Mobility Stretch',
    aliases: [
      'cat-cow',
      '90/90 hip stretch',
      'couch stretch',
      'thoracic rotation',
      'wall slide',
      'band pull-apart',
      'ankle dorsiflexion',
      'hamstring stretch',
      'hip flexor stretch',
      'foam roll',
      'shoulder external rotation',
      'chin tuck',
      'nerve glide',
      'clamshell'
    ],
    primaryMuscles: [],
    secondaryMuscles: [],
    movementPattern: 'mobility',
    equipType: 'mobility',
    defaultVideoUrl: 'https://www.youtube.com/watch?v=WHE90NWlCKI',
    isMobilityOrPhysio: true
  }
];

/**
 * Strictly validates an imported `videoUrl` so ONLY `http://` or `https://` URLs pass.
 * Rejects `javascript:`, `data:`, `vbscript:`, `file:`, relative strings, or malformed URLs.
 */
export function sanitizeImportedVideoUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  if (/[\s<>'"`]/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

/**
 * Validates raw uploaded file metadata & leading bytes on the client (and server)
 * enforcing the strict 3 MB raw file size cap, allowed extensions, and password-protection checks.
 */
export function validateImportUploadFile(input: {
  fileName: string;
  sizeBytes: number;
  mimeType?: string | null;
  headerBytes?: Uint8Array | null;
}): FileValidationResult {
  const cleanName = String(input.fileName || '').trim();
  const lowerName = cleanName.toLowerCase();
  const dotIdx = lowerName.lastIndexOf('.');
  const ext = dotIdx >= 0 ? lowerName.slice(dotIdx) : '';

  if (!ext || !(ALLOWED_IMPORT_EXTENSIONS as readonly string[]).includes(ext)) {
    return {
      valid: false,
      extension: ext,
      errorMessage:
        'Unsupported file type. Please upload a .pdf, .docx, .xlsx, .csv, .txt, .png, .jpg, or .webp file.'
    };
  }

  const size = Number(input.sizeBytes);
  if (!Number.isFinite(size) || size <= 0) {
    return {
      valid: false,
      extension: ext,
      errorMessage: 'That file is empty. Please choose a file with workout or stretch text.'
    };
  }

  if (size > MAX_IMPORT_RAW_FILE_BYTES) {
    return {
      valid: false,
      extension: ext,
      errorMessage:
        'This file is larger than the 3 MB limit. Please upload a smaller file or paste your plan text directly.'
    };
  }

  if (input.headerBytes && input.headerBytes.length > 0) {
    // 1. Password-protected Office (.docx / .xlsx) uses an OLE Compound File container (D0 CF 11 E0) instead of PK ZIP (50 4B)
    if (
      (ext === '.docx' || ext === '.xlsx') &&
      input.headerBytes.length >= 4 &&
      input.headerBytes[0] === 0xd0 &&
      input.headerBytes[1] === 0xcf &&
      input.headerBytes[2] === 0x11 &&
      input.headerBytes[3] === 0xe0
    ) {
      return {
        valid: false,
        extension: ext,
        errorMessage:
          'This Office file is password-protected. Please remove the password first or copy and paste your plan text.'
      };
    }

    // 2. Password-protected PDF contains `/Encrypt` dictionary marker
    if (ext === '.pdf') {
      const sampleText = new TextDecoder('latin1').decode(
        input.headerBytes.slice(0, Math.min(input.headerBytes.length, 65536))
      );
      if (/\/Encrypt\b/.test(sampleText)) {
        return {
          valid: false,
          extension: ext,
          errorMessage:
            'This PDF is password-protected. Please unlock it first or copy and paste your plan text.'
        };
      }
    }
  }

  return {
    valid: true,
    extension: ext,
    errorMessage: null
  };
}

function normalizeLookupTokens(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s/-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isLikelyPhysioOrMobilityText(rawName: string, rawNotes: string = ''): boolean {
  const combined = `${rawName} ${rawNotes}`.toLowerCase();
  return /\b(physio|physical\s+therapy|rehab|stretch|stretching|mobility|foam\s+roll|90\/90|cat[- ]cow|thoracic|nerve\s+glide|wall\s+slide|chin\s+tuck|ankle\s+rock|dorsiflexion|breathing\s+drill|pelvic\s+tilt)\b/i.test(
    combined
  );
}

export function isUnassistedPullUpByName(rawName: string): boolean {
  const lower = String(rawName || '').toLowerCase();
  if (lower.includes('assisted') || lower.includes('pulldown')) return false;
  return /\b(pull[- ]?ups?|chin[- ]?ups?)\b/i.test(lower);
}

/**
 * Matches a parsed exercise name against 7am Gym's exercise library,
 * flagging low-confidence matches (`needsConfirmation: true`) for user confirmation.
 */
export function matchExerciseAgainstLibrary(
  rawName: string,
  forceMobility: boolean = false
): {
  matchedSpec: LibraryExerciseSpec | null;
  confidence: number;
  needsConfirmation: boolean;
  suggestedMatches: string[];
  inferredPrimaryMuscles: MuscleGroup[];
  inferredSecondaryMuscles: MuscleGroup[];
  inferredPattern: MovementPattern;
} {
  const norm = normalizeLookupTokens(rawName);
  if (forceMobility || isLikelyPhysioOrMobilityText(rawName)) {
    const mobSpec = GYM_EXERCISE_LIBRARY.find((e) => e.isMobilityOrPhysio) || null;
    return {
      matchedSpec: mobSpec,
      confidence: 0.95,
      needsConfirmation: false,
      suggestedMatches: [],
      inferredPrimaryMuscles: [],
      inferredSecondaryMuscles: [],
      inferredPattern: 'mobility'
    };
  }

  if (!norm) {
    return {
      matchedSpec: null,
      confidence: 0,
      needsConfirmation: true,
      suggestedMatches: ['Seated Chest Press Machine', 'Lat Pulldown', '45-Degree Leg Press Machine'],
      inferredPrimaryMuscles: [],
      inferredSecondaryMuscles: [],
      inferredPattern: 'isolation'
    };
  }

  const scored: Array<{ spec: LibraryExerciseSpec; score: number }> = [];
  const inputWords = new Set(norm.split(' ').filter(Boolean));

  for (const spec of GYM_EXERCISE_LIBRARY) {
    if (spec.isMobilityOrPhysio) continue;
    // Prevent Assisted Pull-Up from matching unassisted Pull-Up and vice versa
    const inputIsAssisted = norm.includes('assisted');
    if (spec.isUnassistedPullUp && inputIsAssisted) continue;
    if (spec.id === 'lib_assisted_pullup' && !inputIsAssisted) continue;

    let bestForSpec = 0;
    const candidates = [spec.name, ...spec.aliases];
    for (const alias of candidates) {
      const normAlias = normalizeLookupTokens(alias);
      if (norm === normAlias) {
        bestForSpec = Math.max(bestForSpec, 1.0);
      } else if (norm.includes(normAlias) || normAlias.includes(norm)) {
        const lenRatio =
          Math.min(norm.length, normAlias.length) / Math.max(norm.length, normAlias.length);
        bestForSpec = Math.max(bestForSpec, 0.84 + 0.14 * lenRatio);
      } else {
        const aliasWords = normAlias.split(' ').filter(Boolean);
        if (aliasWords.length > 0) {
          let hits = 0;
          for (const w of aliasWords) {
            if (inputWords.has(w)) hits += 1;
          }
          if (hits > 0) {
            const jaccard =
              hits / new Set([...Array.from(inputWords), ...aliasWords]).size;
            bestForSpec = Math.max(bestForSpec, jaccard);
          }
        }
      }
    }
    if (bestForSpec > 0) {
      scored.push({ spec, score: bestForSpec });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const top = scored[0] || null;
  const suggestions = scored.slice(0, 3).map((item) => item.spec.name);

  if (top && top.score >= 0.8) {
    return {
      matchedSpec: top.spec,
      confidence: Number(top.score.toFixed(2)),
      needsConfirmation: false,
      suggestedMatches: suggestions,
      inferredPrimaryMuscles: [...top.spec.primaryMuscles],
      inferredSecondaryMuscles: [...top.spec.secondaryMuscles],
      inferredPattern: top.spec.movementPattern
    };
  }

  // Fallback keyword inference for custom/uncommon lifts while flagging `needsConfirmation: true`
  const inferredPrimary: MuscleGroup[] = [];
  const inferredSecondary: MuscleGroup[] = [];
  let inferredPattern: MovementPattern = 'isolation';

  if (/\b(chest|pec|bench|push[- ]?up)\b/i.test(norm)) {
    inferredPrimary.push('chest');
    inferredSecondary.push('triceps', 'shoulders');
    inferredPattern = 'horizontal_push';
  } else if (/\b(lat|row|pull|chin|back)\b/i.test(norm)) {
    inferredPrimary.push('back');
    inferredSecondary.push('biceps');
    inferredPattern = /\brow\b/i.test(norm) ? 'horizontal_pull' : 'vertical_pull';
  } else if (/\b(shoulder|delt|overhead|press)\b/i.test(norm)) {
    inferredPrimary.push('shoulders');
    inferredPattern = /\bpress\b/i.test(norm) ? 'vertical_push' : 'isolation';
  } else if (/\b(squat|quad|lunge)\b/i.test(norm)) {
    inferredPrimary.push('quads');
    inferredSecondary.push('glutes');
    inferredPattern = 'squat';
  } else if (/\b(deadlift|rdl|hinge|hamstring|glute|thrust)\b/i.test(norm)) {
    inferredPrimary.push('hamstrings');
    inferredSecondary.push('glutes');
    inferredPattern = 'hinge';
  } else if (/\b(bicep|curl)\b/i.test(norm)) {
    inferredPrimary.push('biceps');
  } else if (/\b(tricep|skull)\b/i.test(norm)) {
    inferredPrimary.push('triceps');
  } else if (/\b(calf|calves)\b/i.test(norm)) {
    inferredPrimary.push('calves');
  } else if (/\b(ab|abs|core|crunch|plank)\b/i.test(norm)) {
    inferredPrimary.push('core');
    inferredPattern = 'core';
  }

  return {
    matchedSpec: top ? top.spec : null,
    confidence: top ? Number(top.score.toFixed(2)) : 0,
    needsConfirmation: true,
    suggestedMatches:
      suggestions.length > 0
        ? suggestions
        : ['Seated Chest Press Machine', 'Lat Pulldown', 'Barbell Back Squat'],
    inferredPrimaryMuscles: top?.spec.primaryMuscles.length
      ? [...top.spec.primaryMuscles]
      : inferredPrimary,
    inferredSecondaryMuscles: top?.spec.primaryMuscles.length
      ? [...top.spec.secondaryMuscles]
      : inferredSecondary,
    inferredPattern: top ? top.spec.movementPattern : inferredPattern
  };
}

function parsePositiveIntOrNull(val: unknown, maxVal: number): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.min(maxVal, Math.round(n));
}

function parsePositiveFloatOrNull(val: unknown, maxVal: number): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.min(maxVal, Math.round(n * 100) / 100);
}

/**
 * Deterministic Zero-Guessing Sanitizer for parsed AI or client plan payloads.
 * Never fabricates missing `sets`, `reps`, `holdSeconds`, `restSeconds`, or `weight`,
 * strictly validates `videoUrl` (`http://` or `https://` only), and separates mobility/physio items.
 */
export function sanitizeAndNormalizeImportedPlan(
  rawPayload: unknown,
  options?: {
    sourceType?: 'pasted_text' | 'uploaded_file';
    sourceFileName?: string | null;
  }
): ImportedPlanDraft {
  const obj =
    rawPayload && typeof rawPayload === 'object' && !Array.isArray(rawPayload)
      ? (rawPayload as Record<string, any>)
      : {};

  const planName =
    String(obj.planName || obj.programName || options?.sourceFileName || 'Imported Plan')
      .trim()
      .slice(0, 80) || 'Imported Plan';

  const rawDays = Array.isArray(obj.days) ? obj.days : [];
  const rawMobility = Array.isArray(obj.mobilityItems) ? obj.mobilityItems : [];
  const warnings: string[] = Array.isArray(obj.warnings)
    ? obj.warnings
        .map((w: unknown) => String(w || '').trim())
        .filter(Boolean)
        .slice(0, 10)
    : [];

  const extractedMobilityFromDays: ImportedMobilityItem[] = [];

  const days: ImportedWorkoutDay[] = [];
  rawDays.slice(0, 7).forEach((rawDay: any, dIdx: number) => {
    if (!rawDay || typeof rawDay !== 'object') return;
    const rawExList = Array.isArray(rawDay.exercises) ? rawDay.exercises : [];
    const normalizedExercises: ImportedExerciseItem[] = [];

    rawExList.slice(0, 25).forEach((rawEx: any, exIdx: number) => {
      if (!rawEx || typeof rawEx !== 'object') return;
      const rawName = String(rawEx.rawName || rawEx.name || '').trim().slice(0, 100);
      if (!rawName) return;

      const notes = String(rawEx.notes || rawEx.cues || '').trim().slice(0, 280);
      const explicitMobility =
        Boolean(rawEx.isPhysioOrMobility) ||
        String(rawEx.category || '').toLowerCase() === 'mobility' ||
        String(rawEx.category || '').toLowerCase() === 'physio' ||
        isLikelyPhysioOrMobilityText(rawName, notes);

      const sets = parsePositiveIntOrNull(rawEx.sets, 20);
      const rawRepsStr =
        typeof rawEx.reps === 'string' || typeof rawEx.reps === 'number'
          ? String(rawEx.reps).trim()
          : '';
      const reps =
        rawRepsStr && rawRepsStr !== '0' && rawRepsStr.toLowerCase() !== 'null'
          ? rawRepsStr.slice(0, 32)
          : null;
      const holdSeconds = parsePositiveIntOrNull(rawEx.holdSeconds, 1800);
      const restSeconds = parsePositiveIntOrNull(rawEx.restSeconds ?? rawEx.rest, 900);
      const weight = parsePositiveFloatOrNull(rawEx.weight, 2500);
      const weightUnit =
        rawEx.weightUnit === 'kg' ? 'kg' : rawEx.weightUnit === 'lbs' ? 'lbs' : null;
      const rir =
        rawEx.rir !== null &&
        rawEx.rir !== undefined &&
        rawEx.rir !== '' &&
        Number.isFinite(Number(rawEx.rir)) &&
        Number(rawEx.rir) >= 0 &&
        Number(rawEx.rir) <= 6
          ? Math.round(Number(rawEx.rir))
          : null;
      const supersetGroup =
        typeof rawEx.supersetGroup === 'string' && rawEx.supersetGroup.trim()
          ? rawEx.supersetGroup.trim().slice(0, 12)
          : null;

      const cleanVideoUrl = sanitizeImportedVideoUrl(rawEx.videoUrl);

      // Zero-Guessing missingFields calculation (never fabricate missing sets, reps/holds, or rest!)
      const missingSet = new Set<MissingExerciseField>();
      const rawMissing = Array.isArray(rawEx.missingFields)
        ? rawEx.missingFields
        : typeof rawEx.missingFieldsCsv === 'string'
          ? rawEx.missingFieldsCsv.split(',')
          : [];
      for (const mf of rawMissing) {
        const token = String(mf || '').trim();
        if (
          token === 'sets' ||
          token === 'reps' ||
          token === 'holdSeconds' ||
          token === 'restSeconds' ||
          token === 'weight'
        ) {
          missingSet.add(token);
        }
      }
      if (sets === null) missingSet.add('sets');
      if (reps === null && holdSeconds === null) {
        missingSet.add(explicitMobility ? 'holdSeconds' : 'reps');
      }
      if (!explicitMobility && restSeconds === null) {
        missingSet.add('restSeconds');
      }

      const libMatch = matchExerciseAgainstLibrary(rawName, explicitMobility);
      const resolvedDisplayName =
        !libMatch.needsConfirmation && libMatch.matchedSpec && !explicitMobility
          ? libMatch.matchedSpec.name
          : rawName;

      normalizedExercises.push({
        id: `imp_d${dIdx + 1}_e${exIdx + 1}`,
        rawName,
        name: resolvedDisplayName,
        matchedLibraryId: libMatch.matchedSpec ? libMatch.matchedSpec.id : null,
        matchedLibraryName: libMatch.matchedSpec ? libMatch.matchedSpec.name : null,
        matchConfidence: libMatch.confidence,
        needsConfirmation: explicitMobility ? false : libMatch.needsConfirmation,
        suggestedMatches: libMatch.suggestedMatches,
        sets,
        reps,
        holdSeconds,
        restSeconds,
        weight,
        weightUnit: weight !== null ? weightUnit || 'lbs' : weightUnit,
        rir,
        supersetGroup,
        notes,
        videoUrl: cleanVideoUrl,
        isPhysioOrMobility: explicitMobility,
        missingFields: Array.from(missingSet),
        primaryMuscles: libMatch.inferredPrimaryMuscles,
        secondaryMuscles: libMatch.inferredSecondaryMuscles,
        movementPattern: libMatch.inferredPattern
      });
    });

    // If a day consists purely of physio/mobility items, move them into `mobilityItems` so workout day count stays accurate
    const hasStrengthExercise = normalizedExercises.some((e) => !e.isPhysioOrMobility);
    if (!hasStrengthExercise && normalizedExercises.length > 0) {
      normalizedExercises.forEach((mEx, mIdx) => {
        extractedMobilityFromDays.push({
          id: `imp_mob_from_d${dIdx + 1}_${mIdx + 1}`,
          rawName: mEx.rawName,
          name: mEx.name,
          sets: mEx.sets,
          reps: mEx.reps,
          holdSeconds: mEx.holdSeconds,
          frequencyNote: String(rawDay.title || 'Daily Mobility / Physio').slice(0, 60),
          notes: mEx.notes,
          videoUrl: mEx.videoUrl,
          isPhysioOrMobility: true,
          missingFields: mEx.missingFields
        });
      });
      return;
    }

    if (normalizedExercises.length > 0) {
      const nextDayNum = days.length + 1;
      days.push({
        id: `imp_day_${nextDayNum}`,
        dayNumber: nextDayNum,
        title:
          String(rawDay.title || rawDay.dayTitle || `Day ${nextDayNum}`).trim().slice(0, 64) ||
          `Day ${nextDayNum}`,
        focusLabel:
          String(rawDay.focusLabel || rawDay.focus || `Workout ${nextDayNum}`)
            .trim()
            .slice(0, 40) || `Workout ${nextDayNum}`,
        exercises: normalizedExercises
      });
    }
  });

  const mobilityItems: ImportedMobilityItem[] = [...extractedMobilityFromDays];
  rawMobility.slice(0, 30).forEach((rawMob: any, idx: number) => {
    if (!rawMob || typeof rawMob !== 'object') return;
    const rawName = String(rawMob.rawName || rawMob.name || '').trim().slice(0, 100);
    if (!rawName) return;
    const sets = parsePositiveIntOrNull(rawMob.sets, 15);
    const rawRepsStr =
      typeof rawMob.reps === 'string' || typeof rawMob.reps === 'number'
        ? String(rawMob.reps).trim()
        : '';
    const reps =
      rawRepsStr && rawRepsStr !== '0' && rawRepsStr.toLowerCase() !== 'null'
        ? rawRepsStr.slice(0, 32)
        : null;
    const holdSeconds = parsePositiveIntOrNull(rawMob.holdSeconds, 1800);
    const missing: MissingExerciseField[] = [];
    if (sets === null) missing.push('sets');
    if (reps === null && holdSeconds === null) missing.push('holdSeconds');

    mobilityItems.push({
      id: `imp_mob_${mobilityItems.length + idx + 1}`,
      rawName,
      name: rawName,
      sets,
      reps,
      holdSeconds,
      frequencyNote: String(rawMob.frequencyNote || rawMob.frequency || 'Daily').trim().slice(0, 60),
      notes: String(rawMob.notes || rawMob.cues || '').trim().slice(0, 280),
      videoUrl: sanitizeImportedVideoUrl(rawMob.videoUrl),
      isPhysioOrMobility: true,
      missingFields: missing
    });
  });

  return {
    planName,
    sourceType: options?.sourceType || 'pasted_text',
    sourceFileName: options?.sourceFileName || null,
    days,
    mobilityItems,
    warnings
  };
}

/**
 * Deterministic Weekly Hard Sets Calculator:
 * - Primary muscle group = `1.0` × sets
 * - Secondary muscle group = `0.5` × sets
 * - Never guesses sets when `sets === null`, and excludes `isPhysioOrMobility` items.
 */
export function computeWeeklyMuscleSetTotals(
  plan: ImportedPlanDraft
): Record<MuscleGroup, number> {
  const totals: Record<MuscleGroup, number> = {
    chest: 0,
    back: 0,
    shoulders: 0,
    quads: 0,
    hamstrings: 0,
    glutes: 0,
    biceps: 0,
    triceps: 0,
    calves: 0,
    core: 0
  };

  for (const day of plan.days || []) {
    for (const ex of day.exercises || []) {
      if (ex.isPhysioOrMobility) continue;
      const sets = typeof ex.sets === 'number' && ex.sets > 0 ? ex.sets : 0;
      if (sets <= 0) continue;

      const seenPrimary = new Set<MuscleGroup>();
      for (const m of ex.primaryMuscles || []) {
        if (ALL_MUSCLE_GROUPS.includes(m) && !seenPrimary.has(m)) {
          seenPrimary.add(m);
          totals[m] += sets * 1.0;
        }
      }
      for (const m of ex.secondaryMuscles || []) {
        if (ALL_MUSCLE_GROUPS.includes(m) && !seenPrimary.has(m)) {
          totals[m] += sets * 0.5;
        }
      }
    }
  }

  for (const m of ALL_MUSCLE_GROUPS) {
    totals[m] = Math.round(totals[m] * 10) / 10;
  }
  return totals;
}

export function computeMovementPatternTotals(
  plan: ImportedPlanDraft
): Record<MovementPattern, number> {
  const totals: Record<MovementPattern, number> = {
    horizontal_push: 0,
    vertical_push: 0,
    horizontal_pull: 0,
    vertical_pull: 0,
    squat: 0,
    hinge: 0,
    core: 0,
    isolation: 0,
    mobility: 0
  };

  for (const day of plan.days || []) {
    for (const ex of day.exercises || []) {
      if (ex.isPhysioOrMobility) {
        totals.mobility += typeof ex.sets === 'number' && ex.sets > 0 ? ex.sets : 1;
        continue;
      }
      const sets = typeof ex.sets === 'number' && ex.sets > 0 ? ex.sets : 0;
      if (sets <= 0) continue;
      const pat = ALL_MOVEMENT_PATTERNS.includes(ex.movementPattern)
        ? ex.movementPattern
        : 'isolation';
      totals[pat] += sets;
    }
  }
  return totals;
}

/**
 * Deterministic Plan Auditor:
 * Evaluates weekly muscle-set volume, movement-pattern balance, and alignment with the user's targets.
 * Safety Boundary: NEVER flags physio/mobility items for removal or modification, and never emits medical diagnoses.
 */
export function auditImportedWorkoutPlan(
  plan: ImportedPlanDraft,
  userTargets: PlanAuditUserTargets = {}
): PlanAuditReport {
  const targetDays = normalizeTrainingDaysPerWeek(userTargets.daysPerWeek, 4);
  const experienceLevel = normalizeExperienceLevel(userTargets.experienceLevel);
  const includeAbs = userTargets.includeAbs !== undefined ? Boolean(userTargets.includeAbs) : true;
  const absPreference = normalizeAbsPreference(userTargets.absPreference);
  const absFrequency = normalizeAbsFrequency(userTargets.absFrequency);

  const weeklyMuscleSets = computeWeeklyMuscleSetTotals(plan);
  const movementPatternSets = computeMovementPatternTotals(plan);
  const directAbsSetsPerWeek = weeklyMuscleSets.core;
  const importedTrainingDaysCount = plan.days.length;

  let protectedMobilityItemsCount = plan.mobilityItems.length;
  for (const d of plan.days) {
    for (const ex of d.exercises) {
      if (ex.isPhysioOrMobility) protectedMobilityItemsCount += 1;
    }
  }

  const issues: PlanAuditIssue[] = [];

  // 1. Target Alignment: Day-count mismatch (only when strength workout days exist)
  if (importedTrainingDaysCount > 0 && importedTrainingDaysCount !== targetDays) {
    issues.push({
      id: 'issue_day_count_mismatch',
      code: 'day_count_mismatch',
      severity: 'info',
      title: `Plan has ${importedTrainingDaysCount} workout day${importedTrainingDaysCount === 1 ? '' : 's'} (your target is ${targetDays} days/week)`,
      plainExplanation: `This imported plan schedules ${importedTrainingDaysCount} workout day${importedTrainingDaysCount === 1 ? '' : 's'}, while your profile target is set to ${targetDays} days per week.`,
      fixLabel: `Update my weekly target to ${importedTrainingDaysCount} day${importedTrainingDaysCount === 1 ? '' : 's'}/week to match this plan`,
      defaultChecked: true,
      patch: {
        kind: 'align_days_target',
        importedDaysCount: importedTrainingDaysCount
      }
    });
  }

  // 2. Target Alignment: Beginner unassisted Pull-Up flag (never touches physio/mobility items)
  if (experienceLevel === 'beginner') {
    plan.days.forEach((day, dIdx) => {
      day.exercises.forEach((ex) => {
        if (ex.isPhysioOrMobility) return;
        if (isUnassistedPullUpByName(ex.name) || isUnassistedPullUpByName(ex.rawName)) {
          issues.push({
            id: `issue_beginner_pullup_d${dIdx + 1}_${ex.id}`,
            code: 'beginner_unassisted_pullup',
            severity: 'recommended',
            title: `Day ${day.dayNumber}: Unassisted ${ex.name} flagged for Beginner level`,
            plainExplanation: `Unassisted pull-ups are very tough when starting out and can stall back volume. Lat Pulldown trains the exact same back muscles with smooth weight steps.`,
            fixLabel: `Swap Day ${day.dayNumber} ${ex.name} to Lat Pulldown (Beginner match)`,
            defaultChecked: true,
            patch: {
              kind: 'swap_exercise',
              dayIndex: dIdx,
              exerciseId: ex.id,
              replacementName: 'Lat Pulldown',
              replacementLibraryId: 'lib_lat_pulldown',
              replacementSets: ex.sets ?? 3,
              replacementReps: ex.reps ?? '10-12',
              replacementRestSeconds: ex.restSeconds ?? 90,
              replacementNotes:
                'Pull the bar smoothly to your upper chest while driving elbows down toward hips.'
            }
          });
        }
      });
    });
  }

  // 3. Target Alignment: Abs / Core goal enabled with 0 direct ab sets
  if (includeAbs && importedTrainingDaysCount > 0 && directAbsSetsPerWeek === 0) {
    const sampleAbs = resolveAbsExerciseForWorkout({
      experienceLevel,
      absPreference,
      absSessionIndex: 0,
      workoutDayNumber: 1
    });
    const freqLabel = absFrequency === 'every_workout' ? 'every workout' : '2x/week';
    const moveLabel = absPreference === 'mix' ? `${sampleAbs.name} mix` : sampleAbs.name;

    issues.push({
      id: 'issue_missing_abs_goal',
      code: 'missing_abs_goal',
      severity: 'recommended',
      title: 'Abs / Core goal is ON, but this plan has 0 direct ab sets',
      plainExplanation: `You enabled dedicated Abs / Core work, and this imported plan currently has 0 direct core sets.`,
      fixLabel: `Add ${moveLabel} (${freqLabel}) at the end of workouts to match your Abs goal`,
      defaultChecked: true,
      patch: {
        kind: 'add_abs_across_week',
        absPreference,
        absFrequency,
        experienceLevel
      }
    });
  }

  // 4. Duplicate non-mobility exercise on the same day
  plan.days.forEach((day, dIdx) => {
    const seen = new Map<string, string>();
    day.exercises.forEach((ex) => {
      if (ex.isPhysioOrMobility) return;
      const key = (ex.matchedLibraryId || ex.name).trim().toLowerCase();
      if (!key) return;
      if (seen.has(key)) {
        issues.push({
          id: `issue_duplicate_d${dIdx + 1}_${ex.id}`,
          code: 'duplicate_exercise_same_day',
          severity: 'warning',
          title: `Day ${day.dayNumber}: Duplicate "${ex.name}" on the same day`,
          plainExplanation: `"${ex.name}" appears more than once in Day ${day.dayNumber}. Removing the duplicate keeps your session focused.`,
          fixLabel: `Remove duplicate "${ex.name}" on Day ${day.dayNumber}`,
          defaultChecked: true,
          patch: {
            kind: 'remove_duplicate_exercise',
            dayIndex: dIdx,
            duplicateExerciseId: ex.id
          }
        });
      } else {
        seen.set(key, ex.id);
      }
    });
  });

  // 5. Excessive per-session hard sets (excludes physio/mobility items!)
  const maxSessionThreshold = experienceLevel === 'beginner' ? 18 : 24;
  plan.days.forEach((day, dIdx) => {
    const sessionStrengthSets = day.exercises
      .filter((ex) => !ex.isPhysioOrMobility)
      .reduce((sum, ex) => sum + (typeof ex.sets === 'number' && ex.sets > 0 ? ex.sets : 0), 0);

    if (sessionStrengthSets > maxSessionThreshold) {
      issues.push({
        id: `issue_excessive_volume_d${dIdx + 1}`,
        code: 'excessive_session_volume',
        severity: 'warning',
        title: `Day ${day.dayNumber} has ${sessionStrengthSets} hard sets (above ${maxSessionThreshold}-set recovery cap)`,
        plainExplanation: `Doing ${sessionStrengthSets} hard lifting sets in one workout can cause heavy fatigue late in the session. Trimming high-set exercises to 3 quality sets improves recovery.`,
        fixLabel: `Trim Day ${day.dayNumber} lifting exercises above 3 sets down to 3 sets (keeps mobility items untouched)`,
        defaultChecked: false,
        patch: {
          kind: 'cap_session_sets',
          dayIndex: dIdx,
          maxSetsPerExercise: 3
        }
      });
    }
  });

  // 6. Movement-pattern balance checks (push without any pull; multi-day plan without any squat/hinge)
  const totalPushSets =
    movementPatternSets.horizontal_push + movementPatternSets.vertical_push;
  const totalPullSets =
    movementPatternSets.horizontal_pull + movementPatternSets.vertical_pull;
  if (totalPushSets >= 3 && totalPullSets === 0 && plan.days.length > 0) {
    issues.push({
      id: 'issue_missing_pull_balance',
      code: 'missing_pull_balance',
      severity: 'recommended',
      title: `Push / Pull imbalance: ${totalPushSets} pushing sets vs 0 pulling sets`,
      plainExplanation: `This plan trains chest or shoulders (${totalPushSets} sets) without any back pulling exercises. Adding a row balances shoulder and back strength.`,
      fixLabel: 'Add Seated Cable Row (3 sets × 10-12 reps) to Day 1 for back balance',
      defaultChecked: true,
      patch: {
        kind: 'append_exercise_to_day',
        dayIndex: 0,
        exerciseName: 'Seated Cable Row',
        libraryId: 'lib_seated_cable_row',
        sets: 3,
        reps: '10-12',
        restSeconds: 90,
        notes: 'Sit tall, pull handle to lower ribs, and squeeze shoulder blades together.'
      }
    });
  }

  const totalLowerCompoundSets = movementPatternSets.squat + movementPatternSets.hinge;
  if (importedTrainingDaysCount >= 2 && totalLowerCompoundSets === 0) {
    const targetDayIdx = Math.min(1, plan.days.length - 1);
    issues.push({
      id: 'issue_missing_lower_body_pattern',
      code: 'missing_lower_body_pattern',
      severity: 'info',
      title: '0 squat or hip-hinge sets detected across multi-day plan',
      plainExplanation:
        'Multi-day plans build more balanced full-body strength when at least one leg compound pattern is included.',
      fixLabel: `Add 45-Degree Leg Press Machine (3 sets × 10-12 reps) to Day ${targetDayIdx + 1}`,
      defaultChecked: false,
      patch: {
        kind: 'append_exercise_to_day',
        dayIndex: targetDayIdx,
        exerciseName: '45-Degree Leg Press Machine',
        libraryId: 'lib_leg_press',
        sets: 3,
        reps: '10-12',
        restSeconds: 90,
        notes: 'Place feet shoulder-width on sled, lower to 90 degrees, and drive up smoothly.'
      }
    });
  }

  const mobilityNote =
    protectedMobilityItemsCount > 0
      ? ` ${protectedMobilityItemsCount} physio/mobility item${protectedMobilityItemsCount === 1 ? ' is' : 's are'} preserved untouched.`
      : '';

  const overallSummary =
    importedTrainingDaysCount === 0 && protectedMobilityItemsCount > 0
      ? `Parsed ${protectedMobilityItemsCount} physio / mobility drill${protectedMobilityItemsCount === 1 ? '' : 's'}. All stretches are kept intact.`
      : issues.length === 0
        ? `Audited ${importedTrainingDaysCount} workout day${importedTrainingDaysCount === 1 ? '' : 's'}: balanced against your profile targets.${mobilityNote}`
        : `Audited ${importedTrainingDaysCount} workout day${importedTrainingDaysCount === 1 ? '' : 's'}: found ${issues.length} optional adjustment${issues.length === 1 ? '' : 's'} you can toggle below.${mobilityNote}`;

  return {
    weeklyMuscleSets,
    movementPatternSets,
    directAbsSetsPerWeek,
    importedTrainingDaysCount,
    targetTrainingDaysCount: targetDays,
    protectedMobilityItemsCount,
    overallSummary,
    issues
  };
}

const FORBIDDEN_MEDICAL_OR_PHYSIO_REMOVAL_RE =
  /\b(diagnos(?:e|is|ed)|prescrib(?:e|ed|ing)|herniat(?:ed|ion)|torn\s+ligament|meniscus\s+tear|rotator\s+cuff\s+tear|stop\s+your\s+physio|remove\s+(?:your\s+)?(?:physio|stretch|mobility)|delete\s+(?:your\s+)?(?:physio|stretch|mobility))\b/i;

/**
 * Overlays concise AI plain-English copy onto deterministic audit findings while strictly
 * blocking clinical diagnoses, medical prescriptions, or suggestions to remove physio/mobility work.
 */
export function sanitizeAiAuditExplanations(
  report: PlanAuditReport,
  aiOverlay?: {
    overallSummary?: string | null;
    issueNotes?: Array<{ issueId?: string; plainExplanation?: string }> | null;
  } | null
): PlanAuditReport {
  if (!aiOverlay || typeof aiOverlay !== 'object') return report;

  let safeSummary = report.overallSummary;
  if (
    typeof aiOverlay.overallSummary === 'string' &&
    aiOverlay.overallSummary.trim() &&
    !FORBIDDEN_MEDICAL_OR_PHYSIO_REMOVAL_RE.test(aiOverlay.overallSummary)
  ) {
    safeSummary = aiOverlay.overallSummary.trim().slice(0, 320);
  }

  const noteMap = new Map<string, string>();
  if (Array.isArray(aiOverlay.issueNotes)) {
    for (const item of aiOverlay.issueNotes) {
      const id = String(item?.issueId || '').trim();
      const text = String(item?.plainExplanation || '').trim();
      if (id && text && !FORBIDDEN_MEDICAL_OR_PHYSIO_REMOVAL_RE.test(text)) {
        noteMap.set(id, text.slice(0, 280));
      }
    }
  }

  return {
    ...report,
    overallSummary: safeSummary,
    issues: report.issues.map((iss) => ({
      ...iss,
      plainExplanation: noteMap.get(iss.id) || iss.plainExplanation
    }))
  };
}

/**
 * Pure Per-Issue Patch Engine:
 * Applies ONLY the fixes whose `issue.id` is present in `selectedIssueIds`.
 * Unchecked issues and all physio/mobility items remain 100% untouched.
 */
export function applySelectedAuditFixes(
  plan: ImportedPlanDraft,
  issues: PlanAuditIssue[],
  selectedIssueIds: Iterable<string>
): {
  patchedPlan: ImportedPlanDraft;
  updatedDaysPerWeekTarget: number | null;
  appliedIssueIds: string[];
} {
  const selectedSet = new Set<string>(Array.from(selectedIssueIds || []));
  const cloned: ImportedPlanDraft = JSON.parse(JSON.stringify(plan));
  let updatedDaysPerWeekTarget: number | null = null;
  const appliedIssueIds: string[] = [];

  for (const issue of issues || []) {
    if (!selectedSet.has(issue.id)) continue;
    const patch = issue.patch;

    if (patch.kind === 'align_days_target') {
      updatedDaysPerWeekTarget = Math.max(2, Math.min(6, patch.importedDaysCount));
      appliedIssueIds.push(issue.id);
      continue;
    }

    if (patch.kind === 'swap_exercise') {
      const targetDay = cloned.days[patch.dayIndex];
      if (!targetDay) continue;
      const exIdx = targetDay.exercises.findIndex(
        (e) => e.id === patch.exerciseId && !e.isPhysioOrMobility
      );
      if (exIdx >= 0) {
        const prev = targetDay.exercises[exIdx];
        const libSpec =
          GYM_EXERCISE_LIBRARY.find((l) => l.id === patch.replacementLibraryId) || null;
        targetDay.exercises[exIdx] = {
          ...prev,
          name: patch.replacementName,
          matchedLibraryId: libSpec ? libSpec.id : patch.replacementLibraryId,
          matchedLibraryName: libSpec ? libSpec.name : patch.replacementName,
          matchConfidence: 1.0,
          needsConfirmation: false,
          sets: patch.replacementSets,
          reps: patch.replacementReps,
          restSeconds: patch.replacementRestSeconds,
          notes: patch.replacementNotes,
          videoUrl: libSpec ? libSpec.defaultVideoUrl : prev.videoUrl,
          missingFields: [],
          primaryMuscles: libSpec ? [...libSpec.primaryMuscles] : ['back'],
          secondaryMuscles: libSpec ? [...libSpec.secondaryMuscles] : ['biceps'],
          movementPattern: libSpec ? libSpec.movementPattern : 'vertical_pull'
        };
        appliedIssueIds.push(issue.id);
      }
      continue;
    }

    if (patch.kind === 'remove_duplicate_exercise') {
      const targetDay = cloned.days[patch.dayIndex];
      if (!targetDay) continue;
      const beforeLen = targetDay.exercises.length;
      targetDay.exercises = targetDay.exercises.filter(
        (e) => e.isPhysioOrMobility || e.id !== patch.duplicateExerciseId
      );
      if (targetDay.exercises.length < beforeLen) {
        appliedIssueIds.push(issue.id);
      }
      continue;
    }

    if (patch.kind === 'cap_session_sets') {
      const targetDay = cloned.days[patch.dayIndex];
      if (!targetDay) continue;
      let changed = false;
      targetDay.exercises = targetDay.exercises.map((ex) => {
        if (ex.isPhysioOrMobility) return ex;
        if (typeof ex.sets === 'number' && ex.sets > patch.maxSetsPerExercise) {
          changed = true;
          return { ...ex, sets: patch.maxSetsPerExercise };
        }
        return ex;
      });
      if (changed) appliedIssueIds.push(issue.id);
      continue;
    }

    if (patch.kind === 'append_exercise_to_day') {
      const targetDay = cloned.days[patch.dayIndex];
      if (!targetDay) continue;
      const libSpec = GYM_EXERCISE_LIBRARY.find((l) => l.id === patch.libraryId) || null;
      targetDay.exercises.push({
        id: `imp_patch_${issue.id}`,
        rawName: patch.exerciseName,
        name: patch.exerciseName,
        matchedLibraryId: libSpec ? libSpec.id : patch.libraryId,
        matchedLibraryName: libSpec ? libSpec.name : patch.exerciseName,
        matchConfidence: 1.0,
        needsConfirmation: false,
        suggestedMatches: [],
        sets: patch.sets,
        reps: patch.reps,
        holdSeconds: null,
        restSeconds: patch.restSeconds,
        weight: null,
        weightUnit: null,
        rir: null,
        supersetGroup: null,
        notes: patch.notes,
        videoUrl: libSpec ? libSpec.defaultVideoUrl : null,
        isPhysioOrMobility: false,
        missingFields: [],
        primaryMuscles: libSpec ? [...libSpec.primaryMuscles] : [],
        secondaryMuscles: libSpec ? [...libSpec.secondaryMuscles] : [],
        movementPattern: libSpec ? libSpec.movementPattern : 'isolation'
      });
      appliedIssueIds.push(issue.id);
      continue;
    }

    if (patch.kind === 'add_abs_across_week') {
      if (cloned.days.length === 0) continue;
      const effectiveDays = normalizeTrainingDaysPerWeek(cloned.days.length, 4);
      const targetIndices = resolveAbsWorkoutDayIndices(
        effectiveDays,
        true,
        patch.absFrequency
      ).filter((idx) => idx < cloned.days.length);
      const indicesToApply = targetIndices.length > 0 ? targetIndices : [0];

      indicesToApply.forEach((dayIdx, sessionIdx) => {
        const day = cloned.days[dayIdx];
        if (!day) return;
        const absEx = resolveAbsExerciseForWorkout({
          experienceLevel: patch.experienceLevel,
          absPreference: patch.absPreference,
          absSessionIndex: sessionIdx,
          workoutDayNumber: dayIdx + 1
        });
        const alreadyHas = day.exercises.some(
          (e) => e.name.toLowerCase() === absEx.name.toLowerCase()
        );
        if (!alreadyHas) {
          day.exercises.push({
            id: absEx.id,
            rawName: absEx.name,
            name: absEx.name,
            matchedLibraryId:
              absEx.name === 'Cable Crunch' ? 'lib_cable_crunch' : 'lib_plank_dead_bug',
            matchedLibraryName: absEx.name,
            matchConfidence: 1.0,
            needsConfirmation: false,
            suggestedMatches: [],
            sets: absEx.sets,
            reps: absEx.reps,
            holdSeconds: null,
            restSeconds: absEx.restSec,
            weight: absEx.defaultWeightLbs > 0 ? absEx.defaultWeightLbs : null,
            weightUnit: absEx.defaultWeightLbs > 0 ? 'lbs' : null,
            rir: null,
            supersetGroup: null,
            notes:
              absEx.name === 'Cable Crunch' ? CABLE_CRUNCH_FORM_CUE : absEx.formCue,
            videoUrl: sanitizeImportedVideoUrl(absEx.videoUrl),
            isPhysioOrMobility: false,
            missingFields: [],
            primaryMuscles: ['core'],
            secondaryMuscles: [],
            movementPattern: 'core'
          });
        }
      });
      appliedIssueIds.push(issue.id);
    }
  }

  return {
    patchedPlan: cloned,
    updatedDaysPerWeekTarget,
    appliedIssueIds
  };
}

export interface PreviousPlanBackupSnapshot {
  backedUpAt: string;
  weekKey: string;
  previousWeekSchedule: any[] | null;
  previousWorkoutPlan: any;
  previousProgramWizardConfig: Record<string, any> | null;
  previousWeeklyWorkoutTarget: number | null;
  previousImportedMobilityItems: ImportedMobilityItem[];
  previousCrunchDays: number[];
}

/**
 * Commits a user-reviewed staged plan into `stateObj` non-destructively:
 * 1. Saves `stateObj.previousPlanBackup` so the user has a 1-tap **Undo Last Import** button.
 * 2. Converts imported workout days into 7am Gym's 7-slot `customDayScheduleByWeek[weekKey]` format
 *    with the chosen `progressionMode` (`keep_exact` vs `progressive_overload`).
 * 3. Preserves and merges any imported physio/mobility stretches into `stateObj.importedMobilityItems`.
 */
export function commitImportedPlanToGymState(options: {
  stateObj: Record<string, any>;
  stagedPlan: ImportedPlanDraft;
  progressionMode: PostImportProgressionMode;
  targetWeek?: number;
  updatedDaysPerWeekTarget?: number | null;
  markOnboardingCompleted?: boolean;
  nowIso?: string;
}): {
  stateObj: Record<string, any>;
  weekSchedule: any[];
  backup: PreviousPlanBackupSnapshot;
} {
  const nowIso = options.nowIso || new Date().toISOString();
  const stateObj = options.stateObj;
  const weekNum = Math.max(
    1,
    Math.floor(
      Number(options.targetWeek || stateObj.selectedWeek || stateObj.currentWeek || 1)
    )
  );
  const weekKey = String(weekNum);

  const existingWeekSched =
    stateObj.customDayScheduleByWeek &&
    Array.isArray(stateObj.customDayScheduleByWeek[weekKey])
      ? JSON.parse(JSON.stringify(stateObj.customDayScheduleByWeek[weekKey]))
      : null;

  const backup: PreviousPlanBackupSnapshot = {
    backedUpAt: nowIso,
    weekKey,
    previousWeekSchedule: existingWeekSched,
    previousWorkoutPlan:
      stateObj.workoutPlan !== undefined
        ? JSON.parse(JSON.stringify(stateObj.workoutPlan))
        : null,
    previousProgramWizardConfig:
      stateObj.programWizardConfig && typeof stateObj.programWizardConfig === 'object'
        ? JSON.parse(JSON.stringify(stateObj.programWizardConfig))
        : null,
    previousWeeklyWorkoutTarget:
      typeof stateObj.weeklyWorkoutTarget === 'number'
        ? stateObj.weeklyWorkoutTarget
        : null,
    previousImportedMobilityItems: Array.isArray(stateObj.importedMobilityItems)
      ? JSON.parse(JSON.stringify(stateObj.importedMobilityItems))
      : [],
    previousCrunchDays: Array.isArray(stateObj.crunchDays)
      ? [...stateObj.crunchDays]
      : []
  };

  stateObj.previousPlanBackup = backup;
  stateObj.planProgressionMode = options.progressionMode;

  let weekSchedule: any[] = existingWeekSched || [];

  if (options.stagedPlan.days.length > 0) {
    const calendarPlacementByCount: Record<number, number[]> = {
      1: [0],
      2: [0, 3],
      3: [0, 2, 4],
      4: [0, 1, 3, 4],
      5: [0, 1, 2, 3, 4],
      6: [0, 1, 2, 3, 4, 5],
      7: [0, 1, 2, 3, 4, 5, 6]
    };
    const workoutCount = Math.min(7, options.stagedPlan.days.length);
    const placements = calendarPlacementByCount[workoutCount] || [0, 1, 2, 3];
    const slotMap = new Map<number, any>();

    options.stagedPlan.days.slice(0, 7).forEach((day, idx) => {
      const calSlot = placements[idx] ?? idx;
      const mappedExercises = day.exercises.map((ex, exIdx) => {
        const safeSets = ex.sets !== null && ex.sets > 0 ? ex.sets : 3;
        const safeReps =
          ex.reps ||
          (ex.holdSeconds !== null && ex.holdSeconds > 0
            ? `${ex.holdSeconds}s hold`
            : '8-12');
        const safeRest =
          ex.restSeconds !== null && ex.restSeconds > 0
            ? ex.restSeconds
            : ex.isPhysioOrMobility
              ? 45
              : 90;
        const cueParts = [
          ex.supersetGroup ? `Superset ${ex.supersetGroup}` : '',
          ex.rir !== null ? `Target RIR ${ex.rir}` : '',
          ex.notes || ''
        ].filter(Boolean);
        const cueText =
          cueParts.join(' • ') ||
          (ex.name === 'Cable Crunch'
            ? CABLE_CRUNCH_FORM_CUE
            : 'Control every rep through a comfortable range of motion.');

        return {
          id: `imp_w${weekNum}_d${idx + 1}_e${exIdx + 1}`,
          name: ex.name,
          sets: safeSets,
          reps: safeReps,
          rest: safeRest,
          restSec: safeRest,
          restTimer: `${safeRest}s`,
          equipType: ex.isPhysioOrMobility ? 'bodyweight' : 'machine',
          equipLabel: ex.isPhysioOrMobility
            ? 'Mobility / Physio'
            : ex.supersetGroup
              ? `Superset ${ex.supersetGroup}`
              : 'Imported',
          defaultWeightLbs: ex.weight !== null && ex.weight > 0 ? ex.weight : 0,
          videoUrl:
            sanitizeImportedVideoUrl(ex.videoUrl) ||
            'https://www.youtube.com/results?search_query=' +
              encodeURIComponent(`${ex.name} proper form`),
          formCue: cueText,
          instructions: cueText,
          notes: cueText,
          isPhysioOrMobility: ex.isPhysioOrMobility,
          isTimedHold: Boolean(ex.holdSeconds !== null && ex.holdSeconds > 0 && !ex.reps),
          isBodyweightRepsOnly: Boolean(
            ex.isPhysioOrMobility ||
              (ex.weight === null &&
                /\b(pull-up|chin-up|push-up|crunch|plank|dead bug|leg raise|rollout)\b/i.test(
                  ex.name
                ) &&
                !/cable|machine|weighted/i.test(ex.name))
          ),
          progressionMode: options.progressionMode,
          lockExactTargets: options.progressionMode === 'keep_exact'
        };
      });

      const lowerCount = day.exercises.filter((e) =>
        e.primaryMuscles.some((m) => m === 'quads' || m === 'hamstrings' || m === 'glutes')
      ).length;

      slotMap.set(calSlot, {
        dayNumber: idx + 1,
        daySub: day.focusLabel.slice(0, 16) || `Day ${idx + 1}`,
        target: day.focusLabel,
        title: day.title,
        subtitle: `${options.stagedPlan.planName} • ${
          options.progressionMode === 'keep_exact'
            ? 'Keep Exact Targets'
            : 'Progressive Overload'
        }`,
        warmupType: lowerCount > day.exercises.length / 2 ? 'lower' : 'upper',
        isRest: false,
        isRestDay: false,
        isWizardGenerated: true,
        isImportedPlan: true,
        progressionMode: options.progressionMode,
        exercises: mappedExercises
      });
    });

    weekSchedule = [];
    let restCounter = 0;
    for (let c = 0; c < 7; c += 1) {
      if (slotMap.has(c)) {
        weekSchedule.push(slotMap.get(c));
      } else {
        weekSchedule.push(restCounter === 0 ? 5 : 6);
        restCounter += 1;
      }
    }

    if (!stateObj.customDayScheduleByWeek || typeof stateObj.customDayScheduleByWeek !== 'object') {
      stateObj.customDayScheduleByWeek = {};
    }
    if (
      !stateObj.manualScheduleOverrideByWeek ||
      typeof stateObj.manualScheduleOverrideByWeek !== 'object'
    ) {
      stateObj.manualScheduleOverrideByWeek = {};
    }
    stateObj.customDayScheduleByWeek[weekKey] = weekSchedule;
    stateObj.manualScheduleOverrideByWeek[weekKey] = true;
    stateObj.workoutPlan = weekSchedule;
    stateObj.crunchDays = [];

    const nextDaysTarget =
      options.updatedDaysPerWeekTarget ??
      Math.max(2, Math.min(6, options.stagedPlan.days.length));
    stateObj.weeklyWorkoutTarget = nextDaysTarget;
    if (stateObj.programWizardConfig && typeof stateObj.programWizardConfig === 'object') {
      stateObj.programWizardConfig = {
        ...stateObj.programWizardConfig,
        daysPerWeek: nextDaysTarget,
        weeklyWorkoutTarget: nextDaysTarget,
        progressionMode: options.progressionMode,
        updatedAt: nowIso
      };
    }
  }

  // Merge or replace imported mobility / physio items (never discarded!)
  const inlineMobilityFromDays: ImportedMobilityItem[] = [];
  options.stagedPlan.days.forEach((d) => {
    d.exercises
      .filter((e) => e.isPhysioOrMobility)
      .forEach((e) => {
        inlineMobilityFromDays.push({
          id: `mob_${e.id}`,
          rawName: e.rawName,
          name: e.name,
          sets: e.sets,
          reps: e.reps,
          holdSeconds: e.holdSeconds,
          frequencyNote: d.title,
          notes: e.notes,
          videoUrl: sanitizeImportedVideoUrl(e.videoUrl),
          isPhysioOrMobility: true,
          missingFields: e.missingFields
        });
      });
  });

  const combinedMobility = [...options.stagedPlan.mobilityItems, ...inlineMobilityFromDays];
  if (combinedMobility.length > 0) {
    stateObj.importedMobilityItems = combinedMobility;
  }

  if (options.markOnboardingCompleted) {
    stateObj.onboardingCompleted = true;
    stateObj.onboardingComplete = true;
    stateObj.userHasCompletedOnboarding = true;
    stateObj.hasCompletedFirstSetup = true;
  }

  stateObj.updatedAt = nowIso;
  stateObj.last_updated = nowIso;

  return {
    stateObj,
    weekSchedule,
    backup
  };
}

/**
 * Restores `stateObj.previousPlanBackup` in one tap and clears the backup slot.
 */
export function undoLastPlanImport(
  stateObj: Record<string, any>,
  nowIso: string = new Date().toISOString()
): { restored: boolean; weekKey: string | null } {
  const backup = stateObj?.previousPlanBackup as PreviousPlanBackupSnapshot | null | undefined;
  if (!backup || typeof backup !== 'object' || !backup.weekKey) {
    return { restored: false, weekKey: null };
  }

  if (!stateObj.customDayScheduleByWeek || typeof stateObj.customDayScheduleByWeek !== 'object') {
    stateObj.customDayScheduleByWeek = {};
  }

  if (Array.isArray(backup.previousWeekSchedule)) {
    stateObj.customDayScheduleByWeek[backup.weekKey] = JSON.parse(
      JSON.stringify(backup.previousWeekSchedule)
    );
  } else {
    delete stateObj.customDayScheduleByWeek[backup.weekKey];
  }

  stateObj.workoutPlan =
    backup.previousWorkoutPlan !== null && backup.previousWorkoutPlan !== undefined
      ? JSON.parse(JSON.stringify(backup.previousWorkoutPlan))
      : null;

  if (backup.previousProgramWizardConfig) {
    stateObj.programWizardConfig = JSON.parse(
      JSON.stringify(backup.previousProgramWizardConfig)
    );
  }
  if (typeof backup.previousWeeklyWorkoutTarget === 'number') {
    stateObj.weeklyWorkoutTarget = backup.previousWeeklyWorkoutTarget;
  }
  stateObj.importedMobilityItems = Array.isArray(backup.previousImportedMobilityItems)
    ? JSON.parse(JSON.stringify(backup.previousImportedMobilityItems))
    : [];
  stateObj.crunchDays = Array.isArray(backup.previousCrunchDays)
    ? [...backup.previousCrunchDays]
    : [];

  stateObj.previousPlanBackup = null;
  stateObj.updatedAt = nowIso;
  stateObj.last_updated = nowIso;

  return { restored: true, weekKey: backup.weekKey };
}
