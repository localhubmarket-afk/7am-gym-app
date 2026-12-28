/**
 * Offline 2D Front/Back Muscle Anatomy Map & Exercise-to-Muscle Normalizer
 *
 * Pure TypeScript module with zero external dependencies and zero network requests:
 * 1. 18 canonical front (anterior) and back (posterior) muscle slugs.
 * 2. Deterministic resolver `resolveExerciseMuscles(exercise)` supporting structured
 *    fields (`primaryMuscles`, `targetMuscle`, `targetMuscles`, `secondaryMuscles`,
 *    `movementPattern`) plus comprehensive name/ID fallback matching.
 * 3. Clean inline SVG renderer `renderMuscleMapSvg({ primary, secondary })` displaying
 *    Front and Back human silhouettes side-by-side with 2-tier contrast hierarchy.
 * 4. Collapsed-by-default card panel state helpers for exercise cards.
 */

export const FRONT_MUSCLE_SLUGS = [
  'chest',
  'front_delts',
  'biceps',
  'forearms',
  'abs',
  'obliques',
  'quadriceps',
  'adductors',
  'calves_front'
] as const;

export const BACK_MUSCLE_SLUGS = [
  'trapezius',
  'rear_delts',
  'lats_upper_back',
  'lower_back',
  'triceps',
  'glutes',
  'abductors',
  'hamstrings',
  'calves'
] as const;

export const CANONICAL_MUSCLE_SLUGS = [
  ...FRONT_MUSCLE_SLUGS,
  ...BACK_MUSCLE_SLUGS
] as const;

export type FrontMuscleSlug = (typeof FRONT_MUSCLE_SLUGS)[number];
export type BackMuscleSlug = (typeof BACK_MUSCLE_SLUGS)[number];
export type MuscleSlug = (typeof CANONICAL_MUSCLE_SLUGS)[number];

export interface MuscleMeta {
  slug: MuscleSlug;
  label: string;
  view: 'front' | 'back';
}

export const MUSCLE_ANATOMY_META: Record<MuscleSlug, MuscleMeta> = {
  chest: { slug: 'chest', label: 'Chest', view: 'front' },
  front_delts: { slug: 'front_delts', label: 'Front & Side Delts', view: 'front' },
  biceps: { slug: 'biceps', label: 'Biceps', view: 'front' },
  forearms: { slug: 'forearms', label: 'Forearms', view: 'front' },
  abs: { slug: 'abs', label: 'Abs', view: 'front' },
  obliques: { slug: 'obliques', label: 'Obliques', view: 'front' },
  quadriceps: { slug: 'quadriceps', label: 'Quadriceps', view: 'front' },
  adductors: { slug: 'adductors', label: 'Adductors', view: 'front' },
  calves_front: { slug: 'calves_front', label: 'Front Shins', view: 'front' },
  trapezius: { slug: 'trapezius', label: 'Trapezius', view: 'back' },
  rear_delts: { slug: 'rear_delts', label: 'Rear Delts', view: 'back' },
  lats_upper_back: { slug: 'lats_upper_back', label: 'Lats & Upper Back', view: 'back' },
  lower_back: { slug: 'lower_back', label: 'Lower Back', view: 'back' },
  triceps: { slug: 'triceps', label: 'Triceps', view: 'back' },
  glutes: { slug: 'glutes', label: 'Glutes', view: 'back' },
  abductors: { slug: 'abductors', label: 'Hip Abductors', view: 'back' },
  hamstrings: { slug: 'hamstrings', label: 'Hamstrings', view: 'back' },
  calves: { slug: 'calves', label: 'Calves', view: 'back' }
};

export const MUSCLE_MAP_PALETTE = {
  background: '#0f172a',
  bodyBaseFill: '#111827',
  bodyBaseStroke: '#334155',
  inactiveFill: '#1e293b',
  inactiveStroke: '#334155',
  primaryFill: '#10b981',
  primaryFillOpacity: '0.92',
  primaryStroke: '#6ee7b7',
  secondaryFill: '#f59e0b',
  secondaryFillOpacity: '0.45',
  secondaryStroke: '#fbbf24',
  labelColor: '#cbd5e1',
  dividerColor: '#334155'
} as const;

export interface ExerciseMuscleInput {
  id?: string | null;
  originalId?: string | null;
  exerciseID?: string | null;
  name?: string | null;
  originalName?: string | null;
  targetMuscle?: string | string[] | null;
  targetMuscles?: string | string[] | null;
  primaryMuscles?: string | string[] | null;
  secondaryMuscles?: string | string[] | null;
  movementPattern?: string | null;
  category?: string | null;
  isCardio?: boolean | null;
  isPhysioOrMobility?: boolean | null;
  equipType?: string | null;
  notes?: string | null;
}

export interface ResolvedExerciseMuscles {
  primary: MuscleSlug[];
  secondary: MuscleSlug[];
  primaryLabels: string[];
  secondaryLabels: string[];
  isCardioOnly: boolean;
  hasTargets: boolean;
}

export type MusclePanelStateMap = Record<string, boolean>;

export function createMusclePanelState(): MusclePanelStateMap {
  return {};
}

export function isMusclePanelOpen(
  stateMap: MusclePanelStateMap | null | undefined,
  panelKey: string
): boolean {
  if (!stateMap || !panelKey) return false;
  return stateMap[panelKey] === true;
}

export function toggleMusclePanelOpen(
  stateMap: MusclePanelStateMap | null | undefined,
  panelKey: string
): { nextState: MusclePanelStateMap; isOpen: boolean } {
  const nextState: MusclePanelStateMap = { ...(stateMap || {}) };
  if (!panelKey) return { nextState, isOpen: false };
  const isOpen = !(nextState[panelKey] === true);
  nextState[panelKey] = isOpen;
  return { nextState, isOpen };
}

const VALID_SLUG_SET = new Set<string>(CANONICAL_MUSCLE_SLUGS);

function isCanonicalMuscleSlug(value: string): value is MuscleSlug {
  return VALID_SLUG_SET.has(value);
}

function dedupeAndFinalize(
  rawPrimary: MuscleSlug[],
  rawSecondary: MuscleSlug[],
  isCardioOnly = false
): ResolvedExerciseMuscles {
  const primary: MuscleSlug[] = [];
  const primarySet = new Set<MuscleSlug>();
  for (const slug of rawPrimary) {
    if (isCanonicalMuscleSlug(slug) && !primarySet.has(slug)) {
      primarySet.add(slug);
      primary.push(slug);
    }
  }

  const secondary: MuscleSlug[] = [];
  const secondarySet = new Set<MuscleSlug>();
  for (const slug of rawSecondary) {
    if (isCanonicalMuscleSlug(slug) && !primarySet.has(slug) && !secondarySet.has(slug)) {
      secondarySet.add(slug);
      secondary.push(slug);
    }
  }

  return {
    primary,
    secondary,
    primaryLabels: primary.map((slug) => MUSCLE_ANATOMY_META[slug].label),
    secondaryLabels: secondary.map((slug) => MUSCLE_ANATOMY_META[slug].label),
    isCardioOnly,
    hasTargets: primary.length > 0 || secondary.length > 0
  };
}

function normalizeText(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase();
}

function splitToStringTokens(value: string | string[] | null | undefined): string[] {
  if (!value) return [];
  const list = Array.isArray(value) ? value : [value];
  const tokens: string[] = [];
  for (const item of list) {
    const raw = String(item ?? '').trim();
    if (!raw) continue;
    const parts = raw
      .split(/[,&/+•·;]|\band\b/i)
      .map((part) => part.trim())
      .filter(Boolean);
    for (const part of parts) {
      tokens.push(part);
    }
  }
  return tokens;
}

function mapSingleTokenToSlugs(token: string, contextText: string): MuscleSlug[] {
  const clean = normalizeText(token).replace(/[^a-z0-9_\s-]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!clean) return [];

  const underscoreKey = clean.replace(/[\s-]+/g, '_');
  if (isCanonicalMuscleSlug(underscoreKey)) {
    return [underscoreKey];
  }

  // Exact/specific anatomical aliases first
  if (/\b(chest|pec|pectoral|pecs|upper chest|inner chest|lower chest)\b/.test(clean)) {
    return ['chest'];
  }
  if (/\b(rear delt|rear delts|rear shoulder|rear shoulders|posterior delt|posterior deltoid)\b/.test(clean)) {
    return ['rear_delts'];
  }
  if (/\b(front delt|front delts|anterior delt|front shoulder|front shoulders|side shoulder|side shoulders|lateral delt|side delt|medial delt)\b/.test(clean)) {
    return ['front_delts'];
  }
  if (/\b(shoulder|shoulders|delt|delts|deltoid|deltoids)\b/.test(clean)) {
    if (/\b(face pull|rear|reverse|pull[- ]?apart|external rot|band over)\b/.test(contextText)) {
      return ['rear_delts'];
    }
    return ['front_delts'];
  }
  if (/\b(trap|traps|trapezius|upper trap|upper traps|neck)\b/.test(clean)) {
    return ['trapezius'];
  }
  if (/\b(lower back|lumbar|erector|spinal erector|spinae)\b/.test(clean)) {
    return ['lower_back'];
  }
  if (/\b(lat|lats|latissimus|upper back|mid back|mid-back|rhomboid|rhomboids|back)\b/.test(clean)) {
    if (/\b(lower back|hyperextension|back extension|good morning)\b/.test(contextText) && clean === 'back') {
      return ['lower_back'];
    }
    return ['lats_upper_back'];
  }
  if (/\b(bicep|biceps|brachialis)\b/.test(clean)) {
    return ['biceps'];
  }
  if (/\b(tricep|triceps|back of arm|back of arms)\b/.test(clean)) {
    return ['triceps'];
  }
  if (/\b(forearm|forearms|grip|wrist|brachioradialis)\b/.test(clean)) {
    return ['forearms'];
  }
  if (/\b(oblique|obliques|side abs|side core|waist)\b/.test(clean)) {
    return ['obliques'];
  }
  if (/\b(ab|abs|abdominal|abdominals|rectus abdominis|six pack|six-pack)\b/.test(clean)) {
    return ['abs'];
  }
  if (/\b(core|trunk|midsection)\b/.test(clean)) {
    if (/\b(side plank|woodchop|russian twist|pallof|suitcase|oblique)\b/.test(contextText)) {
      return ['obliques'];
    }
    return ['abs'];
  }
  if (/\b(quad|quads|quadricep|quadriceps|front thigh|front thighs)\b/.test(clean)) {
    return ['quadriceps'];
  }
  if (/\b(hamstring|hamstrings|back of thigh|back of thighs|posterior thigh)\b/.test(clean)) {
    return ['hamstrings'];
  }
  if (/\b(adductor|adductors|inner thigh|inner thighs|groin)\b/.test(clean)) {
    return ['adductors'];
  }
  if (/\b(abductor|abductors|outer glute|outer glutes|outer hip|outer hips|glute med|gluteus medius)\b/.test(clean)) {
    return ['abductors'];
  }
  if (/\b(glute|glutes|gluteus|butt|hip|hips)\b/.test(clean)) {
    if (/\b(abduction|abductor|clamshell)\b/.test(contextText)) {
      return ['abductors', 'glutes'];
    }
    return ['glutes'];
  }
  if (/\b(tibialis|shin|shins|front calf|front calves|calves front|anterior tibialis)\b/.test(clean)) {
    return ['calves_front'];
  }
  if (/\b(calf|calves|gastrocnemius|soleus)\b/.test(clean)) {
    return ['calves'];
  }

  return [];
}

function parseStructuredFieldToSlugs(
  field: string | string[] | null | undefined,
  contextText: string
): MuscleSlug[] {
  const tokens = splitToStringTokens(field);
  const out: MuscleSlug[] = [];
  for (const token of tokens) {
    const mapped = mapSingleTokenToSlugs(token, contextText);
    for (const slug of mapped) {
      if (!out.includes(slug)) out.push(slug);
    }
  }
  return out;
}

interface PatternRule {
  pattern: RegExp;
  primary: MuscleSlug[];
  secondary: MuscleSlug[];
}

const EXERCISE_NAME_RULES: PatternRule[] = [
  // Calves & Shins (check before "leg press" / "seated press" so "Seated Calf Press" matches calves!)
  {
    pattern: /\b(tibialis|shin raises?|toe raises?|dorsiflexion)\b/i,
    primary: ['calves_front'],
    secondary: []
  },
  {
    pattern: /\b(calf|calves|gastrocnemius|soleus|donkey calf)\b/i,
    primary: ['calves'],
    secondary: []
  },

  // Hip Abductors & Adductors (check before general glutes/squat)
  {
    pattern: /\b(hip abductions?|abductions?|abductors?|clamshells?|monster walks?|lateral band walks?|sat_abduction)\b/i,
    primary: ['abductors', 'glutes'],
    secondary: []
  },
  {
    pattern: /\b(hip adductions?|adductions?|adductors?|copenhagen)\b/i,
    primary: ['adductors'],
    secondary: ['glutes']
  },

  // Core: Obliques first (before generic plank/crunch/carry)
  {
    pattern: /\b(side planks?|russian twists?|wood\s?chops?|cable chops?|pallof|suitcase carr(?:y|ies)|obliques?|bicycle crunch(?:es)?|windshield wipers?|tue_side_plank)\b/i,
    primary: ['obliques'],
    secondary: ['abs']
  },
  // Core: Abs
  {
    pattern: /\b(crunch(?:es)?|spinal flexion|dead bugs?|leg raises?|knee raises?|ab wheel|ab rollouts?|rollouts?|hollow holds?|planks?|sit[- ]?ups?|v[- ]?ups?|toe touch(?:es)?|dragon flags?|bird dogs?|cable_ab_crunch)\b/i,
    primary: ['abs'],
    secondary: ['obliques']
  },

  // Rear Delts & External Rotations (check before generic row / fly / shoulder)
  {
    pattern: /\b(rear delts?|reverse pec deck|reverse fl(?:y|ies|yes)|face pulls?|band pull[- ]?aparts?|pull[- ]?aparts?|external rotations?|band over[- ]and[- ]backs?|mon_face_pull|fri_face_pull|fri_rear_row)\b/i,
    primary: ['rear_delts'],
    secondary: ['trapezius', 'lats_upper_back']
  },

  // Lateral / Side Raises
  {
    pattern: /\b(lateral raises?|side raises?|y[- ]?raises?|upright rows?|front raises?|mon_lat_raise|thu_db_lat)\b/i,
    primary: ['front_delts'],
    secondary: ['trapezius']
  },

  // Overhead / Shoulder Press (check before generic bench/press)
  {
    pattern: /\b(overhead press(?:es)?|shoulder press(?:es)?|military press(?:es)?|arnold press(?:es)?|push press(?:es)?|landmine press(?:es)?|z[- ]?press(?:es)?|\bohp\b|mon_ohp)\b/i,
    primary: ['front_delts'],
    secondary: ['triceps', 'trapezius']
  },

  // Triceps (check before generic extension/overhead/cable/press)
  {
    pattern: /\b(triceps?|push[- ]?downs?|skull\s?crushers?|overhead rope|french press(?:es)?|kickbacks?|close[- ]?grip bench|jm press|thu_oh_ext|thu_pushdown)\b/i,
    primary: ['triceps'],
    secondary: []
  },
  {
    pattern: /\b(chest dips?|parallel bar dips?|weighted dips?|tricep dips?|dips)\b/i,
    primary: ['chest', 'triceps'],
    secondary: ['front_delts']
  },

  // Biceps & Forearms (check leg curl first so curl doesn't collide!)
  {
    pattern: /\b(leg curls?|hamstring curls?|nordic curls?|glute[- ]?ham|seated curl machine.*ham|lying curls?|sat_leg_curl)\b/i,
    primary: ['hamstrings'],
    secondary: ['calves']
  },
  {
    pattern: /\b(wrist curls?|reverse curls?|farmer['’]?s?\s*(walks?|carr(?:y|ies))|dead hangs?|plate pinch(?:es)?|grip trainer)\b/i,
    primary: ['forearms'],
    secondary: ['trapezius']
  },
  {
    pattern: /\b(hammer curls?|biceps?|preacher curls?|incline.*curls?|barbell curls?|dumbbell curls?|ez[- ]?bar curls?|cable curls?|concentration curls?|bayesian.*curls?|spider curls?|fri_inc_curl|fri_hammer)\b/i,
    primary: ['biceps'],
    secondary: ['forearms']
  },

  // Shrugs & Traps
  {
    pattern: /\b(shrugs?|kelso shrugs?|trap bar shrugs?)\b/i,
    primary: ['trapezius'],
    secondary: ['forearms']
  },

  // Chest Flyes & Chest Presses
  {
    pattern: /\b(chest fl(?:y|ies|yes)|cable fl(?:y|ies|yes)|flyes|pec deck|cable crossovers?|dumbbell fl(?:y|ies|yes)|mon_cable_fly|thu_mid_fly)\b/i,
    primary: ['chest'],
    secondary: ['front_delts']
  },
  {
    pattern: /\b(bench press(?:es)?|chest press(?:es)?|incline.*press(?:es)?|decline.*press(?:es)?|dumbbell press(?:es)?|push[- ]?ups?|floor press(?:es)?|svend press(?:es)?|mon_bench|thu_inc_db|thu_flat_db)\b/i,
    primary: ['chest'],
    secondary: ['front_delts', 'triceps']
  },

  // Vertical Pull (Pull-Ups, Chin-Ups, Lat Pulldown, Pullover)
  {
    pattern: /\b(pull[- ]?ups?|pullups?|chin[- ]?ups?|chinups?|lat pulldowns?|pulldowns?|straight[- ]?arm pulldowns?|lat pullovers?|mon_lat_pd)\b/i,
    primary: ['lats_upper_back'],
    secondary: ['biceps', 'rear_delts']
  },

  // Horizontal Rows
  {
    pattern: /\b(chest[- ]?supported rows?|cable rows?|barbell rows?|dumbbell rows?|db rows?|pendlay rows?|t[- ]?bar rows?|meadows rows?|inverted rows?|seal rows?|seated rows?|machine rows?|lat rows?|one[- ]?arm rows?|kroc rows?|mon_cs_row|fri_lat_row)\b/i,
    primary: ['lats_upper_back'],
    secondary: ['biceps', 'rear_delts', 'trapezius']
  },

  // Lower Back / Back Extensions
  {
    pattern: /\b(back extensions?|hyperextensions?|45[- ]?degree back|supermans?|reverse hypers?|jefferson curls?)\b/i,
    primary: ['lower_back', 'glutes'],
    secondary: ['hamstrings']
  },

  // Hip Hinge: Romanian Deadlift, Deadlift, Good Morning, Kettlebell Swing
  {
    pattern: /\b(romanian deadlifts?|\brdls?\b|stiff[- ]?leg deadlifts?|deadlifts?|good mornings?|kettlebell swings?|kb swings?|tue_rdl|sat_deadlift)\b/i,
    primary: ['hamstrings', 'glutes'],
    secondary: ['lower_back']
  },

  // Glute Dominant: Hip Thrust, Glute Bridge, Cable Kickback
  {
    pattern: /\b(hip thrusts?|glute bridges?|glute drive|glute kickbacks?|pull[- ]?throughs?|sat_hip_thrust)\b/i,
    primary: ['glutes'],
    secondary: ['hamstrings', 'quadriceps']
  },

  // Quad Isolation: Leg Extension, Sissy Squat
  {
    pattern: /\b(leg extensions?|quad extensions?|sissy squats?|tue_leg_ext)\b/i,
    primary: ['quadriceps'],
    secondary: []
  },

  // Unilateral Squats & Lunges
  {
    pattern: /\b(bulgarian split squats?|split squats?|lunges?|step[- ]?ups?|pistol squats?|skater squats?|tue_lunges|sat_bss)\b/i,
    primary: ['quadriceps', 'glutes'],
    secondary: ['hamstrings', 'adductors']
  },

  // Bilateral Squats & Leg Press
  {
    pattern: /\b(squats?|leg press(?:es)?|hack squats?|pendulum squats?|belt squats?|wall sits?|thrusters?|tue_squat)\b/i,
    primary: ['quadriceps', 'glutes'],
    secondary: ['hamstrings', 'lower_back']
  },

  // Lower-body dynamic mobility / leg swings
  {
    pattern: /\b(leg swings?|hip circles?|hip openers?)\b/i,
    primary: ['glutes', 'hamstrings'],
    secondary: ['adductors', 'abductors']
  }
];

const MOVEMENT_PATTERN_FALLBACK: Record<string, { primary: MuscleSlug[]; secondary: MuscleSlug[] }> = {
  horizontal_push: { primary: ['chest'], secondary: ['front_delts', 'triceps'] },
  push: { primary: ['chest', 'front_delts'], secondary: ['triceps'] },
  vertical_push: { primary: ['front_delts'], secondary: ['triceps', 'trapezius'] },
  horizontal_pull: { primary: ['lats_upper_back'], secondary: ['biceps', 'rear_delts', 'trapezius'] },
  vertical_pull: { primary: ['lats_upper_back'], secondary: ['biceps', 'rear_delts'] },
  pull: { primary: ['lats_upper_back'], secondary: ['biceps', 'rear_delts'] },
  squat: { primary: ['quadriceps', 'glutes'], secondary: ['hamstrings', 'lower_back'] },
  hinge: { primary: ['hamstrings', 'glutes'], secondary: ['lower_back'] },
  core: { primary: ['abs'], secondary: ['obliques'] },
  lower: { primary: ['quadriceps', 'glutes'], secondary: ['hamstrings'] },
  upper: { primary: ['chest', 'lats_upper_back'], secondary: ['front_delts', 'biceps', 'triceps'] }
};

const PURE_CARDIO_REGEX =
  /\b(cardio|treadmill|elliptical|stationary bike|indoor bike|outdoor bike|cycling|biking|spin bike|air bike|assault bike|zone\s*2|brisk walk|incline walk|jogging|running|sprint|stairmaster|stair climber|swimming|jump rope|rowing erg|concept\s*2|cardio session)\b/i;

function isPureCardioExercise(input: ExerciseMuscleInput, combinedName: string): boolean {
  if (input.isCardio === true) return true;
  if (normalizeText(input.category) === 'cardio') return true;
  if (PURE_CARDIO_REGEX.test(combinedName)) return true;
  return false;
}

function matchExerciseByNameAndId(combinedName: string): { primary: MuscleSlug[]; secondary: MuscleSlug[] } | null {
  for (const rule of EXERCISE_NAME_RULES) {
    if (rule.pattern.test(combinedName)) {
      return {
        primary: [...rule.primary],
        secondary: [...rule.secondary]
      };
    }
  }
  return null;
}

/**
 * Deterministically resolves canonical non-overlapping primary and secondary
 * muscle slugs for any built-in, swapped, bodyweight, or AI-imported exercise.
 */
export function resolveExerciseMuscles(
  exercise: ExerciseMuscleInput | string | null | undefined
): ResolvedExerciseMuscles {
  if (!exercise) {
    return dedupeAndFinalize([], [], false);
  }

  const input: ExerciseMuscleInput =
    typeof exercise === 'string' ? { name: exercise } : exercise;

  const combinedName = [
    input.name,
    input.originalName,
    input.id,
    input.originalId,
    input.exerciseID
  ]
    .filter(Boolean)
    .join(' ');

  const structuredPrimaryExplicit = parseStructuredFieldToSlugs(input.primaryMuscles, combinedName);
  const structuredTarget = parseStructuredFieldToSlugs(
    input.targetMuscles ?? input.targetMuscle,
    combinedName
  );
  const structuredSecondary = parseStructuredFieldToSlugs(input.secondaryMuscles, combinedName);

  const hasAnyStructuredMuscles =
    structuredPrimaryExplicit.length > 0 ||
    structuredTarget.length > 0 ||
    structuredSecondary.length > 0;

  if (isPureCardioExercise(input, combinedName) && !hasAnyStructuredMuscles) {
    return dedupeAndFinalize([], [], true);
  }

  const nameMatch = matchExerciseByNameAndId(combinedName);
  const patternKey = normalizeText(input.movementPattern).replace(/[\s-]+/g, '_');
  const patternMatch = patternKey ? MOVEMENT_PATTERN_FALLBACK[patternKey] || null : null;

  // 1. Explicit primaryMuscles array (e.g. AI-imported / normalized library items)
  if (structuredPrimaryExplicit.length > 0) {
    const primary = [...structuredPrimaryExplicit];
    const secondary = [
      ...structuredSecondary,
      ...(structuredSecondary.length === 0 && nameMatch ? nameMatch.secondary : []),
      ...(structuredSecondary.length === 0 && !nameMatch && patternMatch ? patternMatch.secondary : [])
    ];
    return dedupeAndFinalize(primary, secondary, false);
  }

  // 2. Structured targetMuscle / targetMuscles present
  if (structuredTarget.length > 0) {
    // If secondaryMuscles was explicitly supplied alongside targetMuscle(s), honor both directly
    if (structuredSecondary.length > 0) {
      return dedupeAndFinalize(structuredTarget, structuredSecondary, false);
    }

    // If a descriptive targetMuscle string (e.g. "Chest, Front Shoulders & Triceps") is present
    // AND the exercise name matches a known biomechanical lift, keep the crisp primary/secondary split
    // while retaining any extra structured muscle mentions as secondary.
    if (nameMatch) {
      const extraFromStructured = structuredTarget.filter(
        (slug) => !nameMatch.primary.includes(slug)
      );
      return dedupeAndFinalize(
        nameMatch.primary,
        [...nameMatch.secondary, ...extraFromStructured],
        false
      );
    }

    // Otherwise split multi-muscle structured string: first slug is primary, rest are secondary
    const [firstTarget, ...restTargets] = structuredTarget;
    return dedupeAndFinalize(
      [firstTarget],
      [...restTargets, ...(patternMatch ? patternMatch.secondary : [])],
      false
    );
  }

  // 3. Name / ID matching fallback
  if (nameMatch) {
    return dedupeAndFinalize(
      nameMatch.primary,
      [...nameMatch.secondary, ...structuredSecondary],
      false
    );
  }

  // 4. Movement pattern fallback
  if (patternMatch) {
    return dedupeAndFinalize(
      patternMatch.primary,
      [...patternMatch.secondary, ...structuredSecondary],
      false
    );
  }

  // 5. Notes fallback if exercise has a custom unknown name
  if (input.notes) {
    const fromNotes = parseStructuredFieldToSlugs(input.notes, combinedName);
    if (fromNotes.length > 0) {
      const [first, ...rest] = fromNotes;
      return dedupeAndFinalize([first], rest, false);
    }
  }

  return dedupeAndFinalize([], structuredSecondary, false);
}

function escapeHtmlAttr(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function getTierAttributes(
  slug: MuscleSlug,
  primarySet: Set<MuscleSlug>,
  secondarySet: Set<MuscleSlug>
): { tier: 'primary' | 'secondary' | 'inactive'; fill: string; fillOpacity: string; stroke: string; strokeWidth: string } {
  if (primarySet.has(slug)) {
    return {
      tier: 'primary',
      fill: MUSCLE_MAP_PALETTE.primaryFill,
      fillOpacity: MUSCLE_MAP_PALETTE.primaryFillOpacity,
      stroke: MUSCLE_MAP_PALETTE.primaryStroke,
      strokeWidth: '1.2'
    };
  }
  if (secondarySet.has(slug)) {
    return {
      tier: 'secondary',
      fill: MUSCLE_MAP_PALETTE.secondaryFill,
      fillOpacity: MUSCLE_MAP_PALETTE.secondaryFillOpacity,
      stroke: MUSCLE_MAP_PALETTE.secondaryStroke,
      strokeWidth: '1.0'
    };
  }
  return {
    tier: 'inactive',
    fill: MUSCLE_MAP_PALETTE.inactiveFill,
    fillOpacity: '1',
    stroke: MUSCLE_MAP_PALETTE.inactiveStroke,
    strokeWidth: '0.85'
  };
}

function renderMuscleGroup(
  slug: MuscleSlug,
  primarySet: Set<MuscleSlug>,
  secondarySet: Set<MuscleSlug>,
  pathsMarkup: string,
  extraTestSuffix = ''
): string {
  const style = getTierAttributes(slug, primarySet, secondarySet);
  const label = escapeHtmlAttr(MUSCLE_ANATOMY_META[slug].label);
  const suffixAttr = extraTestSuffix ? ` data-muscle-part="${escapeHtmlAttr(extraTestSuffix)}"` : '';
  return `<g data-muscle-slug="${slug}" data-muscle-tier="${style.tier}"${suffixAttr} fill="${style.fill}" fill-opacity="${style.fillOpacity}" stroke="${style.stroke}" stroke-width="${style.strokeWidth}" stroke-linejoin="round"><title>${label}</title>${pathsMarkup}</g>`;
}

export interface RenderMuscleMapSvgOptions {
  primary: MuscleSlug[];
  secondary?: MuscleSlug[];
  exerciseName?: string;
}

/**
 * Renders a self-contained, zero-network, dark-mode-styled inline SVG showing
 * Front (anterior) and Back (posterior) 2D human muscle silhouettes side by side.
 */
export function renderMuscleMapSvg(options: RenderMuscleMapSvgOptions): string {
  const normalized = dedupeAndFinalize(options.primary || [], options.secondary || [], false);
  const primarySet = new Set<MuscleSlug>(normalized.primary);
  const secondarySet = new Set<MuscleSlug>(normalized.secondary);

  const primarySummary = normalized.primaryLabels.length
    ? `Primary: ${normalized.primaryLabels.join(', ')}`
    : 'Primary: None';
  const secondarySummary = normalized.secondaryLabels.length
    ? `Secondary: ${normalized.secondaryLabels.join(', ')}`
    : '';
  const namePrefix = options.exerciseName ? `${options.exerciseName} ` : '';
  const ariaLabel = escapeHtmlAttr(
    `${namePrefix}Front and Back muscle anatomy map. ${primarySummary}${secondarySummary ? `. ${secondarySummary}` : ''}.`
  );

  // Determine front calf outer flare tier: highlights when either `calves` or `calves_front` is targeted
  const frontOuterCalfSlug: MuscleSlug =
    primarySet.has('calves') || (!primarySet.has('calves_front') && secondarySet.has('calves'))
      ? 'calves'
      : 'calves_front';

  // FRONT (ANTERIOR) FIGURE — centered at x = 80
  const frontBaseSilhouette = `
    <g data-anatomy-silhouette="front" fill="${MUSCLE_MAP_PALETTE.bodyBaseFill}" stroke="${MUSCLE_MAP_PALETTE.bodyBaseStroke}" stroke-width="1.15" stroke-linejoin="round">
      <!-- Head & Neck -->
      <ellipse cx="80" cy="31" rx="9.5" ry="11.5" />
      <path d="M74.5 41.5 L74.5 49 L62 53 L98 53 L85.5 49 L85.5 41.5 Z" />
      <!-- Torso, Arms, Hands, Legs, Feet base outline -->
      <path d="M62 53 C53 54 47 60 44 70 L36 101 L31 124 C30 128 33 130 36 128 L41 118 L47 99 L54 78 L58 100 L60 116 C56 128 57 146 60 165 L61 206 L56 214 C55 216 58 218 64 218 L73 217 L74 207 L76 165 L80 132 L84 165 L86 207 L87 217 L96 218 C102 218 105 216 104 214 L99 206 L100 165 C103 146 104 128 100 116 L102 100 L106 78 L113 99 L119 118 L124 128 C127 130 130 128 129 124 L124 101 L116 70 C113 60 107 54 98 53 Z" />
    </g>
  `;

  const frontMuscles = [
    // Upper traps visible slightly on front collar
    renderMuscleGroup(
      'trapezius',
      primarySet,
      secondarySet,
      `<path d="M73.5 47.5 Q67 51 59 54.5 L69 56.5 L75 51 Z" />
       <path d="M86.5 47.5 Q93 51 101 54.5 L91 56.5 L85 51 Z" />`,
      'front-collar'
    ),
    // Front & Side Delts
    renderMuscleGroup(
      'front_delts',
      primarySet,
      secondarySet,
      `<path d="M59 54.5 C51 55.5 46.5 61.5 46 70.5 C49.5 72 54.5 70.5 57.5 66.5 C59.5 63.5 60 58 59 54.5 Z" />
       <path d="M101 54.5 C109 55.5 113.5 61.5 114 70.5 C110.5 72 105.5 70.5 102.5 66.5 C100.5 63.5 100 58 101 54.5 Z" />`
    ),
    // Chest (Pectoralis Major)
    renderMuscleGroup(
      'chest',
      primarySet,
      secondarySet,
      `<path d="M60.5 57.5 C66 55.5 74 56 79 59.5 L79 75.5 C73 77.5 64 76.5 59.5 71.5 C58 67 58.5 61.5 60.5 57.5 Z" />
       <path d="M99.5 57.5 C94 55.5 86 56 81 59.5 L81 75.5 C87 77.5 96 76.5 100.5 71.5 C102 67 101.5 61.5 99.5 57.5 Z" />`
    ),
    // Biceps
    renderMuscleGroup(
      'biceps',
      primarySet,
      secondarySet,
      `<path d="M46.5 72.5 C43.5 79 42.5 88 43.5 95 C46.5 96.5 50 94.5 52 89 C53.5 84 54 77 52.5 72.5 Z" />
       <path d="M113.5 72.5 C116.5 79 117.5 88 116.5 95 C113.5 96.5 110 94.5 108 89 C106.5 84 106 77 107.5 72.5 Z" />`
    ),
    // Forearms (Anterior)
    renderMuscleGroup(
      'forearms',
      primarySet,
      secondarySet,
      `<path d="M42.5 97 C39.5 103 36.5 113 35.5 121.5 L40 122 C42.5 114.5 45.5 105.5 47.5 98 Z" />
       <path d="M117.5 97 C120.5 103 123.5 113 124.5 121.5 L120 122 C117.5 114.5 114.5 105.5 112.5 98 Z" />`,
      'front'
    ),
    // Abs (Rectus Abdominis - 3 clean paired bands + lower V)
    renderMuscleGroup(
      'abs',
      primarySet,
      secondarySet,
      `<rect x="71.5" y="79" width="7.2" height="9.2" rx="2.2" />
       <rect x="81.3" y="79" width="7.2" height="9.2" rx="2.2" />
       <rect x="71.5" y="90.2" width="7.2" height="9.2" rx="2.2" />
       <rect x="81.3" y="90.2" width="7.2" height="9.2" rx="2.2" />
       <path d="M71.5 101.5 L78.7 101.5 L78.7 115.5 L73.8 113.5 Z" />
       <path d="M81.3 101.5 L88.5 101.5 L86.2 113.5 L81.3 115.5 Z" />`
    ),
    // Obliques
    renderMuscleGroup(
      'obliques',
      primarySet,
      secondarySet,
      `<path d="M61 78.5 C64 78.5 68 80 69.5 82 L69.5 111.5 C65.5 111 62 108 60.5 103 C59.5 95 59.5 85 61 78.5 Z" />
       <path d="M99 78.5 C96 78.5 92 80 90.5 82 L90.5 111.5 C94.5 111 98 108 99.5 103 C100.5 95 100.5 85 99 78.5 Z" />`
    ),
    // Quadriceps
    renderMuscleGroup(
      'quadriceps',
      primarySet,
      secondarySet,
      `<path d="M61 120.5 C57.5 133 58 148 61.5 162.5 C65.5 164.5 70.5 163.5 73 159.5 C74.5 147 74.5 133 72 121.5 Z" />
       <path d="M99 120.5 C102.5 133 102 148 98.5 162.5 C94.5 164.5 89.5 163.5 87 159.5 C85.5 147 85.5 133 88 121.5 Z" />`
    ),
    // Adductors (Inner Thighs)
    renderMuscleGroup(
      'adductors',
      primarySet,
      secondarySet,
      `<path d="M73 122 L78.8 124.5 L76.8 153 C75 154.5 73.5 153.5 73 150.5 Z" />
       <path d="M87 122 L81.2 124.5 L83.2 153 C85 154.5 86.5 153.5 87 150.5 Z" />`
    ),
    // Anterior Shins (calves_front)
    renderMuscleGroup(
      'calves_front',
      primarySet,
      secondarySet,
      `<path d="M64.5 170.5 C63.5 181 64 195 65.5 205.5 L71 205.5 C72 195 72.5 181 71.5 170.5 Z" />
       <path d="M95.5 170.5 C96.5 181 96 195 94.5 205.5 L89 205.5 C88 195 87.5 181 88.5 170.5 Z" />`
    ),
    // Outer lower-leg gastrocnemius flare visible from front
    renderMuscleGroup(
      frontOuterCalfSlug,
      primarySet,
      secondarySet,
      `<path d="M63.5 173 C60.5 179 60.5 189 63 196 L64.2 195 C63.5 187 63.5 179 64.2 173 Z" />
       <path d="M96.5 173 C99.5 179 99.5 189 97 196 L95.8 195 C96.5 187 96.5 179 95.8 173 Z" />`,
      'front-outer-flare'
    )
  ].join('\n');

  // BACK (POSTERIOR) FIGURE — centered at x = 240
  const backBaseSilhouette = `
    <g data-anatomy-silhouette="back" fill="${MUSCLE_MAP_PALETTE.bodyBaseFill}" stroke="${MUSCLE_MAP_PALETTE.bodyBaseStroke}" stroke-width="1.15" stroke-linejoin="round">
      <!-- Head & Neck -->
      <ellipse cx="240" cy="31" rx="9.5" ry="11.5" />
      <path d="M234.5 41.5 L234.5 49 L222 53 L258 53 L245.5 49 L245.5 41.5 Z" />
      <!-- Torso, Arms, Hands, Legs, Feet base outline -->
      <path d="M222 53 C213 54 207 60 204 70 L196 101 L191 124 C190 128 193 130 196 128 L201 118 L207 99 L214 78 L218 100 L220 116 C216 128 217 146 220 165 L221 206 L216 214 C215 216 218 218 224 218 L233 217 L234 207 L236 165 L240 135 L244 165 L246 207 L247 217 L256 218 C262 218 265 216 264 214 L259 206 L260 165 C263 146 264 128 260 116 L262 100 L266 78 L273 99 L279 118 L284 128 C287 130 290 128 289 124 L284 101 L276 70 C273 60 267 54 258 53 Z" />
    </g>
  `;

  const backMuscles = [
    // Trapezius (Diamond hood from neck across upper shoulders to mid-back)
    renderMuscleGroup(
      'trapezius',
      primarySet,
      secondarySet,
      `<path d="M235 46 L245 46 L259 55.5 L248 68.5 L240 79.5 L232 68.5 L221 55.5 Z" />`
    ),
    // Rear Delts
    renderMuscleGroup(
      'rear_delts',
      primarySet,
      secondarySet,
      `<path d="M219.5 55.5 C211.5 56.5 206.5 62 206 70.5 C209.5 72.5 215.5 71 218.5 66.5 C220.5 63.5 220.5 58.5 219.5 55.5 Z" />
       <path d="M260.5 55.5 C268.5 56.5 273.5 62 274 70.5 C270.5 72.5 264.5 71 261.5 66.5 C259.5 63.5 259.5 58.5 260.5 55.5 Z" />`
    ),
    // Lats & Upper Back
    renderMuscleGroup(
      'lats_upper_back',
      primarySet,
      secondarySet,
      `<path d="M220.5 67.5 L232 70.5 L239 81.5 L238.5 98.5 L222 97.5 C218.5 89 218 76.5 220.5 67.5 Z" />
       <path d="M259.5 67.5 L248 70.5 L241 81.5 L241.5 98.5 L258 97.5 C261.5 89 262 76.5 259.5 67.5 Z" />`
    ),
    // Lower Back (Erector Spinae / Lumbar)
    renderMuscleGroup(
      'lower_back',
      primarySet,
      secondarySet,
      `<path d="M227 100 L239 100.5 L239 114.5 L229.5 113.5 C227.5 109.5 226.5 104.5 227 100 Z" />
       <path d="M253 100 L241 100.5 L241 114.5 L250.5 113.5 C252.5 109.5 253.5 104.5 253 100 Z" />`
    ),
    // Triceps
    renderMuscleGroup(
      'triceps',
      primarySet,
      secondarySet,
      `<path d="M206.5 72.5 C203 79 202 88.5 203.5 95.5 C206.5 96.5 210.5 94.5 212.5 88.5 C214 83.5 214 76.5 212.5 72.5 Z" />
       <path d="M273.5 72.5 C277 79 278 88.5 276.5 95.5 C273.5 96.5 269.5 94.5 267.5 88.5 C266 83.5 266 76.5 267.5 72.5 Z" />`
    ),
    // Forearms (Posterior)
    renderMuscleGroup(
      'forearms',
      primarySet,
      secondarySet,
      `<path d="M202.5 97 C199.5 103 196.5 113 195.5 121.5 L200 122 C202.5 114.5 205.5 105.5 207.5 98 Z" />
       <path d="M277.5 97 C280.5 103 283.5 113 284.5 121.5 L280 122 C277.5 114.5 274.5 105.5 272.5 98 Z" />`,
      'back'
    ),
    // Hip Abductors (Gluteus Medius / Outer Hips)
    renderMuscleGroup(
      'abductors',
      primarySet,
      secondarySet,
      `<path d="M220.5 112 C217 117 216 125 217.5 131.5 L221.5 130.5 C221 124.5 221.5 118 223.5 113.5 Z" />
       <path d="M259.5 112 C263 117 264 125 262.5 131.5 L258.5 130.5 C259 124.5 258.5 118 256.5 113.5 Z" />`
    ),
    // Glutes (Gluteus Maximus)
    renderMuscleGroup(
      'glutes',
      primarySet,
      secondarySet,
      `<path d="M223.5 115 C228 114 235.5 115 239 118 L239 135 C234 138 225.5 137.5 221.5 132 C220.5 126 221 119.5 223.5 115 Z" />
       <path d="M256.5 115 C252 114 244.5 115 241 118 L241 135 C246 138 254.5 137.5 258.5 132 C259.5 126 259 119.5 256.5 115 Z" />`
    ),
    // Hamstrings
    renderMuscleGroup(
      'hamstrings',
      primarySet,
      secondarySet,
      `<path d="M221.5 138.5 C225.5 140 233 140 237 138.5 L235.5 163.5 C232 165.5 225.5 165.5 222.5 163 Z" />
       <path d="M258.5 138.5 C254.5 140 247 140 243 138.5 L244.5 163.5 C248 165.5 254.5 165.5 257.5 163 Z" />`
    ),
    // Calves (Gastrocnemius & Soleus)
    renderMuscleGroup(
      'calves',
      primarySet,
      secondarySet,
      `<path d="M223.5 169.5 C220.5 177.5 221 188.5 224.5 196.5 L226 205.5 L231.5 205.5 L233 196 C235.5 188 235.5 177.5 233 169.5 Z" />
       <path d="M256.5 169.5 C259.5 177.5 259 188.5 255.5 196.5 L254 205.5 L248.5 205.5 L247 196 C244.5 188 244.5 177.5 247 169.5 Z" />`
    )
  ].join('\n');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 228" role="img" aria-label="${ariaLabel}" data-testid="muscle-anatomy-svg" class="w-full max-w-[300px] h-auto block mx-auto select-none">
  <rect x="1" y="1" width="318" height="226" rx="12" fill="${MUSCLE_MAP_PALETTE.background}" stroke="#1e293b" stroke-width="1" />
  <text x="80" y="15" text-anchor="middle" fill="${MUSCLE_MAP_PALETTE.labelColor}" font-size="10" font-weight="800" font-family="system-ui, -apple-system, sans-serif" letter-spacing="1.2">FRONT</text>
  <line x1="160" y1="14" x2="160" y2="216" stroke="${MUSCLE_MAP_PALETTE.dividerColor}" stroke-width="1" stroke-dasharray="3 3" opacity="0.7" />
  <text x="240" y="15" text-anchor="middle" fill="${MUSCLE_MAP_PALETTE.labelColor}" font-size="10" font-weight="800" font-family="system-ui, -apple-system, sans-serif" letter-spacing="1.2">BACK</text>
  ${frontBaseSilhouette}
  ${frontMuscles}
  ${backBaseSilhouette}
  ${backMuscles}
</svg>`;
}

/**
 * Renders the complete dark-mode muscle map panel HTML (inline SVG + 2-swatch
 * legend + plain-text Primary/Secondary summary) ready to embed inside an
 * exercise card collapsible drawer.
 */
export function renderExerciseMuscleMapPanelHtml(
  exercise: ExerciseMuscleInput | string,
  options?: { resolved?: ResolvedExerciseMuscles }
): string {
  const resolved = options?.resolved ?? resolveExerciseMuscles(exercise);
  if (!resolved.hasTargets) {
    return '';
  }

  const exerciseName = typeof exercise === 'string' ? exercise : String(exercise?.name || '').trim();
  const svgMarkup = renderMuscleMapSvg({
    primary: resolved.primary,
    secondary: resolved.secondary,
    exerciseName
  });

  const primaryText = resolved.primaryLabels.length
    ? resolved.primaryLabels.join(', ')
    : 'None';
  const secondaryText = resolved.secondaryLabels.length
    ? resolved.secondaryLabels.join(', ')
    : '';

  const summaryLine = secondaryText
    ? `<strong class="text-emerald-300">Primary:</strong> ${escapeHtmlAttr(primaryText)} <span class="text-slate-500 mx-1" aria-hidden="true">•</span> <strong class="text-amber-300">Secondary:</strong> ${escapeHtmlAttr(secondaryText)}`
    : `<strong class="text-emerald-300">Primary:</strong> ${escapeHtmlAttr(primaryText)}`;

  return `
    <div class="rounded-xl bg-slate-950/95 border border-slate-700/90 p-3 space-y-2.5 w-full min-w-0" data-muscle-map-content="true">
      <div class="flex flex-wrap items-center justify-between gap-2 w-full min-w-0">
        <span class="text-[0.6875rem] font-extrabold uppercase tracking-wider text-slate-300 whitespace-normal break-normal">Target Muscles (Front &amp; Back)</span>
        <div class="flex flex-wrap items-center gap-3 text-[0.6875rem] font-bold text-slate-200" aria-label="Muscle highlight legend">
          <span class="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span class="inline-block w-2.5 h-2.5 rounded-sm border border-emerald-300" style="background-color: ${MUSCLE_MAP_PALETTE.primaryFill};" aria-hidden="true"></span>
            <span>Primary</span>
          </span>
          <span class="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span class="inline-block w-2.5 h-2.5 rounded-sm border border-amber-300" style="background-color: rgba(245, 158, 11, 0.45);" aria-hidden="true"></span>
            <span>Secondary</span>
          </span>
        </div>
      </div>
      <div class="w-full min-w-0 overflow-hidden">
        ${svgMarkup}
      </div>
      <p class="text-xs text-slate-200 leading-relaxed whitespace-normal break-normal m-0" data-muscle-map-summary="true">
        ${summaryLine}
      </p>
    </div>
  `;
}
