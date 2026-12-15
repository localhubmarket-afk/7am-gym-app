import type { WizardDifficulty } from './wizardValidation';

export type OnboardingTrainingDays = 2 | 3 | 4 | 5 | 6;
export type OnboardingExperienceLevel = 'beginner' | 'intermediate' | 'advanced';
export type OnboardingAbsPreference =
  | 'cable_crunch'
  | 'bodyweight_flexion'
  | 'core_stability'
  | 'mix';
export type OnboardingAbsFrequency = '2x_week' | 'every_workout';

export const CABLE_CRUNCH_FORM_CUE =
  'Keep hips still; curl ribs toward pelvis instead of sitting back or pulling with your arms.';

export interface OnboardingPlanGeneratorInput {
  daysPerWeek?: number;
  experienceLevel?: OnboardingExperienceLevel | WizardDifficulty | string | null;
  includeAbs?: boolean;
  absPreference?: OnboardingAbsPreference | string | null;
  absFrequency?: OnboardingAbsFrequency | string | null;
  goal?: 'build_muscle' | 'get_stronger' | 'lose_fat' | 'stay_fit' | string | null;
  equipment?: 'full_gym' | 'dumbbells_only' | 'machines_cables' | 'home_bodyweight' | string | null;
  primaryFocus?: string | null;
}

export interface GeneratedPlanExercise {
  id: string;
  name: string;
  sets: number;
  reps: string;
  rest: number;
  restSec: number;
  restTimer: string;
  equipType: string;
  equipLabel: string;
  defaultWeightLbs: number;
  videoUrl: string;
  formCue: string;
  instructions: string;
  notes: string;
  isAbsCore?: boolean;
  isBodyweightRepsOnly?: boolean;
  isTimedHold?: boolean;
}

export interface GeneratedWorkoutDay {
  dayNumber: number;
  daySub: string;
  splitType: string;
  target: string;
  title: string;
  subtitle: string;
  warmupType: 'upper' | 'lower';
  isRest: false;
  isRestDay: false;
  isWizardGenerated: true;
  exercises: GeneratedPlanExercise[];
}

export interface GeneratedOnboardingWorkoutPlan {
  daysPerWeek: OnboardingTrainingDays;
  experienceLevel: OnboardingExperienceLevel;
  difficulty: WizardDifficulty;
  splitName: string;
  includeAbs: boolean;
  absPreference: OnboardingAbsPreference;
  absFrequency: OnboardingAbsFrequency;
  workoutDays: GeneratedWorkoutDay[];
  weekSchedule: Array<GeneratedWorkoutDay | 5 | 6>;
}

interface ExerciseSeed {
  slug: string;
  name: string;
  equipType: 'machine' | 'cable' | 'dumbbell' | 'barbell' | 'bodyweight';
  equipLabel: string;
  defaultWeightLbs: number;
  videoUrl: string;
  cue: string;
  repsOverride?: string;
  isBodyweightRepsOnly?: boolean;
  isTimedHold?: boolean;
}

export function normalizeTrainingDaysPerWeek(
  raw: unknown,
  fallback: OnboardingTrainingDays = 4
): OnboardingTrainingDays {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  const clamped = Math.max(2, Math.min(6, Math.round(n)));
  return clamped as OnboardingTrainingDays;
}

export function normalizeExperienceLevel(raw: unknown): OnboardingExperienceLevel {
  const s = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (s === 'beginner' || s === 'easy' || s === 'novice') {
    return 'beginner';
  }
  if (s === 'advanced' || s === 'hard') {
    return 'advanced';
  }
  return 'intermediate';
}

export function experienceLevelToWizardDifficulty(
  level: OnboardingExperienceLevel | string
): WizardDifficulty {
  const norm = normalizeExperienceLevel(level);
  if (norm === 'beginner') return 'easy';
  if (norm === 'advanced') return 'hard';
  return 'medium';
}

export function formatExperienceLevelLabel(
  level: OnboardingExperienceLevel | string
): 'Beginner' | 'Intermediate' | 'Advanced' {
  const norm = normalizeExperienceLevel(level);
  if (norm === 'beginner') return 'Beginner';
  if (norm === 'advanced') return 'Advanced';
  return 'Intermediate';
}

export function normalizeAbsPreference(raw: unknown): OnboardingAbsPreference {
  const s = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (
    s === 'bodyweight_flexion' ||
    s === 'no_cable' ||
    s.includes('bodyweight flexion') ||
    s.includes('no cable')
  ) {
    return 'bodyweight_flexion';
  }
  if (
    s === 'core_stability' ||
    s === 'back_sensitive' ||
    s.includes('back-sensitive') ||
    s.includes('stability')
  ) {
    return 'core_stability';
  }
  if (s === 'mix' || s === 'mixed') {
    return 'mix';
  }
  return 'cable_crunch';
}

export function normalizeAbsFrequency(raw: unknown): OnboardingAbsFrequency {
  const s = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (
    s === 'every_workout' ||
    s === 'every' ||
    s === 'all' ||
    s === 'daily' ||
    s.includes('every workout')
  ) {
    return 'every_workout';
  }
  return '2x_week';
}

/**
 * Returns true if an exercise is an unassisted Pull-Up / Chin-Up (which must never be
 * assigned to Beginners on Day 1), and false for Assisted Pull-Up or Lat Pulldown.
 */
export function isUnassistedPullUpExercise(
  ex: { id?: string; name?: string } | null | undefined
): boolean {
  if (!ex || typeof ex !== 'object') return false;
  const text = `${String(ex.id || '')} ${String(ex.name || '')}`.toLowerCase();
  if (text.includes('assisted') || text.includes('lat pulldown') || text.includes('pulldown')) {
    return false;
  }
  return /\b(pull[- ]?ups?|chin[- ]?ups?)\b/i.test(text);
}

/**
 * Determines which scheduled workout indices (`0 .. daysPerWeek - 1`) receive
 * dedicated Abs / Core work at the end of the session.
 */
export function resolveAbsWorkoutDayIndices(
  daysPerWeek: OnboardingTrainingDays,
  includeAbs: boolean,
  absFrequency: OnboardingAbsFrequency
): number[] {
  if (!includeAbs) return [];
  if (absFrequency === 'every_workout') {
    return Array.from({ length: daysPerWeek }, (_, idx) => idx);
  }
  // 2x/week: evenly spaced across scheduled training days
  if (daysPerWeek <= 2) {
    return [0, 1];
  }
  const secondIdx = Math.max(1, Math.floor(daysPerWeek / 2));
  return [0, secondIdx];
}

/**
 * Maps the user's Abs / Core preference + experience level to the exact evidence-based core exercise.
 */
export function resolveAbsExerciseForWorkout(options: {
  experienceLevel: OnboardingExperienceLevel;
  absPreference: OnboardingAbsPreference;
  absSessionIndex: number;
  workoutDayNumber: number;
}): GeneratedPlanExercise {
  const level = normalizeExperienceLevel(options.experienceLevel);
  const pref = normalizeAbsPreference(options.absPreference);
  const sets = level === 'advanced' ? 4 : 3;

  let resolvedKind: 'cable_crunch' | 'bodyweight_flexion' | 'core_stability';
  if (pref === 'mix') {
    if (options.absSessionIndex % 2 === 0) {
      resolvedKind = 'cable_crunch';
    } else if (Math.floor(options.absSessionIndex / 2) % 2 === 0) {
      resolvedKind = 'bodyweight_flexion';
    } else {
      resolvedKind = 'core_stability';
    }
  } else {
    resolvedKind = pref;
  }

  if (resolvedKind === 'cable_crunch') {
    return {
      id: `plan_abs_cable_crunch_d${options.workoutDayNumber}`,
      name: 'Cable Crunch',
      sets,
      reps: '10-15',
      rest: 75,
      restSec: 75,
      restTimer: '75s',
      equipType: 'cable',
      equipLabel: 'Cable',
      defaultWeightLbs: level === 'beginner' ? 45 : level === 'advanced' ? 75 : 60,
      videoUrl: 'https://www.youtube.com/watch?v=aBd6T01PBqw',
      formCue: CABLE_CRUNCH_FORM_CUE,
      instructions: CABLE_CRUNCH_FORM_CUE,
      notes: CABLE_CRUNCH_FORM_CUE,
      isAbsCore: true
    };
  }

  if (resolvedKind === 'bodyweight_flexion') {
    if (level === 'beginner') {
      const cue =
        'Curl knees and hips off the bench or floor using your lower abs, then lower slowly without swinging.';
      return {
        id: `plan_abs_reverse_crunch_d${options.workoutDayNumber}`,
        name: 'Reverse Crunch',
        sets,
        reps: '10-15',
        rest: 60,
        restSec: 60,
        restTimer: '60s',
        equipType: 'bodyweight',
        equipLabel: 'Bodyweight',
        defaultWeightLbs: 0,
        videoUrl: 'https://www.youtube.com/watch?v=hyv14e2QDq0',
        formCue: cue,
        instructions: cue,
        notes: cue,
        isAbsCore: true,
        isBodyweightRepsOnly: true
      };
    }
    const cue =
      'Grip the bar firmly, curl your pelvis upward to raise your legs without swinging, and lower slowly.';
    return {
      id: `plan_abs_hanging_leg_raise_d${options.workoutDayNumber}`,
      name: 'Hanging Leg Raise',
      sets,
      reps: '8-12',
      rest: 75,
      restSec: 75,
      restTimer: '75s',
      equipType: 'bodyweight',
      equipLabel: 'Pull-Up Bar',
      defaultWeightLbs: 0,
      videoUrl: 'https://www.youtube.com/watch?v=hdng3Nm1x_E',
      formCue: cue,
      instructions: cue,
      notes: cue,
      isAbsCore: true,
      isBodyweightRepsOnly: true
    };
  }

  // `core_stability`
  if (level === 'beginner') {
    const cue =
      'Press your lower back gently flat, keep ribs tucked down, and breathe steadily with a neutral spine.';
    return {
      id: `plan_abs_plank_dead_bug_d${options.workoutDayNumber}`,
      name: 'Plank / Dead Bug',
      sets,
      reps: '8-10 / side',
      rest: 60,
      restSec: 60,
      restTimer: '60s',
      equipType: 'bodyweight',
      equipLabel: 'Floor Mat',
      defaultWeightLbs: 0,
      videoUrl: 'https://www.youtube.com/watch?v=o4GKiEoYClI',
      formCue: cue,
      instructions: cue,
      notes: cue,
      isAbsCore: true,
      isBodyweightRepsOnly: true
    };
  }

  const cue =
    'Squeeze glutes and brace ribs down as you roll forward only as far as your lower back stays neutral.';
  return {
    id: `plan_abs_ab_wheel_rollout_d${options.workoutDayNumber}`,
    name: 'Ab Wheel Rollout',
    sets,
    reps: '8-12',
    rest: 75,
    restSec: 75,
    restTimer: '75s',
    equipType: 'bodyweight',
    equipLabel: 'Ab Wheel',
    defaultWeightLbs: 0,
    videoUrl: 'https://www.youtube.com/watch?v=rqiTPdK1c_I',
    formCue: cue,
    instructions: cue,
    notes: cue,
    isAbsCore: true,
    isBodyweightRepsOnly: true
  };
}

// Curated exercise library across Beginner, Intermediate, and Advanced tiers (zero duplicates within any day)
const EX_LIBRARY: Record<string, Record<OnboardingExperienceLevel, ExerciseSeed>> = {
  horiz_press_a: {
    beginner: {
      slug: 'chest_press_mach',
      name: 'Seated Chest Press Machine',
      equipType: 'machine',
      equipLabel: 'Machine',
      defaultWeightLbs: 70,
      videoUrl: 'https://www.youtube.com/watch?v=xUm0BiZCWlQ',
      cue: 'Line handles with mid-chest, keep shoulders down, and press smoothly.'
    },
    intermediate: {
      slug: 'db_flat_bench',
      name: 'Dumbbell Flat Bench Press',
      equipType: 'dumbbell',
      equipLabel: 'Dumbbells',
      defaultWeightLbs: 50,
      videoUrl: 'https://www.youtube.com/watch?v=VmB1G1K7v94',
      cue: 'Plant feet firmly, lower dumbbells to mid-chest, and press up with control.'
    },
    advanced: {
      slug: 'bb_bench_press',
      name: 'Barbell Flat Bench Press',
      equipType: 'barbell',
      equipLabel: 'Barbell Compound',
      defaultWeightLbs: 155,
      videoUrl: 'https://www.youtube.com/watch?v=rT7DgCr-3pg',
      cue: 'Plant feet, brace upper back on bench, lower bar to mid-chest, and drive up.'
    }
  },
  incline_press_b: {
    beginner: {
      slug: 'incline_press_mach',
      name: 'Incline Chest Press Machine',
      equipType: 'machine',
      equipLabel: 'Machine',
      defaultWeightLbs: 60,
      videoUrl: 'https://www.youtube.com/watch?v=sqNwDkUU_Ps',
      cue: 'Keep upper back against the pad and press handles upward on an incline path.'
    },
    intermediate: {
      slug: 'incline_db_press',
      name: 'Incline Dumbbell Bench Press',
      equipType: 'dumbbell',
      equipLabel: 'Dumbbells',
      defaultWeightLbs: 45,
      videoUrl: 'https://www.youtube.com/watch?v=8iPEnn-ltC8',
      cue: 'Set bench to 30 degrees, lower dumbbells to upper chest, and press steadily.'
    },
    advanced: {
      slug: 'incline_bb_press',
      name: 'Barbell Incline Bench Press',
      equipType: 'barbell',
      equipLabel: 'Barbell Compound',
      defaultWeightLbs: 135,
      videoUrl: 'https://www.youtube.com/watch?v=SrqOu55lrYU',
      cue: 'Lower bar under control to upper chest on a 30-degree bench and drive straight up.'
    }
  },
  chest_fly: {
    beginner: {
      slug: 'pec_deck_fly',
      name: 'Pec Deck Machine Fly',
      equipType: 'machine',
      equipLabel: 'Machine',
      defaultWeightLbs: 60,
      videoUrl: 'https://www.youtube.com/watch?v=Z57CtFmRMxA',
      cue: 'Keep a soft bend in elbows and bring handles together in front of your chest.'
    },
    intermediate: {
      slug: 'cable_chest_fly',
      name: 'Standing Cable Chest Fly',
      equipType: 'cable',
      equipLabel: 'Cable',
      defaultWeightLbs: 25,
      videoUrl: 'https://www.youtube.com/watch?v=Iwe6AmxVf7o',
      cue: 'Use a staggered stance and sweep handles together in a smooth hug motion.'
    },
    advanced: {
      slug: 'high_low_cable_fly',
      name: 'High-to-Low Cable Chest Fly',
      equipType: 'cable',
      equipLabel: 'Cable',
      defaultWeightLbs: 30,
      videoUrl: 'https://www.youtube.com/watch?v=JfZjng7jAKs',
      cue: 'Brace core in a split stance and squeeze hands down and together in front of hips.'
    }
  },
  vertical_press_a: {
    beginner: {
      slug: 'shoulder_press_mach',
      name: 'Seated Shoulder Press Machine',
      equipType: 'machine',
      equipLabel: 'Machine',
      defaultWeightLbs: 50,
      videoUrl: 'https://www.youtube.com/watch?v=Wqq43dKW1TU',
      cue: 'Keep ribs down against the seat pad and press handles overhead without arching.'
    },
    intermediate: {
      slug: 'seated_db_ohp',
      name: 'Seated Dumbbell Shoulder Press',
      equipType: 'dumbbell',
      equipLabel: 'Dumbbells',
      defaultWeightLbs: 35,
      videoUrl: 'https://www.youtube.com/watch?v=qEwKCR5JCog',
      cue: 'Brace core against the backrest and press dumbbells smoothly overhead.'
    },
    advanced: {
      slug: 'standing_bb_ohp',
      name: 'Standing Barbell Overhead Press',
      equipType: 'barbell',
      equipLabel: 'Barbell Compound',
      defaultWeightLbs: 95,
      videoUrl: 'https://www.youtube.com/watch?v=2yjwXTZQDDI',
      cue: 'Squeeze glutes and abs tightly and press the bar in a straight vertical path.'
    }
  },
  lateral_delt_a: {
    beginner: {
      slug: 'cable_lat_raise',
      name: 'Cable Lateral Raise',
      equipType: 'cable',
      equipLabel: 'Cable',
      defaultWeightLbs: 15,
      videoUrl: 'https://www.youtube.com/watch?v=PPrzBWZDOhA',
      cue: 'Sweep your hand out to shoulder height with a soft elbow and slow lowering.',
      repsOverride: '12-15'
    },
    intermediate: {
      slug: 'db_lat_raise',
      name: 'Dumbbell Lateral Raise',
      equipType: 'dumbbell',
      equipLabel: 'Dumbbells',
      defaultWeightLbs: 15,
      videoUrl: 'https://www.youtube.com/watch?v=3VcKaXpzqRo',
      cue: 'Raise dumbbells out to shoulder level without shrugging your traps.',
      repsOverride: '12-15'
    },
    advanced: {
      slug: 'cable_cuff_lat_raise',
      name: 'Behind-the-Back Cable Lateral Raise',
      equipType: 'cable',
      equipLabel: 'Cable',
      defaultWeightLbs: 20,
      videoUrl: 'https://www.youtube.com/watch?v=1muit9qEctY',
      cue: 'Stand slightly ahead of the pulley and sweep arm out in the scapular plane.',
      repsOverride: '12-15'
    }
  },
  vertical_pull_a: {
    beginner: {
      slug: 'lat_pulldown',
      name: 'Lat Pulldown',
      equipType: 'cable',
      equipLabel: 'Cable',
      defaultWeightLbs: 85,
      videoUrl: 'https://www.youtube.com/watch?v=CAwf7n6Luuc',
      cue: 'Pull the bar smoothly to your upper chest while driving elbows down toward hips.'
    },
    intermediate: {
      slug: 'lat_pulldown',
      name: 'Wide-Grip Lat Pulldown',
      equipType: 'cable',
      equipLabel: 'Cable',
      defaultWeightLbs: 115,
      videoUrl: 'https://www.youtube.com/watch?v=CAwf7n6Luuc',
      cue: 'Lean back slightly and drive elbows down until the bar touches upper chest.'
    },
    advanced: {
      slug: 'weighted_pullup',
      name: 'Overhand Pull-Up',
      equipType: 'bodyweight',
      equipLabel: 'Pull-Up Bar',
      defaultWeightLbs: 0,
      videoUrl: 'https://www.youtube.com/watch?v=eGo4IYlbE5g',
      cue: 'Start from a full hang, pull chest to the bar, and control the descent.',
      isBodyweightRepsOnly: true,
      repsOverride: '6-10'
    }
  },
  vertical_pull_b: {
    beginner: {
      slug: 'assisted_pullup',
      name: 'Assisted Pull-Up Machine',
      equipType: 'machine',
      equipLabel: 'Assisted Machine',
      defaultWeightLbs: 55,
      videoUrl: 'https://www.youtube.com/watch?v=wFj808u2HWU',
      cue: 'Kneel or stand on the assist pad, pull chest up to the handles, and lower slowly.'
    },
    intermediate: {
      slug: 'overhand_pullup',
      name: 'Overhand Pull-Up',
      equipType: 'bodyweight',
      equipLabel: 'Pull-Up Bar',
      defaultWeightLbs: 0,
      videoUrl: 'https://www.youtube.com/watch?v=eGo4IYlbE5g',
      cue: 'Start from a dead hang, drive elbows down, and raise your chin over the bar.',
      isBodyweightRepsOnly: true,
      repsOverride: '6-10'
    },
    advanced: {
      slug: 'neutral_lat_pulldown',
      name: 'Close Neutral-Grip Lat Pulldown',
      equipType: 'cable',
      equipLabel: 'Cable',
      defaultWeightLbs: 135,
      videoUrl: 'https://www.youtube.com/watch?v=CAwf7n6Luuc',
      cue: 'Keep chest tall, pull handles down to sternum, and control the full stretch.'
    }
  },
  horiz_row_a: {
    beginner: {
      slug: 'seated_cable_row',
      name: 'Seated Cable Row',
      equipType: 'cable',
      equipLabel: 'Cable',
      defaultWeightLbs: 85,
      videoUrl: 'https://www.youtube.com/watch?v=GZbfZ033f74',
      cue: 'Sit tall, pull handle to your lower ribs, and squeeze shoulder blades together.'
    },
    intermediate: {
      slug: 'seated_cable_row',
      name: 'Seated Cable Row',
      equipType: 'cable',
      equipLabel: 'Cable',
      defaultWeightLbs: 110,
      videoUrl: 'https://www.youtube.com/watch?v=GZbfZ033f74',
      cue: 'Keep torso steady, row handle to lower ribs, and pause 1 second at contraction.'
    },
    advanced: {
      slug: 'bb_bent_row',
      name: 'Barbell Bent-Over Row',
      equipType: 'barbell',
      equipLabel: 'Barbell Compound',
      defaultWeightLbs: 145,
      videoUrl: 'https://www.youtube.com/watch?v=FWJR5Ve8bnQ',
      cue: 'Hinge to 45 degrees with flat back and row bar cleanly into your lower ribs.'
    }
  },
  horiz_row_b: {
    beginner: {
      slug: 'chest_supported_row_mach',
      name: 'Chest-Supported Row Machine',
      equipType: 'machine',
      equipLabel: 'Machine',
      defaultWeightLbs: 75,
      videoUrl: 'https://www.youtube.com/watch?v=H75im9fAUMc',
      cue: 'Keep your chest glued to the pad and drive elbows straight back.'
    },
    intermediate: {
      slug: 'chest_supported_db_row',
      name: 'Chest-Supported Dumbbell Row',
      equipType: 'dumbbell',
      equipLabel: 'Dumbbells',
      defaultWeightLbs: 45,
      videoUrl: 'https://www.youtube.com/watch?v=kNvy2_9Ji2w',
      cue: 'Brace chest on a 30-degree bench and row dumbbells back toward your hips.'
    },
    advanced: {
      slug: 'pendlay_row',
      name: 'Chest-Supported T-Bar Row',
      equipType: 'machine',
      equipLabel: 'Plate-Loaded',
      defaultWeightLbs: 115,
      videoUrl: 'https://www.youtube.com/watch?v=H75im9fAUMc',
      cue: 'Let protraction stretch your mid-back at the bottom, then row hard and squeeze.'
    }
  },
  rear_delt_pull: {
    beginner: {
      slug: 'cable_face_pull',
      name: 'Cable Face Pull',
      equipType: 'cable',
      equipLabel: 'Cable',
      defaultWeightLbs: 35,
      videoUrl: 'https://www.youtube.com/watch?v=rep-qVOkqgk',
      cue: 'Pull rope toward forehead while rotating thumbs back to work rear delts.',
      repsOverride: '12-15'
    },
    intermediate: {
      slug: 'cable_face_pull',
      name: 'Rear Delt Cable Face Pull',
      equipType: 'cable',
      equipLabel: 'Cable',
      defaultWeightLbs: 45,
      videoUrl: 'https://www.youtube.com/watch?v=rep-qVOkqgk',
      cue: 'Pull rope to eye level with elbows high and pause for 1 second.',
      repsOverride: '12-15'
    },
    advanced: {
      slug: 'reverse_pec_deck',
      name: 'Reverse Pec Deck Rear Delt Fly',
      equipType: 'machine',
      equipLabel: 'Machine',
      defaultWeightLbs: 75,
      videoUrl: 'https://www.youtube.com/watch?v=5YK4bgzXDp0',
      cue: 'Sweep arms wide apart without shrugging shoulders to isolate rear delts.',
      repsOverride: '12-15'
    }
  },
  triceps_a: {
    beginner: {
      slug: 'rope_tricep_pushdown',
      name: 'Cable Rope Tricep Pushdown',
      equipType: 'cable',
      equipLabel: 'Cable',
      defaultWeightLbs: 35,
      videoUrl: 'https://www.youtube.com/watch?v=2-LAMcpzODU',
      cue: 'Pin elbows by your ribs and extend the rope all the way down.'
    },
    intermediate: {
      slug: 'rope_tricep_pushdown',
      name: 'Cable Rope Tricep Pushdown',
      equipType: 'cable',
      equipLabel: 'Cable',
      defaultWeightLbs: 45,
      videoUrl: 'https://www.youtube.com/watch?v=2-LAMcpzODU',
      cue: 'Keep elbows fixed at your sides and spread the rope ends at full lockout.'
    },
    advanced: {
      slug: 'close_grip_bench',
      name: 'Close-Grip Barbell Bench Press',
      equipType: 'barbell',
      equipLabel: 'Barbell Compound',
      defaultWeightLbs: 135,
      videoUrl: 'https://www.youtube.com/watch?v=nEF0bv2FW94',
      cue: 'Grip shoulder-width, keep elbows tucked, and press smoothly to full lockout.'
    }
  },
  triceps_b: {
    beginner: {
      slug: 'overhead_cable_tricep',
      name: 'Overhead Cable Tricep Extension',
      equipType: 'cable',
      equipLabel: 'Cable',
      defaultWeightLbs: 30,
      videoUrl: 'https://www.youtube.com/watch?v=2-LAMcpzODU',
      cue: 'Keep elbows pointed forward and extend forearms overhead for a full stretch.'
    },
    intermediate: {
      slug: 'overhead_cable_tricep',
      name: 'Overhead Cable Tricep Extension',
      equipType: 'cable',
      equipLabel: 'Cable',
      defaultWeightLbs: 40,
      videoUrl: 'https://www.youtube.com/watch?v=2-LAMcpzODU',
      cue: 'Let elbows bend deeply behind your head, then extend cleanly without flaring.'
    },
    advanced: {
      slug: 'weighted_dip',
      name: 'Parallel Bar Tricep Dip',
      equipType: 'bodyweight',
      equipLabel: 'Dip Bars',
      defaultWeightLbs: 0,
      videoUrl: 'https://www.youtube.com/watch?v=2z8JmcrW-As',
      cue: 'Stay upright, lower under control to 90 degrees at elbows, and press to lockout.',
      isBodyweightRepsOnly: true
    }
  },
  biceps_a: {
    beginner: {
      slug: 'cable_bicep_curl',
      name: 'Cable Bicep Curl',
      equipType: 'cable',
      equipLabel: 'Cable',
      defaultWeightLbs: 35,
      videoUrl: 'https://www.youtube.com/watch?v=NFzTWp2qpiE',
      cue: 'Keep elbows pinned at your sides and curl smoothly without leaning back.'
    },
    intermediate: {
      slug: 'incline_db_curl',
      name: 'Incline Dumbbell Curl',
      equipType: 'dumbbell',
      equipLabel: 'Dumbbells',
      defaultWeightLbs: 25,
      videoUrl: 'https://www.youtube.com/watch?v=soxrZlIl35U',
      cue: 'Let arms hang behind torso on an incline bench and curl without swinging elbows.'
    },
    advanced: {
      slug: 'ez_bar_curl',
      name: 'EZ-Bar Bicep Curl',
      equipType: 'barbell',
      equipLabel: 'EZ-Bar',
      defaultWeightLbs: 75,
      videoUrl: 'https://www.youtube.com/watch?v=kwG2ipFRgfo',
      cue: 'Stand tall, curl bar to shoulder height, and lower slowly over 3 seconds.'
    }
  },
  biceps_b: {
    beginner: {
      slug: 'db_hammer_curl',
      name: 'Dumbbell Hammer Curl',
      equipType: 'dumbbell',
      equipLabel: 'Dumbbells',
      defaultWeightLbs: 20,
      videoUrl: 'https://www.youtube.com/watch?v=zC3nLlEvin4',
      cue: 'Keep palms facing each other and curl smoothly with steady elbows.'
    },
    intermediate: {
      slug: 'db_hammer_curl',
      name: 'Dumbbell Hammer Curl',
      equipType: 'dumbbell',
      equipLabel: 'Dumbbells',
      defaultWeightLbs: 30,
      videoUrl: 'https://www.youtube.com/watch?v=zC3nLlEvin4',
      cue: 'Curl dumbbells with neutral palms and lower under full control.'
    },
    advanced: {
      slug: 'preacher_curl',
      name: 'Machine Preacher Curl',
      equipType: 'machine',
      equipLabel: 'Machine',
      defaultWeightLbs: 65,
      videoUrl: 'https://www.youtube.com/watch?v=fIWP-FRFNU0',
      cue: 'Keep upper arms flat on the preacher pad through the entire stretch and curl.'
    }
  },
  quad_compound_a: {
    beginner: {
      slug: 'leg_press_45',
      name: '45-Degree Leg Press Machine',
      equipType: 'machine',
      equipLabel: 'Machine',
      defaultWeightLbs: 140,
      videoUrl: 'https://www.youtube.com/watch?v=IZxyjW7MPJQ',
      cue: 'Place feet shoulder-width on sled, lower to 90 degrees, and press through mid-foot.'
    },
    intermediate: {
      slug: 'bb_back_squat',
      name: 'Barbell Back Squat',
      equipType: 'barbell',
      equipLabel: 'Barbell Compound',
      defaultWeightLbs: 155,
      videoUrl: 'https://www.youtube.com/watch?v=ultWZbUMPL8',
      cue: 'Brace core, sit down between hips to parallel, and drive smoothly back up.'
    },
    advanced: {
      slug: 'bb_back_squat',
      name: 'Barbell Back Squat',
      equipType: 'barbell',
      equipLabel: 'Barbell Compound',
      defaultWeightLbs: 205,
      videoUrl: 'https://www.youtube.com/watch?v=ultWZbUMPL8',
      cue: 'Take a full 360-degree brace, descend under control, and drive up powerfully.'
    }
  },
  quad_compound_b: {
    beginner: {
      slug: 'goblet_squat',
      name: 'Dumbbell Goblet Squat',
      equipType: 'dumbbell',
      equipLabel: 'Dumbbell',
      defaultWeightLbs: 35,
      videoUrl: 'https://www.youtube.com/watch?v=MeIiIdhvXT4',
      cue: 'Hold dumbbell close to chest, keep torso tall, and squat comfortably between knees.'
    },
    intermediate: {
      slug: 'hack_squat',
      name: 'Hack Squat Machine',
      equipType: 'machine',
      equipLabel: 'Machine',
      defaultWeightLbs: 140,
      videoUrl: 'https://www.youtube.com/watch?v=0tn5K9NlCfo',
      cue: 'Keep lower back pressed against pad and lower deeply before driving through heels.'
    },
    advanced: {
      slug: 'front_squat',
      name: 'Barbell Front Squat',
      equipType: 'barbell',
      equipLabel: 'Barbell Compound',
      defaultWeightLbs: 145,
      videoUrl: 'https://www.youtube.com/watch?v=m4ytaCJZpl0',
      cue: 'Keep elbows high, chest upright, and drive straight out of the bottom.'
    }
  },
  hinge_a: {
    beginner: {
      slug: 'db_rdl',
      name: 'Dumbbell Romanian Deadlift',
      equipType: 'dumbbell',
      equipLabel: 'Dumbbells',
      defaultWeightLbs: 35,
      videoUrl: 'https://www.youtube.com/watch?v=7j-2w4-P14I',
      cue: 'Push hips straight back with soft knees until hamstrings stretch, then stand tall.'
    },
    intermediate: {
      slug: 'bb_rdl',
      name: 'Barbell Romanian Deadlift',
      equipType: 'barbell',
      equipLabel: 'Barbell Compound',
      defaultWeightLbs: 135,
      videoUrl: 'https://www.youtube.com/watch?v=JCXUYuzwNrM',
      cue: 'Slide bar close down your thighs with a flat back and drive hips forward.'
    },
    advanced: {
      slug: 'bb_rdl',
      name: 'Barbell Romanian Deadlift',
      equipType: 'barbell',
      equipLabel: 'Barbell Compound',
      defaultWeightLbs: 175,
      videoUrl: 'https://www.youtube.com/watch?v=JCXUYuzwNrM',
      cue: 'Keep lats tight, hinge hips back for a deep hamstring stretch, and lock out.'
    }
  },
  hinge_b: {
    beginner: {
      slug: 'glute_bridge_mach',
      name: 'Hip Thrust / Glute Drive Machine',
      equipType: 'machine',
      equipLabel: 'Machine',
      defaultWeightLbs: 95,
      videoUrl: 'https://www.youtube.com/watch?v=SEdqd1n0cvg',
      cue: 'Tuck chin slightly, drive through heels, and pause 1 second with glutes squeezed.'
    },
    intermediate: {
      slug: 'bb_hip_thrust',
      name: 'Barbell Hip Thrust',
      equipType: 'barbell',
      equipLabel: 'Barbell Compound',
      defaultWeightLbs: 145,
      videoUrl: 'https://www.youtube.com/watch?v=SEdqd1n0cvg',
      cue: 'Pivot upper back on bench, keep ribs down, and squeeze glutes at full hip extension.'
    },
    advanced: {
      slug: 'conv_deadlift',
      name: 'Conventional Barbell Deadlift',
      equipType: 'barbell',
      equipLabel: 'Barbell Compound',
      defaultWeightLbs: 225,
      videoUrl: 'https://www.youtube.com/watch?v=op9kVnSso6Q',
      cue: 'Set bar over mid-foot, pull slack out of bar, push floor away, and stand tall.',
      repsOverride: '5-6'
    }
  },
  hamstring_curl: {
    beginner: {
      slug: 'seated_leg_curl',
      name: 'Seated Leg Curl Machine',
      equipType: 'machine',
      equipLabel: 'Machine',
      defaultWeightLbs: 70,
      videoUrl: 'https://www.youtube.com/watch?v=Orxowest56U',
      cue: 'Lock lap pad snugly over thighs and curl heels smoothly under the seat.'
    },
    intermediate: {
      slug: 'seated_leg_curl',
      name: 'Seated Leg Curl Machine',
      equipType: 'machine',
      equipLabel: 'Machine',
      defaultWeightLbs: 90,
      videoUrl: 'https://www.youtube.com/watch?v=Orxowest56U',
      cue: 'Lean slightly forward at the hips for full hamstring stretch and control every rep.'
    },
    advanced: {
      slug: 'lying_leg_curl',
      name: 'Lying Leg Curl Machine',
      equipType: 'machine',
      equipLabel: 'Machine',
      defaultWeightLbs: 95,
      videoUrl: 'https://www.youtube.com/watch?v=1Tq3QdYUuHs',
      cue: 'Keep hips pressed flat into the bench pad while curling heels up cleanly.'
    }
  },
  quad_iso_or_lunge: {
    beginner: {
      slug: 'leg_extension',
      name: 'Leg Extension Machine',
      equipType: 'machine',
      equipLabel: 'Machine',
      defaultWeightLbs: 75,
      videoUrl: 'https://www.youtube.com/watch?v=YyvSfVjQeL0',
      cue: 'Align knees with the machine pivot and pause 1 second at the top squeeze.'
    },
    intermediate: {
      slug: 'leg_extension',
      name: 'Leg Extension Machine',
      equipType: 'machine',
      equipLabel: 'Machine',
      defaultWeightLbs: 95,
      videoUrl: 'https://www.youtube.com/watch?v=YyvSfVjQeL0',
      cue: 'Squeeze quads hard at the top and lower the pad slowly over 2-3 seconds.'
    },
    advanced: {
      slug: 'leg_extension',
      name: 'Single-Pause Leg Extension Machine',
      equipType: 'machine',
      equipLabel: 'Machine',
      defaultWeightLbs: 115,
      videoUrl: 'https://www.youtube.com/watch?v=YyvSfVjQeL0',
      cue: 'Hold 1 full second at peak quad contraction and control the full eccentric.'
    }
  },
  unilateral_leg: {
    beginner: {
      slug: 'step_up_or_abduction',
      name: 'Hip Abduction Machine',
      equipType: 'machine',
      equipLabel: 'Machine',
      defaultWeightLbs: 80,
      videoUrl: 'https://www.youtube.com/watch?v=G_8LItOiZ0Q',
      cue: 'Sit tall and press knees outward smoothly, pausing briefly at full range.'
    },
    intermediate: {
      slug: 'bulgarian_split_squat',
      name: 'Dumbbell Bulgarian Split Squat',
      equipType: 'dumbbell',
      equipLabel: 'Dumbbells',
      defaultWeightLbs: 30,
      videoUrl: 'https://www.youtube.com/watch?v=2C-uNgKwPLE',
      cue: 'Lower back knee under control and drive up smoothly through your front foot.'
    },
    advanced: {
      slug: 'bulgarian_split_squat',
      name: 'Dumbbell Bulgarian Split Squat',
      equipType: 'dumbbell',
      equipLabel: 'Dumbbells',
      defaultWeightLbs: 45,
      videoUrl: 'https://www.youtube.com/watch?v=2C-uNgKwPLE',
      cue: 'Lean torso slightly forward and sink into full front-hip depth on every rep.'
    }
  },
  calves_a: {
    beginner: {
      slug: 'seated_calf_raise',
      name: 'Seated Calf Raise Machine',
      equipType: 'machine',
      equipLabel: 'Machine',
      defaultWeightLbs: 65,
      videoUrl: 'https://www.youtube.com/watch?v=JbyjNymZOt0',
      cue: 'Pause 1 second in the bottom stretch before pressing all the way onto your toes.',
      repsOverride: '12-15'
    },
    intermediate: {
      slug: 'standing_calf_raise',
      name: 'Standing Calf Raise Machine',
      equipType: 'machine',
      equipLabel: 'Machine',
      defaultWeightLbs: 115,
      videoUrl: 'https://www.youtube.com/watch?v=gwLzBJYoWlI',
      cue: 'Keep knees straight, pause 1 second at bottom stretch, and press high onto toes.',
      repsOverride: '12-15'
    },
    advanced: {
      slug: 'standing_calf_raise',
      name: 'Standing Calf Raise Machine',
      equipType: 'machine',
      equipLabel: 'Machine',
      defaultWeightLbs: 145,
      videoUrl: 'https://www.youtube.com/watch?v=gwLzBJYoWlI',
      cue: 'Use a 2-second pause in the bottom ankle stretch to maximize calf growth.',
      repsOverride: '10-15'
    }
  },
  calves_b: {
    beginner: {
      slug: 'leg_press_calf_press',
      name: 'Leg Press Calf Raise',
      equipType: 'machine',
      equipLabel: 'Machine',
      defaultWeightLbs: 110,
      videoUrl: 'https://www.youtube.com/watch?v=gwLzBJYoWlI',
      cue: 'Place balls of feet on lower sled edge and press smoothly through ankles.',
      repsOverride: '12-15'
    },
    intermediate: {
      slug: 'seated_calf_raise',
      name: 'Seated Calf Raise Machine',
      equipType: 'machine',
      equipLabel: 'Machine',
      defaultWeightLbs: 85,
      videoUrl: 'https://www.youtube.com/watch?v=JbyjNymZOt0',
      cue: 'Lower heels into a full stretch and pause 1 second at the top.',
      repsOverride: '12-15'
    },
    advanced: {
      slug: 'seated_calf_raise',
      name: 'Seated Calf Raise Machine',
      equipType: 'machine',
      equipLabel: 'Machine',
      defaultWeightLbs: 105,
      videoUrl: 'https://www.youtube.com/watch?v=JbyjNymZOt0',
      cue: 'Control every inch and avoid bouncing out of the bottom stretch.',
      repsOverride: '12-15'
    }
  }
};

interface DayBlueprint {
  daySub: string;
  splitType: string;
  titleBase: string;
  subtitleBase: string;
  warmupType: 'upper' | 'lower';
  slots: Array<keyof typeof EX_LIBRARY>;
}

const SPLIT_BLUEPRINTS: Record<
  OnboardingTrainingDays,
  { splitName: string; calendarSlots: number[]; days: DayBlueprint[] }
> = {
  2: {
    splitName: '2-Day Full Body',
    calendarSlots: [0, 3],
    days: [
      {
        daySub: 'Full Body A',
        splitType: 'Full Body',
        titleBase: 'Full Body A • Squat, Push & Lat Pull',
        subtitleBase: 'Balanced full-body compound session',
        warmupType: 'lower',
        slots: ['quad_compound_a', 'horiz_press_a', 'vertical_pull_a', 'hamstring_curl', 'lateral_delt_a']
      },
      {
        daySub: 'Full Body B',
        splitType: 'Full Body',
        titleBase: 'Full Body B • Hinge, Incline & Row',
        subtitleBase: 'Posterior chain, upper chest, and back thickness',
        warmupType: 'lower',
        slots: ['hinge_a', 'incline_press_b', 'horiz_row_a', 'vertical_pull_b', 'biceps_a']
      }
    ]
  },
  3: {
    splitName: '3-Day Full Body',
    calendarSlots: [0, 2, 4],
    days: [
      {
        daySub: 'Full Body A',
        splitType: 'Full Body',
        titleBase: 'Full Body A • Squat, Press & Lat Pull',
        subtitleBase: 'Quads, chest, lats, and side delts',
        warmupType: 'lower',
        slots: ['quad_compound_a', 'horiz_press_a', 'vertical_pull_a', 'hamstring_curl', 'lateral_delt_a']
      },
      {
        daySub: 'Full Body B',
        splitType: 'Full Body',
        titleBase: 'Full Body B • Hinge, Incline & Vertical Pull',
        subtitleBase: 'Hamstrings, upper chest, back, and triceps',
        warmupType: 'lower',
        slots: ['hinge_a', 'incline_press_b', 'vertical_pull_b', 'quad_iso_or_lunge', 'triceps_a']
      },
      {
        daySub: 'Full Body C',
        splitType: 'Full Body',
        titleBase: 'Full Body C • Legs, Shoulders & Row',
        subtitleBase: 'Glutes, shoulders, mid-back, and biceps',
        warmupType: 'upper',
        slots: ['quad_compound_b', 'vertical_press_a', 'horiz_row_b', 'calves_a', 'biceps_a']
      }
    ]
  },
  4: {
    splitName: '4-Day Upper / Lower',
    calendarSlots: [0, 1, 3, 4],
    days: [
      {
        daySub: 'Upper A',
        splitType: 'Upper / Lower',
        titleBase: 'Upper Body A • Chest, Back & Shoulders',
        subtitleBase: 'Horizontal press, row, lats, and triceps',
        warmupType: 'upper',
        slots: ['horiz_press_a', 'horiz_row_a', 'vertical_press_a', 'vertical_pull_a', 'triceps_a']
      },
      {
        daySub: 'Lower A',
        splitType: 'Upper / Lower',
        titleBase: 'Lower Body A • Quads, Hamstrings & Calves',
        subtitleBase: 'Squat pattern, hinge, quad isolation, and calves',
        warmupType: 'lower',
        slots: ['quad_compound_a', 'hinge_a', 'quad_iso_or_lunge', 'hamstring_curl', 'calves_a']
      },
      {
        daySub: 'Upper B',
        splitType: 'Upper / Lower',
        titleBase: 'Upper Body B • Incline, Vertical Pull & Arms',
        subtitleBase: 'Upper chest, vertical pull, rear delts, and biceps',
        warmupType: 'upper',
        slots: ['incline_press_b', 'vertical_pull_b', 'horiz_row_b', 'lateral_delt_a', 'biceps_a']
      },
      {
        daySub: 'Lower B',
        splitType: 'Upper / Lower',
        titleBase: 'Lower Body B • Glutes, Legs & Unilateral',
        subtitleBase: 'Secondary squat, hip thrust/hinge, split squat, and calves',
        warmupType: 'lower',
        slots: ['quad_compound_b', 'hinge_b', 'unilateral_leg', 'hamstring_curl', 'calves_b']
      }
    ]
  },
  5: {
    splitName: '5-Day Upper / Lower / Push / Pull / Legs',
    calendarSlots: [0, 1, 2, 3, 4],
    days: [
      {
        daySub: 'Upper',
        splitType: 'Upper / Lower / PPL',
        titleBase: 'Day 1 • Upper Body (Push & Pull)',
        subtitleBase: 'Balanced chest, back, shoulders, and lats',
        warmupType: 'upper',
        slots: ['horiz_press_a', 'horiz_row_a', 'vertical_press_a', 'vertical_pull_a', 'lateral_delt_a']
      },
      {
        daySub: 'Lower',
        splitType: 'Upper / Lower / PPL',
        titleBase: 'Day 2 • Lower Body (Quads & Hinge)',
        subtitleBase: 'Primary squat, RDL, quad isolation, and calves',
        warmupType: 'lower',
        slots: ['quad_compound_a', 'hinge_a', 'quad_iso_or_lunge', 'hamstring_curl', 'calves_a']
      },
      {
        daySub: 'Push',
        splitType: 'Upper / Lower / PPL',
        titleBase: 'Day 3 • Push (Chest, Shoulders & Triceps)',
        subtitleBase: 'Incline press, chest fly, side delts, and triceps',
        warmupType: 'upper',
        slots: ['incline_press_b', 'chest_fly', 'lateral_delt_a', 'triceps_a', 'triceps_b']
      },
      {
        daySub: 'Pull',
        splitType: 'Upper / Lower / PPL',
        titleBase: 'Day 4 • Pull (Back, Rear Delts & Biceps)',
        subtitleBase: 'Vertical pull, supported row, rear delts, and biceps',
        warmupType: 'upper',
        slots: ['vertical_pull_b', 'horiz_row_b', 'rear_delt_pull', 'biceps_a', 'biceps_b']
      },
      {
        daySub: 'Legs',
        splitType: 'Upper / Lower / PPL',
        titleBase: 'Day 5 • Legs & Glutes',
        subtitleBase: 'Secondary squat, hip drive, unilateral leg, and calves',
        warmupType: 'lower',
        slots: ['quad_compound_b', 'hinge_b', 'unilateral_leg', 'hamstring_curl', 'calves_b']
      }
    ]
  },
  6: {
    splitName: '6-Day Push / Pull / Legs',
    calendarSlots: [0, 1, 2, 3, 4, 5],
    days: [
      {
        daySub: 'Push A',
        splitType: 'Push / Pull / Legs',
        titleBase: 'Day 1 • Push A (Chest, Shoulders & Triceps)',
        subtitleBase: 'Horizontal press, shoulder press, fly, and pushdowns',
        warmupType: 'upper',
        slots: ['horiz_press_a', 'vertical_press_a', 'chest_fly', 'lateral_delt_a', 'triceps_a']
      },
      {
        daySub: 'Pull A',
        splitType: 'Push / Pull / Legs',
        titleBase: 'Day 2 • Pull A (Lats, Row & Biceps)',
        subtitleBase: 'Lat pulldown/pull-ups, horizontal row, rear delts, and curls',
        warmupType: 'upper',
        slots: ['vertical_pull_a', 'horiz_row_a', 'rear_delt_pull', 'biceps_a', 'biceps_b']
      },
      {
        daySub: 'Legs A',
        splitType: 'Push / Pull / Legs',
        titleBase: 'Day 3 • Legs A (Quad & Hamstring Focus)',
        subtitleBase: 'Primary squat, RDL, leg extension, leg curl, and calves',
        warmupType: 'lower',
        slots: ['quad_compound_a', 'hinge_a', 'quad_iso_or_lunge', 'hamstring_curl', 'calves_a']
      },
      {
        daySub: 'Push B',
        splitType: 'Push / Pull / Legs',
        titleBase: 'Day 4 • Push B (Incline, Delts & Overhead Triceps)',
        subtitleBase: 'Incline press, chest fly, lateral raise, and triceps',
        warmupType: 'upper',
        slots: ['incline_press_b', 'chest_fly', 'lateral_delt_a', 'triceps_b', 'triceps_a']
      },
      {
        daySub: 'Pull B',
        splitType: 'Push / Pull / Legs',
        titleBase: 'Day 5 • Pull B (Vertical Pull, Mid-Back & Biceps)',
        subtitleBase: 'Vertical pull variation, chest-supported row, and curls',
        warmupType: 'upper',
        slots: ['vertical_pull_b', 'horiz_row_b', 'rear_delt_pull', 'biceps_b', 'biceps_a']
      },
      {
        daySub: 'Legs B',
        splitType: 'Push / Pull / Legs',
        titleBase: 'Day 6 • Legs B (Glutes, Unilateral & Calves)',
        subtitleBase: 'Secondary squat, hip thrust/deadlift, split squat, and calves',
        warmupType: 'lower',
        slots: ['quad_compound_b', 'hinge_b', 'unilateral_leg', 'hamstring_curl', 'calves_b']
      }
    ]
  }
};

function resolveRepRangeForGoalAndLevel(
  goal: string | null | undefined,
  level: OnboardingExperienceLevel,
  repsOverride?: string
): string {
  if (repsOverride) return repsOverride;
  const g = String(goal || '').trim().toLowerCase();
  if (g === 'get_stronger') {
    return level === 'beginner' ? '8-10' : '5-8';
  }
  if (g === 'lose_fat') {
    return '10-15';
  }
  if (level === 'beginner') return '10-12';
  if (level === 'advanced') return '6-10';
  return '8-12';
}

function adaptSeedForEquipment(
  seed: ExerciseSeed,
  equipment: string | null | undefined,
  level: OnboardingExperienceLevel
): ExerciseSeed {
  const eq = String(equipment || 'full_gym').trim().toLowerCase();
  if (!eq || eq === 'full_gym') {
    // Beginner on Day 1 (or any day) never receives unassisted Pull-Ups
    if (level === 'beginner' && isUnassistedPullUpExercise({ name: seed.name })) {
      return {
        ...seed,
        slug: 'lat_pulldown',
        name: 'Lat Pulldown',
        equipType: 'cable',
        equipLabel: 'Cable',
        defaultWeightLbs: 85,
        isBodyweightRepsOnly: false
      };
    }
    return seed;
  }

  if (eq === 'machines_cables') {
    if (seed.equipType === 'barbell' || seed.equipType === 'dumbbell') {
      if (/bench|chest/i.test(seed.name)) {
        return {
          ...seed,
          name: /incline/i.test(seed.name) ? 'Incline Chest Press Machine' : 'Seated Chest Press Machine',
          equipType: 'machine',
          equipLabel: 'Machine'
        };
      }
      if (/shoulder|overhead/i.test(seed.name)) {
        return {
          ...seed,
          name: 'Seated Shoulder Press Machine',
          equipType: 'machine',
          equipLabel: 'Machine'
        };
      }
      if (/squat/i.test(seed.name)) {
        return {
          ...seed,
          name: /front|goblet/i.test(seed.name) ? 'Hack Squat Machine' : '45-Degree Leg Press Machine',
          equipType: 'machine',
          equipLabel: 'Machine'
        };
      }
      if (/deadlift|hip thrust/i.test(seed.name)) {
        return {
          ...seed,
          name: 'Hip Thrust / Glute Drive Machine',
          equipType: 'machine',
          equipLabel: 'Machine'
        };
      }
      if (/row/i.test(seed.name)) {
        return {
          ...seed,
          name: 'Chest-Supported Row Machine',
          equipType: 'machine',
          equipLabel: 'Machine'
        };
      }
      if (/lateral raise/i.test(seed.name)) {
        return {
          ...seed,
          name: 'Cable Lateral Raise',
          equipType: 'cable',
          equipLabel: 'Cable'
        };
      }
      if (/curl/i.test(seed.name)) {
        return {
          ...seed,
          name: /hammer/i.test(seed.name) ? 'Cable Rope Hammer Curl' : 'Cable Bicep Curl',
          equipType: 'cable',
          equipLabel: 'Cable'
        };
      }
    }
    if (level === 'beginner' && isUnassistedPullUpExercise({ name: seed.name })) {
      return {
        ...seed,
        name: 'Lat Pulldown',
        equipType: 'cable',
        equipLabel: 'Cable',
        defaultWeightLbs: 85,
        isBodyweightRepsOnly: false
      };
    }
    return seed;
  }

  if (eq === 'dumbbells_only') {
    if (/lat pulldown|pull-up|assisted pull-up/i.test(seed.name)) {
      return {
        ...seed,
        name: /assisted|wide/i.test(seed.name) ? 'Dumbbell Pullover' : 'One-Arm Dumbbell Row',
        equipType: 'dumbbell',
        equipLabel: 'Dumbbells',
        defaultWeightLbs: 40,
        isBodyweightRepsOnly: false
      };
    }
    if (/row/i.test(seed.name)) {
      return {
        ...seed,
        name: 'Chest-Supported Dumbbell Row',
        equipType: 'dumbbell',
        equipLabel: 'Dumbbells',
        defaultWeightLbs: 40
      };
    }
    if (/chest press|bench press/i.test(seed.name)) {
      return {
        ...seed,
        name: /incline/i.test(seed.name) ? 'Incline Dumbbell Bench Press' : 'Dumbbell Flat Bench Press',
        equipType: 'dumbbell',
        equipLabel: 'Dumbbells',
        defaultWeightLbs: 40
      };
    }
    if (/fly|pec deck/i.test(seed.name)) {
      return {
        ...seed,
        name: 'Dumbbell Chest Fly',
        equipType: 'dumbbell',
        equipLabel: 'Dumbbells',
        defaultWeightLbs: 25
      };
    }
    if (/shoulder press|overhead press/i.test(seed.name)) {
      return {
        ...seed,
        name: 'Seated Dumbbell Shoulder Press',
        equipType: 'dumbbell',
        equipLabel: 'Dumbbells',
        defaultWeightLbs: 30
      };
    }
    if (/squat|leg press/i.test(seed.name)) {
      return {
        ...seed,
        name: 'Dumbbell Goblet Squat',
        equipType: 'dumbbell',
        equipLabel: 'Dumbbells',
        defaultWeightLbs: 45
      };
    }
    if (/leg curl/i.test(seed.name)) {
      return {
        ...seed,
        name: 'Dumbbell Single-Leg Romanian Deadlift',
        equipType: 'dumbbell',
        equipLabel: 'Dumbbells',
        defaultWeightLbs: 30
      };
    }
    if (/leg extension|hip abduction/i.test(seed.name)) {
      return {
        ...seed,
        name: 'Dumbbell Reverse Lunge',
        equipType: 'dumbbell',
        equipLabel: 'Dumbbells',
        defaultWeightLbs: 30
      };
    }
    if (/calf/i.test(seed.name)) {
      return {
        ...seed,
        name: 'Standing Dumbbell Calf Raise',
        equipType: 'dumbbell',
        equipLabel: 'Dumbbells',
        defaultWeightLbs: 40
      };
    }
    if (/tricep|close-grip|dip/i.test(seed.name)) {
      return {
        ...seed,
        name: 'Overhead Dumbbell Tricep Extension',
        equipType: 'dumbbell',
        equipLabel: 'Dumbbells',
        defaultWeightLbs: 30,
        isBodyweightRepsOnly: false
      };
    }
    if (/face pull|rear delt/i.test(seed.name)) {
      return {
        ...seed,
        name: 'Chest-Supported Dumbbell Rear Delt Raise',
        equipType: 'dumbbell',
        equipLabel: 'Dumbbells',
        defaultWeightLbs: 15
      };
    }
    if (/curl/i.test(seed.name)) {
      return {
        ...seed,
        name: /hammer/i.test(seed.name) ? 'Dumbbell Hammer Curl' : 'Alternating Dumbbell Bicep Curl',
        equipType: 'dumbbell',
        equipLabel: 'Dumbbells',
        defaultWeightLbs: 25
      };
    }
    return seed;
  }

  if (eq === 'home_bodyweight') {
    if (/lat pulldown|pull-up|assisted pull-up/i.test(seed.name)) {
      if (level === 'beginner') {
        return {
          ...seed,
          name: 'Inverted Bodyweight Row',
          equipType: 'bodyweight',
          equipLabel: 'Bodyweight',
          defaultWeightLbs: 0,
          isBodyweightRepsOnly: true
        };
      }
      return {
        ...seed,
        name: 'Overhand Pull-Up',
        equipType: 'bodyweight',
        equipLabel: 'Pull-Up Bar',
        defaultWeightLbs: 0,
        isBodyweightRepsOnly: true
      };
    }
  }

  return seed;
}

const FALLBACK_DEDUP_SEEDS: ExerciseSeed[] = [
  {
    slug: 'db_step_up',
    name: 'Dumbbell Step-Up',
    equipType: 'dumbbell',
    equipLabel: 'Dumbbells',
    defaultWeightLbs: 25,
    videoUrl: 'https://www.youtube.com/watch?v=dQqApCGd5Ss',
    cue: 'Drive through your whole foot on the box without pushing off the back leg.'
  },
  {
    slug: 'single_arm_cable_row',
    name: 'Single-Arm Cable Row',
    equipType: 'cable',
    equipLabel: 'Cable',
    defaultWeightLbs: 45,
    videoUrl: 'https://www.youtube.com/watch?v=GZbfZ033f74',
    cue: 'Brace core square to the pulley and pull elbow cleanly past your ribs.'
  },
  {
    slug: 'cable_pull_through',
    name: 'Cable Pull-Through',
    equipType: 'cable',
    equipLabel: 'Cable',
    defaultWeightLbs: 55,
    videoUrl: 'https://www.youtube.com/watch?v=pv8e6OSyETE',
    cue: 'Hinge hips backward with a flat spine and squeeze glutes to stand tall.'
  }
];

/**
 * Generates an evidence-based, distinct multi-day workout plan tailored to the user's
 * training days/week (2-6), experience level (Beginner / Intermediate / Advanced),
 * and dedicated Abs / Core preferences.
 */
export function generateOnboardingWorkoutPlan(
  input: OnboardingPlanGeneratorInput = {}
): GeneratedOnboardingWorkoutPlan {
  const daysPerWeek = normalizeTrainingDaysPerWeek(input.daysPerWeek, 4);
  const experienceLevel = normalizeExperienceLevel(input.experienceLevel);
  const difficulty = experienceLevelToWizardDifficulty(experienceLevel);
  const levelLabel = formatExperienceLevelLabel(experienceLevel);
  const includeAbs = input.includeAbs !== undefined ? Boolean(input.includeAbs) : true;
  const absPreference = normalizeAbsPreference(input.absPreference);
  const absFrequency = normalizeAbsFrequency(input.absFrequency);

  const blueprintSpec = SPLIT_BLUEPRINTS[daysPerWeek];
  const baseSets = experienceLevel === 'beginner' ? 3 : experienceLevel === 'advanced' ? 4 : 3;
  const baseRestSec = experienceLevel === 'beginner' ? 75 : experienceLevel === 'advanced' ? 120 : 90;

  const absDaySet = new Set(
    resolveAbsWorkoutDayIndices(daysPerWeek, includeAbs, absFrequency)
  );
  let absSessionCounter = 0;

  const workoutDays: GeneratedWorkoutDay[] = blueprintSpec.days.map((bp, dayOrderIdx) => {
    const workoutDayNumber = dayOrderIdx + 1;
    const seenNames = new Set<string>();
    const dayExercises: GeneratedPlanExercise[] = [];

    bp.slots.forEach((slotKey, exIdx) => {
      const tierMap = EX_LIBRARY[slotKey];
      const rawSeed = tierMap[experienceLevel];
      let adapted = adaptSeedForEquipment(rawSeed, input.equipment, experienceLevel);

      // Strictly prevent unassisted Pull-Ups on Day 1 for Beginner under all paths
      if (experienceLevel === 'beginner' && isUnassistedPullUpExercise({ name: adapted.name })) {
        adapted = {
          ...adapted,
          slug: 'lat_pulldown',
          name: 'Lat Pulldown',
          equipType: 'cable',
          equipLabel: 'Cable',
          defaultWeightLbs: 85,
          isBodyweightRepsOnly: false
        };
      }

      // Guarantee zero duplicate exercise names within the same day
      if (seenNames.has(adapted.name.toLowerCase())) {
        const replacement = FALLBACK_DEDUP_SEEDS.find(
          (cand) => !seenNames.has(cand.name.toLowerCase())
        );
        if (replacement) {
          adapted = adaptSeedForEquipment(replacement, input.equipment, experienceLevel);
        }
      }
      if (seenNames.has(adapted.name.toLowerCase())) {
        return;
      }
      seenNames.add(adapted.name.toLowerCase());

      const reps = resolveRepRangeForGoalAndLevel(input.goal, experienceLevel, adapted.repsOverride);
      dayExercises.push({
        id: `plan_${experienceLevel}_d${workoutDayNumber}_${adapted.slug}_${exIdx + 1}`,
        name: adapted.name,
        sets: baseSets,
        reps,
        rest: baseRestSec,
        restSec: baseRestSec,
        restTimer: `${baseRestSec}s`,
        equipType: adapted.equipType,
        equipLabel: adapted.equipLabel,
        defaultWeightLbs: adapted.defaultWeightLbs,
        videoUrl: adapted.videoUrl,
        formCue: adapted.cue,
        instructions: adapted.cue,
        notes: adapted.cue,
        isBodyweightRepsOnly: Boolean(adapted.isBodyweightRepsOnly),
        isTimedHold: Boolean(adapted.isTimedHold)
      });
    });

    // Append dedicated Abs / Core exercise at the END of scheduled workout day if enabled
    if (absDaySet.has(dayOrderIdx)) {
      const absEx = resolveAbsExerciseForWorkout({
        experienceLevel,
        absPreference,
        absSessionIndex: absSessionCounter,
        workoutDayNumber
      });
      absSessionCounter += 1;
      if (!seenNames.has(absEx.name.toLowerCase())) {
        seenNames.add(absEx.name.toLowerCase());
        dayExercises.push(absEx);
      }
    }

    return {
      dayNumber: workoutDayNumber,
      daySub: bp.daySub,
      splitType: bp.splitType,
      target: `${bp.daySub} • ${levelLabel}`,
      title: `${bp.titleBase} (${levelLabel})`,
      subtitle: `${blueprintSpec.splitName} • ${bp.subtitleBase}`,
      warmupType: bp.warmupType,
      isRest: false,
      isRestDay: false,
      isWizardGenerated: true,
      exercises: dayExercises
    };
  });

  // Build 7-day calendar week schedule (`length === 7`) placing workout days on balanced training slots (with Day 1 always Workout 1)
  const slotToWorkoutMap = new Map<number, GeneratedWorkoutDay>();
  blueprintSpec.calendarSlots.forEach((calSlot, wIdx) => {
    const wDay = workoutDays[wIdx];
    if (wDay) {
      slotToWorkoutMap.set(calSlot, wDay);
    }
  });

  const weekSchedule: Array<GeneratedWorkoutDay | 5 | 6> = [];
  let restCount = 0;
  for (let calIdx = 0; calIdx < 7; calIdx += 1) {
    const assignedWorkout = slotToWorkoutMap.get(calIdx);
    if (assignedWorkout) {
      weekSchedule.push(assignedWorkout);
    } else {
      weekSchedule.push(restCount === 0 ? 5 : 6);
      restCount += 1;
    }
  }

  return {
    daysPerWeek,
    experienceLevel,
    difficulty,
    splitName: blueprintSpec.splitName,
    includeAbs,
    absPreference,
    absFrequency,
    workoutDays,
    weekSchedule
  };
}
