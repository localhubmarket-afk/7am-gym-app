import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  beginModalScrollLock,
  classifySetRowDisplayMode,
  computeSetFocusAfterLog,
  endModalScrollLock,
  formatCollapsedSetSummary,
  formatStickyExerciseBarLabel,
  resolveActiveExpandedSetIndex,
  resolveTimerGuideExerciseId,
  selectManualExpandedSet,
  shouldShowContextualStickyExerciseBar
} from './activeSetFocus';

describe('Active-Set Focus (Default single expanded set, auto-advance, manual override)', () => {
  it('(a) keeps only 1 set expanded by default (first unlogged set), while completed and upcoming sets collapse', () => {
    // Fresh 3-set exercise: Set 1 expanded, Sets 2 & 3 collapsed upcoming
    const freshSets = [
      { setIdx: 1, done: false },
      { setIdx: 2, done: false },
      { setIdx: 3, done: false }
    ];
    const activeFresh = resolveActiveExpandedSetIndex({
      totalSets: 3,
      sets: freshSets,
      manualExpandedSetIdx: null
    });
    assert.equal(activeFresh, 1);
    assert.equal(
      classifySetRowDisplayMode({ setIdx: 1, activeExpandedSetIdx: activeFresh, done: false }),
      'expanded'
    );
    assert.equal(
      classifySetRowDisplayMode({ setIdx: 2, activeExpandedSetIdx: activeFresh, done: false }),
      'collapsed_upcoming'
    );
    assert.equal(
      classifySetRowDisplayMode({ setIdx: 3, activeExpandedSetIdx: activeFresh, done: false }),
      'collapsed_upcoming'
    );

    // Set 1 completed, Sets 2 & 3 unlogged: Set 1 collapsed_done, Set 2 expanded, Set 3 collapsed_upcoming
    const midSets = [
      { setIdx: 1, done: true },
      { setIdx: 2, done: false },
      { setIdx: 3, done: false }
    ];
    const activeMid = resolveActiveExpandedSetIndex({
      totalSets: 3,
      sets: midSets,
      manualExpandedSetIdx: null
    });
    assert.equal(activeMid, 2);
    assert.equal(
      classifySetRowDisplayMode({ setIdx: 1, activeExpandedSetIdx: activeMid, done: true }),
      'collapsed_done'
    );
    assert.equal(
      classifySetRowDisplayMode({ setIdx: 2, activeExpandedSetIdx: activeMid, done: false }),
      'expanded'
    );
    assert.equal(
      classifySetRowDisplayMode({ setIdx: 3, activeExpandedSetIdx: activeMid, done: false }),
      'collapsed_upcoming'
    );

    // All sets completed with no manual override: all rows stay compact until tapped
    const allDone = [
      { setIdx: 1, done: true },
      { setIdx: 2, done: true },
      { setIdx: 3, done: true }
    ];
    assert.equal(
      resolveActiveExpandedSetIndex({ totalSets: 3, sets: allDone, manualExpandedSetIdx: null }),
      null
    );
  });

  it('(b) logging Set 1 auto-advances active expansion to Set 2 (and unchecking keeps it expanded)', () => {
    const setsAfterLog1 = [
      { setIdx: 1, done: true },
      { setIdx: 2, done: false },
      { setIdx: 3, done: false }
    ];
    const nextAfterSet1 = computeSetFocusAfterLog({
      totalSets: 3,
      loggedSetIdx: 1,
      isNowDone: true,
      sets: setsAfterLog1
    });
    assert.equal(nextAfterSet1, 2);

    const setsAfterLog2 = [
      { setIdx: 1, done: true },
      { setIdx: 2, done: true },
      { setIdx: 3, done: false }
    ];
    const nextAfterSet2 = computeSetFocusAfterLog({
      totalSets: 3,
      loggedSetIdx: 2,
      isNowDone: true,
      sets: setsAfterLog2
    });
    assert.equal(nextAfterSet2, 3);

    // Unchecking Set 1 keeps Set 1 expanded for immediate editing
    const afterUncheck1 = computeSetFocusAfterLog({
      totalSets: 3,
      loggedSetIdx: 1,
      isNowDone: false,
      sets: [
        { setIdx: 1, done: false },
        { setIdx: 2, done: false },
        { setIdx: 3, done: false }
      ]
    });
    assert.equal(afterUncheck1, 1);
  });

  it('(c) tapping a completed set (Set 1) or future set (Set 3) manually switches the expanded set cleanly', () => {
    const midSets = [
      { setIdx: 1, done: true },
      { setIdx: 2, done: false },
      { setIdx: 3, done: false }
    ];

    // Tap completed Set 1
    const manualCompleted = selectManualExpandedSet({ targetSetIdx: 1, totalSets: 3 });
    assert.equal(manualCompleted, 1);
    const expandedOnSet1 = resolveActiveExpandedSetIndex({
      totalSets: 3,
      sets: midSets,
      manualExpandedSetIdx: manualCompleted
    });
    assert.equal(expandedOnSet1, 1);
    assert.equal(
      classifySetRowDisplayMode({ setIdx: 1, activeExpandedSetIdx: expandedOnSet1, done: true }),
      'expanded'
    );
    assert.equal(
      classifySetRowDisplayMode({ setIdx: 2, activeExpandedSetIdx: expandedOnSet1, done: false }),
      'collapsed_upcoming'
    );
    assert.equal(
      classifySetRowDisplayMode({ setIdx: 3, activeExpandedSetIdx: expandedOnSet1, done: false }),
      'collapsed_upcoming'
    );

    // Tap future Set 3
    const manualFuture = selectManualExpandedSet({ targetSetIdx: 3, totalSets: 3 });
    assert.equal(manualFuture, 3);
    const expandedOnSet3 = resolveActiveExpandedSetIndex({
      totalSets: 3,
      sets: midSets,
      manualExpandedSetIdx: manualFuture
    });
    assert.equal(expandedOnSet3, 3);
    assert.equal(
      classifySetRowDisplayMode({ setIdx: 1, activeExpandedSetIdx: expandedOnSet3, done: true }),
      'collapsed_done'
    );
    assert.equal(
      classifySetRowDisplayMode({ setIdx: 2, activeExpandedSetIdx: expandedOnSet3, done: false }),
      'collapsed_upcoming'
    );
    assert.equal(
      classifySetRowDisplayMode({ setIdx: 3, activeExpandedSetIdx: expandedOnSet3, done: false }),
      'expanded'
    );

    // Out-of-bounds manual taps are safely rejected
    assert.equal(selectManualExpandedSet({ targetSetIdx: 0, totalSets: 3 }), null);
    assert.equal(selectManualExpandedSet({ targetSetIdx: 5, totalSets: 3 }), null);
  });

  it('formats concise 1-line collapsed set summaries across weight, bodyweight, pin, and timed hold sets', () => {
    assert.equal(
      formatCollapsedSetSummary({ setLabel: 'Set 2', weight: '165', reps: '8', unit: 'lbs' }),
      'Set 2 • 165 lbs × 8'
    );
    assert.equal(
      formatCollapsedSetSummary({ setLabel: 'Set 3', weight: '75', reps: '6', unit: 'kg' }),
      'Set 3 • 75 kg × 6'
    );
    assert.equal(
      formatCollapsedSetSummary({ setLabel: 'Set 2', weight: '', reps: '10', isBodyweight: true }),
      'Set 2 • BW × 10'
    );
    assert.equal(
      formatCollapsedSetSummary({ setLabel: 'Set 2', weight: '6', reps: '12', isPinMode: true }),
      'Set 2 • Pin 6 × 12'
    );
    assert.equal(
      formatCollapsedSetSummary({ setLabel: 'Set 2', isTimedHold: true, holdSec: 45 }),
      'Set 2 • 45s / side'
    );
    assert.equal(
      formatCollapsedSetSummary({ setLabel: 'Set 1', isSkipped: true }),
      'Set 1 • Skipped'
    );
  });
});

describe('Contextual Sticky Exercise Bar, Timer Guide Resolution & Modal Scroll Recovery', () => {
  it('(d) activates sticky exercise bar strictly when active exercise header is out of view and stays hidden when visible', () => {
    // Header visible below top boundary -> hidden
    assert.equal(
      shouldShowContextualStickyExerciseBar({
        activeTab: 'workout',
        hasActiveExercise: true,
        isCardExpanded: true,
        headerBottomY: 185,
        cardBottomY: 620,
        topBoundaryY: 96,
        currentlyVisible: false
      }),
      false
    );

    // Header scrolled above top boundary while card body remains visible -> active
    assert.equal(
      shouldShowContextualStickyExerciseBar({
        activeTab: 'workout',
        hasActiveExercise: true,
        isCardExpanded: true,
        headerBottomY: 72,
        cardBottomY: 510,
        topBoundaryY: 96,
        currentlyVisible: false
      }),
      true
    );

    // Scrolled completely past the card -> hidden
    assert.equal(
      shouldShowContextualStickyExerciseBar({
        activeTab: 'workout',
        hasActiveExercise: true,
        isCardExpanded: true,
        headerBottomY: -340,
        cardBottomY: 90,
        topBoundaryY: 96,
        currentlyVisible: true
      }),
      false
    );

    // Scrolled back up past hysteresis threshold -> hidden (normal global header restored)
    assert.equal(
      shouldShowContextualStickyExerciseBar({
        activeTab: 'workout',
        hasActiveExercise: true,
        isCardExpanded: true,
        headerBottomY: 112,
        cardBottomY: 640,
        topBoundaryY: 96,
        currentlyVisible: true,
        hysteresisPx: 8
      }),
      false
    );

    // Non-workout tab or collapsed card -> always hidden
    assert.equal(
      shouldShowContextualStickyExerciseBar({
        activeTab: 'stats',
        hasActiveExercise: true,
        isCardExpanded: true,
        headerBottomY: 40,
        cardBottomY: 500,
        topBoundaryY: 96
      }),
      false
    );
    assert.equal(
      shouldShowContextualStickyExerciseBar({
        activeTab: 'workout',
        hasActiveExercise: true,
        isCardExpanded: false,
        headerBottomY: 40,
        cardBottomY: 500,
        topBoundaryY: 96
      }),
      false
    );

    assert.equal(
      formatStickyExerciseBarLabel({
        exerciseName: 'Barbell Deadlift',
        doneSets: 1,
        totalSets: 3
      }),
      'Barbell Deadlift • 1/3'
    );
  });

  it('resolves timer Guide shortcut target and preserves exact scroll offset across Guide/Setup locks', () => {
    assert.equal(
      resolveTimerGuideExerciseId({
        lastLoggedExId: 'sat_deadlift',
        activeFocusedExId: 'sat_bss',
        firstIncompleteExId: 'sat_hip_thrust',
        availableExIds: ['sat_deadlift', 'sat_bss', 'sat_hip_thrust']
      }),
      'sat_deadlift'
    );
    assert.equal(
      resolveTimerGuideExerciseId({
        lastLoggedExId: null,
        activeFocusedExId: 'sat_bss',
        firstIncompleteExId: 'sat_deadlift',
        availableExIds: ['sat_deadlift', 'sat_bss']
      }),
      'sat_bss'
    );

    const lock1 = beginModalScrollLock(null, 0, 412);
    assert.deepEqual(lock1, { active: true, scrollX: 0, scrollY: 412 });

    // Switching from Setup to Guide while locked preserves original 412px scroll offset
    const lock2 = beginModalScrollLock(lock1, 0, 0);
    assert.deepEqual(lock2, { active: true, scrollX: 0, scrollY: 412 });

    const released = endModalScrollLock(lock2);
    assert.deepEqual(released, {
      shouldRestore: true,
      scrollX: 0,
      scrollY: 412,
      nextLock: null
    });
  });

  it('verifies index.html wires contextual sticky bar, timer Guide button, scroll lock, and activeSetFocus module', () => {
    const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    assert.match(html, /id="contextual-sticky-exercise-bar"/);
    assert.match(html, /id="contextual-sticky-guide-btn"/);
    assert.match(html, /id="contextual-sticky-setup-btn"/);
    assert.match(html, /id="pinned-timer-guide-btn"/);
    assert.match(html, /data-set-row-mode="collapsed_done"/);
    assert.match(html, /data-set-row-mode="collapsed_upcoming"/);
    assert.match(html, /lockBackgroundScrollForWorkoutOverlay/);
    assert.match(html, /unlockBackgroundScrollForWorkoutOverlay/);
    assert.match(html, /from '\/src\/utils\/activeSetFocus\.ts'/);
  });
});
