import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  inferMachineEquipmentFamily,
  resolveActiveDayDefaultVisibility,
  resolveExplicitWeightInputLabel,
  resolveMachinePhotoAsset,
  resolvePinnedTimerDefaultVisibility,
  resolveSingleAccordionCardCollapsed,
  shouldRenderEquipmentReferenceImageCard,
  toggleSingleAccordionExercise,
  validateMachinePhotoRegistry
} from './workoutInterfaceUpgrades';
import {
  applyResumeWorkoutExpansionState,
  buildActiveWorkoutSessionSnapshot,
  buildResumeWorkoutActionPlan,
  buildResumeWorkoutBannerCopy
} from './workoutResumeSession';
import {
  AUTH_EXPIRED_HEADER_BANNER_TEXT,
  FIRST_UNSYNCED_AT_STORAGE_KEY,
  LAST_SIGNED_IN_EMAIL_STORAGE_KEY,
  STALE_UNSYNCED_HEADER_BANNER_TEXT,
  STALE_UNSYNCED_WARNING_MS,
  classifyOfflineFirstSyncBannerState,
  clearUnsyncedTimestamp,
  createAutoSupabaseSyncEngine,
  fetchLatestCloudStateAsSingleSourceOfTruth,
  formatLastSyncedDisplay,
  hydrateCachedBootStateFromStorage,
  isIntentionalSyncAbortError,
  markLocalWriteUnsynced,
  readFirstUnsyncedAtMs,
  readLastSyncedAtIso,
  readScopedGymStateFromStorage,
  stampGymStateLastUpdated,
  writeScopedGymStateToStorage
} from './workoutSyncEngine';
import { stepRepsValue, stepWeightValue } from './flexibleWorkoutUx';
import { getCandidateMachinesForExercise } from './dualMediaAndMachineMatching';
import { evaluateLoginGateState, syncFullScreenLoginGateDom } from './loginGateAndAuthFlow';
import { resolveBoundPullupSetReps } from './visualHierarchyAndPullupBinding';
import {
  resolveMostRecentChronologicalSession,
  resolveMultiFrequencyFamilyKey
} from './advancedWorkoutTrackingAndNutrition';
import { extractRecentLiftWeights } from './workoutUxImprovements';
import { computePyramidNextSetSuggestions, matchExerciseToUniversalMachineSwaps } from './workoutLogic';

const indexHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');

describe('Pre-Beta Workout UX Fixes (4 Targeted Fixes)', () => {
  it('Fix 1: [Thruster / Hip Thrust] and free-weight/bodyweight lifts never receive mismatched machine photos', () => {
    const combo = resolveMachinePhotoAsset({
      exerciseId: 'custom_thruster_hip_thrust',
      exerciseName: '[Thruster / Hip Thrust]'
    });
    assert.equal(combo.family, 'hip_thrust_illustration');
    assert.equal(combo.hasExactPhotoMatch, false);
    assert.equal(combo.photoUrl, null);
    assert.ok(combo.offlineSvgFallback.startsWith('data:image/svg+xml;charset=utf-8,'));
    assert.ok(!combo.offlineSvgFallback.includes('chest-shoulder-press.jpg'));

    const thruster = resolveMachinePhotoAsset({
      exerciseId: 'db_thruster',
      exerciseName: 'Dumbbell Thruster'
    });
    assert.equal(thruster.family, 'thruster_illustration');
    assert.equal(thruster.photoUrl, null);
    assert.equal(thruster.hasExactPhotoMatch, false);

    const hipThrust = resolveMachinePhotoAsset({
      exerciseId: 'sat_hip_thrust',
      exerciseName: 'Barbell Hip Thrust',
      equipType: 'hip_thrust'
    });
    assert.equal(hipThrust.family, 'hip_thrust_illustration');
    assert.equal(hipThrust.photoUrl, null);
    assert.equal(hipThrust.hasExactPhotoMatch, false);

    const swappedHipThrust = resolveMachinePhotoAsset({
      exerciseId: 'sat_hip_thrust',
      exerciseName: 'Hip Thrust / Glute Drive Machine',
      isSwappedMachine: true
    });
    assert.equal(swappedHipThrust.family, 'hip_thrust_illustration');
    assert.equal(swappedHipThrust.photoUrl, null);

    // Free-weight & bodyweight exercises (including Incline Bench / Notch / Chest-Supported Row) must NOT collide with machine photos
    const freeWeightCases = [
      {
        id: 'mon_cs_row',
        name: 'Chest-Supported Dumbbell Row',
        equipType: 'incline_db',
        equipLabel: 'Incline Bench (30° / Notch 2) + Dumbbells'
      },
      {
        id: 'mon_cs_row_short',
        name: 'Chest-Supported Row',
        equipType: 'incline_db',
        equipLabel: 'Incline Bench (30° / Notch 2)'
      },
      {
        id: 'thu_inc_db',
        name: 'Incline Press',
        equipType: 'incline_db',
        equipLabel: 'Incline Bench (15–30° / Notch 1–2)'
      },
      {
        id: 'fri_inc_curl',
        name: 'Incline Dumbbell Curl',
        equipType: 'incline_db',
        equipLabel: 'Incline Bench (60°) + Pair of Dumbbells'
      },
      {
        id: 'thu_flat_db',
        name: 'Flat Dumbbell Press',
        equipType: 'flat_db_bench',
        equipLabel: 'Flat Bench + Pair of Dumbbells'
      },
      {
        id: 'sat_seated_calf',
        name: 'Seated Calf Raise',
        equipType: 'calf_plate_db',
        equipLabel: 'Flat Bench + 3–6" Stacked Plates + Dumbbells'
      },
      { id: 'sat_bss', name: 'Bulgarian Split Squat', equipType: 'dumbbell' },
      { id: 'thu_rdl', name: 'Dumbbell RDL', equipType: 'dumbbell' },
      { id: 'mon_lat_raise', name: 'Dumbbell Lateral Raise', equipType: 'dumbbell' },
      { id: 'abs_rev_crunch', name: 'Reverse Crunch', equipType: 'bodyweight' },
      { id: 'core_plank', name: 'Forearm Plank', equipType: 'bodyweight' }
    ];
    for (const ex of freeWeightCases) {
      const asset = resolveMachinePhotoAsset({
        exerciseId: ex.id,
        exerciseName: ex.name,
        equipType: ex.equipType,
        equipLabel: (ex as any).equipLabel
      });
      assert.equal(asset.photoUrl, null, `Expected no mismatched machine photo for ${ex.name}`);
      assert.equal(asset.hasExactPhotoMatch, false);
      assert.ok(asset.offlineSvgFallback.startsWith('data:image/svg+xml;charset=utf-8,'));
      // When a valid YouTube tutorial video is present, suppress the Equipment Reference image card
      assert.equal(
        shouldRenderEquipmentReferenceImageCard({ resolvedPhoto: asset, hasValidExerciseVideo: true }),
        false
      );
      // When no video exists, fall back cleanly to the inline SVG setup diagram
      assert.equal(
        shouldRenderEquipmentReferenceImageCard({ resolvedPhoto: asset, hasValidExerciseVideo: false }),
        true
      );
    }

    // Verified exact machine matches still resolve cleanly and render Equipment Reference photo
    const latPdAsset = resolveMachinePhotoAsset({ exerciseId: 'mon_lat_pd', exerciseName: 'Lat Pulldown Machine' });
    assert.equal(latPdAsset.photoUrl, '/assets/machines/cable-lat-pulldown.jpg');
    assert.equal(
      shouldRenderEquipmentReferenceImageCard({ resolvedPhoto: latPdAsset, hasValidExerciseVideo: true }),
      true
    );
    assert.equal(
      resolveMachinePhotoAsset({ exerciseId: 'tue_leg_ext', exerciseName: 'Seated Leg Extension' }).photoUrl,
      '/assets/machines/seated-leg-press-curl.jpg'
    );
    assert.equal(
      resolveMachinePhotoAsset({ exerciseId: 'mon_bench', exerciseName: 'Flat Barbell Bench Press' }).photoUrl,
      '/assets/machines/barbell-bench-rack.jpg'
    );
    assert.equal(
      resolveMachinePhotoAsset({ exerciseId: 'sat_leg_curl', exerciseName: 'Lying Leg Curl' }).photoUrl,
      '/assets/machines/seated-leg-press-curl.jpg'
    );
    assert.equal(
      resolveMachinePhotoAsset({ exerciseId: 'mon_press_m', exerciseName: 'Seated Chest Press Machine' }).photoUrl,
      null
    );
    assert.equal(
      inferMachineEquipmentFamily({ exerciseId: 'day1_pullups', exerciseName: 'Overhand Pull-Ups' }),
      'pullup_station'
    );

    const qaReport = validateMachinePhotoRegistry([
      { id: 'custom_thruster_hip_thrust', name: '[Thruster / Hip Thrust]' },
      { id: 'sat_hip_thrust', name: 'Barbell Hip Thrust', equipType: 'hip_thrust' },
      { id: 'mon_lat_pd', name: 'Lat Pulldown Machine', equipType: 'lat_pulldown' }
    ]);
    assert.equal(qaReport.passed, true);
    assert.equal(qaReport.brokenItems.length, 0);

    // Candidate machine matcher uses word boundaries so Hip Thrust ranks glute machine #1
    const hipCandidates = getCandidateMachinesForExercise({
      id: 'sat_hip_thrust',
      name: '[Thruster / Hip Thrust]'
    });
    assert.equal(hipCandidates[0]?.catalogKey, 'hip_thrust_glute_machine');
  });

  it('Fix 2: Resume restores expanded day + exercise card state and focuses the exact next incomplete set', () => {
    const exercises = [
      { id: 'mon_bench', name: 'Flat Barbell Bench Press', sets: 3 },
      { id: 'mon_row', name: 'Chest-Supported Row', sets: 3 }
    ];

    // User finished Set 1 of Bench Press (1/3) and closed the app
    const snap = buildActiveWorkoutSessionSnapshot({
      week: 2,
      dayIndex: 1,
      dayLabel: 'Week 2 • Day 2 (Upper)',
      exercises,
      workoutLogs: {
        w2_d1_mon_bench_s1: { done: true }
      },
      lastTouchedExerciseId: 'mon_bench',
      timerRunning: false,
      timerRemainingSec: 90,
      nowMs: 1_750_000_000_000
    });

    assert.equal(snap.activeExerciseId, 'mon_bench');
    assert.equal(snap.activeSetIndex, 2);
    assert.equal(snap.nextSetIndex, 2);

    const banner = buildResumeWorkoutBannerCopy(snap);
    assert.equal(banner.visible, true);
    assert.equal(banner.targetExerciseId, 'mon_bench');
    assert.equal(banner.targetSetIndex, 2);
    assert.match(banner.headline, /Set 2/);

    const plan = buildResumeWorkoutActionPlan(snap);
    assert.equal(plan.canResume, true);
    assert.equal(plan.targetWeek, 2);
    assert.equal(plan.targetDayIndex, 1);
    assert.equal(plan.targetExerciseId, 'mon_bench');
    assert.equal(plan.targetSetIndex, 2);
    assert.equal(plan.panelKey, '1_mon_bench');
    assert.equal(plan.microGateKey, 'w2_d1');
    assert.equal(plan.setFocusDomId, 'mon_bench_2');

    // Simulate reopening into a collapsed/micro-start state and clicking Resume
    const mockState: Record<string, any> = {
      selectedWeek: 1,
      currentWeek: 1,
      selectedDayIndex: 0,
      microStartActive: true,
      fullWorkoutUnlockedByDay: { w2_d1: false },
      cardCollapsedState: { '1_mon_bench': 'collapsed' },
      openExerciseCards: {}
    };
    applyResumeWorkoutExpansionState(mockState, plan);

    assert.equal(mockState.selectedWeek, 2);
    assert.equal(mockState.selectedDayIndex, 1);
    assert.equal(mockState.microStartActive, false);
    assert.equal(mockState.fullWorkoutUnlockedByDay['w2_d1'], true);
    assert.equal(mockState.cardCollapsedState['1_mon_bench'], 'expanded');
    assert.equal(mockState.openExerciseCards['mon_bench'], true);
    assert.equal(mockState.activeFocusedExId, 'mon_bench');
    assert.equal(mockState.activeFocusedSetIndex, 2);
    assert.equal(mockState.resumeHighlightedSetKey, 'mon_bench_2');

    // Verify index.html Resume button passes data-resume-set and focuses [data-set-focus-id]
    assert.match(indexHtml, /data-resume-set/);
    assert.match(indexHtml, /applyResumeWorkoutExpansionState/);
    assert.match(indexHtml, /data-set-focus-id="\$\{actionPlan\.setFocusDomId\}"/);
  });

  it('Fix 3: Rest timer bar hides when idle and auto-opens as a compact single row only when active or on Timer tab', () => {
    const defaultVis = resolvePinnedTimerDefaultVisibility();
    assert.equal(defaultVis.isTimerBarVisible, false, 'Rest timer bar must stay hidden when idle/stopped');
    assert.equal(defaultVis.isTimerOptionsOpen, false);
    assert.equal(defaultVis.timerOptionsToggleLabel, 'Options ▾');

    const runningVis = resolvePinnedTimerDefaultVisibility({ timerRunning: true });
    assert.equal(runningVis.isTimerBarVisible, true, 'Rest timer bar must auto-open when a timer starts');

    const pausedVis = resolvePinnedTimerDefaultVisibility({ timerPausedMidSession: true });
    assert.equal(pausedVis.isTimerBarVisible, true, 'Rest timer bar stays visible while paused mid-session');

    const timerTabVis = resolvePinnedTimerDefaultVisibility({ activeTab: 'timer' });
    assert.equal(timerTabVis.isTimerBarVisible, true, 'Rest timer bar must open when user opens the Timer tab');

    const expandedOpts = resolvePinnedTimerDefaultVisibility({ timerRunning: true, manualOptionsOpen: true });
    assert.equal(expandedOpts.isTimerBarVisible, true);
    assert.equal(expandedOpts.isTimerOptionsOpen, true);
    assert.equal(expandedOpts.timerOptionsToggleLabel, 'Options ▴');

    // Redundant second-row Timer pill removed from top header (bottom nav already has Timer)
    assert.equal(indexHtml.includes('id="header-pinned-timer-drawer-btn"'), false, 'Redundant top header Timer pill must be removed');

    // Verify index.html markup: #pinned-rest-timer-row starts hidden when idle
    const timerRowMatch = indexHtml.match(/<div id="pinned-rest-timer-row"[^>]*>/);
    assert.ok(timerRowMatch, 'Expected #pinned-rest-timer-row in index.html');
    assert.equal(/\bhidden\b/.test(timerRowMatch[0]), true, 'Rest timer bar must start hidden by default when idle');

    // Compact single-row active bar includes readout, -15s, +15s, Pause/Resume, Skip/Reset, and Options
    const timerRowStart = indexHtml.indexOf('id="pinned-rest-timer-row"');
    const drawerStart = indexHtml.indexOf('id="pinned-timer-options-drawer"');
    const hrRowStart = indexHtml.indexOf('id="pinned-hr-row-container"');
    assert.ok(timerRowStart > 0 && drawerStart > timerRowStart && hrRowStart > drawerStart);
    const compactBarMarkup = indexHtml.slice(timerRowStart, drawerStart);
    assert.match(compactBarMarkup, /pinned-timer-compact-row/);
    assert.match(compactBarMarkup, /id="header-timer-display"/);
    assert.match(compactBarMarkup, /id="pinned-timer-minus"/);
    assert.match(compactBarMarkup, /id="pinned-timer-plus"/);
    assert.match(compactBarMarkup, /id="pinned-timer-play"/);
    assert.match(compactBarMarkup, /id="pinned-timer-reset"/);

    // Verify Timer Options toggle has >= 44px tap target and starts aria-expanded="false"
    const optionsBtnMatch = indexHtml.match(/<button id="pinned-timer-options-toggle-btn"[^>]*>/);
    assert.ok(optionsBtnMatch, 'Expected #pinned-timer-options-toggle-btn in index.html');
    assert.match(optionsBtnMatch[0], /aria-expanded="false"/);
    assert.match(optionsBtnMatch[0], /min-h-\[44px\]/);
    assert.match(optionsBtnMatch[0], /min-w-\[44px\]/);

    // Verify secondary drawer starts collapsed with hidden class and preserves audio/presets/next-set/full-timer
    const drawerMarkup = indexHtml.slice(drawerStart, hrRowStart);
    assert.match(drawerMarkup, /class="hidden /);
    assert.match(drawerMarkup, /id="pinned-audio-mode-btn"/);
    assert.match(drawerMarkup, /data-timer-sec="90"/);
  });

  it('Fix 4: Active day exercises are open by default while secondary day & exercise options are collapsed behind Options toggles', () => {
    const defaultDay = resolveActiveDayDefaultVisibility();
    assert.equal(defaultDay.areDayExercisesVisible, true);
    assert.equal(defaultDay.isExerciseCardExpanded, true);
    assert.equal(defaultDay.areDayOptionsOpen, false);
    assert.equal(defaultDay.areExerciseOptionsOpen, false);

    // Explicit collapse / options open states still work
    const customDay = resolveActiveDayDefaultVisibility({
      cardExplicitState: 'collapsed',
      dayOptionsOpen: true,
      exerciseOptionsOpen: true
    });
    assert.equal(customDay.isExerciseCardExpanded, false);
    assert.equal(customDay.areDayOptionsOpen, true);
    assert.equal(customDay.areExerciseOptionsOpen, true);

    // Verify index.html defaults defaultAllHidden to false and renders full exercise list open by default (zero View Full List gate)
    assert.match(indexHtml, /defaultAllHidden:\s*false/);
    assert.equal(indexHtml.includes('id="micro-start-launch-gate"'), false, 'Default view must not block exercises behind View Full List gate');
    assert.match(indexHtml, /state\.fullWorkoutUnlockedByDay\[microGateKey\] = true;/);

    // Verify Day Options toggle & collapsed secondary day options drawer (>= 44x44px, all controls preserved inside drawer)
    const dayToggleIdx = indexHtml.indexOf('id="day-options-toggle-btn"');
    const dayDrawerIdx = indexHtml.indexOf('id="day-secondary-options-drawer"');
    assert.ok(dayToggleIdx > 0 && dayDrawerIdx > dayToggleIdx);
    const dayToggleTag = indexHtml.slice(dayToggleIdx - 50, dayDrawerIdx);
    assert.match(dayToggleTag, /aria-expanded="false"/);
    assert.match(dayToggleTag, /min-h-\[44px\]/);
    assert.match(dayToggleTag, /min-w-\[44px\]/);
    assert.match(dayToggleTag, /Day Options ▾/);

    const microExpandedIdx = indexHtml.indexOf('id="micro-start-focus-expanded-slot"');
    assert.ok(microExpandedIdx > dayDrawerIdx);
    const dayDrawerSlice = indexHtml.slice(dayDrawerIdx, microExpandedIdx);
    assert.match(dayDrawerSlice, /class="hidden /);
    assert.match(dayDrawerSlice, /Day Setup &amp; Energy Check/);
    assert.match(dayDrawerSlice, /id="gym-zone-b-rest-slot"/);
    assert.match(dayDrawerSlice, /id="micro-start-slot"/);
    assert.match(dayDrawerSlice, /id="gym-zone-b-setup-slot"/);

    // Verify Equipment Reference suppression helper is wired in index.html
    assert.match(indexHtml, /shouldRenderEquipmentReferenceImageCard/);

    // Verify per-exercise ⋮ Options Bottom Sheet Overlay replaces the old broken off-screen inline options drawer
    assert.equal(indexHtml.includes('id="ex-options-drawer-${ex.id}"'), false, 'Broken off-screen inline options drawer must be removed');
    assert.match(indexHtml, /data-open-ex-options="\$\{ex\.id\}"/);
    assert.match(indexHtml, /id="exercise-options-sheet"/);
    assert.match(indexHtml, /id="exercise-guide-modal"/);
  });

  it('Live Mobile Fix 1 & 2: Single-exercise accordion keeps only one card open, wraps action buttons cleanly, and uses sticky scroll offset', () => {
    const dayExIds = ['mon_bench', 'mon_cs_row', 'mon_ohp', 'mon_lat_pd'];

    // Default initial render: only the first incomplete / active exercise starts expanded
    assert.equal(
      resolveSingleAccordionCardCollapsed({
        dayIdx: 0,
        exId: 'mon_bench',
        activeAccordionExId: 'mon_bench',
        cardCollapsedState: {}
      }),
      false
    );
    assert.equal(
      resolveSingleAccordionCardCollapsed({
        dayIdx: 0,
        exId: 'mon_cs_row',
        activeAccordionExId: 'mon_bench',
        cardCollapsedState: {}
      }),
      true
    );
    assert.equal(
      resolveSingleAccordionCardCollapsed({
        dayIdx: 0,
        exId: 'mon_ohp',
        activeAccordionExId: 'mon_bench',
        cardCollapsedState: {}
      }),
      true
    );

    // Tapping exercise B ("mon_cs_row") expands B and automatically collapses exercise A ("mon_bench")
    const openedB = toggleSingleAccordionExercise({
      dayIdx: 0,
      exId: 'mon_cs_row',
      dayExerciseIds: dayExIds,
      currentCollapsed: true,
      cardCollapsedState: { '0_mon_bench': 'expanded' }
    });
    assert.equal(openedB.nextCollapsed, false);
    assert.equal(openedB.activeFocusedExId, 'mon_cs_row');
    assert.equal(openedB.nextCardCollapsedState['0_mon_cs_row'], 'expanded');
    assert.equal(openedB.nextCardCollapsedState['0_mon_bench'], 'collapsed');
    assert.equal(openedB.nextCardCollapsedState['0_mon_ohp'], 'collapsed');
    assert.equal(openedB.nextCardCollapsedState['0_mon_lat_pd'], 'collapsed');

    // Tapping exercise C ("mon_ohp") expands C and collapses B
    const openedC = toggleSingleAccordionExercise({
      dayIdx: 0,
      exId: 'mon_ohp',
      dayExerciseIds: dayExIds,
      currentCollapsed: true,
      cardCollapsedState: openedB.nextCardCollapsedState
    });
    assert.equal(openedC.nextCardCollapsedState['0_mon_ohp'], 'expanded');
    assert.equal(openedC.nextCardCollapsedState['0_mon_cs_row'], 'collapsed');

    // 5. Verify index.html wires single-accordion helpers, stacked decluttered mobile card headers, and dynamic sticky scroll offset
    assert.match(indexHtml, /resolveSingleAccordionCardCollapsed/);
    assert.match(indexHtml, /toggleSingleAccordionExercise/);
    assert.match(indexHtml, /--sticky-header-scroll-offset/);
    assert.match(indexHtml, /scrollCardBelowStickyHeader/);
    assert.match(indexHtml, /ex-card-header-stack flex flex-col/);
    assert.match(indexHtml, /data-ex-header-row="actions"/);
    assert.match(indexHtml, /data-ex-header-row="identity"/);

    // Ensure Identity row (title + metadata) contains ZERO action buttons and uses standard word wrapping
    const identityStart = indexHtml.indexOf('data-ex-header-row="identity"');
    const identityEnd = indexHtml.indexOf('data-ex-header-note-wrap="${ex.id}"', identityStart);
    assert.ok(identityStart > 0 && identityEnd > identityStart);
    const identityRowHtml = indexHtml.slice(identityStart, identityEnd);
    assert.equal(identityRowHtml.includes('open-ex-options-btn'), false, 'Action buttons must never share Identity row with title/metadata');
    assert.equal(identityRowHtml.includes('toggle-img-btn'), false, 'Inline Machine Photo button must not clutter exercise card');
    assert.equal(identityRowHtml.includes('open-media-demo-btn'), false, 'Inline Demo Loop button must not clutter exercise card');
    assert.equal(identityRowHtml.includes('toggle-ex-muscles-btn'), false, 'Inline Muscles button must not clutter exercise card');
    assert.equal(identityRowHtml.includes('break-all'), false, 'Never use break-all on title/metadata');
    assert.match(identityRowHtml, /whitespace-normal break-normal/);

    // Verify AGENTS.md includes permanent Mobile Layout Guardrails (360px-390px)
    const agentsMd = fs.readFileSync(path.resolve(process.cwd(), 'AGENTS.md'), 'utf8');
    assert.match(agentsMd, /Mobile Layout Guardrails \(360px/);
    assert.match(agentsMd, /Never place multi-button action bars in the same horizontal flex row/);
    assert.match(agentsMd, /break-all/);
    assert.match(agentsMd, /flex-col/);
    assert.match(agentsMd, /360px/);
  });

  it('Live Mobile Fix 3: Explicit weight labels distinguish Barbell, Dumbbell, Single-Arm Cable/Unilateral, and Plate-Loaded Machines, and plate pill is clickable', () => {
    const barbellLbl = resolveExplicitWeightInputLabel({
      exerciseId: 'mon_bench',
      exerciseName: 'Flat Barbell Bench Press',
      equipType: 'barbell_bench',
      unit: 'lbs',
      isBarbell: true,
      isMachine: false,
      barWeight: 45,
      perSideWeight: 20
    });
    assert.equal(barbellLbl.label, 'TOTAL WEIGHT (LBS)');
    assert.equal(barbellLbl.helperText, '45 bar + 20/side');
    assert.equal(barbellLbl.mode, 'barbell_total');

    const dbLbl = resolveExplicitWeightInputLabel({
      exerciseId: 'mon_cs_row',
      exerciseName: 'Chest-Supported Dumbbell Row',
      equipType: 'incline_db',
      equipLabel: 'Incline Bench (30° / Notch 2) + Dumbbells',
      unit: 'lbs'
    });
    assert.equal(dbLbl.label, 'PER DUMBBELL (LBS)');
    assert.equal(dbLbl.mode, 'dumbbell_per');

    const cableLatLbl = resolveExplicitWeightInputLabel({
      exerciseId: 'mon_lat_raise',
      exerciseName: 'Cable Lateral Raises',
      equipType: 'cable_single_low',
      equipLabel: 'Single Cable Pulley (Set to Bottom)',
      unit: 'lbs',
      isUnilateral: true
    });
    assert.equal(cableLatLbl.label, 'PER SIDE (LBS)');
    assert.equal(cableLatLbl.mode, 'unilateral_per_side');

    const plateMachineLbl = resolveExplicitWeightInputLabel({
      exerciseId: 'mon_bench__machine',
      exerciseName: 'Plate-Loaded Chest Press Machine',
      unit: 'lbs',
      isBarbell: true,
      isMachine: true,
      machineLoadMode: 'plate_2sides',
      perSideWeight: 45
    });
    assert.equal(plateMachineLbl.label, 'TOTAL WEIGHT (LBS)');
    assert.equal(plateMachineLbl.helperText, '45 lbs/side × 2');
    assert.equal(plateMachineLbl.mode, 'machine_total');

    const pinLbl = resolveExplicitWeightInputLabel({
      exerciseId: 'mon_lat_pd',
      exerciseName: 'Lat Pulldown Machine',
      unit: 'lbs',
      isPinMode: true
    });
    assert.equal(pinLbl.label, 'PIN / PLATE #');

    // Verify duplicate gold plate summary pill is removed above sets while inline set-row Plates button opens Bar/Plate Config in ⋮ Options Sheet
    assert.equal(indexHtml.includes('data-toggle-plate-calc="${ex.id}"'), false, 'Duplicate gold plate pill above sets must be removed');
    assert.match(indexHtml, /class="select-calc-set-btn/);
    assert.match(indexHtml, /openExerciseOptionsSheet\(exId, \{ focusSection: 'barbell' \}\)/);

    // Verify decluttered mobile workout screen: unified 3-tab Guide modal (learning only), explicit Setup button & Exercise & Machine Setup bottom sheet, compact Target + ⓘ + Rest line, zero filler text, flattened mobile borders
    assert.match(indexHtml, /data-testid="ex-setup-btn-\$\{ex\.id\}"/);
    assert.match(indexHtml, /<span>Setup<\/span>/);
    assert.match(indexHtml, /Exercise &amp; Machine Setup/);
    assert.match(indexHtml, /data-guide-tab="video"/);
    assert.match(indexHtml, /data-guide-tab="muscles"/);
    assert.match(indexHtml, /data-guide-tab="form"/);
    assert.match(indexHtml, /Form &amp; Cues/);
    assert.match(indexHtml, /renderOpenCardDualMediaBlockHtml\(ctx\.ex, ctx\.meta, ctx\.displayExName, \{ showMatchMachine: false \}\)/);
    assert.match(indexHtml, /data-testid="setup-match-machine-photo-label-\$\{ex\.id\}"/);
    assert.equal(indexHtml.includes('data-testid="guide-match-machine-photo-label-'), false, 'Match Machine photo upload must live in Setup, not Guide');
    assert.match(indexHtml, /data-options-section="units-steps"/);
    assert.match(indexHtml, /data-options-section="barbell"/);
    assert.match(indexHtml, /data-options-section="pulley"/);
    assert.match(indexHtml, /data-options-section="effort-note"/);
    assert.match(indexHtml, /data-options-section="machine-swap"/);
    assert.match(indexHtml, /data-compact-target-rest-row="\$\{ex\.id\}"/);
    assert.match(indexHtml, /data-toggle-target-rule="\$\{ex\.id\}"/);
    assert.match(indexHtml, /padding-bottom: calc\(96px \+ env\(safe-area-inset-bottom, 0px\)\)/);
    assert.equal(indexHtml.includes('Log sets with + / − buttons below'), false, 'Filler instruction line must be removed above Set 1');
    const a11yCss = fs.readFileSync(path.resolve(process.cwd(), 'src/styles/accessibility.css'), 'utf8');
    assert.match(a11yCss, /\.workout-bottom-sheet-shell/);
    assert.match(a11yCss, /max-height:\s*88dvh/);
    assert.match(a11yCss, /\.workout-bottom-sheet-body/);
    assert.match(a11yCss, /calc\(28px \+ env\(safe-area-inset-bottom/);
    assert.match(a11yCss, /#main-content-container[\s\S]*calc\(96px \+ env\(safe-area-inset-bottom/);
    assert.match(a11yCss, /\.exercise-card-distinct-shell \.workout-set-tier/);
  });

  it('Live Mobile Fix 4: Cable Lateral Raises / Single Cable Pulley and generic cable moves never resolve to Seated Lat Pulldown photo', () => {
    const nonPulldownCableCases = [
      {
        id: 'mon_lat_raise',
        name: 'Cable Lateral Raises',
        equipType: 'cable_single_low',
        equipLabel: 'Single Cable Pulley (Set to Bottom)'
      },
      {
        id: 'mon_cable_fly',
        name: 'High-to-Low Cable Fly',
        equipType: 'cable_dual_high',
        equipLabel: 'Dual Cable Tower (Set to Top Pulleys)'
      },
      {
        id: 'mon_face_pull',
        name: 'Cable Face Pull',
        equipType: 'cable_rope_high',
        equipLabel: 'High Cable Pulley + Double Rope'
      },
      {
        id: 'thu_pushdown',
        name: 'Triceps Rope Pushdown',
        equipType: 'cable_rope_high',
        equipLabel: 'High Cable Pulley + Double Rope'
      },
      {
        id: 'cable_ab_crunch',
        name: 'Cable Crunch',
        equipType: 'cable_rope_high',
        equipLabel: 'High Cable Pulley + Rope'
      },
      {
        id: 'fri_lat_row',
        name: 'Seated Cable Row',
        equipType: 'seated_row',
        equipLabel: 'Seated Cable Row Machine (Close/Neutral Handle)'
      }
    ];

    for (const ex of nonPulldownCableCases) {
      const asset = resolveMachinePhotoAsset({
        exerciseId: ex.id,
        exerciseName: ex.name,
        equipType: ex.equipType,
        equipLabel: ex.equipLabel
      });
      assert.notEqual(
        asset.photoUrl,
        '/assets/machines/cable-lat-pulldown.jpg',
        `${ex.name} must NEVER display the Lat Pulldown machine photo`
      );
      assert.equal(asset.photoUrl, null);
      assert.equal(asset.hasExactPhotoMatch, false);
      assert.equal(
        shouldRenderEquipmentReferenceImageCard({ resolvedPhoto: asset, hasValidExerciseVideo: true }),
        false
      );
    }

    // Exact Lat Pulldown still resolves to verified Lat Pulldown photo
    const exactLatPd = resolveMachinePhotoAsset({
      exerciseId: 'mon_lat_pd',
      exerciseName: 'Lat Pulldown Machine',
      equipType: 'lat_pulldown'
    });
    assert.equal(exactLatPd.photoUrl, '/assets/machines/cable-lat-pulldown.jpg');
    assert.equal(exactLatPd.hasExactPhotoMatch, true);
  });

  it('Live Mobile Fix 5: Intentional AbortError cancels silently without triggering Sync Error, while real network/HTTP errors still report error', async () => {
    // 1. Unit checks on isIntentionalSyncAbortError
    const domAbort = new Error('signal is aborted without reason');
    domAbort.name = 'AbortError';
    assert.equal(isIntentionalSyncAbortError(domAbort), true);
    assert.equal(isIntentionalSyncAbortError(new Error('signal is aborted without reason')), true);
    assert.equal(isIntentionalSyncAbortError(new Error('anything'), { aborted: true }), true);

    const timeoutErr = new Error('Cloud sync timed out after 4.5s');
    timeoutErr.name = 'StartupTimeoutError';
    assert.equal(isIntentionalSyncAbortError(timeoutErr), false);
    assert.equal(isIntentionalSyncAbortError(new TypeError('Failed to fetch')), false);

    // 2. AutoSupabaseSyncEngine ignores intentional AbortError without firing phase: 'error'
    const abortStatuses: string[] = [];
    const abortEngine = createAutoSupabaseSyncEngine({
      getState: () => ({ workoutLogs: { w1_0_mon_bench_1: { done: true } } }),
      getEndpoint: () => '/api/state',
      fetchImpl: (async () => {
        const err = new Error('signal is aborted without reason');
        err.name = 'AbortError';
        throw err;
      }) as any,
      onStatusChange: (s) => abortStatuses.push(s.phase)
    });
    const abortRes = await abortEngine.autoSyncWorkoutToSupabase('set_logged');
    assert.equal(abortRes.aborted, true);
    assert.equal(abortRes.synced, false);
    assert.equal(abortStatuses.includes('error'), false, 'Intentional AbortError must never emit error status');

    // 3. Offline/network failure (< 24h) emits quiet 'saved_on_device' (NEVER red 'error')
    const netStatuses: string[] = [];
    const mockStorageMap = new Map<string, string>();
    const mockStorage = {
      getItem: (k: string) => (mockStorageMap.has(k) ? mockStorageMap.get(k)! : null),
      setItem: (k: string, v: string) => { mockStorageMap.set(k, String(v)); },
      removeItem: (k: string) => { mockStorageMap.delete(k); },
      key: (i: number) => Array.from(mockStorageMap.keys())[i] ?? null,
      get length() { return mockStorageMap.size; }
    };
    let fakeNowMs = Date.UTC(2026, 11, 22, 12, 0, 0);
    const netEngine = createAutoSupabaseSyncEngine({
      getState: () => ({ workoutLogs: { w1_0_mon_bench_1: { done: true } } }),
      getEndpoint: () => '/api/state',
      storage: mockStorage,
      nowFn: () => fakeNowMs,
      fetchImpl: (async () => {
        throw new TypeError('Failed to fetch');
      }) as any,
      onStatusChange: (s) => netStatuses.push(s.phase)
    });
    const netRes = await netEngine.autoSyncWorkoutToSupabase('set_logged');
    assert.equal(netRes.synced, false);
    assert.equal(netStatuses.includes('error'), false, 'Transient network failure < 24h must NOT emit red error');
    assert.equal(netStatuses.includes('saved_on_device'), true, 'Transient network failure < 24h must emit quiet saved_on_device');
    assert.equal(readFirstUnsyncedAtMs(mockStorage), fakeNowMs);

    // 4. Genuine HTTP 500 error STILL triggers phase: 'error'
    const httpStatuses: string[] = [];
    const httpEngine = createAutoSupabaseSyncEngine({
      getState: () => ({ workoutLogs: { w1_0_mon_bench_1: { done: true } } }),
      getEndpoint: () => '/api/state',
      storage: mockStorage,
      nowFn: () => fakeNowMs,
      fetchImpl: (async () => ({
        ok: false,
        status: 500,
        json: async () => ({ error: 'Internal Server Error' })
      })) as any,
      onStatusChange: (s) => httpStatuses.push(s.phase)
    });
    const httpRes = await httpEngine.autoSyncWorkoutToSupabase('set_logged');
    assert.equal(httpRes.synced, false);
    assert.equal(httpStatuses.includes('error'), true, 'HTTP 500 must emit error status');

    // 5. Verify index.html pushStateToCloud & pullStateFromCloud use isIntentionalSyncAbortErrorInline
    assert.match(indexHtml, /function isIntentionalSyncAbortErrorInline/);
    assert.match(indexHtml, /if \(isIntentionalSyncAbortErrorInline\(err, pushAbortCtrl \? pushAbortCtrl\.signal : null\)\)/);
    assert.match(indexHtml, /if \(isIntentionalSyncAbortErrorInline\(err, null\)\)/);
  });

  it('Pre-Beta 6-Issue Suite (a): Offline-first sync (< 24h neutral, >= 24h amber, 4xx/5xx actionable red, 401 refresh retry, clears firstUnsyncedAt on success)', async () => {
    const storeMap = new Map<string, string>();
    const storage = {
      getItem: (k: string) => (storeMap.has(k) ? storeMap.get(k)! : null),
      setItem: (k: string, v: string) => { storeMap.set(k, String(v)); },
      removeItem: (k: string) => { storeMap.delete(k); }
    };
    const t0 = Date.UTC(2026, 11, 20, 7, 0, 0);

    // 1. Offline failure < 24h -> neutral grey "Saved on device", NEVER red error
    const firstMs = markLocalWriteUnsynced(storage, t0);
    assert.equal(firstMs, t0);
    assert.equal(storage.getItem(FIRST_UNSYNCED_AT_STORAGE_KEY), String(t0));

    const under24h = classifyOfflineFirstSyncBannerState({
      failureKind: 'offline',
      isOnline: false,
      firstUnsyncedAtMs: firstMs,
      nowMs: t0 + 3 * 60 * 60 * 1000 // +3h
    });
    assert.equal(under24h.severity, 'neutral');
    assert.equal(under24h.phase, 'saved_on_device');
    assert.equal(under24h.label, 'Saved on device');
    assert.equal(under24h.isStaleOver24h, false);

    // 2. Unsynced changes >= 24h -> calm amber reminder
    const over24h = classifyOfflineFirstSyncBannerState({
      failureKind: 'network',
      isOnline: true,
      firstUnsyncedAtMs: firstMs,
      nowMs: t0 + STALE_UNSYNCED_WARNING_MS + 60_000
    });
    assert.equal(over24h.severity, 'amber');
    assert.equal(over24h.phase, 'stale_unsynced');
    assert.equal(over24h.label, 'Unsynced changes from 24h+ ago — connect to sync');
    assert.equal(over24h.isStaleOver24h, true);

    // 3. AutoSync engine emits stale_unsynced after 24h, retries 401 once after token refresh, and clears firstUnsyncedAt on success
    let currentNow = t0 + STALE_UNSYNCED_WARNING_MS + 1000;
    const staleEvents: Array<{ phase: string; message: string }> = [];
    const staleEngine = createAutoSupabaseSyncEngine({
      getState: () => ({ workoutLogs: { w6_0_mon_bench_1: { done: true } } }),
      getEndpoint: () => '/api/state?email=bergeret.francois@gmail.com',
      storage,
      nowFn: () => currentNow,
      fetchImpl: (async () => {
        throw new TypeError('Failed to fetch');
      }) as any,
      onStatusChange: (s) => staleEvents.push({ phase: s.phase, message: s.message })
    });
    await staleEngine.autoSyncWorkoutToSupabase('set_logged');
    assert.equal(staleEvents[staleEvents.length - 1]?.phase, 'stale_unsynced');
    assert.equal(staleEvents[staleEvents.length - 1]?.message, 'Unsynced changes from 24h+ ago — connect to sync');

    // 4. 401 triggers refreshAuthSession once and succeeds on retry -> clears firstUnsyncedAt
    let attemptCount = 0;
    let refreshCalled = 0;
    const retryEvents: Array<{ phase: string; message: string }> = [];
    const refreshEngine = createAutoSupabaseSyncEngine({
      getState: () => ({ workoutLogs: { w6_0_mon_bench_1: { done: true } } }),
      getEndpoint: () => '/api/state?email=bergeret.francois@gmail.com',
      storage,
      nowFn: () => currentNow,
      getAccessToken: () => (refreshCalled > 0 ? 'fresh_jwt' : 'expired_jwt'),
      refreshAuthSession: async () => {
        refreshCalled += 1;
        return 'fresh_jwt';
      },
      fetchImpl: (async () => {
        attemptCount += 1;
        if (attemptCount === 1) {
          return { ok: false, status: 401, json: async () => ({ error: 'JWT expired' }) };
        }
        return { ok: true, status: 200, json: async () => ({ configured: true, saved: true, updatedAt: new Date(currentNow).toISOString() }) };
      }) as any,
      onStatusChange: (s) => retryEvents.push({ phase: s.phase, message: s.message })
    });
    const retryRes = await refreshEngine.autoSyncWorkoutToSupabase('set_logged');
    assert.equal(retryRes.synced, true);
    assert.equal(refreshCalled, 1);
    assert.equal(attemptCount, 2);
    assert.equal(readFirstUnsyncedAtMs(storage), null);

    // 5. Genuine 403/500 DB rejection after token refresh -> red actionable error
    const rejectBanner = classifyOfflineFirstSyncBannerState({
      failureKind: 'server_rejection',
      httpStatus: 401,
      errorMessage: 'Unauthorized'
    });
    assert.equal(rejectBanner.severity, 'red');
    assert.equal(rejectBanner.phase, 'error');
    assert.match(rejectBanner.label, /sign in again/i);

    const server500Banner = classifyOfflineFirstSyncBannerState({
      failureKind: 'server_rejection',
      httpStatus: 500,
      errorMessage: 'Internal DB error'
    });
    assert.equal(server500Banner.severity, 'red');
    assert.equal(server500Banner.phase, 'error');
    assert.match(server500Banner.label, /safe on this device/i);

    clearUnsyncedTimestamp(storage);
    assert.equal(readFirstUnsyncedAtMs(storage), null);
    assert.equal(indexHtml.includes('Sync Error: Cloud database rejected write'), false, 'Superseding aborts must never fall back to false "Cloud database rejected write"');
  });

  it('Pre-Beta 6-Issue Suite (b): Cache-first startup hydrates Week 6 immediately without flashing Login or Week 1 while auth resolves', () => {
    const storeMap = new Map<string, string>();
    const cachedWeek6 = {
      currentWeek: 6,
      selectedWeek: 6,
      maxUnlockedWeek: 6,
      onboardingCompleted: true,
      userProfile: { email: 'bergeret.francois@gmail.com', displayName: 'Francois', isGuest: false },
      workoutLogs: { w6_0_cable_ab_crunch_1: { weight: '82.5', reps: '15', done: true } }
    };
    storeMap.set(LAST_SIGNED_IN_EMAIL_STORAGE_KEY, 'bergeret.francois@gmail.com');
    storeMap.set('gym_state_bergeret.francois@gmail.com', JSON.stringify(cachedWeek6));

    const storage = {
      getItem: (k: string) => (storeMap.has(k) ? storeMap.get(k)! : null),
      key: (i: number) => Array.from(storeMap.keys())[i] ?? null,
      get length() { return storeMap.size; }
    };

    const boot = hydrateCachedBootStateFromStorage(storage);
    assert.equal(boot.hasCachedSnapshot, true);
    assert.equal(boot.cachedEmail, 'bergeret.francois@gmail.com');
    assert.equal(boot.state?.currentWeek, 6);
    assert.equal(boot.state?.selectedWeek, 6);

    // While authLoading === true with a cached local snapshot, NEVER block dashboard or flash Login
    const gateLoading = evaluateLoginGateState({
      isAuthenticated: false,
      isAuthLoading: true,
      isGuestAccepted: false,
      hasCachedLocalSnapshot: true
    });
    assert.equal(gateLoading.shouldBlockDashboard, false);
    assert.equal(gateLoading.isGuestModeActive, false);

    const domLoading = syncFullScreenLoginGateDom({
      doc: null,
      isAuthenticated: false,
      isGuestAccepted: false,
      isAuthLoading: true,
      hasCachedLocalSnapshot: true
    });
    assert.equal(domLoading.gateBlocking, false);
    assert.equal(domLoading.workspaceHidden, false);

    // Only route to Login once auth explicitly resolves with NO valid session
    const gateResolvedNoSession = evaluateLoginGateState({
      isAuthenticated: false,
      isAuthLoading: false,
      isGuestAccepted: false,
      hasCachedLocalSnapshot: false
    });
    assert.equal(gateResolvedNoSession.shouldBlockDashboard, true);
    assert.equal(gateResolvedNoSession.heading, 'Please Log In');
  });

  it('Pre-Beta 6-Issue Suite (c): Pyramid Day initializes unlogged sets as 1, 2, 3, 4 (not flat 2s), preserves +1 cascade, and stacks header vertically for 360px mobile', () => {
    // Even if stale autoPrefilled: true entries with flat reps: '2' exist from week copy,
    // Pyramid Day unlogged sets MUST default to 1, 2, 3, 4, 5
    const resolvedSets = [1, 2, 3, 4, 5].map((setIndex) =>
      resolveBoundPullupSetReps({
        dayNum: 2,
        setIndex,
        trainingSetReps: 3,
        isPyramidSession: true,
        isTrainingSetSession: false,
        savedEntry: { reps: '2', done: false, autoPrefilled: true }
      })
    );
    assert.deepEqual(resolvedSets, ['1', '2', '3', '4', '5']);

    // Manual override on an unlogged pyramid set is still honored
    assert.equal(
      resolveBoundPullupSetReps({
        dayNum: 2,
        setIndex: 2,
        trainingSetReps: 3,
        isPyramidSession: true,
        isTrainingSetSession: false,
        savedEntry: { reps: '3', done: false, manualRepOverride: true }
      }),
      '3'
    );

    // Post-log cascade after logging 1 rep on Set 1 suggests 2 reps for Set 2 (+1 per pyramid set)
    const afterSet1 = computePyramidNextSetSuggestions(0, 1, 5, 5);
    assert.equal(afterSet1.suggestedRepsBySetIndex[1], 2);
    assert.equal(afterSet1.suggestedRepsBySetIndex[2], 3);
    assert.equal(afterSet1.suggestedRepsBySetIndex[3], 4);
    assert.equal(afterSet1.restTimerSeconds, 10);

    // Cascaded unlogged Set 2 value (pyramidCascaded: true) is preserved
    assert.equal(
      resolveBoundPullupSetReps({
        dayNum: 2,
        setIndex: 2,
        trainingSetReps: 3,
        isPyramidSession: true,
        isTrainingSetSession: false,
        savedEntry: { reps: '2', done: false, pyramidCascaded: true }
      }),
      '2'
    );

    // Pyramid Day header stacks vertically on mobile with wrapping badge row above full-width title/description
    assert.match(indexHtml, /data-pullup-card-header="\$\{d\.dayNum\}" class="flex flex-col gap-2 w-full min-w-0"/);
    assert.match(indexHtml, /data-pullup-header-row="badges" class="flex flex-wrap items-center gap-1\.5 w-full min-w-0"/);
    assert.match(indexHtml, /data-pullup-card-title="\$\{d\.dayNum\}" class="block w-full whitespace-normal break-normal/);
    assert.match(indexHtml, /data-pullup-card-desc="\$\{d\.dayNum\}" class="block w-full whitespace-normal break-normal/);
  });

  it('Pre-Beta 6-Issue Suite (d): Cross-day recency picks yesterday 15-rep Abs session over older Week 3 logs and isolates Standing vs Seated Calf variations', () => {
    const wk3Ts = Date.UTC(2026, 10, 28, 7, 30, 0);
    const yesterdayTs = Date.UTC(2026, 11, 22, 7, 30, 0);

    const workoutLogs = {
      // Older Week 3 Day 5 Abs log: 10 reps @ 82.5 lbs
      w3_4_cable_ab_crunch_3: { weight: '82.5', reps: '10', unit: 'lbs' as const, done: true, updatedAt: wk3Ts },
      // Yesterday's Week 6 Day 1 Abs log: 15 reps @ 82.5 lbs
      w6_0_cable_ab_crunch_3: { weight: '82.5', reps: '15', unit: 'lbs' as const, done: true, updatedAt: yesterdayTs },
      // Standing Calf Raise vs Seated Calf Press logs
      w6_1_tue_calf_3: { weight: '180', reps: '12', unit: 'lbs' as const, done: true, updatedAt: yesterdayTs },
      w5_4_sat_seated_calf_3: { weight: '115', reps: '14', unit: 'lbs' as const, done: true, updatedAt: yesterdayTs - 86_400_000 }
    };

    // Today is Week 6 Day 2 -> Abs MUST pick yesterday's 15-rep session, NOT Week 3 Day 5 (10 reps)
    const absChrono = resolveMostRecentChronologicalSession({
      exId: 'cable_ab_crunch',
      exName: 'Cable Abdominal Crunch',
      currentWeek: 6,
      currentDayIdx: 1,
      workoutLogs,
      targetUnit: 'lbs'
    });
    assert.ok(absChrono);
    assert.equal(absChrono.sourceWeek, 6);
    assert.equal(absChrono.sourceDayIdx, 0);
    assert.equal(absChrono.suggestedWeight, 82.5);
    assert.equal(absChrono.reps, '15');

    // Out-of-order day slot logged yesterday (e.g., Week 6 Day 5 logged yesterday, today viewing Day 2) STILL wins by timestamp
    const outOfOrderLogs = {
      w3_1_cable_ab_crunch_3: { weight: '82.5', reps: '10', unit: 'lbs' as const, done: true, updatedAt: wk3Ts },
      w6_4_cable_ab_crunch_3: { weight: '82.5', reps: '15', unit: 'lbs' as const, done: true, updatedAt: yesterdayTs }
    };
    const absOutOfOrder = resolveMostRecentChronologicalSession({
      exId: 'cable_ab_crunch',
      exName: 'Cable Abdominal Crunch',
      currentWeek: 6,
      currentDayIdx: 1,
      workoutLogs: outOfOrderLogs,
      targetUnit: 'lbs'
    });
    assert.ok(absOutOfOrder);
    assert.equal(absOutOfOrder.sourceWeek, 6);
    assert.equal(absOutOfOrder.reps, '15');

    // extractRecentLiftWeights also picks yesterday's 15-rep Abs session over Week 3
    const recentSummary = extractRecentLiftWeights(workoutLogs, { cable_ab_crunch: 'Cable Abdominal Crunch' }, 10);
    const absRecent = recentSummary.find((r) => r.exerciseId === 'cable_ab_crunch');
    assert.ok(absRecent);
    assert.equal(absRecent.week, 6);
    assert.equal(absRecent.reps, 15);
    assert.equal(absRecent.weight, 82.5);

    // Distinct calf variations remain strictly isolated (Standing 180 lbs never pollutes Seated Calf Press 115 lbs)
    assert.notEqual(
      resolveMultiFrequencyFamilyKey('tue_calf', 'Standing Calf Raise'),
      resolveMultiFrequencyFamilyKey('sat_seated_calf', 'Seated Calf Press / Extension Machine')
    );
    const seatedCalfChrono = resolveMostRecentChronologicalSession({
      exId: 'sat_seated_calf',
      exName: 'Seated Calf Press / Extension Machine',
      currentWeek: 6,
      currentDayIdx: 4,
      workoutLogs,
      targetUnit: 'lbs'
    });
    assert.ok(seatedCalfChrono);
    assert.equal(seatedCalfChrono.suggestedWeight, 115);
    assert.equal(seatedCalfChrono.reps, '14');
  });

  it('Pre-Beta 6-Issue Suite (e): Seated Calf Press / Extension Machine displays clean total weight with zero 57.5 lbs/side × 2 plate split', () => {
    const calfLabel = resolveExplicitWeightInputLabel({
      exerciseId: 'sat_seated_calf',
      exerciseName: 'Seated Calf Press / Extension Machine',
      unit: 'lbs',
      isMachine: true,
      machineLoadMode: 'plate_2sides', // even if stale legacy state passed plate_2sides
      perSideWeight: 57.5
    });
    assert.equal(calfLabel.label, 'TOTAL WEIGHT (LBS)');
    assert.equal(calfLabel.helperText, '');
    assert.equal(calfLabel.helperText.includes('/side'), false);

    // Universal machine catalog defaults Seated Calf Press / Extension Machine to pin_stack
    const calfCat = matchExerciseToUniversalMachineSwaps({
      id: 'sat_seated_calf',
      name: 'Seated Weighted Calf Raise'
    });
    assert.ok(calfCat);
    assert.equal(calfCat.options[0].name, 'Seated Calf Press / Extension Machine');
    assert.equal(calfCat.options[0].loadMode, 'pin_stack');

    // Genuine bilateral plate-loaded machines still display per-side split
    const chestPlateLabel = resolveExplicitWeightInputLabel({
      exerciseId: 'mon_bench__machine',
      exerciseName: 'Plate-Loaded Chest Press Machine',
      unit: 'lbs',
      isMachine: true,
      machineLoadMode: 'plate_2sides',
      perSideWeight: 45
    });
    assert.equal(chestPlateLabel.label, 'TOTAL WEIGHT (LBS)');
    assert.equal(chestPlateLabel.helperText, '45 lbs/side × 2');
  });

  it('Offline-First Suite (a): Offline mode (navigator.onLine === false + failing fetch) allows immediate weight, rep, and set edits and persists locally', async () => {
    const storeMap = new Map<string, string>();
    const storage = {
      getItem: (k: string) => (storeMap.has(k) ? storeMap.get(k)! : null),
      setItem: (k: string, v: string) => { storeMap.set(k, String(v)); },
      removeItem: (k: string) => { storeMap.delete(k); }
    };

    const email = 'bergeret.francois@gmail.com';
    const localState: Record<string, any> = {
      currentWeek: 6,
      selectedWeek: 6,
      onboardingCompleted: true,
      userProfile: { email, displayName: 'Francois', isGuest: false },
      workoutLogs: {
        w6_2_thu_flat_db_1: { weight: '25', reps: '10', unit: 'lbs', done: false, autoPrefilled: true }
      },
      last_updated: '2026-12-24T07:00:00.000Z'
    };

    // Simulate Airplane Mode: offline + every fetch rejects
    const originalNavigatorDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { onLine: false }
    });

    try {
      // Offline boot with cached snapshot MUST NOT block the workout dashboard with Login modal
      const offlineGate = evaluateLoginGateState({
        isAuthenticated: false,
        isAuthLoading: false,
        isGuestAccepted: false,
        hasCachedLocalSnapshot: true,
        isOffline: true
      });
      assert.equal(offlineGate.shouldBlockDashboard, false);

      // Step weight +5 lbs (25 -> 30), step reps -2 (10 -> 8), and log set immediately
      const nextWeight = stepWeightValue({ currentValue: '25', placeholderValue: 25, delta: 5, unit: 'lbs' });
      const nextReps = stepRepsValue({ currentValue: '10', placeholderValue: 10, delta: -2 });
      assert.equal(nextWeight, '30');
      assert.equal(nextReps, '8');

      localState.workoutLogs.w6_2_thu_flat_db_1 = {
        weight: nextWeight,
        reps: nextReps,
        unit: 'lbs',
        done: true,
        manualEdited: true,
        manualRepOverride: true
      };
      const editIso = '2026-12-24T07:15:00.000Z';
      stampGymStateLastUpdated(localState, editIso);
      const key = writeScopedGymStateToStorage(storage, localState, email);
      assert.equal(key, `gym_state_${email}`);
      markLocalWriteUnsynced(storage, Date.parse(editIso));

      // Background sync fails offline — MUST NOT throw and MUST NOT revert local edits
      const engine = createAutoSupabaseSyncEngine({
        getState: () => localState,
        getEndpoint: () => `/api/state?email=${encodeURIComponent(email)}`,
        storage,
        nowFn: () => Date.parse(editIso),
        fetchImpl: (async () => {
          throw new TypeError('Failed to fetch');
        }) as any
      });
      const syncRes = await engine.autoSyncWorkoutToSupabase('set_logged');
      assert.equal(syncRes.synced, false);

      // Persisted localStorage snapshot still holds the exact offline edits
      const persisted = readScopedGymStateFromStorage(storage, email);
      assert.ok(persisted);
      assert.equal(persisted.workoutLogs.w6_2_thu_flat_db_1.weight, '30');
      assert.equal(persisted.workoutLogs.w6_2_thu_flat_db_1.reps, '8');
      assert.equal(persisted.workoutLogs.w6_2_thu_flat_db_1.done, true);
      assert.equal(persisted.last_updated, editIso);

      // Verify index.html steppers clear autoPrefilled & mark manualEdited so edits never snap back
      assert.match(indexHtml, /curEntry\.manualEdited = true;/);
      assert.match(indexHtml, /delete curEntry\.autoPrefilled;/);
    } finally {
      if (originalNavigatorDesc) {
        Object.defineProperty(globalThis, 'navigator', originalNavigatorDesc);
      } else {
        delete (globalThis as any).navigator;
      }
    }
  });

  it('Offline-First Suite (b): Offline < 24h shows ZERO header sync/error banner, never displays "Data not connecting", and places detailed status inside Profile menu', () => {
    const t0 = Date.UTC(2026, 11, 24, 7, 0, 0);

    const syncedState = classifyOfflineFirstSyncBannerState({
      isOnline: true,
      failureKind: 'none',
      firstUnsyncedAtMs: null,
      nowMs: t0
    });
    assert.equal(syncedState.showHeaderBanner, false);
    assert.equal(syncedState.headerBannerKind, 'none');
    assert.equal(syncedState.profileStatusLabel, 'Synced');

    const syncingState = classifyOfflineFirstSyncBannerState({
      isOnline: true,
      isSyncing: true,
      firstUnsyncedAtMs: t0,
      nowMs: t0 + 1000
    });
    assert.equal(syncingState.showHeaderBanner, false);

    const offlineUnder24h = classifyOfflineFirstSyncBannerState({
      isOnline: false,
      failureKind: 'offline',
      firstUnsyncedAtMs: t0,
      nowMs: t0 + 6 * 60 * 60 * 1000 // 6h offline (< 24h)
    });
    assert.equal(offlineUnder24h.showHeaderBanner, false);
    assert.equal(offlineUnder24h.headerBannerKind, 'none');
    assert.equal(offlineUnder24h.headerBannerText, '');
    assert.equal(offlineUnder24h.profileStatusLabel, 'Pending local changes');
    assert.equal(/Data not connecting/i.test(offlineUnder24h.label), false);
    assert.equal(/Data not connecting/i.test(offlineUnder24h.detail), false);

    // index.html never contains "Data not connecting", hides header sync bar by default, and hosts Profile sync card
    assert.equal(/Data not connecting/i.test(indexHtml), false);
    assert.match(indexHtml, /id="cloud-sync-status-indicator"[\s\S]{0,260}?class="hidden /);
    assert.match(indexHtml, /id="profile-sync-status-card"/);
    assert.match(indexHtml, /id="profile-sync-status-text"/);
    assert.match(indexHtml, /id="profile-last-synced-text"/);
    assert.match(indexHtml, /id="profile-retry-sync-btn"/);
  });

  it('Offline-First Suite (c): Unsynced >= 24h shows calm amber reminder, 401/403 shows sign-in prompt, and reconnect sync clears banner', async () => {
    const storeMap = new Map<string, string>();
    const storage = {
      getItem: (k: string) => (storeMap.has(k) ? storeMap.get(k)! : null),
      setItem: (k: string, v: string) => { storeMap.set(k, String(v)); },
      removeItem: (k: string) => { storeMap.delete(k); }
    };
    const t0 = Date.UTC(2026, 11, 22, 7, 0, 0);
    const firstMs = markLocalWriteUnsynced(storage, t0);
    const after24h = t0 + STALE_UNSYNCED_WARNING_MS + 60_000;

    // 1. >= 24h unsynced -> calm amber top banner with exact plain-English reminder
    const stale24h = classifyOfflineFirstSyncBannerState({
      isOnline: false,
      failureKind: 'offline',
      firstUnsyncedAtMs: firstMs,
      nowMs: after24h
    });
    assert.equal(stale24h.showHeaderBanner, true);
    assert.equal(stale24h.headerBannerKind, 'stale_24h');
    assert.equal(stale24h.severity, 'amber');
    assert.equal(stale24h.headerBannerText, STALE_UNSYNCED_HEADER_BANNER_TEXT);
    assert.equal(stale24h.headerBannerText, "Changes from over 24h ago haven't synced yet — connect to back up");

    // 2. Explicit 401/403 expired auth -> header banner prompts sign in again
    const authExpired = classifyOfflineFirstSyncBannerState({
      isOnline: true,
      failureKind: 'server_rejection',
      httpStatus: 401,
      errorMessage: 'Unauthorized',
      firstUnsyncedAtMs: firstMs,
      nowMs: t0 + 1000
    });
    assert.equal(authExpired.showHeaderBanner, true);
    assert.equal(authExpired.headerBannerKind, 'auth_expired');
    assert.equal(authExpired.headerBannerText, AUTH_EXPIRED_HEADER_BANNER_TEXT);

    // 3. Reconnect sync succeeds -> clears firstUnsyncedAt, records lastSyncedAt, hides banner
    const syncIso = new Date(after24h + 5000).toISOString();
    const engine = createAutoSupabaseSyncEngine({
      getState: () => ({ workoutLogs: { w6_0_mon_bench_1: { weight: '135', reps: '10', done: true } } }),
      getEndpoint: () => '/api/state?email=bergeret.francois@gmail.com',
      storage,
      nowFn: () => after24h + 5000,
      fetchImpl: (async () => ({
        ok: true,
        status: 200,
        json: async () => ({ configured: true, saved: true, updatedAt: syncIso })
      })) as any
    });
    const res = await engine.autoSyncWorkoutToSupabase('local_newer_sync');
    assert.equal(res.synced, true);
    assert.equal(readFirstUnsyncedAtMs(storage), null);
    assert.equal(readLastSyncedAtIso(storage), syncIso);
    assert.equal(formatLastSyncedDisplay(syncIso, after24h + 5000), 'Just now');

    const clearedBanner = classifyOfflineFirstSyncBannerState({
      isOnline: true,
      failureKind: 'none',
      firstUnsyncedAtMs: readFirstUnsyncedAtMs(storage),
      nowMs: after24h + 5000
    });
    assert.equal(clearedBanner.showHeaderBanner, false);
    assert.equal(clearedBanner.headerBannerKind, 'none');
    assert.equal(clearedBanner.profileStatusLabel, 'Synced');
  });

  it('Offline-First Suite (d): Reconnecting flushes newer offline edits to cloud without overwriting them with older cloud state', async () => {
    const olderCloudIso = '2026-12-24T07:00:00.000Z';
    const newerOfflineIso = '2026-12-24T07:20:00.000Z';

    const localOfflineState = {
      currentWeek: 6,
      selectedWeek: 6,
      selectedDayIndex: 2,
      last_updated: newerOfflineIso,
      updatedAt: newerOfflineIso,
      workoutLogs: {
        w6_2_thu_flat_db_1: { weight: '30', reps: '8', unit: 'lbs', done: true },
        w6_2_thu_flat_db_2: { weight: '30', reps: '8', unit: 'lbs', done: true },
        w6_2_thu_flat_db_3: { weight: '30', reps: '7', unit: 'lbs', done: true }
      }
    };

    const olderCloudState = {
      currentWeek: 6,
      selectedWeek: 6,
      selectedDayIndex: 2,
      last_updated: olderCloudIso,
      updatedAt: olderCloudIso,
      workoutLogs: {
        w6_2_thu_flat_db_1: { weight: '25', reps: '10', unit: 'lbs', done: true }
      }
    };

    let postedPayload: Record<string, any> | null = null;
    const mockFetch = (async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        postedPayload = JSON.parse(String(init.body || '{}'));
        return {
          ok: true,
          status: 200,
          json: async () => ({ configured: true, saved: true, updatedAt: newerOfflineIso })
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ configured: true, data: olderCloudState, updatedAt: olderCloudIso })
      };
    }) as any;

    const reconciled = await fetchLatestCloudStateAsSingleSourceOfTruth({
      endpoint: '/api/state?account_key=user_bergeret.francois@gmail.com&email=bergeret.francois@gmail.com',
      localState: localOfflineState,
      fetchImpl: mockFetch,
      pushLocalIfNewer: true
    });

    assert.equal(reconciled.winner, 'local');
    assert.equal(reconciled.appliedRemote, false);
    assert.equal(reconciled.shouldPushLocalToCloud, true);
    assert.equal(reconciled.state?.workoutLogs.w6_2_thu_flat_db_3.weight, '30');
    assert.ok(postedPayload, 'Newer offline edits must be pushed to Supabase on reconnect');
    assert.equal(postedPayload?.workoutLogs?.w6_2_thu_flat_db_3?.weight, '30');
    assert.equal(postedPayload?.workoutLogs?.w6_2_thu_flat_db_3?.reps, '7');
  });
});
