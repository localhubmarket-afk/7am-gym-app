import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DAYS_IN_TRAINING_WEEK,
  UNLOCK_NEXT_WEEK_FALLBACK_LABEL,
  buildStartNextWeekButtonLabel,
  evaluateEndOfWeekCompletion,
  transitionStateToNextWeekDayOne,
  verifyEndOfWeekTransitionAccessibilityAndCopy
} from './endOfWeekTransitionUx';

test('Trigger Logic: detects when all 7 days of the active week are marked complete', () => {
  assert.equal(DAYS_IN_TRAINING_WEEK, 7);

  const sixOfSevenDone = evaluateEndOfWeekCompletion({
    activeWeek: 3,
    maxUnlockedWeek: 3,
    dayStatuses: [
      { dayIdx: 0, status: 'complete' },
      { dayIdx: 1, status: 'complete' },
      { dayIdx: 2, status: 'complete' },
      { dayIdx: 3, status: 'complete' },
      { dayIdx: 4, status: 'complete' },
      { dayIdx: 5, isRestDay: true, status: 'complete' },
      { dayIdx: 6, isRestDay: true, status: 'none' }
    ]
  });
  assert.equal(sixOfSevenDone.allSevenDaysComplete, false);
  assert.equal(sixOfSevenDone.completedDaysCount, 6);
  assert.equal(sixOfSevenDone.remainingDaysCount, 1);
  assert.equal(sixOfSevenDone.shouldShowMomentumTransitionCta, false);

  const allSevenDone = evaluateEndOfWeekCompletion({
    activeWeek: 3,
    maxUnlockedWeek: 3,
    dayStatuses: [0, 1, 2, 3, 4, 5, 6].map((dayIdx) => ({
      dayIdx,
      isRestDay: dayIdx >= 5,
      status: 'complete'
    }))
  });
  assert.equal(allSevenDone.allSevenDaysComplete, true);
  assert.equal(allSevenDone.completedDaysCount, 7);
  assert.equal(allSevenDone.remainingDaysCount, 0);
  assert.equal(allSevenDone.shouldShowMomentumTransitionCta, true);
  assert.equal(allSevenDone.nextWeek, 4);
  assert.equal(allSevenDone.isNextWeekNewUnlock, true);
  assert.equal(allSevenDone.primaryButtonLabel, 'Start Week 4 →');
  assert.equal(UNLOCK_NEXT_WEEK_FALLBACK_LABEL, 'Unlock Next Week');
  assert.equal(buildStartNextWeekButtonLabel(4), 'Start Week 4 →');
});

test('Seamless Transition: unlocks next week, updates active week, and focuses on Day 1', () => {
  const week3FinishedState = {
    selectedWeek: 3,
    currentWeek: 3,
    selectedDayIndex: 6,
    maxUnlockedWeek: 3,
    completedWeeks: { 1: true, 2: true },
    customDayScheduleByWeek: { '3': [0, 1, 2, 3, 4, 'rest', 'rest'] },
    weeklyRestDays: { '3': [5, 6] },
    workoutLogs: {
      w3_0_mon_bench_1: { weight: '155', reps: '8', done: true }
    },
    showRestDayOptionalActivities: true,
    openDayWorkoutPicker: true
  };

  const transitioned = transitionStateToNextWeekDayOne(week3FinishedState, 3);
  assert.equal(transitioned.previousWeek, 3);
  assert.equal(transitioned.nextWeek, 4);
  assert.equal(transitioned.selectedDayIndex, 0);
  assert.equal(transitioned.preservedExistingNextWeekLogs, false);
  assert.equal(transitioned.nextState.completedWeeks[3], true);
  assert.equal(transitioned.nextState.maxUnlockedWeek, 4);
  assert.equal(transitioned.nextState.selectedWeek, 4);
  assert.equal(transitioned.nextState.currentWeek, 4);
  assert.equal(transitioned.nextState.selectedDayIndex, 0);
  assert.deepEqual(transitioned.nextState.weeklyRestDays['4'], [5, 6]);
  assert.equal(transitioned.nextState.showRestDayOptionalActivities, false);
  assert.equal(transitioned.nextState.openDayWorkoutPicker, false);

  // Re-visiting an already-started week preserves existing logged sets safely
  const withWeek2Logs = {
    selectedWeek: 1,
    currentWeek: 1,
    selectedDayIndex: 6,
    maxUnlockedWeek: 2,
    completedWeeks: { 1: true },
    workoutLogs: {
      w2_0_mon_bench_1: { weight: '160', reps: '8', done: true }
    }
  };
  const jumpForward = transitionStateToNextWeekDayOne(withWeek2Logs, 1);
  assert.equal(jumpForward.nextWeek, 2);
  assert.equal(jumpForward.selectedDayIndex, 0);
  assert.equal(jumpForward.preservedExistingNextWeekLogs, true);
  assert.equal(jumpForward.nextState.workoutLogs.w2_0_mon_bench_1.weight, '160');
});

test('WCAG 2.2 AA Contrast & ELI12 Readability: high-prominence gold CTA passes Dark and Light mode checks', () => {
  const audit = verifyEndOfWeekTransitionAccessibilityAndCopy();
  assert.equal(audit.passed, true);
  assert.ok(audit.minTextContrast >= 4.5, `Expected >= 4.5:1 text contrast, got ${audit.minTextContrast}`);
  assert.ok(audit.minBorderContrast >= 3.0, `Expected >= 3.0:1 border contrast, got ${audit.minBorderContrast}`);
  assert.ok(audit.ctaContrastDark >= 10, `Expected >= 10:1 Dark CTA contrast, got ${audit.ctaContrastDark}`);
  assert.ok(audit.ctaContrastLight >= 9, `Expected >= 9:1 Light CTA contrast, got ${audit.ctaContrastLight}`);
  assert.equal(audit.readabilityPassed, true);
});

test('index.html & accessibility.css place prominent Momentum Button directly below Rest Day Complete text', () => {
  const rootDir = path.resolve(import.meta.dirname, '..', '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(rootDir, 'src', 'styles', 'accessibility.css'), 'utf8');

  assert.ok(html.includes('function startNextWeekSeamlessMomentumTransition(fromWeek)'), 'Must define seamless next-week transition handler');
  assert.ok(html.includes('id="end-of-week-momentum-card"'), 'Must render End-of-Week Momentum card');
  assert.ok(html.includes('id="unlock-start-next-week-btn"'), 'Must render prominent Start Next Week CTA button');

  const calmCardBlockStart = html.indexOf('id="rest-day-completed-calm-card"');
  const calmHeadlinePos = html.indexOf('${calmHeadline}', calmCardBlockStart);
  const calmMsgPos = html.indexOf('${calmMsg}', calmHeadlinePos);
  const momentumPos = html.indexOf('${endOfWeekMomentumHtml}', calmMsgPos);
  const undoBtnPos = html.indexOf('id="undo-rest-day-complete-btn"', momentumPos);

  assert.ok(calmCardBlockStart > 0, 'rest-day-completed-calm-card must exist');
  assert.ok(
    calmHeadlinePos < calmMsgPos && calmMsgPos < momentumPos && momentumPos < undoBtnPos,
    'Momentum button must render directly below the Rest Day Complete headline and calming text, above secondary undo controls'
  );

  assert.ok(css.includes('.end-of-week-momentum-card'), 'accessibility.css must define .end-of-week-momentum-card');
  assert.ok(css.includes('.end-of-week-momentum-cta-btn'), 'accessibility.css must define .end-of-week-momentum-cta-btn');
});
