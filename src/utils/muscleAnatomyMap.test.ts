import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BACK_MUSCLE_SLUGS,
  CANONICAL_MUSCLE_SLUGS,
  FRONT_MUSCLE_SLUGS,
  MUSCLE_ANATOMY_META,
  MUSCLE_MAP_PALETTE,
  createMusclePanelState,
  isMusclePanelOpen,
  renderExerciseMuscleMapPanelHtml,
  renderMuscleMapSvg,
  resolveExerciseMuscles,
  toggleMusclePanelOpen
} from './muscleAnatomyMap';

function assertNoOverlap(primary: string[], secondary: string[], label: string) {
  const primarySet = new Set(primary);
  for (const slug of secondary) {
    assert.equal(
      primarySet.has(slug),
      false,
      `${label}: muscle "${slug}" must not appear in both primary and secondary`
    );
  }
  assert.equal(primary.length, primarySet.size, `${label}: primary slugs must be unique`);
  assert.equal(secondary.length, new Set(secondary).size, `${label}: secondary slugs must be unique`);
}

test('1. Canonical muscle taxonomy defines exactly 18 unique front/back slugs with metadata', () => {
  assert.equal(FRONT_MUSCLE_SLUGS.length, 9);
  assert.equal(BACK_MUSCLE_SLUGS.length, 9);
  assert.equal(CANONICAL_MUSCLE_SLUGS.length, 18);
  assert.equal(new Set(CANONICAL_MUSCLE_SLUGS).size, 18);

  for (const slug of CANONICAL_MUSCLE_SLUGS) {
    const meta = MUSCLE_ANATOMY_META[slug];
    assert.ok(meta, `Missing metadata for ${slug}`);
    assert.equal(meta.slug, slug);
    assert.ok(meta.label.length > 0);
    assert.ok(meta.view === 'front' || meta.view === 'back');
  }
});

test('2. Representative lifts and AI-imported exercises resolve accurate non-overlapping muscles', () => {
  const chestPress = resolveExerciseMuscles({ name: 'Horizontal Chest Press' });
  assert.deepEqual(chestPress.primary, ['chest']);
  assert.deepEqual(chestPress.secondary, ['front_delts', 'triceps']);
  assertNoOverlap(chestPress.primary, chestPress.secondary, 'Horizontal Chest Press');

  const latPulldown = resolveExerciseMuscles({ name: 'Lat Pulldown' });
  assert.deepEqual(latPulldown.primary, ['lats_upper_back']);
  assert.deepEqual(latPulldown.secondary, ['biceps', 'rear_delts']);
  assertNoOverlap(latPulldown.primary, latPulldown.secondary, 'Lat Pulldown');

  const squat = resolveExerciseMuscles({ name: 'Bilateral Squat' });
  assert.deepEqual(squat.primary, ['quadriceps', 'glutes']);
  assert.deepEqual(squat.secondary, ['hamstrings', 'lower_back']);
  assertNoOverlap(squat.primary, squat.secondary, 'Bilateral Squat');

  const rdl = resolveExerciseMuscles({ name: 'Romanian Deadlift' });
  assert.deepEqual(rdl.primary, ['hamstrings', 'glutes']);
  assert.deepEqual(rdl.secondary, ['lower_back']);
  assertNoOverlap(rdl.primary, rdl.secondary, 'Romanian Deadlift');

  const crunch = resolveExerciseMuscles({ name: 'Weighted Spinal Flexion Crunch' });
  assert.deepEqual(crunch.primary, ['abs']);
  assert.deepEqual(crunch.secondary, ['obliques']);
  assertNoOverlap(crunch.primary, crunch.secondary, 'Weighted Spinal Flexion Crunch');

  const lateralRaise = resolveExerciseMuscles({ name: 'Unilateral Lateral Raise' });
  assert.deepEqual(lateralRaise.primary, ['front_delts']);
  assert.deepEqual(lateralRaise.secondary, ['trapezius']);
  assertNoOverlap(lateralRaise.primary, lateralRaise.secondary, 'Unilateral Lateral Raise');

  const calfPress = resolveExerciseMuscles({ name: 'Seated Calf Press' });
  assert.deepEqual(calfPress.primary, ['calves']);
  assert.deepEqual(calfPress.secondary, []);
  assertNoOverlap(calfPress.primary, calfPress.secondary, 'Seated Calf Press');

  const ohp = resolveExerciseMuscles({ name: 'Standing Barbell Overhead Press' });
  assert.deepEqual(ohp.primary, ['front_delts']);
  assert.deepEqual(ohp.secondary, ['triceps', 'trapezius']);
  assertNoOverlap(ohp.primary, ohp.secondary, 'Overhead Press');

  const sidePlank = resolveExerciseMuscles({ name: 'Side Plank' });
  assert.deepEqual(sidePlank.primary, ['obliques']);
  assert.deepEqual(sidePlank.secondary, ['abs']);
  assertNoOverlap(sidePlank.primary, sidePlank.secondary, 'Side Plank');

  const deadBug = resolveExerciseMuscles({ name: 'Dead Bug' });
  assert.deepEqual(deadBug.primary, ['abs']);
  assert.deepEqual(deadBug.secondary, ['obliques']);
  assertNoOverlap(deadBug.primary, deadBug.secondary, 'Dead Bug');

  // AI-imported custom exercise name (unstructured fallback)
  const aiCustomCurl = resolveExerciseMuscles({
    id: 'ai_imported_101',
    name: 'Bayesian Single-Arm Cable Curl'
  });
  assert.deepEqual(aiCustomCurl.primary, ['biceps']);
  assert.deepEqual(aiCustomCurl.secondary, ['forearms']);
  assertNoOverlap(aiCustomCurl.primary, aiCustomCurl.secondary, 'AI-imported Bayesian Curl');

  // Structured fields with intentional overlap deduplicated safely
  const aiStructured = resolveExerciseMuscles({
    name: 'Coach Custom Hinge Drill',
    primaryMuscles: ['glutes', 'hamstrings'],
    secondaryMuscles: ['hamstrings', 'lower_back', 'glutes']
  });
  assert.deepEqual(aiStructured.primary, ['glutes', 'hamstrings']);
  assert.deepEqual(aiStructured.secondary, ['lower_back']);
  assertNoOverlap(aiStructured.primary, aiStructured.secondary, 'AI-structured dedupe');

  // Swapped machine targetMuscle string retains crisp primary/secondary split
  const swappedChestMachine = resolveExerciseMuscles({
    id: 'mon_bench__seated_chest_press_machine',
    name: 'Seated Chest Press Machine',
    targetMuscle: 'Chest, Front Shoulders & Triceps'
  });
  assert.deepEqual(swappedChestMachine.primary, ['chest']);
  assert.deepEqual(swappedChestMachine.secondary, ['front_delts', 'triceps']);
  assertNoOverlap(swappedChestMachine.primary, swappedChestMachine.secondary, 'Swapped Chest Machine');

  // Pure cardio gracefully skips muscle targets
  const pureCardio = resolveExerciseMuscles({
    id: 'cardio_bike',
    name: 'Stationary Bike (Zone 2)',
    isCardio: true
  });
  assert.equal(pureCardio.isCardioOnly, true);
  assert.equal(pureCardio.hasTargets, false);
  assert.deepEqual(pureCardio.primary, []);
  assert.deepEqual(pureCardio.secondary, []);
});

test('3. renderMuscleMapSvg outputs valid offline Front & Back SVG with ARIA and distinct tier fills', () => {
  const resolved = resolveExerciseMuscles({ name: 'Horizontal Chest Press' });
  const svg = renderMuscleMapSvg({
    primary: resolved.primary,
    secondary: resolved.secondary,
    exerciseName: 'Horizontal Chest Press'
  });

  assert.ok(svg.startsWith('<svg '), 'SVG must start with <svg');
  assert.ok(svg.endsWith('</svg>'), 'SVG must close cleanly');
  assert.ok(svg.includes('role="img"'), 'SVG must have role="img"');
  assert.ok(svg.includes('aria-label="'), 'SVG must include descriptive aria-label');
  assert.ok(svg.includes('Primary: Chest'), 'aria-label must summarize primary muscles');
  assert.ok(svg.includes('Secondary: Front &amp; Side Delts, Triceps'), 'aria-label must summarize secondary muscles');
  assert.ok(svg.includes('>FRONT</text>'), 'SVG must label FRONT view');
  assert.ok(svg.includes('>BACK</text>'), 'SVG must label BACK view');

  // Distinct primary vs secondary vs inactive fills
  assert.ok(
    svg.includes(`data-muscle-slug="chest" data-muscle-tier="primary" fill="${MUSCLE_MAP_PALETTE.primaryFill}"`),
    'Primary muscle must use primary fill'
  );
  assert.ok(
    svg.includes(`data-muscle-slug="triceps" data-muscle-tier="secondary" fill="${MUSCLE_MAP_PALETTE.secondaryFill}" fill-opacity="${MUSCLE_MAP_PALETTE.secondaryFillOpacity}"`),
    'Secondary muscle must use softer secondary tint'
  );
  assert.ok(
    svg.includes(`data-muscle-slug="quadriceps" data-muscle-tier="inactive" fill="${MUSCLE_MAP_PALETTE.inactiveFill}"`),
    'Inactive muscle must use muted slate fill'
  );

  // Zero external image requests
  assert.equal(/<image\b/i.test(svg), false, 'SVG must not embed external <image> tags');
  assert.equal(/href=["']https?:\/\//i.test(svg), false, 'SVG must not reference external URLs');

  // Full panel HTML includes legend and plain-text summary
  const panelHtml = renderExerciseMuscleMapPanelHtml({ name: 'Horizontal Chest Press' });
  assert.ok(panelHtml.includes('Primary</span>'), 'Panel must render Primary swatch legend');
  assert.ok(panelHtml.includes('Secondary</span>'), 'Panel must render Secondary swatch legend');
  assert.ok(panelHtml.includes('data-muscle-map-summary="true"'), 'Panel must render plain-text summary');
});

test('4. Exercise card muscle panel state defaults to collapsed (false) until toggled', () => {
  const initialState = createMusclePanelState();
  assert.equal(isMusclePanelOpen(initialState, 'd0_mon_bench'), false);
  assert.equal(isMusclePanelOpen(undefined, 'd0_mon_bench'), false);

  const opened = toggleMusclePanelOpen(initialState, 'd0_mon_bench');
  assert.equal(opened.isOpen, true);
  assert.equal(isMusclePanelOpen(opened.nextState, 'd0_mon_bench'), true);
  // Original state stays immutable and other cards remain collapsed
  assert.equal(isMusclePanelOpen(initialState, 'd0_mon_bench'), false);
  assert.equal(isMusclePanelOpen(opened.nextState, 'd0_mon_lat_pd'), false);

  const closed = toggleMusclePanelOpen(opened.nextState, 'd0_mon_bench');
  assert.equal(closed.isOpen, false);
  assert.equal(isMusclePanelOpen(closed.nextState, 'd0_mon_bench'), false);
});

test('5. All built-in 5-day workout exercises resolve non-empty, non-overlapping muscle targets', () => {
  const builtInExercises = [
    { id: 'day1_pullups', name: 'Overhand Pull-Ups (Max Effort)' },
    { id: 'mon_bench', name: 'Barbell Bench Press' },
    { id: 'mon_cs_row', name: 'Dumbbell Chest Supported Row (Mid/Upper Back Focused)' },
    { id: 'mon_ohp', name: 'Standing Barbell Overhead Press' },
    { id: 'mon_lat_pd', name: 'Lat Pulldown' },
    { id: 'mon_cable_fly', name: 'Standing High To Low Cable Flyes' },
    { id: 'mon_lat_raise', name: 'Cable Lateral Raise' },
    { id: 'mon_face_pull', name: 'Standing Face Pulls' },
    { id: 'cable_ab_crunch', name: 'Cable Abdominal Crunch (Daily Core)' },
    { id: 'tue_squat', name: 'Barbell Back Squat' },
    { id: 'tue_rdl', name: 'Dumbbell Romanian Deadlift' },
    { id: 'tue_leg_ext', name: 'Seated Leg Extensions' },
    { id: 'tue_lunges', name: 'Walking Lunges (Quad-Focused)' },
    { id: 'tue_calf', name: 'Standing Dumbbell Calf Raise' },
    { id: 'tue_side_plank', name: 'Side Plank' },
    { id: 'thu_inc_db', name: 'Low Incline Dumbbell Press' },
    { id: 'thu_mid_fly', name: 'Seated Mid-Chest Cable Fly' },
    { id: 'thu_flat_db', name: 'Flat Dumbbell Press' },
    { id: 'thu_db_lat', name: 'Dumbbell Lateral Raise' },
    { id: 'thu_oh_ext', name: 'Overhead Rope Extensions' },
    { id: 'thu_pushdown', name: 'Cable Pushdowns (Elbow Friendly)' },
    { id: 'fri_lat_row', name: 'Lat Focused Cable Row' },
    { id: 'fri_rear_row', name: 'Rear Delt Cable Row' },
    { id: 'fri_inc_curl', name: 'Incline Dumbbell Curls' },
    { id: 'fri_hammer', name: 'Hammer Curls' },
    { id: 'sat_deadlift', name: 'Barbell Deadlift' },
    { id: 'sat_bss', name: 'Bulgarian Split Squat (Glute-Focused)' },
    { id: 'sat_hip_thrust', name: 'Barbell Hip Thrust' },
    { id: 'sat_leg_curl', name: 'Lying Leg Curls' },
    { id: 'sat_abduction', name: 'Banded Hip Abductions' },
    { id: 'sat_seated_calf', name: 'Seated Weighted Calf Raise' }
  ];

  for (const ex of builtInExercises) {
    const res = resolveExerciseMuscles(ex);
    assert.equal(res.hasTargets, true, `Expected muscle targets for ${ex.name}`);
    assert.ok(res.primary.length >= 1, `Expected >= 1 primary muscle for ${ex.name}`);
    assertNoOverlap(res.primary, res.secondary, ex.name);
  }
});
