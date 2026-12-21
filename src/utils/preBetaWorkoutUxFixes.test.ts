import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  inferMachineEquipmentFamily,
  resolveActiveDayDefaultVisibility,
  resolveMachinePhotoAsset,
  resolvePinnedTimerDefaultVisibility,
  shouldRenderEquipmentReferenceImageCard,
  validateMachinePhotoRegistry
} from './workoutInterfaceUpgrades';
import {
  applyResumeWorkoutExpansionState,
  buildActiveWorkoutSessionSnapshot,
  buildResumeWorkoutActionPlan,
  buildResumeWorkoutBannerCopy
} from './workoutResumeSession';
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
});
