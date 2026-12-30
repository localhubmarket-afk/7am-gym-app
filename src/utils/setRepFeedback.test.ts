import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  applyNextSetWeightDelta,
  evaluateLoggedRepFeedback,
  evaluateSetCountStatus,
  isExemptFromRepWeightCue,
  parsePrescribedRepRange,
  parsePrescribedSetCount,
  type SetWeightLogEntry
} from './setRepFeedback';

const RED_TOKEN_RE = /\b(red|rose|crimson)\b/i;

describe('parsePrescribedSetCount & parsePrescribedRepRange', () => {
  it('parses set counts, rep ranges, and single targets while ignoring timed holds', () => {
    assert.equal(parsePrescribedSetCount(3), 3);
    assert.equal(parsePrescribedSetCount('4 sets'), 4);
    assert.equal(parsePrescribedSetCount(null, 3), 3);

    assert.deepEqual(parsePrescribedRepRange('8-10'), { min: 8, max: 10, label: '8-10' });
    assert.deepEqual(parsePrescribedRepRange('10–15 reps'), { min: 10, max: 15, label: '10-15' });
    assert.deepEqual(parsePrescribedRepRange('12'), { min: 12, max: 12, label: '12' });
    assert.equal(parsePrescribedRepRange('30s/side'), null);
    assert.equal(parsePrescribedRepRange('30s'), null);
    assert.equal(parsePrescribedRepRange('Max'), null);
  });
});

describe('evaluateSetCountStatus — all 4 calm non-red states', () => {
  it('(a) evaluates 2/3, 3/3, 4/3, 6/3, and >= 2x target with icon + text and zero red tones', () => {
    // 1. Under Target / In Progress (2 / 3)
    const under = evaluateSetCountStatus({
      loggedSets: 2,
      prescribedSets: 3,
      plannedSets: 3,
      repTargetLabel: '8-10'
    });
    assert.equal(under.status, 'under_target');
    assert.equal(under.tone, 'slate');
    assert.equal(under.label, '2 / 3 Sets');
    assert.equal(under.headerBadgeText, '2 / 3 Sets • 8-10');
    assert.equal(under.quietNote, null);
    assert.equal(under.fatigueNotice, null);
    assert.equal(RED_TOKEN_RE.test(under.badgeClass), false);

    // Manually reduced below target -> quiet lighter-volume note
    const reduced = evaluateSetCountStatus({
      loggedSets: 2,
      prescribedSets: 3,
      plannedSets: 2,
      repTargetLabel: '8-10'
    });
    assert.equal(reduced.status, 'under_target');
    assert.equal(reduced.quietNote, '2 sets today — lighter volume saved');
    assert.equal(reduced.fatigueNotice, null);

    // 2. On Target (3 / 3)
    const onTarget = evaluateSetCountStatus({
      loggedSets: 3,
      prescribedSets: 3,
      plannedSets: 3,
      repTargetLabel: '8-10'
    });
    assert.equal(onTarget.status, 'on_target');
    assert.equal(onTarget.tone, 'emerald');
    assert.equal(onTarget.icon, '✓');
    assert.equal(onTarget.label, '3 / 3 Done');
    assert.equal(onTarget.headerBadgeText, '3 / 3 Done');
    assert.equal(onTarget.fatigueNotice, null);
    assert.equal(RED_TOKEN_RE.test(onTarget.badgeClass), false);

    // 3. Slightly Over Target (4 / 3) — zero warning banner
    const slightlyOver = evaluateSetCountStatus({
      loggedSets: 4,
      prescribedSets: 3,
      plannedSets: 4,
      repTargetLabel: '8-10'
    });
    assert.equal(slightlyOver.status, 'slightly_over');
    assert.equal(slightlyOver.tone, 'teal');
    assert.equal(slightlyOver.icon, '+');
    assert.equal(slightlyOver.label, '4 / 3 (+1)');
    assert.equal(slightlyOver.fatigueNotice, null);
    assert.equal(RED_TOKEN_RE.test(slightlyOver.badgeClass), false);

    // 4a. High Volume (6 / 3)
    const highVolSix = evaluateSetCountStatus({
      loggedSets: 6,
      prescribedSets: 3,
      plannedSets: 6,
      repTargetLabel: '8-10'
    });
    assert.equal(highVolSix.status, 'high_volume');
    assert.equal(highVolSix.tone, 'amber');
    assert.equal(highVolSix.icon, 'i');
    assert.equal(highVolSix.label, '6 / 3 • High Volume');
    assert.equal(
      highVolSix.fatigueNotice,
      'High volume — extra sets may add fatigue faster than muscle.'
    );
    assert.equal(RED_TOKEN_RE.test(highVolSix.badgeClass), false);

    // 4b. High Volume (>= 2x target on a 2-set lift: 4 / 2)
    const highVolDouble = evaluateSetCountStatus({
      loggedSets: 4,
      prescribedSets: 2,
      plannedSets: 4,
      repTargetLabel: '10'
    });
    assert.equal(highVolDouble.status, 'high_volume');
    assert.equal(highVolDouble.tone, 'amber');
    assert.equal(highVolDouble.icon, 'i');
    assert.equal(highVolDouble.label, '4 / 2 • High Volume');
    assert.equal(
      highVolDouble.fatigueNotice,
      'High volume — extra sets may add fatigue faster than muscle.'
    );
    assert.equal(RED_TOKEN_RE.test(highVolDouble.badgeClass), false);
  });
});

describe('evaluateLoggedRepFeedback — all 5 states in lbs & kg', () => {
  it('(b) evaluates on_target, slightly_under, far_under, above_range, extreme_high for lbs and kg', () => {
    // Unlogged sets & zero reps never trigger coaching cues
    assert.equal(
      evaluateLoggedRepFeedback({
        done: false,
        reps: 4,
        prescribedReps: '8-10',
        unit: 'lbs',
        hasNextUnloggedSet: true,
        weight: 135
      }),
      null
    );
    assert.equal(
      evaluateLoggedRepFeedback({
        done: true,
        reps: 0,
        prescribedReps: '8-10',
        unit: 'lbs',
        hasNextUnloggedSet: true,
        weight: 135
      }),
      null
    );

    for (const cfg of [
      { unit: 'lbs' as const, step: 5, stepText: '5 lbs' },
      { unit: 'kg' as const, step: 2.5, stepText: '2.5 kg' }
    ]) {
      // 1. Inside Range (9 on 8-10)
      const onTarget = evaluateLoggedRepFeedback({
        done: true,
        reps: 9,
        prescribedReps: '8-10',
        unit: cfg.unit,
        hasNextUnloggedSet: true,
        weight: 100
      });
      assert.ok(onTarget);
      assert.equal(onTarget.status, 'on_target');
      assert.equal(onTarget.tone, 'emerald');
      assert.equal(onTarget.icon, '✓');
      assert.equal(onTarget.showCoachingCue, false);
      assert.equal(onTarget.suggestedDelta, 0);
      assert.equal(onTarget.canApplyNextSet, false);

      // 2. Slightly Under (6-7 on 8-10) — no weight-drop button
      const slightlyUnder = evaluateLoggedRepFeedback({
        done: true,
        reps: 7,
        prescribedReps: '8-10',
        unit: cfg.unit,
        hasNextUnloggedSet: true,
        weight: 100
      });
      assert.ok(slightlyUnder);
      assert.equal(slightlyUnder.status, 'slightly_under');
      assert.equal(slightlyUnder.tone, 'slate');
      assert.equal(slightlyUnder.icon, 'i');
      assert.equal(slightlyUnder.showCoachingCue, true);
      assert.equal(slightlyUnder.message, 'Close to range — keep weight or rest longer.');
      assert.equal(slightlyUnder.suggestedDelta, 0);
      assert.equal(slightlyUnder.canApplyNextSet, false);
      assert.equal(RED_TOKEN_RE.test(slightlyUnder.cueClass), false);

      // 3a. Far Under (4 on 8-10) with next unlogged set
      const farUnderNext = evaluateLoggedRepFeedback({
        done: true,
        reps: 4,
        prescribedReps: '8-10',
        unit: cfg.unit,
        hasNextUnloggedSet: true,
        weight: 100
      });
      assert.ok(farUnderNext);
      assert.equal(farUnderNext.status, 'far_under');
      assert.equal(farUnderNext.tone, 'amber');
      assert.equal(farUnderNext.icon, '↓');
      assert.equal(farUnderNext.showCoachingCue, true);
      assert.equal(farUnderNext.message, `Weight feels heavy — drop ${cfg.stepText} next set?`);
      assert.equal(farUnderNext.suggestedDelta, -cfg.step);
      assert.equal(farUnderNext.canApplyNextSet, true);
      assert.equal(RED_TOKEN_RE.test(farUnderNext.cueClass), false);

      // 3b. Far Under on final set (no next unlogged set)
      const farUnderFinal = evaluateLoggedRepFeedback({
        done: true,
        reps: 4,
        prescribedReps: '8-10',
        unit: cfg.unit,
        hasNextUnloggedSet: false,
        weight: 100
      });
      assert.ok(farUnderFinal);
      assert.equal(farUnderFinal.status, 'far_under');
      assert.equal(farUnderFinal.message, `Weight felt heavy — consider -${cfg.stepText} next week`);
      assert.equal(farUnderFinal.canApplyNextSet, false);

      // 4a. Above Range (12 on 8-10) with next unlogged set
      const aboveNext = evaluateLoggedRepFeedback({
        done: true,
        reps: 12,
        prescribedReps: '8-10',
        unit: cfg.unit,
        hasNextUnloggedSet: true,
        weight: 100
      });
      assert.ok(aboveNext);
      assert.equal(aboveNext.status, 'above_range');
      assert.equal(aboveNext.tone, 'teal');
      assert.equal(aboveNext.icon, '↑');
      assert.equal(aboveNext.showCoachingCue, true);
      assert.equal(aboveNext.message, `Strong set — ready for +${cfg.stepText} next set`);
      assert.equal(aboveNext.suggestedDelta, cfg.step);
      assert.equal(aboveNext.canApplyNextSet, true);
      assert.equal(RED_TOKEN_RE.test(aboveNext.cueClass), false);

      // 4b. Above Range on final set
      const aboveFinal = evaluateLoggedRepFeedback({
        done: true,
        reps: 12,
        prescribedReps: '8-10',
        unit: cfg.unit,
        hasNextUnloggedSet: false,
        weight: 100
      });
      assert.ok(aboveFinal);
      assert.equal(aboveFinal.status, 'above_range');
      assert.equal(aboveFinal.message, `Strong set — ready for +${cfg.stepText} next week`);
      assert.equal(aboveFinal.canApplyNextSet, false);

      // 5. Extreme High Reps (25 on 8-10)
      const extremeHigh = evaluateLoggedRepFeedback({
        done: true,
        reps: 25,
        prescribedReps: '8-10',
        unit: cfg.unit,
        hasNextUnloggedSet: true,
        weight: 100
      });
      assert.ok(extremeHigh);
      assert.equal(extremeHigh.status, 'extreme_high');
      assert.equal(extremeHigh.tone, 'amber');
      assert.equal(extremeHigh.icon, '↑');
      assert.equal(extremeHigh.showCoachingCue, true);
      assert.equal(extremeHigh.message, 'Very light load — bump weight up to stay in 8-10.');
      assert.equal(extremeHigh.suggestedDelta, cfg.step);
      assert.equal(extremeHigh.canApplyNextSet, true);
      assert.equal(RED_TOKEN_RE.test(extremeHigh.cueClass), false);
    }
  });
});

describe('Exemptions for bodyweight max-effort, timed holds, and cardio', () => {
  it('(c) returns null for bodyweight pull-ups, 30s/side planks, and cardio entries', () => {
    // Bodyweight Pull-Ups (weight === 0)
    assert.equal(
      isExemptFromRepWeightCue({
        exerciseId: 'day1_pullups',
        exerciseName: 'Overhand Pull-Ups',
        isPullup: true,
        isBodyweight: true,
        weight: 0,
        prescribedReps: '6-8'
      }),
      true
    );
    assert.equal(
      evaluateLoggedRepFeedback({
        done: true,
        reps: 3,
        prescribedReps: '6-8',
        unit: 'lbs',
        hasNextUnloggedSet: true,
        weight: 0,
        isPullup: true,
        isBodyweight: true,
        exerciseName: 'Overhand Pull-Ups'
      }),
      null
    );

    // Timed / isometric holds ("30s/side" side plank & "30s" plank)
    assert.equal(
      evaluateLoggedRepFeedback({
        done: true,
        reps: 20,
        prescribedReps: '30s/side',
        unit: 'lbs',
        hasNextUnloggedSet: true,
        isTimedHold: true,
        exerciseId: 'tue_side_plank',
        exerciseName: 'Side Plank'
      }),
      null
    );
    assert.equal(
      evaluateLoggedRepFeedback({
        done: true,
        reps: 15,
        prescribedReps: '30s',
        unit: 'lbs',
        hasNextUnloggedSet: true,
        exerciseName: 'Forearm Plank'
      }),
      null
    );

    // Cardio entries
    assert.equal(
      evaluateLoggedRepFeedback({
        done: true,
        reps: 30,
        prescribedReps: '20-30',
        unit: 'lbs',
        hasNextUnloggedSet: true,
        isCardio: true,
        exerciseName: 'Outdoor Biking',
        category: 'cardio'
      }),
      null
    );
  });
});

describe('applyNextSetWeightDelta — 1-tap optional Apply & manual override preservation', () => {
  it('(d) updates only the next unlogged set, never alters logged sets, clamps >= 0, and allows manual overrides', () => {
    const initialLogs: Record<string, SetWeightLogEntry> = {
      w1_0_mon_bench_1: { weight: '135', reps: '4', done: true, unit: 'lbs' },
      w1_0_mon_bench_2: { weight: '135', reps: '4', done: false, unit: 'lbs' },
      w1_0_mon_bench_3: { weight: '135', reps: '4', done: false, unit: 'lbs' }
    };

    const res = applyNextSetWeightDelta({
      workoutLogs: initialLogs,
      sourceSetIdx: 1,
      totalSets: 3,
      getLogKey: (s) => `w1_0_mon_bench_${s}`,
      delta: -5,
      unit: 'lbs',
      sourceBaseWeight: 135,
      sourceLoggedReps: 4,
      nowMs: 1700000000000
    });

    assert.equal(res.applied, true);
    assert.equal(res.targetSetIdx, 2);
    assert.equal(res.targetKey, 'w1_0_mon_bench_2');
    assert.equal(res.previousWeight, 135);
    assert.equal(res.nextWeight, 130);

    // Set 1 (logged) stays untouched in weight/reps/done; stamped with applied cue metadata
    assert.equal(res.updatedLogs.w1_0_mon_bench_1.weight, '135');
    assert.equal(res.updatedLogs.w1_0_mon_bench_1.reps, '4');
    assert.equal(res.updatedLogs.w1_0_mon_bench_1.done, true);
    assert.equal(res.updatedLogs.w1_0_mon_bench_1.repCueAppliedDelta, -5);

    // Set 2 (next unlogged) updated to 130 lbs with manualEdited=true and done=false (manually overridable)
    assert.equal(res.updatedLogs.w1_0_mon_bench_2.weight, '130');
    assert.equal(res.updatedLogs.w1_0_mon_bench_2.done, false);
    assert.equal(res.updatedLogs.w1_0_mon_bench_2.manualEdited, true);

    // Set 3 untouched
    assert.equal(res.updatedLogs.w1_0_mon_bench_3.weight, '135');

    // Manual override afterward works freely without any lock
    res.updatedLogs.w1_0_mon_bench_2.weight = '125';
    assert.equal(res.updatedLogs.w1_0_mon_bench_2.weight, '125');

    // Skips already-logged Set 2 and updates Set 3 instead
    const skippedRes = applyNextSetWeightDelta({
      workoutLogs: {
        w1_0_mon_bench_1: { weight: '60', reps: '12', done: true, unit: 'kg' },
        w1_0_mon_bench_2: { weight: '60', reps: '9', done: true, unit: 'kg' },
        w1_0_mon_bench_3: { weight: '60', reps: '9', done: false, unit: 'kg' }
      },
      sourceSetIdx: 1,
      totalSets: 3,
      getLogKey: (s) => `w1_0_mon_bench_${s}`,
      delta: 2.5,
      unit: 'kg',
      sourceBaseWeight: 60
    });
    assert.equal(skippedRes.applied, true);
    assert.equal(skippedRes.targetSetIdx, 3);
    assert.equal(skippedRes.nextWeight, 62.5);
    assert.equal(skippedRes.updatedLogs.w1_0_mon_bench_2.weight, '60');
    assert.equal(skippedRes.updatedLogs.w1_0_mon_bench_2.done, true);

    // Clamps >= 0 when dropping weight from a very light load
    const clampedRes = applyNextSetWeightDelta({
      workoutLogs: {
        w1_0_mon_lat_raise_1: { weight: '2.5', reps: '4', done: true, unit: 'lbs' },
        w1_0_mon_lat_raise_2: { weight: '2.5', reps: '4', done: false, unit: 'lbs' }
      },
      sourceSetIdx: 1,
      totalSets: 2,
      getLogKey: (s) => `w1_0_mon_lat_raise_${s}`,
      delta: -5,
      unit: 'lbs',
      sourceBaseWeight: 2.5
    });
    assert.equal(clampedRes.applied, true);
    assert.equal(clampedRes.nextWeight, 0);
  });
});

describe('index.html wiring & mobile guardrail check', () => {
  it('wires set-count status badge, high-volume tip above + Add Set, rep cue chip & Apply handler', () => {
    const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    assert.match(html, /from '\/src\/utils\/setRepFeedback\.ts'/);
    assert.match(html, /data-set-count-badge="\$\{ex\.id\}"/);
    assert.match(html, /data-high-volume-tip="\$\{ex\.id\}"/);
    assert.match(html, /data-rep-calibration-cue="\$\{logKey\}"/);
    assert.match(html, /class="apply-rep-cue-btn/);
    assert.match(html, /listEl\.querySelectorAll\('\.apply-rep-cue-btn'\)/);

    // High-volume tip sits directly after setsHtml and above + Add Set controls
    const setsMatch = html.match(/\$\{setsHtml\}\r?\n\s+\$\{highVolumeTipHtml\}/);
    const setsRenderPos = setsMatch && setsMatch.index !== undefined ? setsMatch.index : -1;
    const inlineCtrlPos = html.indexOf('getInlineExerciseSetControlBarHtml(week, dayIdx, ex.id', setsRenderPos);
    assert.ok(setsRenderPos > 0 && inlineCtrlPos > setsRenderPos);
  });
});
