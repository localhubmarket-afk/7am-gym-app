import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  MARK_REST_DAY_COMPLETE_LABEL,
  SHOW_OPTIONAL_ACTIVITIES_LABEL,
  HIDE_OPTIONAL_ACTIVITIES_LABEL,
  REST_DAY_SANCTUARY_HEADLINE,
  REST_DAY_SANCTUARY_SUBTITLE,
  REST_DAY_COMPLETED_HEADLINE,
  REST_DAY_COMPLETED_MESSAGE,
  REST_DAY_COMPLETED_BULLETS,
  REST_DAY_UNDO_LABEL,
  getRestDayCompletionKey,
  isRestDayMarkedComplete,
  markRestDayCompleteInState,
  undoRestDayCompleteInState,
  toggleRestDayOptionalActivities,
  computeRestDayUiVisibility,
  verifyRestDaySanctuaryAccessibilityAndCopy
} from './restDaySanctuaryUx';

test('Rest Day 1-tap completion logs day complete and supports clean undo', () => {
  const initialState = {
    restDaysCompletedByDay: {},
    showRestDayOptionalActivities: true,
    showRestDayMobility: true,
    openRestMobilityDrawer: true,
    openDayWorkoutPicker: true
  };

  assert.equal(getRestDayCompletionKey(1, 5), 'w1_d5');
  assert.equal(isRestDayMarkedComplete(initialState.restDaysCompletedByDay, 1, 5), false);

  const completedState = markRestDayCompleteInState(initialState, 1, 5, '2026-11-29T15:00:00.000Z');
  assert.equal(isRestDayMarkedComplete(completedState.restDaysCompletedByDay, 1, 5), true);
  assert.equal(completedState.showRestDayOptionalActivities, false);
  assert.equal(completedState.showRestDayMobility, false);
  assert.equal(completedState.openRestMobilityDrawer, false);
  assert.equal(completedState.openDayWorkoutPicker, false);

  const undoneState = undoRestDayCompleteInState(completedState, 1, 5, false);
  assert.equal(isRestDayMarkedComplete(undoneState.restDaysCompletedByDay, 1, 5), false);
  assert.equal(undoneState.showRestDayOptionalActivities, false);
});

test('Rest Day progressive disclosure hides Mobility, Cardio, and Abs on default Rest Day', () => {
  const defaultRest = computeRestDayUiVisibility({
    isRestDay: true,
    isRestDayCompleted: false,
    showOptionalActivities: false
  });
  assert.equal(defaultRest.showRestDaySanctuaryHero, true);
  assert.equal(defaultRest.showMarkRestCompleteButton, true);
  assert.equal(defaultRest.showOptionalActivitiesToggle, true);
  assert.equal(defaultRest.optionalActivitiesButtonLabel, 'Show Optional Activities');
  assert.equal(defaultRest.showOptionalActivitiesFolder, false);
  assert.equal(defaultRest.showMainScreenAbsPrompt, false);
  assert.equal(defaultRest.showOptionalFolderAbsControl, false);
  assert.equal(defaultRest.hideAllOtherWorkoutUiElements, true);

  const toggled = toggleRestDayOptionalActivities(false);
  assert.equal(toggled.isOpen, true);
  assert.equal(toggled.buttonLabel, HIDE_OPTIONAL_ACTIVITIES_LABEL);

  const optionalOpen = computeRestDayUiVisibility({
    isRestDay: true,
    isRestDayCompleted: false,
    showOptionalActivities: true
  });
  assert.equal(optionalOpen.showRestDaySanctuaryHero, true);
  assert.equal(optionalOpen.showMarkRestCompleteButton, true);
  assert.equal(optionalOpen.optionalActivitiesButtonLabel, 'Hide Optional Activities');
  assert.equal(optionalOpen.showOptionalActivitiesFolder, true);
  assert.equal(optionalOpen.showMainScreenAbsPrompt, false);
  assert.equal(optionalOpen.showOptionalFolderAbsControl, true);
  assert.equal(optionalOpen.hideAllOtherWorkoutUiElements, false);
});

test('Frictionless Rest Day completion displays calming success state and hides all other workout UI', () => {
  const completedVis = computeRestDayUiVisibility({
    isRestDay: true,
    isRestDayCompleted: true,
    showOptionalActivities: true
  });
  assert.equal(completedVis.showRestDayCompletedCalmView, true);
  assert.equal(completedVis.showRestDaySanctuaryHero, false);
  assert.equal(completedVis.showMarkRestCompleteButton, false);
  assert.equal(completedVis.showOptionalActivitiesFolder, false);
  assert.equal(completedVis.showMainScreenAbsPrompt, false);
  assert.equal(completedVis.hideAllOtherWorkoutUiElements, true);

  const liftDayVis = computeRestDayUiVisibility({
    isRestDay: false,
    isRestDayCompleted: false,
    showOptionalActivities: false
  });
  assert.equal(liftDayVis.showRestDaySanctuaryHero, false);
  assert.equal(liftDayVis.showMainScreenAbsPrompt, true);
  assert.equal(liftDayVis.hideAllOtherWorkoutUiElements, false);
});

test('Rest Day Sanctuary meets WCAG 2.2 AA contrast and ELI12 readability criteria', () => {
  assert.equal(MARK_REST_DAY_COMPLETE_LABEL, 'Mark Rest Day Complete');
  assert.equal(SHOW_OPTIONAL_ACTIVITIES_LABEL, 'Show Optional Activities');
  assert.ok(REST_DAY_SANCTUARY_HEADLINE.length > 0);
  assert.ok(REST_DAY_SANCTUARY_SUBTITLE.length > 0);
  assert.ok(REST_DAY_COMPLETED_HEADLINE.length > 0);
  assert.ok(REST_DAY_COMPLETED_MESSAGE.length > 0);
  assert.equal(REST_DAY_COMPLETED_BULLETS.length, 3);
  assert.ok(REST_DAY_UNDO_LABEL.length > 0);

  const audit = verifyRestDaySanctuaryAccessibilityAndCopy();
  assert.equal(audit.passed, true);
  assert.ok(audit.minTextContrast >= 4.5, `Expected >= 4.5:1 text contrast, got ${audit.minTextContrast}`);
  assert.ok(audit.minBorderContrast >= 3.0, `Expected >= 3.0:1 UI border contrast, got ${audit.minBorderContrast}`);
  assert.equal(audit.readabilityPassed, true);
});

test('index.html wires top Rest Day Sanctuary, Optional Activities folder, and moved Core/Abs option cleanly', () => {
  const rootDir = path.resolve(import.meta.dirname, '..', '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(rootDir, 'src', 'styles', 'accessibility.css'), 'utf8');

  const sanctuaryIdx = html.indexOf('id="rest-day-sanctuary-slot"');
  const dayMgmtIdx = html.indexOf('id="day-management-interception-panel"');
  const activeContainerIdx = html.indexOf('id="active-day-workout-container"');

  assert.ok(sanctuaryIdx > 0, 'rest-day-sanctuary-slot must exist in index.html');
  assert.ok(
    sanctuaryIdx < dayMgmtIdx && dayMgmtIdx < activeContainerIdx,
    'Rest Day Sanctuary must sit at the top of the screen above Day Management and Active Day Container'
  );

  assert.ok(html.includes('id="mark-rest-day-complete-btn"'), 'Must render 1-tap Mark Rest Day Complete button');
  assert.ok(html.includes('Mark Rest Day Complete'), 'Must include exact "Mark Rest Day Complete" label');
  assert.ok(html.includes('id="toggle-rest-optional-activities-btn"'), 'Must render Show Optional Activities toggle');
  assert.ok(html.includes('Show Optional Activities'), 'Must include exact "Show Optional Activities" label');
  assert.ok(html.includes('id="rest-day-completed-calm-card"'), 'Must render calming Rest Day Complete view');
  assert.ok(html.includes('id="undo-rest-day-complete-btn"'), 'Must preserve undo / optional activities escape hatch');
  assert.ok(html.includes('id="rest-day-optional-abs-card"'), 'Must move optional Core/Abs add-on into Optional Activities folder');
  assert.ok(html.includes('id="rest-optional-abs-toggle-btn"'), 'Must wire optional core toggle inside Optional Activities folder');

  assert.ok(css.includes('.rest-day-sanctuary-shell'), 'accessibility.css must style .rest-day-sanctuary-shell');
  assert.ok(css.includes('.rest-day-complete-cta-btn'), 'accessibility.css must style .rest-day-complete-cta-btn');
  assert.ok(css.includes('.rest-day-calm-completed-shell'), 'accessibility.css must style .rest-day-calm-completed-shell');
});
