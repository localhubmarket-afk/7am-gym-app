import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  GYM_PREP_DRAWER_LABELS,
  MOBILITY_DRILLS_DRAWER_LABELS,
  WARMUP_SECTION_ORDER,
  buildCompactMobilityRowData,
  resolveGymPrepDrawerState,
  resolveMobilityDrillMedia,
  resolveMobilityDrillsToggleSpec,
  toggleGymPrepDrawerForDay,
  validateWarmupZeroFrictionDomOrder,
  verifyGymPrepLabelHasNoNumbers
} from './warmupZeroFrictionLayout';

test('Gym Prep drawer strictly defaults to collapsed with concise label "Gym Prep Checklist" and zero numbers', () => {
  const defaultSpec = resolveGymPrepDrawerState(undefined, 'w3_d3');
  assert.equal(defaultSpec.isOpen, false);
  assert.equal(defaultSpec.ariaExpanded, 'false');
  assert.equal(defaultSpec.chevron, '▼');
  assert.equal(defaultSpec.toggleLabel, GYM_PREP_DRAWER_LABELS.closed);
  assert.equal(defaultSpec.toggleLabel, 'Gym Prep Checklist');
  assert.equal(verifyGymPrepLabelHasNoNumbers(defaultSpec.toggleLabel), true);
});

test('Toggling Gym Prep drawer flips chevron and aria-expanded cleanly while keeping concise label with no numbers', () => {
  const initial: Record<string, boolean> = {};
  const opened = toggleGymPrepDrawerForDay(initial, 'w3_d3');
  assert.equal(initial.w3_d3, undefined, 'Must not mutate original map');
  assert.equal(opened.isOpen, true);
  assert.equal(opened.ariaExpanded, 'true');
  assert.equal(opened.chevron, '▲');
  assert.equal(opened.toggleLabel, 'Gym Prep Checklist');
  assert.equal(verifyGymPrepLabelHasNoNumbers(opened.toggleLabel), true);

  // Other days remain collapsed by default
  const otherDay = resolveGymPrepDrawerState(opened.nextMap, 'w3_d4');
  assert.equal(otherDay.isOpen, false);

  const closed = toggleGymPrepDrawerForDay(opened.nextMap, 'w3_d3');
  assert.equal(closed.isOpen, false);
  assert.equal(closed.ariaExpanded, 'false');
  assert.equal(closed.chevron, '▼');
  assert.equal(closed.toggleLabel, 'Gym Prep Checklist');
  assert.equal(verifyGymPrepLabelHasNoNumbers(closed.toggleLabel), true);
});

test('Mobility Drills drawer toggle uses concise label "Mobility Drills & Warm-Up Sets" with chevron state', () => {
  const closed = resolveMobilityDrillsToggleSpec({ isOpen: false });
  assert.equal(closed.toggleLabel, MOBILITY_DRILLS_DRAWER_LABELS.closed);
  assert.equal(closed.toggleLabel, 'Mobility Drills & Warm-Up Sets');
  assert.equal(closed.ariaExpanded, 'false');
  assert.equal(closed.chevron, '▼');
  assert.equal(closed.helperNote, '');

  const openWithPullup = resolveMobilityDrillsToggleSpec({
    isOpen: true,
    includesPullupPrepOnLowerDay: true
  });
  assert.equal(openWithPullup.toggleLabel, 'Mobility Drills & Warm-Up Sets');
  assert.equal(openWithPullup.ariaExpanded, 'true');
  assert.equal(openWithPullup.chevron, '▲');
  assert.equal(openWithPullup.helperNote, 'Includes pull-up shoulder prep');
});

test('resolveMobilityDrillMedia maps every upper, lower, and pull-up drill to a local silent looping GIF', () => {
  const armCircles = resolveMobilityDrillMedia({ id: 'arm_circles', name: 'Arm Circles', reps: '5 each direction' });
  assert.equal(armCircles.loopSrc, '/assets/demos/push-press-loop.gif');
  assert.match(armCircles.loopAlt, /Arm Circles/);

  const pullAparts = resolveMobilityDrillMedia({ id: 'band_pull_aparts', name: 'Band Pull-Aparts', reps: '10 reps' });
  assert.equal(pullAparts.loopSrc, '/assets/demos/pull-row-loop.gif');

  const squatHold = resolveMobilityDrillMedia({ id: 'deep_squat_hold', name: 'Deep Squat Hold', reps: '1 x 30 sec' });
  assert.equal(squatHold.loopSrc, '/assets/demos/squat-hinge-loop.gif');

  const deadBug = resolveMobilityDrillMedia({ id: 'dead_bug', name: 'Dead Bug', reps: '5 / side' });
  assert.equal(deadBug.loopSrc, '/assets/demos/isolation-core-loop.gif');

  const row = buildCompactMobilityRowData(
    {
      id: 'arm_circles',
      name: 'Arm Circles',
      reps: '5 each direction',
      notes: 'Swing arms forward 5 reps, then reverse direction for 5 reps.',
      videoUrl: 'https://www.youtube.com/watch?v=HMxqtrsNz60'
    },
    false
  );
  assert.equal(row.name, 'Arm Circles');
  assert.equal(row.repsTarget, '5 each direction');
  assert.equal(row.detailInstructions, 'Swing arms forward 5 reps, then reverse direction for 5 reps.');
  assert.equal(row.isDone, false);
});

test('Warm-Up section order constant enforces Header -> Quick Tips -> Timer -> Mobility Drills -> Gym Prep', () => {
  assert.deepEqual(WARMUP_SECTION_ORDER, [
    'header',
    'quick_tips',
    'timer',
    'mobility_drills_drawer',
    'gym_prep_drawer'
  ]);
});

test('index.html enforces concise drawer toggles, slim horizontal mobility rows without inline paragraph bloat, and Drill Detail Modal', () => {
  const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
  const check = validateWarmupZeroFrictionDomOrder(html);
  assert.equal(check.valid, true, `Warm-Up DOM order issues: ${check.reasons.join('; ')}`);

  // Concise drawer toggle labels
  assert.match(html, /Mobility Drills &amp; Warm-Up Sets/);
  assert.match(html, /Gym Prep Checklist/);

  // Part 1 mobility row template must not render paragraph notes inline and must not box reps in amber border pill
  const part1Start = html.indexOf('id="warmup-part1-accordion"');
  const part2Start = html.indexOf('id="warmup-part2-accordion"');
  assert.ok(part1Start > 0 && part2Start > part1Start);
  const part1Snippet = html.slice(part1Start, part2Start);
  assert.equal(part1Snippet.includes('${d.notes}'), false, 'Part 1 mobility rows must NOT render paragraph instructions inline');
  assert.equal(part1Snippet.includes('border-amber-500/25'), false, 'Part 1 rep targets must not have a boxed outline');
  assert.ok(part1Snippet.includes('mobility-compact-row'), 'Part 1 must render slim horizontal .mobility-compact-row items');
  assert.ok(part1Snippet.includes('mobility-drill-video-btn'), 'Part 1 Video button must open the drill detail modal');

  // Accessible Drill Detail Modal exists
  const modalMatch = html.match(/<div[^>]*id="mobility-drill-detail-modal"[^>]*>/i);
  assert.ok(modalMatch, 'Expected #mobility-drill-detail-modal in index.html');
  assert.match(modalMatch[0], /role="dialog"/);
  assert.match(modalMatch[0], /aria-modal="true"/);

  // Master Warm-Up header must be strictly static (no button, no yellow chevron, no click listener)
  const staticHeaderMatch = html.match(/<div[^>]*id="warmup-static-header"[^>]*>/i);
  assert.ok(staticHeaderMatch, 'Expected static #warmup-static-header div in index.html');
  assert.equal(html.includes('id="toggle-warmup-btn"'), false, 'Master Warm-Up header must not be an interactive toggle button');
  assert.equal(html.includes('id="warmup-chevron"'), false, 'Yellow dropdown chevron must be removed from master Warm-Up header');
  assert.equal(html.includes("getElementById('toggle-warmup-btn')"), false, 'No JS click listener may remain attached to master Warm-Up header');
});
