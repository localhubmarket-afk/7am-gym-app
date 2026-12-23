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
  createAutoSupabaseSyncEngine,
  isIntentionalSyncAbortError
} from './workoutSyncEngine';
import { getCandidateMachinesForExercise } from './dualMediaAndMachineMatching';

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
      resolveMachinePhotoAsset({ exerciseId: 'mon_press_m', exerciseName: 'Seated Chest Press Machine' }).photoUrl,
      '/assets/machines/chest-shoulder-press.jpg'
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

  it('Fix 3: Main rest timer is visible by default while secondary options stay collapsed behind Timer Options', () => {
    const defaultVis = resolvePinnedTimerDefaultVisibility();
    assert.equal(defaultVis.isTimerBarVisible, true);
    assert.equal(defaultVis.isTimerOptionsOpen, false);
    assert.equal(defaultVis.timerOptionsToggleLabel, 'Timer Options ▾');

    const expandedOpts = resolvePinnedTimerDefaultVisibility({ manualOptionsOpen: true });
    assert.equal(expandedOpts.isTimerBarVisible, true);
    assert.equal(expandedOpts.isTimerOptionsOpen, true);
    assert.equal(expandedOpts.timerOptionsToggleLabel, 'Timer Options ▴');

    // Verify index.html markup: #pinned-rest-timer-row does NOT start hidden
    const timerRowMatch = indexHtml.match(/<div id="pinned-rest-timer-row"[^>]*>/);
    assert.ok(timerRowMatch, 'Expected #pinned-rest-timer-row in index.html');
    assert.equal(/\bhidden\b/.test(timerRowMatch[0]), false, 'Main rest timer bar must be visible by default');

    // Verify Timer Options toggle has >= 44px tap target and starts aria-expanded="false"
    const optionsBtnMatch = indexHtml.match(/<button id="pinned-timer-options-toggle-btn"[^>]*>/);
    assert.ok(optionsBtnMatch, 'Expected #pinned-timer-options-toggle-btn in index.html');
    assert.match(optionsBtnMatch[0], /aria-expanded="false"/);
    assert.match(optionsBtnMatch[0], /min-h-\[44px\]/);
    assert.match(optionsBtnMatch[0], /min-w-\[44px\]/);

    // Verify secondary drawer starts collapsed with hidden class and preserves -15s/+15s/audio/presets
    const drawerStart = indexHtml.indexOf('id="pinned-timer-options-drawer"');
    const hrRowStart = indexHtml.indexOf('id="pinned-hr-row-container"');
    assert.ok(drawerStart > 0 && hrRowStart > drawerStart);
    const drawerMarkup = indexHtml.slice(drawerStart, hrRowStart);
    assert.match(drawerMarkup, /class="hidden /);
    assert.match(drawerMarkup, /id="pinned-timer-minus"/);
    assert.match(drawerMarkup, /id="pinned-timer-plus"/);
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

    // Verify per-exercise Options toggle & collapsed secondary exercise options drawer
    assert.match(indexHtml, /data-toggle-ex-options="\$\{ex\.id\}"/);
    assert.match(indexHtml, /id="ex-options-drawer-\$\{ex\.id\}"/);
    assert.match(indexHtml, /class="\$\{isExOptionsOpen \? 'space-y-2\.5 pt-2 border-t border-slate-800' : 'hidden'\}"/);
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

    // 5. Verify index.html wires single-accordion helpers, stacked 3-row mobile card headers, and dynamic sticky scroll offset
    assert.match(indexHtml, /resolveSingleAccordionCardCollapsed/);
    assert.match(indexHtml, /toggleSingleAccordionExercise/);
    assert.match(indexHtml, /--sticky-header-scroll-offset/);
    assert.match(indexHtml, /scrollCardBelowStickyHeader/);
    assert.match(indexHtml, /ex-card-header-stack flex flex-col gap-3 w-full min-w-0/);
    assert.match(indexHtml, /data-ex-header-row="badges"/);
    assert.match(indexHtml, /data-ex-header-row="identity"/);
    assert.match(indexHtml, /data-ex-header-row="actions"/);

    // Ensure Row 2 (identity: icon + title/metadata) contains ZERO action buttons and uses standard word wrapping
    const identityStart = indexHtml.indexOf('data-ex-header-row="identity"');
    const actionsStart = indexHtml.indexOf('data-ex-header-row="actions"');
    assert.ok(identityStart > 0 && actionsStart > identityStart);
    const identityRowHtml = indexHtml.slice(identityStart, actionsStart);
    assert.equal(identityRowHtml.includes('toggle-img-btn'), false, 'Action buttons must never share Row 2 with title/metadata');
    assert.equal(identityRowHtml.includes('open-media-demo-btn'), false, 'Action buttons must never share Row 2 with title/metadata');
    assert.equal(identityRowHtml.includes('toggle-ex-options-btn'), false, 'Action buttons must never share Row 2 with title/metadata');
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

    // Verify clickable 1-line barbell plate summary pill in index.html
    assert.match(indexHtml, /data-toggle-plate-calc="\$\{ex\.id\}"/);
    assert.match(indexHtml, /toggle-plate-calc-btn/);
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

    // 3. Genuine network error STILL triggers phase: 'error'
    const netStatuses: string[] = [];
    const netEngine = createAutoSupabaseSyncEngine({
      getState: () => ({ workoutLogs: { w1_0_mon_bench_1: { done: true } } }),
      getEndpoint: () => '/api/state',
      fetchImpl: (async () => {
        throw new TypeError('Failed to fetch');
      }) as any,
      onStatusChange: (s) => netStatuses.push(s.phase)
    });
    const netRes = await netEngine.autoSyncWorkoutToSupabase('set_logged');
    assert.equal(netRes.synced, false);
    assert.equal(netStatuses.includes('error'), true, 'Real network failure must emit error status');

    // 4. Genuine HTTP 500 error STILL triggers phase: 'error'
    const httpStatuses: string[] = [];
    const httpEngine = createAutoSupabaseSyncEngine({
      getState: () => ({ workoutLogs: { w1_0_mon_bench_1: { done: true } } }),
      getEndpoint: () => '/api/state',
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
});
