import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  GYM_PREP_DRAWER_LABELS,
  MOBILITY_DRILLS_DRAWER_LABELS,
  WARMUP_SECTION_ORDER,
  resolveGymPrepDrawerState,
  resolveMobilityDrillsToggleSpec,
  toggleGymPrepDrawerForDay,
  validateWarmupZeroFrictionDomOrder,
  verifyGymPrepLabelHasNoNumbers
} from './warmupZeroFrictionLayout';

test('Gym Prep drawer strictly defaults to collapsed with plain ELI12 label and zero numbers', () => {
  const defaultSpec = resolveGymPrepDrawerState(undefined, 'w3_d3');
  assert.equal(defaultSpec.isOpen, false);
  assert.equal(defaultSpec.ariaExpanded, 'false');
  assert.equal(defaultSpec.chevron, '▼');
  assert.equal(defaultSpec.toggleLabel, GYM_PREP_DRAWER_LABELS.closed);
  assert.equal(defaultSpec.toggleLabel, 'Tap to show gym prep checklist');
  assert.equal(verifyGymPrepLabelHasNoNumbers(defaultSpec.toggleLabel), true);
});

test('Toggling Gym Prep drawer flips open/closed cleanly without mutating original state and never adds numbers', () => {
  const initial: Record<string, boolean> = {};
  const opened = toggleGymPrepDrawerForDay(initial, 'w3_d3');
  assert.equal(initial.w3_d3, undefined, 'Must not mutate original map');
  assert.equal(opened.isOpen, true);
  assert.equal(opened.ariaExpanded, 'true');
  assert.equal(opened.chevron, '▲');
  assert.equal(opened.toggleLabel, GYM_PREP_DRAWER_LABELS.open);
  assert.equal(verifyGymPrepLabelHasNoNumbers(opened.toggleLabel), true);

  // Other days remain collapsed by default
  const otherDay = resolveGymPrepDrawerState(opened.nextMap, 'w3_d4');
  assert.equal(otherDay.isOpen, false);

  const closed = toggleGymPrepDrawerForDay(opened.nextMap, 'w3_d3');
  assert.equal(closed.isOpen, false);
  assert.equal(closed.ariaExpanded, 'false');
  assert.equal(closed.toggleLabel, 'Tap to show gym prep checklist');
  assert.equal(verifyGymPrepLabelHasNoNumbers(closed.toggleLabel), true);
});

test('Mobility Drills drawer toggle uses clear plain labels and optional pull-up shoulder prep note', () => {
  const closed = resolveMobilityDrillsToggleSpec({ isOpen: false });
  assert.equal(closed.toggleLabel, MOBILITY_DRILLS_DRAWER_LABELS.closed);
  assert.equal(closed.ariaExpanded, 'false');
  assert.equal(closed.chevron, '▼');
  assert.equal(closed.helperNote, '');

  const openWithPullup = resolveMobilityDrillsToggleSpec({
    isOpen: true,
    includesPullupPrepOnLowerDay: true
  });
  assert.equal(openWithPullup.toggleLabel, MOBILITY_DRILLS_DRAWER_LABELS.open);
  assert.equal(openWithPullup.ariaExpanded, 'true');
  assert.equal(openWithPullup.chevron, '▲');
  assert.equal(openWithPullup.helperNote, 'Includes pull-up shoulder prep');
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

test('index.html enforces Zero-Friction Warm-Up DOM order and removes top-level 0/9 checklist clutter', () => {
  const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
  const check = validateWarmupZeroFrictionDomOrder(html);
  assert.equal(check.valid, true, `Warm-Up DOM order issues: ${check.reasons.join('; ')}`);

  // Verify Locker button & Arrival chips live inside the gym prep drawer body, collapsed by default
  assert.match(html, /id="gym-prep-drawer-toggle-btn"/);
  assert.match(html, /id="gym-prep-drawer-body"/);
  assert.match(html, /Tap to show gym prep checklist/);
});
