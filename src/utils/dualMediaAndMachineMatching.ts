/**
 * Phase 3: Dual-Media Content Integration, Global Favorite Video Override,
 *          & Equipment-Accurate Machine Photo Matching Engine
 *
 * Architecture & Behavioral UX Guarantees:
 * - Strict Layer 1 / Layer 2 Dual-Media Hierarchy:
 *     Layer 1 (Top, inside open exercise card): 3-to-5s strictly SILENT auto-playing
 *       GIF loop (<img>, zero <audio>/<video>/autoplay iframe) so device music,
 *       podcasts, and screen readers are NEVER interrupted or ducked.
 *     Layer 2 (Below Layer 1): Detailed step-by-step video tutorial hidden behind a
 *       clear >= 44x44px disclosure button (defaultExpanded: false; iframe/video
 *       never mounted until the user taps).
 * - Global Favorite Video Override:
 *     Resolves by canonical exercise ID (and legacy base ID) across ALL weeks, days,
 *     and multi-frequency occurrences.
 *     Priority order for Layer 2:
 *       1. Global Favorite Video Override (user-saved URL)
 *       2. Confirmed Machine Photo Match Tutorial
 *       3. Default Verified Exercise Tutorial
 * - Equipment-Accurate Machine Photo Matching:
 *     When a user uploads a machine photo and confirms the match (via server-side
 *     Gemini vision or 1-tap machine picker), BOTH Layer 1 (equipment modality,
 *     silent loop, cue) AND Layer 2 (machine-matched tutorial) update together.
 * - Accessibility & ELI12:
 *     WCAG 2.2 AA >= 4.5:1 contrast in Dark & Light modes, >= 44x44px tap targets,
 *     prefers-reduced-motion pause support, Grade 6-8 plain English.
 */

import {
  extractYouTubeVideoId,
  inferMovementLoopKey,
  STANDARDIZED_LOCAL_LOOP_DEMOS
} from './deepReviewNutritionWorkoutMedia';
import {
  inferExerciseEquipmentModality,
  resolveMultiFrequencyFamilyKey,
  type EquipmentModality
} from './advancedWorkoutTrackingAndNutrition';

export type EquipmentModalityKey = EquipmentModality | 'cardio_machine';

export type MovementLoopKey = keyof typeof STANDARDIZED_LOCAL_LOOP_DEMOS;
export type MachineLoadMode = 'pin_stack' | 'plate_2sides' | 'cable_stack' | 'bodyweight';

export function normalizeMovementLoopKey(rawKey?: string | null): MovementLoopKey | null {
  const clean = String(rawKey || '').trim().toLowerCase();
  if (clean === 'push' || clean === 'push_press') return 'push';
  if (clean === 'pull' || clean === 'pull_row') return 'pull';
  if (clean === 'squat' || clean === 'squat_hinge') return 'squat';
  if (clean === 'isolation' || clean === 'isolation_core') return 'isolation';
  if (clean === 'cardio' || clean === 'cardio_stride') return 'cardio';
  return null;
}

export interface CuratedMachineProfile {
  catalogKey: string;
  machineName: string;
  shortLabel: string;
  category:
    | 'chest_press'
    | 'incline_press'
    | 'chest_fly'
    | 'shoulder_press'
    | 'row'
    | 'lat_pulldown'
    | 'leg_press'
    | 'squat_machine'
    | 'leg_curl'
    | 'leg_extension'
    | 'calf_machine'
    | 'hip_glute'
    | 'triceps_cable'
    | 'biceps_curl'
    | 'core_cable'
    | 'cardio_machine';
  equipmentModality: EquipmentModalityKey;
  movementLoopKey: MovementLoopKey;
  loopGifUrl: string;
  loadMode: MachineLoadMode;
  loadModeLabel: string;
  tutorialVideoUrl: string;
  tutorialTitle: string;
  setupCue: string;
  searchKeywords: string[];
}

export interface NormalizedVideoResult {
  isValid: boolean;
  provider: 'youtube' | 'vimeo' | 'direct_video' | 'direct_gif' | 'invalid';
  rawUrl: string;
  canonicalWatchUrl: string;
  embedUrl: string | null;
  videoId: string | null;
  isDirectVideo: boolean;
  isDirectGif: boolean;
  errorMessage: string | null;
}

export interface ConfirmedMachineMediaProfile {
  canonicalExId: string;
  catalogKey: string;
  machineName: string;
  equipmentModality: EquipmentModalityKey;
  movementLoopKey: MovementLoopKey;
  loopGifUrl: string;
  loadMode: MachineLoadMode;
  loadModeLabel: string;
  tutorialVideoUrl: string;
  tutorialTitle: string;
  setupCue: string;
  photoDataUrl?: string;
  confidenceLabel?: string;
  confirmedAtIso: string;
}

export interface PendingMachinePhotoProposal {
  canonicalExId: string;
  exId: string;
  exerciseName: string;
  status: 'analyzing' | 'ready' | 'error';
  photoDataUrl: string;
  detectedCatalogKey: string;
  machineName: string;
  equipmentModality: EquipmentModalityKey;
  movementLoopKey: MovementLoopKey;
  loopGifUrl: string;
  loadMode: MachineLoadMode;
  loadModeLabel: string;
  tutorialVideoUrl: string;
  tutorialTitle: string;
  setupCue: string;
  confidenceLabel: string;
  errorMessage?: string;
  showPicker?: boolean;
}

export interface DualMediaExerciseInput {
  id: string;
  originalId?: string;
  exerciseID?: string;
  name: string;
  equipType?: string;
  equipLabel?: string;
  isSwappedMachine?: boolean;
  custom_video_url?: string;
  videoUrl?: string;
}

export interface StrictDualMediaHierarchyResult {
  canonicalExId: string;
  baseExId: string;
  layer1SilentLoop: {
    gifUrl: string;
    movementLoopKey: MovementLoopKey;
    equipmentModality: EquipmentModalityKey;
    equipmentLabel: string;
    patternLabel: string;
    unboxedKickerText: string;
    movementCue: string;
    setupCue: string;
    durationLabel: string;
    isStrictlySilent: true;
    audioFocusSafe: true;
    usesAudioElement: false;
    usesAutoplayVideo: false;
    isPaused: boolean;
    isMachineMatched: boolean;
    matchedMachineName: string | null;
    matchedPhotoDataUrl: string | null;
    pauseToggleLabel: string;
  };
  layer2VideoTutorial: {
    defaultExpanded: false;
    isExpanded: boolean;
    sourcePriority: 'favorite_override' | 'machine_match' | 'default_verified' | 'none';
    hasFavoriteOverride: boolean;
    hasMachineMatchTutorial: boolean;
    sourceBadgeText: string;
    sourceSubtitle: string;
    tutorialTitle: string;
    toggleButtonLabel: string;
    favoriteButtonLabel: string;
    watchUrl: string;
    embedUrl: string | null;
    isDirectVideo: boolean;
    isDirectGif: boolean;
    mountsAudioOrIframeByDefault: false;
  };
}

export const CURATED_MACHINE_CATALOG: readonly CuratedMachineProfile[] = [
  {
    catalogKey: 'seated_chest_press_pin',
    machineName: 'Seated Chest Press Machine',
    shortLabel: 'Seated Chest Press (Pin)',
    category: 'chest_press',
    equipmentModality: 'machine',
    movementLoopKey: 'push',
    loopGifUrl: STANDARDIZED_LOCAL_LOOP_DEMOS.push.loopUrl,
    loadMode: 'pin_stack',
    loadModeLabel: 'Pin Stack',
    tutorialVideoUrl: 'https://www.youtube.com/watch?v=xUm0BiZCWlQ',
    tutorialTitle: 'Seated Chest Press Machine Tutorial',
    setupCue: 'Set seat so handles line up with mid-chest. Push smooth and stop just before locking elbows.',
    searchKeywords: ['bench', 'chest', 'press', 'pec', 'push']
  },
  {
    catalogKey: 'plate_loaded_chest_press',
    machineName: 'Plate-Loaded Chest Press Machine',
    shortLabel: 'Plate-Loaded Chest Press',
    category: 'chest_press',
    equipmentModality: 'machine',
    movementLoopKey: 'push',
    loopGifUrl: STANDARDIZED_LOCAL_LOOP_DEMOS.push.loopUrl,
    loadMode: 'plate_2sides',
    loadModeLabel: 'Plates (Each Side)',
    tutorialVideoUrl: 'https://www.youtube.com/watch?v=sqNwDkUU_Ps',
    tutorialTitle: 'Plate-Loaded Chest Press Tutorial',
    setupCue: 'Keep shoulder blades flat on the back pad. Drive the handles forward in a steady arc.',
    searchKeywords: ['bench', 'chest', 'press', 'hammer strength', 'iso']
  },
  {
    catalogKey: 'incline_chest_press_machine',
    machineName: 'Incline Chest Press Machine',
    shortLabel: 'Incline Chest Press',
    category: 'incline_press',
    equipmentModality: 'machine',
    movementLoopKey: 'push',
    loopGifUrl: STANDARDIZED_LOCAL_LOOP_DEMOS.push.loopUrl,
    loadMode: 'plate_2sides',
    loadModeLabel: 'Plates (Each Side)',
    tutorialVideoUrl: 'https://www.youtube.com/watch?v=0G2_XV7slIg',
    tutorialTitle: 'Incline Chest Press Machine Tutorial',
    setupCue: 'Line handles up with upper chest. Lower slow for 2 seconds, then press up strong.',
    searchKeywords: ['incline', 'upper chest', 'chest', 'press']
  },
  {
    catalogKey: 'pec_deck_fly_machine',
    machineName: 'Pec Deck / Machine Chest Fly',
    shortLabel: 'Pec Deck Chest Fly',
    category: 'chest_fly',
    equipmentModality: 'machine',
    movementLoopKey: 'isolation',
    loopGifUrl: STANDARDIZED_LOCAL_LOOP_DEMOS.isolation.loopUrl,
    loadMode: 'pin_stack',
    loadModeLabel: 'Pin Stack',
    tutorialVideoUrl: 'https://www.youtube.com/watch?v=Z57CtFmRMxA',
    tutorialTitle: 'Pec Deck Chest Fly Tutorial',
    setupCue: 'Keep a slight bend in your elbows. Bring handles together slowly and squeeze your chest.',
    searchKeywords: ['fly', 'flye', 'pec', 'cable fly', 'chest']
  },
  {
    catalogKey: 'overhead_shoulder_press_machine',
    machineName: 'Machine Shoulder Press',
    shortLabel: 'Machine Shoulder Press',
    category: 'shoulder_press',
    equipmentModality: 'machine',
    movementLoopKey: 'push',
    loopGifUrl: STANDARDIZED_LOCAL_LOOP_DEMOS.push.loopUrl,
    loadMode: 'pin_stack',
    loadModeLabel: 'Pin Stack',
    tutorialVideoUrl: 'https://www.youtube.com/watch?v=Wqq43dKW1TU',
    tutorialTitle: 'Machine Shoulder Press Tutorial',
    setupCue: 'Set seat so handles start near ear height. Press straight up without arching your lower back.',
    searchKeywords: ['ohp', 'shoulder', 'overhead', 'delts', 'military']
  },
  {
    catalogKey: 'lat_pulldown_cable_machine',
    machineName: 'Lat Pulldown Cable Machine',
    shortLabel: 'Lat Pulldown Machine',
    category: 'lat_pulldown',
    equipmentModality: 'cable',
    movementLoopKey: 'pull',
    loopGifUrl: STANDARDIZED_LOCAL_LOOP_DEMOS.pull.loopUrl,
    loadMode: 'cable_stack',
    loadModeLabel: 'Cable Pin Stack',
    tutorialVideoUrl: 'https://www.youtube.com/watch?v=CAwf7n6Luuc',
    tutorialTitle: 'Lat Pulldown Machine Tutorial',
    setupCue: 'Lock thighs snug under the knee pad. Pull elbows down toward your hips, not behind you.',
    searchKeywords: ['pulldown', 'pull-up', 'pullup', 'lat', 'back']
  },
  {
    catalogKey: 'seated_cable_row_machine',
    machineName: 'Seated Cable Row Machine',
    shortLabel: 'Seated Cable Row',
    category: 'row',
    equipmentModality: 'cable',
    movementLoopKey: 'pull',
    loopGifUrl: STANDARDIZED_LOCAL_LOOP_DEMOS.pull.loopUrl,
    loadMode: 'cable_stack',
    loadModeLabel: 'Cable Pin Stack',
    tutorialVideoUrl: 'https://www.youtube.com/watch?v=GZbfZ033f74',
    tutorialTitle: 'Seated Cable Row Tutorial',
    setupCue: 'Sit tall with chest proud. Pull handle to your lower ribs and pause 1 second.',
    searchKeywords: ['row', 'back', 'cable', 'mid back']
  },
  {
    catalogKey: 'chest_supported_row_machine',
    machineName: 'Chest-Supported Row Machine',
    shortLabel: 'Chest-Supported Row',
    category: 'row',
    equipmentModality: 'machine',
    movementLoopKey: 'pull',
    loopGifUrl: STANDARDIZED_LOCAL_LOOP_DEMOS.pull.loopUrl,
    loadMode: 'pin_stack',
    loadModeLabel: 'Pin Stack',
    tutorialVideoUrl: 'https://www.youtube.com/watch?v=H75im7fAUMo',
    tutorialTitle: 'Chest-Supported Row Machine Tutorial',
    setupCue: 'Keep your chest pressed against the pad. Pull elbows back and squeeze shoulder blades together.',
    searchKeywords: ['row', 'back', 't-bar', 'supported', 'pull']
  },
  {
    catalogKey: 'leg_press_45_machine',
    machineName: '45° Leg Press Machine',
    shortLabel: '45° Leg Press',
    category: 'leg_press',
    equipmentModality: 'machine',
    movementLoopKey: 'squat',
    loopGifUrl: STANDARDIZED_LOCAL_LOOP_DEMOS.squat.loopUrl,
    loadMode: 'plate_2sides',
    loadModeLabel: 'Plates (Each Side)',
    tutorialVideoUrl: 'https://www.youtube.com/watch?v=IZxyjW7MPJQ',
    tutorialTitle: '45° Leg Press Machine Tutorial',
    setupCue: 'Keep lower back and hips glued to the seat. Push through full feet without locking knees.',
    searchKeywords: ['squat', 'leg press', 'quad', 'legs', 'lower']
  },
  {
    catalogKey: 'hack_squat_machine',
    machineName: 'Hack Squat Machine',
    shortLabel: 'Hack Squat Machine',
    category: 'squat_machine',
    equipmentModality: 'machine',
    movementLoopKey: 'squat',
    loopGifUrl: STANDARDIZED_LOCAL_LOOP_DEMOS.squat.loopUrl,
    loadMode: 'plate_2sides',
    loadModeLabel: 'Plates (Each Side)',
    tutorialVideoUrl: 'https://www.youtube.com/watch?v=0tn5K9NlCfo',
    tutorialTitle: 'Hack Squat Machine Tutorial',
    setupCue: 'Press shoulders firmly into pads. Lower with control until thighs are parallel, then drive up.',
    searchKeywords: ['squat', 'hack', 'quad', 'legs']
  },
  {
    catalogKey: 'seated_leg_curl_machine',
    machineName: 'Seated Leg Curl Machine',
    shortLabel: 'Seated Leg Curl',
    category: 'leg_curl',
    equipmentModality: 'machine',
    movementLoopKey: 'squat',
    loopGifUrl: STANDARDIZED_LOCAL_LOOP_DEMOS.squat.loopUrl,
    loadMode: 'pin_stack',
    loadModeLabel: 'Pin Stack',
    tutorialVideoUrl: 'https://www.youtube.com/watch?v=Orxowest56U',
    tutorialTitle: 'Seated Leg Curl Machine Tutorial',
    setupCue: 'Line your knee joint up with the machine pivot. Pull pad under your seat and control the return.',
    searchKeywords: ['curl', 'hamstring', 'rdl', 'deadlift', 'hinge', 'posterior']
  },
  {
    catalogKey: 'leg_extension_machine',
    machineName: 'Seated Leg Extension Machine',
    shortLabel: 'Leg Extension Machine',
    category: 'leg_extension',
    equipmentModality: 'machine',
    movementLoopKey: 'isolation',
    loopGifUrl: STANDARDIZED_LOCAL_LOOP_DEMOS.isolation.loopUrl,
    loadMode: 'pin_stack',
    loadModeLabel: 'Pin Stack',
    tutorialVideoUrl: 'https://www.youtube.com/watch?v=YyvSfVjQeL0',
    tutorialTitle: 'Leg Extension Machine Tutorial',
    setupCue: 'Set ankle pad right above your shoes. Straighten legs smoothly and pause briefly at the top.',
    searchKeywords: ['extension', 'quad', 'squat', 'lunge', 'split squat']
  },
  {
    catalogKey: 'standing_calf_raise_machine',
    machineName: 'Standing Calf Raise Machine',
    shortLabel: 'Standing Calf Machine',
    category: 'calf_machine',
    equipmentModality: 'machine',
    movementLoopKey: 'isolation',
    loopGifUrl: STANDARDIZED_LOCAL_LOOP_DEMOS.isolation.loopUrl,
    loadMode: 'pin_stack',
    loadModeLabel: 'Pin Stack',
    tutorialVideoUrl: 'https://www.youtube.com/watch?v=-M4-G8p8fmc',
    tutorialTitle: 'Standing Calf Raise Machine Tutorial',
    setupCue: 'Pause 1 second in the full bottom stretch. Rise high onto your big toes and squeeze.',
    searchKeywords: ['calf', 'calves', 'raise']
  },
  {
    catalogKey: 'hip_thrust_glute_machine',
    machineName: 'Glute Drive / Hip Thrust Machine',
    shortLabel: 'Hip Thrust Machine',
    category: 'hip_glute',
    equipmentModality: 'machine',
    movementLoopKey: 'squat',
    loopGifUrl: STANDARDIZED_LOCAL_LOOP_DEMOS.squat.loopUrl,
    loadMode: 'plate_2sides',
    loadModeLabel: 'Plates (Each Side)',
    tutorialVideoUrl: 'https://www.youtube.com/watch?v=LM8XHLYJoYs',
    tutorialTitle: 'Hip Thrust Machine Tutorial',
    setupCue: 'Fasten lap belt snug across hips. Tuck chin slightly and squeeze glutes hard at the top.',
    searchKeywords: ['hip thrust', 'glute', 'bridge', 'deadlift']
  },
  {
    catalogKey: 'cable_triceps_pulley',
    machineName: 'Cable Pulley Station (Triceps / Face Pull)',
    shortLabel: 'Cable Pulley Station',
    category: 'triceps_cable',
    equipmentModality: 'cable',
    movementLoopKey: 'isolation',
    loopGifUrl: STANDARDIZED_LOCAL_LOOP_DEMOS.isolation.loopUrl,
    loadMode: 'cable_stack',
    loadModeLabel: 'Cable Pin Stack',
    tutorialVideoUrl: 'https://www.youtube.com/watch?v=2-LAMcpzODU',
    tutorialTitle: 'Cable Pulley Station Tutorial',
    setupCue: 'Pin elbows softly by your sides and move slowly. Keep steady tension on the cable.',
    searchKeywords: ['tricep', 'pushdown', 'face pull', 'lateral', 'cable', 'rope']
  },
  {
    catalogKey: 'preacher_biceps_curl_machine',
    machineName: 'Machine Biceps Curl',
    shortLabel: 'Machine Biceps Curl',
    category: 'biceps_curl',
    equipmentModality: 'machine',
    movementLoopKey: 'isolation',
    loopGifUrl: STANDARDIZED_LOCAL_LOOP_DEMOS.isolation.loopUrl,
    loadMode: 'pin_stack',
    loadModeLabel: 'Pin Stack',
    tutorialVideoUrl: 'https://www.youtube.com/watch?v=M_uPU0b4_oY',
    tutorialTitle: 'Machine Biceps Curl Tutorial',
    setupCue: 'Rest upper arms flat on the pad. Curl smoothly without lifting your elbows off the pad.',
    searchKeywords: ['curl', 'bicep', 'biceps', 'arm']
  },
  {
    catalogKey: 'cable_ab_crunch_station',
    machineName: 'High-Pulley Cable Crunch / Ab Machine',
    shortLabel: 'Cable / Ab Crunch Machine',
    category: 'core_cable',
    equipmentModality: 'cable',
    movementLoopKey: 'isolation',
    loopGifUrl: STANDARDIZED_LOCAL_LOOP_DEMOS.isolation.loopUrl,
    loadMode: 'cable_stack',
    loadModeLabel: 'Cable Pin Stack',
    tutorialVideoUrl: 'https://www.youtube.com/watch?v=2fbujeH3F0E',
    tutorialTitle: 'Cable Crunch Tutorial',
    setupCue: 'Keep hips still and curl ribs down toward your pelvis. Breathe out as you squeeze your abs.',
    searchKeywords: ['crunch', 'ab', 'core', 'plank', 'pallof']
  },
  {
    catalogKey: 'stationary_bike_erg_machine',
    machineName: 'Stationary Bike / Cardio Machine',
    shortLabel: 'Cardio Machine',
    category: 'cardio_machine',
    equipmentModality: 'cardio_machine',
    movementLoopKey: 'cardio',
    loopGifUrl: STANDARDIZED_LOCAL_LOOP_DEMOS.cardio.loopUrl,
    loadMode: 'pin_stack',
    loadModeLabel: 'Resistance Level',
    tutorialVideoUrl: 'https://www.youtube.com/watch?v=rM5e8gF0c9E',
    tutorialTitle: 'Stationary Bike Setup Tutorial',
    setupCue: 'Set seat height to hip bone level. Keep a steady Zone 2 pace where you can still talk.',
    searchKeywords: ['bike', 'cycling', 'cardio', 'treadmill', 'incline walk', 'elliptical']
  }
];

/**
 * Resolves a single canonical media key that stays identical across ALL weeks,
 * days, location tags, and multi-frequency appearances of the same exercise.
 */
export function resolveCanonicalMediaKey(exercise: {
  id?: string;
  originalId?: string;
  exerciseID?: string;
  name?: string;
}): string {
  const baseRaw = String(exercise.originalId || exercise.id || '')
    .replace(/__[a-z0-9_]+$/i, '')
    .trim();
  const cleanName = String(exercise.name || '').trim();
  const combined = `${baseRaw} ${cleanName}`.toLowerCase();
  if (/\b(calf\s*raises?|tue_calf|sat_calf|sat_seated_calf)\b/i.test(combined)) {
    return 'family_calf_raise';
  }
  const familyKey = resolveMultiFrequencyFamilyKey(baseRaw, cleanName);
  if (familyKey && familyKey !== 'ex_unknown') {
    return familyKey.replace(/__[a-z0-9_]+$/i, '').toLowerCase();
  }
  const fallback = String(exercise.exerciseID || baseRaw || 'exercise')
    .replace(/__[a-z0-9_]+$/i, '')
    .trim()
    .toLowerCase();
  return fallback || 'exercise';
}

/**
 * Finds a curated machine profile by catalogKey.
 */
export function getCuratedMachineByKey(catalogKey: string): CuratedMachineProfile | null {
  const clean = String(catalogKey || '').trim().toLowerCase();
  if (!clean) return null;
  return CURATED_MACHINE_CATALOG.find((item) => item.catalogKey === clean) || null;
}

/**
 * Returns the top 5 most relevant curated gym machines for a given exercise
 * (used both to ground the server-side Gemini vision prompt and to power the
 * calm 1-tap "Pick Another Machine" chip strip).
 */
function matchesKeywordBoundary(haystack: string, keyword: string): boolean {
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return new RegExp(`\\b${escaped}\\b`, 'i').test(haystack);
}

export function getCandidateMachinesForExercise(exercise: {
  id?: string;
  name?: string;
  equipType?: string;
}): CuratedMachineProfile[] {
  const haystack = `${String(exercise.id || '')} ${String(exercise.name || '')} ${String(exercise.equipType || '')}`
    .replace(/_/g, ' ')
    .toLowerCase();

  const isHipThrustOrGlute = /\b(hip\s*thrust|glute\s*bridge|glute\s*drive|glute)\b/i.test(haystack);
  const isStandaloneThruster = /\bthruster(s)?\b/i.test(haystack) && !isHipThrustOrGlute;

  const scored = CURATED_MACHINE_CATALOG.map((machine) => {
    let score = 0;
    for (const kw of machine.searchKeywords) {
      if (matchesKeywordBoundary(haystack, kw)) {
        score += kw.includes(' ') ? 4 : 2;
      }
    }
    if (matchesKeywordBoundary(haystack, 'incline') && machine.category === 'incline_press') score += 5;
    if (matchesKeywordBoundary(haystack, 'fly') && machine.category === 'chest_fly') score += 5;
    if ((matchesKeywordBoundary(haystack, 'bench') || matchesKeywordBoundary(haystack, 'chest')) && machine.category === 'chest_press') score += 4;
    if ((matchesKeywordBoundary(haystack, 'ohp') || matchesKeywordBoundary(haystack, 'shoulder') || matchesKeywordBoundary(haystack, 'overhead') || isStandaloneThruster) && machine.category === 'shoulder_press') score += 5;
    if ((matchesKeywordBoundary(haystack, 'pulldown') || matchesKeywordBoundary(haystack, 'pull-up') || matchesKeywordBoundary(haystack, 'pullup')) && machine.category === 'lat_pulldown') score += 5;
    if (matchesKeywordBoundary(haystack, 'row') && machine.category === 'row') score += 5;
    if ((matchesKeywordBoundary(haystack, 'squat') || matchesKeywordBoundary(haystack, 'leg press')) && (machine.category === 'leg_press' || machine.category === 'squat_machine')) score += 5;
    if ((matchesKeywordBoundary(haystack, 'rdl') || matchesKeywordBoundary(haystack, 'hamstring') || matchesKeywordBoundary(haystack, 'leg curl')) && machine.category === 'leg_curl') score += 5;
    if (matchesKeywordBoundary(haystack, 'calf') && machine.category === 'calf_machine') score += 6;
    if (isHipThrustOrGlute && machine.category === 'hip_glute') score += 6;
    if ((matchesKeywordBoundary(haystack, 'tricep') || matchesKeywordBoundary(haystack, 'face pull') || matchesKeywordBoundary(haystack, 'lateral')) && machine.category === 'triceps_cable') score += 5;
    if (matchesKeywordBoundary(haystack, 'bicep') && machine.category === 'biceps_curl') score += 5;
    if ((matchesKeywordBoundary(haystack, 'crunch') || matchesKeywordBoundary(haystack, 'plank') || matchesKeywordBoundary(haystack, 'core')) && machine.category === 'core_cable') score += 5;
    if ((matchesKeywordBoundary(haystack, 'bike') || matchesKeywordBoundary(haystack, 'cardio') || matchesKeywordBoundary(haystack, 'walk')) && machine.category === 'cardio_machine') score += 6;
    return { machine, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const top = scored.filter((s) => s.score > 0).slice(0, 5).map((s) => s.machine);
  if (top.length >= 4) return top;

  const result = [...top];
  for (const fallback of CURATED_MACHINE_CATALOG) {
    if (result.length >= 5) break;
    if (!result.some((m) => m.catalogKey === fallback.catalogKey)) {
      result.push(fallback);
    }
  }
  return result;
}

/**
 * Extracts a numeric Vimeo video ID from standard Vimeo URLs.
 */
export function extractVimeoVideoId(url: string): string | null {
  const clean = String(url || '').trim();
  if (!clean) return null;
  const match = clean.match(/vimeo\.com\/(?:video\/)?(\d{6,12})/i);
  return match ? match[1] : null;
}

/**
 * Validates and normalizes a user-supplied custom favorite video URL.
 * Supports YouTube (watch?v=, youtu.be/, shorts/, embed/), Vimeo, and direct MP4/WebM/GIF.
 * CRITICAL Audio Protection: Embed URLs NEVER include autoplay=1.
 */
export function normalizeFavoriteVideoUrl(rawUrl: string): NormalizedVideoResult {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return {
      isValid: false,
      provider: 'invalid',
      rawUrl: '',
      canonicalWatchUrl: '',
      embedUrl: null,
      videoId: null,
      isDirectVideo: false,
      isDirectGif: false,
      errorMessage: 'Paste a YouTube, Vimeo, or video link first.'
    };
  }

  if (/^(javascript|data|vbscript):/i.test(trimmed)) {
    return {
      isValid: false,
      provider: 'invalid',
      rawUrl: trimmed,
      canonicalWatchUrl: '',
      embedUrl: null,
      videoId: null,
      isDirectVideo: false,
      isDirectGif: false,
      errorMessage: 'Please use a real https:// YouTube, Vimeo, or video link.'
    };
  }

  const ytId = extractYouTubeVideoId(trimmed);
  if (ytId) {
    return {
      isValid: true,
      provider: 'youtube',
      rawUrl: trimmed,
      canonicalWatchUrl: `https://www.youtube.com/watch?v=${ytId}`,
      embedUrl: `https://www.youtube-nocookie.com/embed/${ytId}?rel=0&modestbranding=1`,
      videoId: ytId,
      isDirectVideo: false,
      isDirectGif: false,
      errorMessage: null
    };
  }

  const vimeoId = extractVimeoVideoId(trimmed);
  if (vimeoId) {
    return {
      isValid: true,
      provider: 'vimeo',
      rawUrl: trimmed,
      canonicalWatchUrl: `https://vimeo.com/${vimeoId}`,
      embedUrl: `https://player.vimeo.com/video/${vimeoId}?dnt=1`,
      videoId: vimeoId,
      isDirectVideo: false,
      isDirectGif: false,
      errorMessage: null
    };
  }

  if (/^(https?:\/\/.+\.gif(\?.*)?|\/assets\/.+\.gif(\?.*)?)$/i.test(trimmed)) {
    return {
      isValid: true,
      provider: 'direct_gif',
      rawUrl: trimmed,
      canonicalWatchUrl: trimmed,
      embedUrl: trimmed,
      videoId: null,
      isDirectVideo: true,
      isDirectGif: true,
      errorMessage: null
    };
  }

  if (/^(https?:\/\/.+\.(mp4|webm)(\?.*)?|\/assets\/.+\.(mp4|webm)(\?.*)?)$/i.test(trimmed)) {
    return {
      isValid: true,
      provider: 'direct_video',
      rawUrl: trimmed,
      canonicalWatchUrl: trimmed,
      embedUrl: trimmed,
      videoId: null,
      isDirectVideo: true,
      isDirectGif: false,
      errorMessage: null
    };
  }

  return {
    isValid: false,
    provider: 'invalid',
    rawUrl: trimmed,
    canonicalWatchUrl: '',
    embedUrl: null,
    videoId: null,
    isDirectVideo: false,
    isDirectGif: false,
    errorMessage: 'Use a valid YouTube link (youtube.com/watch?v=... or youtu.be/...), Vimeo, or .mp4 link.'
  };
}

/**
 * Looks up a saved global Favorite Video URL using canonical exercise ID first,
 * then base exercise ID, then instance ID — ensuring 1-save applies across ALL weeks.
 */
export function resolveGlobalFavoriteVideoUrl(
  exercise: DualMediaExerciseInput,
  customVideosByEx: Record<string, string> | undefined | null
): string {
  const map = customVideosByEx || {};
  const canonicalExId = resolveCanonicalMediaKey(exercise);
  const baseExId = String(exercise.originalId || exercise.id || '').replace(/__[a-z0-9_]+$/i, '');
  const candidates = [
    map[canonicalExId],
    map[baseExId],
    map[exercise.id],
    exercise.custom_video_url
  ];
  for (const cand of candidates) {
    const clean = String(cand || '').trim();
    if (clean) return clean;
  }
  return '';
}

/**
 * Looks up a confirmed Machine Photo Match profile for an exercise across all weeks.
 */
export function resolveConfirmedMachineMediaProfile(
  exercise: DualMediaExerciseInput,
  machineMediaByEx: Record<string, ConfirmedMachineMediaProfile> | undefined | null
): ConfirmedMachineMediaProfile | null {
  const map = machineMediaByEx || {};
  const canonicalExId = resolveCanonicalMediaKey(exercise);
  const baseExId = String(exercise.originalId || exercise.id || '').replace(/__[a-z0-9_]+$/i, '');
  return map[canonicalExId] || map[baseExId] || map[exercise.id] || null;
}

/**
 * Builds a persisted ConfirmedMachineMediaProfile from a user-confirmed
 * machine photo proposal or curated catalog selection.
 */
export function buildConfirmedMachineMediaProfile(params: {
  canonicalExId: string;
  catalogKey?: string;
  machineName?: string;
  equipmentModality?: EquipmentModalityKey;
  movementLoopKey?: string;
  loadMode?: MachineLoadMode;
  setupCue?: string;
  photoDataUrl?: string;
  confidenceLabel?: string;
}): ConfirmedMachineMediaProfile {
  const catalogMatch = params.catalogKey ? getCuratedMachineByKey(params.catalogKey) : null;
  const fallbackMachine = CURATED_MACHINE_CATALOG[0];
  const resolvedLoopKey: MovementLoopKey =
    normalizeMovementLoopKey(params.movementLoopKey) ||
    (catalogMatch ? catalogMatch.movementLoopKey : fallbackMachine.movementLoopKey);
  const loopDemo =
    STANDARDIZED_LOCAL_LOOP_DEMOS[resolvedLoopKey] || STANDARDIZED_LOCAL_LOOP_DEMOS.push;
  const resolvedLoadMode: MachineLoadMode =
    params.loadMode || (catalogMatch ? catalogMatch.loadMode : 'pin_stack');
  const loadModeLabelMap: Record<MachineLoadMode, string> = {
    pin_stack: 'Pin Stack',
    plate_2sides: 'Plates (Each Side)',
    cable_stack: 'Cable Pin Stack',
    bodyweight: 'Bodyweight'
  };
  const resolvedName =
    String(params.machineName || '').trim() ||
    (catalogMatch ? catalogMatch.machineName : fallbackMachine.machineName);

  return {
    canonicalExId: String(params.canonicalExId || 'exercise'),
    catalogKey: catalogMatch ? catalogMatch.catalogKey : String(params.catalogKey || 'custom_machine'),
    machineName: resolvedName,
    equipmentModality:
      params.equipmentModality ||
      (catalogMatch ? catalogMatch.equipmentModality : 'machine'),
    movementLoopKey: resolvedLoopKey,
    loopGifUrl: catalogMatch ? catalogMatch.loopGifUrl : loopDemo.loopUrl,
    loadMode: resolvedLoadMode,
    loadModeLabel: catalogMatch ? catalogMatch.loadModeLabel : loadModeLabelMap[resolvedLoadMode],
    tutorialVideoUrl: catalogMatch ? catalogMatch.tutorialVideoUrl : fallbackMachine.tutorialVideoUrl,
    tutorialTitle: catalogMatch
      ? catalogMatch.tutorialTitle
      : `${resolvedName} Tutorial`,
    setupCue:
      String(params.setupCue || '').trim() ||
      (catalogMatch ? catalogMatch.setupCue : 'Adjust seat and pads so your joints line up before pressing.'),
    photoDataUrl: params.photoDataUrl || '',
    confidenceLabel: params.confidenceLabel || 'Confirmed Match',
    confirmedAtIso: new Date().toISOString()
  };
}

function formatModalityDisplayLabel(modality: EquipmentModalityKey): string {
  switch (modality) {
    case 'barbell':
      return 'Barbell';
    case 'dumbbell':
      return 'Dumbbell';
    case 'cable':
      return 'Cable Stack';
    case 'machine':
      return 'Machine';
    case 'bodyweight':
      return 'Bodyweight';
    case 'cardio_machine':
      return 'Cardio Machine';
    default:
      return 'Equipment';
  }
}

/**
 * Builds the strict 2-Layer Dual-Media presentation for an open exercise card:
 * - Layer 1 (Top): Strictly silent 3–5s auto-playing GIF loop matching active
 *   equipment OR confirmed gym machine photo match (zero audio/video/iframe).
 * - Layer 2 (Below): Expandable step-by-step video tutorial, collapsed by default,
 *   resolving Priority 1 (Global Favorite Video Override across all weeks) >
 *   Priority 2 (Confirmed Machine Match Tutorial) > Priority 3 (Default Verified).
 */
export function resolveStrictDualMediaHierarchy(params: {
  exercise: DualMediaExerciseInput;
  customVideosByEx?: Record<string, string>;
  machineMediaByEx?: Record<string, ConfirmedMachineMediaProfile>;
  defaultVideoUrl?: string;
  isVideoTutorialExpanded?: boolean;
  isLoopPaused?: boolean;
  prefersReducedMotion?: boolean;
}): StrictDualMediaHierarchyResult {
  const { exercise } = params;
  const canonicalExId = resolveCanonicalMediaKey(exercise);
  const baseExId = String(exercise.originalId || exercise.id || 'exercise').replace(/__[a-z0-9_]+$/i, '');

  const confirmedMachine = resolveConfirmedMachineMediaProfile(exercise, params.machineMediaByEx);

  const defaultModalitySpec = inferExerciseEquipmentModality(exercise);
  const defaultModality: EquipmentModalityKey = defaultModalitySpec.modality;
  const defaultLoopKey = inferMovementLoopKey({
    id: exercise.id,
    name: exercise.name,
    equipType: exercise.equipType
  });
  const effectiveModality: EquipmentModalityKey = confirmedMachine
    ? confirmedMachine.equipmentModality
    : defaultModality;
  const effectiveLoopKey: MovementLoopKey = confirmedMachine
    ? (normalizeMovementLoopKey(confirmedMachine.movementLoopKey) || defaultLoopKey)
    : defaultLoopKey;
  const loopAsset =
    STANDARDIZED_LOCAL_LOOP_DEMOS[effectiveLoopKey] || STANDARDIZED_LOCAL_LOOP_DEMOS.push;
  const effectiveGifUrl = confirmedMachine ? confirmedMachine.loopGifUrl : loopAsset.loopUrl;

  const equipmentLabel = confirmedMachine
    ? confirmedMachine.machineName
    : formatModalityDisplayLabel(effectiveModality);

  const shortPatternWord: Record<MovementLoopKey, string> = {
    push: 'Press Loop',
    pull: 'Pull Loop',
    squat: 'Lower Loop',
    isolation: 'Control Loop',
    cardio: 'Cardio Loop'
  };

  const unboxedKickerText = confirmedMachine
    ? `${confirmedMachine.machineName} · ${confirmedMachine.loadModeLabel} · Silent`
    : `${equipmentLabel} · ${shortPatternWord[effectiveLoopKey]} · Silent`;

  const isPaused = Boolean(params.isLoopPaused || params.prefersReducedMotion);

  const favoriteRawUrl = resolveGlobalFavoriteVideoUrl(exercise, params.customVideosByEx);
  const normalizedFav = favoriteRawUrl ? normalizeFavoriteVideoUrl(favoriteRawUrl) : null;
  const hasFavoriteOverride = Boolean(normalizedFav && normalizedFav.isValid);

  const machineRawUrl = confirmedMachine ? confirmedMachine.tutorialVideoUrl : '';
  const normalizedMachine = machineRawUrl ? normalizeFavoriteVideoUrl(machineRawUrl) : null;
  const hasMachineMatchTutorial = Boolean(confirmedMachine && normalizedMachine && normalizedMachine.isValid);

  const defaultRawUrl = String(params.defaultVideoUrl || exercise.videoUrl || '').trim();
  const normalizedDefault = defaultRawUrl ? normalizeFavoriteVideoUrl(defaultRawUrl) : null;
  const hasDefaultTutorial = Boolean(normalizedDefault && normalizedDefault.isValid);

  let sourcePriority: StrictDualMediaHierarchyResult['layer2VideoTutorial']['sourcePriority'] = 'none';
  let activeNormalized: NormalizedVideoResult | null = null;
  let sourceBadgeText = 'No Video Linked Yet';
  let sourceSubtitle = 'Tap + Favorite Video to link your favorite tutorial.';
  let tutorialTitle = `${exercise.name || 'Exercise'} Step-by-Step Tutorial`;
  let toggleButtonLabel = 'Watch Step-by-Step Video Tutorial';

  if (hasFavoriteOverride && normalizedFav) {
    sourcePriority = 'favorite_override';
    activeNormalized = normalizedFav;
    sourceBadgeText = 'Your Favorite Video · Active All Weeks';
    sourceSubtitle = confirmedMachine
      ? `Your favorite link overrides the ${confirmedMachine.machineName} tutorial across every week.`
      : 'Your favorite link replaces the default tutorial everywhere this exercise appears.';
    tutorialTitle = `Your Favorite ${exercise.name || 'Exercise'} Tutorial`;
    toggleButtonLabel = 'Watch Your Favorite Video';
  } else if (hasMachineMatchTutorial && normalizedMachine && confirmedMachine) {
    sourcePriority = 'machine_match';
    activeNormalized = normalizedMachine;
    sourceBadgeText = `Matched to Photo · ${confirmedMachine.machineName}`;
    sourceSubtitle = 'This step-by-step video matches the exact gym machine from your photo.';
    tutorialTitle = confirmedMachine.tutorialTitle;
    toggleButtonLabel = `Watch ${confirmedMachine.machineName} Tutorial`;
  } else if (hasDefaultTutorial && normalizedDefault) {
    sourcePriority = 'default_verified';
    activeNormalized = normalizedDefault;
    sourceBadgeText = 'Step-by-Step Video Tutorial';
    sourceSubtitle = 'Starts paused until you press play. Your music stays safe until then.';
    tutorialTitle = `${exercise.name || 'Exercise'} Step-by-Step Tutorial`;
    toggleButtonLabel = 'Watch Step-by-Step Video Tutorial';
  }

  return {
    canonicalExId,
    baseExId,
    layer1SilentLoop: {
      gifUrl: effectiveGifUrl,
      movementLoopKey: effectiveLoopKey,
      equipmentModality: effectiveModality,
      equipmentLabel,
      patternLabel: loopAsset.patternLabel,
      unboxedKickerText,
      movementCue: confirmedMachine ? confirmedMachine.setupCue : loopAsset.cue,
      setupCue: confirmedMachine
        ? `${confirmedMachine.loadModeLabel} · Matched from your photo`
        : '3–5s silent demo · Never pauses your music',
      durationLabel: '3–5s Silent',
      isStrictlySilent: true,
      audioFocusSafe: true,
      usesAudioElement: false,
      usesAutoplayVideo: false,
      isPaused,
      isMachineMatched: Boolean(confirmedMachine),
      matchedMachineName: confirmedMachine ? confirmedMachine.machineName : null,
      matchedPhotoDataUrl: confirmedMachine && confirmedMachine.photoDataUrl ? confirmedMachine.photoDataUrl : null,
      pauseToggleLabel: isPaused ? 'Play Loop' : 'Pause Loop'
    },
    layer2VideoTutorial: {
      defaultExpanded: false,
      isExpanded: Boolean(params.isVideoTutorialExpanded),
      sourcePriority,
      hasFavoriteOverride,
      hasMachineMatchTutorial,
      sourceBadgeText,
      sourceSubtitle,
      tutorialTitle,
      toggleButtonLabel,
      favoriteButtonLabel: hasFavoriteOverride ? 'Edit Favorite' : '+ Favorite Video',
      watchUrl: activeNormalized ? activeNormalized.canonicalWatchUrl : '',
      embedUrl: activeNormalized ? activeNormalized.embedUrl : null,
      isDirectVideo: Boolean(activeNormalized && activeNormalized.isDirectVideo),
      isDirectGif: Boolean(activeNormalized && activeNormalized.isDirectGif),
      mountsAudioOrIframeByDefault: false
    }
  };
}

/**
 * Parses a server-side Gemini machine_photo_match JSON payload safely and maps it
 * to a ready PendingMachinePhotoProposal with verified catalog media.
 */
export function buildPendingProposalFromVisionResponse(params: {
  canonicalExId: string;
  exId: string;
  exerciseName: string;
  photoDataUrl: string;
  visionPayload: {
    matchedCatalogKey?: string;
    machineName?: string;
    equipmentModality?: string;
    movementLoopKey?: string;
    loadMode?: string;
    confidenceLabel?: string;
    setupCue?: string;
  };
}): PendingMachinePhotoProposal {
  const candidates = getCandidateMachinesForExercise({
    id: params.exId,
    name: params.exerciseName
  });
  const catalogByKey = params.visionPayload.matchedCatalogKey
    ? getCuratedMachineByKey(params.visionPayload.matchedCatalogKey)
    : null;
  const fallbackMachine = catalogByKey || candidates[0] || CURATED_MACHINE_CATALOG[0];

  const validModalities: EquipmentModalityKey[] = [
    'barbell',
    'dumbbell',
    'cable',
    'machine',
    'bodyweight',
    'cardio_machine'
  ];
  const validLoadModes: MachineLoadMode[] = [
    'pin_stack',
    'plate_2sides',
    'cable_stack',
    'bodyweight'
  ];

  const modality: EquipmentModalityKey = validModalities.includes(
    params.visionPayload.equipmentModality as EquipmentModalityKey
  )
    ? (params.visionPayload.equipmentModality as EquipmentModalityKey)
    : fallbackMachine.equipmentModality;

  const loopKey: MovementLoopKey =
    normalizeMovementLoopKey(params.visionPayload.movementLoopKey) ||
    fallbackMachine.movementLoopKey;

  const loadMode: MachineLoadMode = validLoadModes.includes(
    params.visionPayload.loadMode as MachineLoadMode
  )
    ? (params.visionPayload.loadMode as MachineLoadMode)
    : fallbackMachine.loadMode;

  const loadModeLabelMap: Record<MachineLoadMode, string> = {
    pin_stack: 'Pin Stack',
    plate_2sides: 'Plates (Each Side)',
    cable_stack: 'Cable Pin Stack',
    bodyweight: 'Bodyweight'
  };

  const resolvedName =
    String(params.visionPayload.machineName || '').trim() || fallbackMachine.machineName;
  const loopAsset = STANDARDIZED_LOCAL_LOOP_DEMOS[loopKey] || STANDARDIZED_LOCAL_LOOP_DEMOS.push;

  return {
    canonicalExId: params.canonicalExId,
    exId: params.exId,
    exerciseName: params.exerciseName,
    status: 'ready',
    photoDataUrl: params.photoDataUrl,
    detectedCatalogKey: fallbackMachine.catalogKey,
    machineName: resolvedName,
    equipmentModality: modality,
    movementLoopKey: loopKey,
    loopGifUrl: catalogByKey ? catalogByKey.loopGifUrl : loopAsset.loopUrl,
    loadMode,
    loadModeLabel: loadModeLabelMap[loadMode],
    tutorialVideoUrl: fallbackMachine.tutorialVideoUrl,
    tutorialTitle: catalogByKey ? catalogByKey.tutorialTitle : `${resolvedName} Tutorial`,
    setupCue:
      String(params.visionPayload.setupCue || '').trim() || fallbackMachine.setupCue,
    confidenceLabel:
      String(params.visionPayload.confidenceLabel || '').trim() || 'High Match',
    showPicker: false
  };
}

function hexToRelativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function computeHexContrastRatio(hexA: string, hexB: string): number {
  const lumA = hexToRelativeLuminance(hexA);
  const lumB = hexToRelativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

export const DUAL_MEDIA_WCAG_SURFACE_PAIRS = [
  { name: 'dark_layer1_kicker', fg: '#BAE6FD', bg: '#0B132B' },
  { name: 'dark_layer1_cue', fg: '#E2E8F0', bg: '#0B132B' },
  { name: 'dark_layer2_btn', fg: '#F0F9FF', bg: '#0C2D48' },
  { name: 'dark_machine_banner', fg: '#ECFDF5', bg: '#0A2924' },
  { name: 'light_layer1_kicker', fg: '#0C4A6E', bg: '#F0F9FF' },
  { name: 'light_layer1_cue', fg: '#0F172A', bg: '#F0F9FF' },
  { name: 'light_layer2_btn', fg: '#0C4A6E', bg: '#E0F2FE' },
  { name: 'light_machine_banner', fg: '#064E3B', bg: '#ECFDF5' }
] as const;

export function verifyDualMediaWcagAndEli12(): {
  allContrastPass: boolean;
  minContrast: number;
  allCatalogCuesEli12: boolean;
} {
  let minContrast = 99;
  for (const pair of DUAL_MEDIA_WCAG_SURFACE_PAIRS) {
    const ratio = computeHexContrastRatio(pair.fg, pair.bg);
    if (ratio < minContrast) minContrast = ratio;
  }

  const forbiddenJargon = /\b(hypertrophy|periodization|biomechanical|kinematic|myofibrillar|proprioception)\b/i;
  const allCatalogCuesEli12 = CURATED_MACHINE_CATALOG.every((m) => {
    const words = m.setupCue.trim().split(/\s+/).length;
    return words <= 24 && !forbiddenJargon.test(m.setupCue);
  });

  return {
    allContrastPass: minContrast >= 4.5,
    minContrast,
    allCatalogCuesEli12
  };
}
