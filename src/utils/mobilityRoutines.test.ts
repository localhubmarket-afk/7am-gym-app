import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRemainingWallClockSeconds,
  deleteMobilityRoutine,
  hydrateGymStateWithMobility,
  hydrateMobilityRoutines,
  isMobilityCompletedOnDate,
  stepHoldSeconds,
  toggleMobilityCompletedForDate,
  upsertMobilityRoutine,
  validateMobilityVideoUrl,
  type MobilityRoutineItem
} from './mobilityRoutines';
import {
  computeUnifiedWeeklyVolumeSeries,
  extractOneRmProgressionSeries,
  serializeStateForPersistence
} from './workoutLogic';
import { prepareCloudSyncJsonPayload } from './cloudDatabaseSync';
import {
  countTotalLoggedSetsInState,
  resolveSingleSourceOfTruthState
} from './workoutSyncEngine';
import { buildLocalWinsMergedState } from './offlineLoginMergeEngine';

test('(a) videoUrl validation allows https:// and http:// URLs and rejects javascript: or malformed schemes', () => {
  // Valid URLs (and empty optional URL)
  assert.equal(validateMobilityVideoUrl('').valid, true);
  assert.equal(validateMobilityVideoUrl('').url, '');

  const yt = validateMobilityVideoUrl('https://youtu.be/w_yuTRQd6HA');
  assert.equal(yt.valid, true);
  assert.equal(yt.url, 'https://youtu.be/w_yuTRQd6HA');

  const httpUrl = validateMobilityVideoUrl('http://physio.example.org/hip-90-90?t=15');
  assert.equal(httpUrl.valid, true);
  assert.equal(httpUrl.url, 'http://physio.example.org/hip-90-90?t=15');

  // Dangerous & malformed schemes must be rejected
  const badUrls = [
    'javascript:alert(1)',
    'JAVASCRIPT:void(0)',
    '  javascript:fetch("https://evil.com")  ',
    'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
    'vbscript:msgbox(1)',
    'file:///etc/passwd',
    '//evil.example.com/script',
    'not a url at all',
    'ftp://example.com/video.mp4'
  ];

  for (const bad of badUrls) {
    const check = validateMobilityVideoUrl(bad);
    assert.equal(check.valid, false, `Expected "${bad}" to be rejected`);
    assert.equal(check.url, '');
    assert.ok(check.error, `Expected error message for "${bad}"`);
  }

  // upsertMobilityRoutine refuses to save a stretch with a javascript: URL
  const blocked = upsertMobilityRoutine([], {
    name: 'Doorway Pec Stretch',
    timing: 'Bedtime',
    sets: 2,
    holdSeconds: 30,
    notes: 'Keep ribs down',
    videoUrl: 'javascript:alert(1)'
  });
  assert.equal(blocked.saved, null);
  assert.ok(blocked.error);
  assert.equal(blocked.routines.length, 0);
});

test('(b) daily completion toggles add and remove today date cleanly without duplicating dates', () => {
  const initial: MobilityRoutineItem[] = [
    {
      id: 'mob_hip_90_90',
      name: '90/90 Hip Switch',
      timing: 'Bedtime',
      sets: 2,
      holdSeconds: 45,
      notes: 'Stay tall through spine',
      completedDates: ['2026-12-13', '2026-12-14', '2026-12-14'] // includes legacy duplicate
    }
  ];

  // Toggle ON for 2026-12-15
  const afterAdd = toggleMobilityCompletedForDate(initial, 'mob_hip_90_90', '2026-12-15');
  assert.equal(isMobilityCompletedOnDate(afterAdd[0], '2026-12-15'), true);
  assert.deepEqual(afterAdd[0].completedDates, ['2026-12-13', '2026-12-14', '2026-12-15']);

  // Toggle OFF for 2026-12-15
  const afterRemove = toggleMobilityCompletedForDate(afterAdd, 'mob_hip_90_90', '2026-12-15');
  assert.equal(isMobilityCompletedOnDate(afterRemove[0], '2026-12-15'), false);
  assert.deepEqual(afterRemove[0].completedDates, ['2026-12-13', '2026-12-14']);

  // Toggle ON again -> never duplicates dates
  const afterReAdd = toggleMobilityCompletedForDate(afterRemove, 'mob_hip_90_90', '2026-12-15');
  assert.deepEqual(afterReAdd[0].completedDates, ['2026-12-13', '2026-12-14', '2026-12-15']);
  assert.equal(
    afterReAdd[0].completedDates.filter((d) => d === '2026-12-15').length,
    1
  );
});

test('(c) mobilityRoutines items do not alter strength lifting volume, tonnage, 1RM PRs, or set counts', () => {
  const baseState = {
    currentWeek: 2,
    selectedWeek: 2,
    weightUnit: 'lbs' as const,
    workoutLogs: {
      w1_0_barbell_bench_press_1: { weight: 135, reps: 8, done: true, unit: 'lbs' },
      w1_0_barbell_bench_press_2: { weight: 135, reps: 8, done: true, unit: 'lbs' },
      w2_0_barbell_bench_press_1: { weight: 145, reps: 8, done: true, unit: 'lbs' }
    },
    pullupLogs: {
      w1_day_1_1: { reps: 5, done: true }
    }
  };

  const stateWithMobility = {
    ...baseState,
    mobilityRoutines: [
      {
        id: 'mob_1',
        name: 'Child Pose Breathing',
        timing: 'Bedtime' as const,
        sets: 3,
        holdSeconds: 60,
        notes: '5 slow nasal breaths',
        completedDates: ['2026-12-14', '2026-12-15']
      },
      {
        id: 'mob_2',
        name: 'Band Pull-Aparts',
        timing: 'Warm-Up' as const,
        sets: 3,
        reps: 15,
        notes: 'Squeeze shoulder blades',
        videoUrl: 'https://youtu.be/example123',
        completedDates: ['2026-12-15']
      }
    ]
  };

  const baseVolume = computeUnifiedWeeklyVolumeSeries(baseState.workoutLogs, 2, 'lbs');
  const withMobilityVolume = computeUnifiedWeeklyVolumeSeries(
    stateWithMobility.workoutLogs,
    2,
    'lbs'
  );
  assert.deepEqual(withMobilityVolume, baseVolume);

  const baseOneRm = extractOneRmProgressionSeries(baseState.workoutLogs, 'barbell_bench_press', 'lbs');
  const withMobilityOneRm = extractOneRmProgressionSeries(
    stateWithMobility.workoutLogs,
    'barbell_bench_press',
    'lbs'
  );
  assert.deepEqual(withMobilityOneRm, baseOneRm);

  assert.equal(
    countTotalLoggedSetsInState(stateWithMobility),
    countTotalLoggedSetsInState(baseState)
  );
});

test('(d) legacy cloud state without mobilityRoutines hydrates cleanly to [] and sync serialization/merge preserves saved stretches end-to-end', () => {
  // 1. Legacy cloud row for existing user missing `mobilityRoutines`
  const legacyFrancoisCloudRow = {
    userProfile: {
      email: 'bergeret.francois@gmail.com',
      displayName: 'François',
      isGuest: false
    },
    currentWeek: 3,
    selectedWeek: 3,
    workoutLogs: {
      w3_0_incline_db_press_1: { weight: 55, reps: 10, done: true, unit: 'lbs' }
    },
    pullupLogs: {
      w3_day_1_1: { reps: 6, done: true }
    },
    last_updated: '2026-12-14T08:00:00.000Z'
  };

  const hydrated = hydrateGymStateWithMobility(legacyFrancoisCloudRow);
  assert.deepEqual(hydrated.mobilityRoutines, []);
  assert.deepEqual(hydrated.workoutLogs, legacyFrancoisCloudRow.workoutLogs);
  assert.deepEqual(hydrated.pullupLogs, legacyFrancoisCloudRow.pullupLogs);
  assert.equal(hydrated.currentWeek, 3);

  // 2. Add a bedtime stretch, serialize for persistence and cloud sync, and run through sync merge helpers
  const added = upsertMobilityRoutine(hydrated.mobilityRoutines, {
    name: 'Pigeon Pose',
    timing: 'Bedtime',
    sets: 2,
    holdSeconds: 45,
    notes: 'Keep hips square and breathe slowly',
    videoUrl: 'https://youtu.be/dQw4w9WgXcQ'
  });
  assert.equal(added.error, null);
  assert.ok(added.saved);

  const stateWithSavedStretch = {
    ...hydrated,
    mobilityRoutines: added.routines,
    last_updated: '2026-12-15T07:20:00.000Z'
  };

  // Persistence serialization preserves mobilityRoutines
  const persistedParsed = JSON.parse(serializeStateForPersistence(stateWithSavedStretch));
  assert.equal(persistedParsed.mobilityRoutines.length, 1);
  assert.equal(persistedParsed.mobilityRoutines[0].name, 'Pigeon Pose');

  // Cloud sync payload preserves mobilityRoutines
  const cloudPayloadParsed = JSON.parse(prepareCloudSyncJsonPayload(stateWithSavedStretch).json);
  assert.equal(cloudPayloadParsed.mobilityRoutines.length, 1);
  assert.equal(cloudPayloadParsed.mobilityRoutines[0].videoUrl, 'https://youtu.be/dQw4w9WgXcQ');

  // Local-wins merge preserves mobilityRoutines
  const localMerged = buildLocalWinsMergedState(stateWithSavedStretch, {
    email: 'bergeret.francois@gmail.com',
    name: 'François'
  });
  assert.equal(hydrateMobilityRoutines(localMerged).length, 1);
  assert.equal(hydrateMobilityRoutines(localMerged)[0].holdSeconds, 45);

  // Single-source-of-truth cloud resolution preserves mobilityRoutines
  const resolved = resolveSingleSourceOfTruthState(legacyFrancoisCloudRow, stateWithSavedStretch);
  assert.equal(resolved.appliedRemote, true);
  assert.equal(hydrateMobilityRoutines(resolved.state).length, 1);
  assert.equal(hydrateMobilityRoutines(resolved.state)[0].name, 'Pigeon Pose');

  // Deleting removes cleanly
  const afterDelete = deleteMobilityRoutine(added.routines, added.saved.id);
  assert.deepEqual(afterDelete, []);
});

test('(e) holdSeconds steps in 5-second increments and wall-clock countdown computes accurately from Date.now()', () => {
  assert.equal(stepHoldSeconds(0, 1), 5);
  assert.equal(stepHoldSeconds(5, 1), 10);
  assert.equal(stepHoldSeconds(30, 1), 35);
  assert.equal(stepHoldSeconds(45, -1), 40);
  assert.equal(stepHoldSeconds(0, -1), 0);

  // Wall-clock calculation stays exact even if timer wakes up 18.4s later after phone sleep
  const startMs = 1_700_000_000_000;
  const endsAtMs = startMs + 30_000;
  assert.equal(computeRemainingWallClockSeconds(endsAtMs, startMs), 30);
  assert.equal(computeRemainingWallClockSeconds(endsAtMs, startMs + 18_400), 12);
  assert.equal(computeRemainingWallClockSeconds(endsAtMs, startMs + 30_000), 0);
  assert.equal(computeRemainingWallClockSeconds(endsAtMs, startMs + 45_000), 0);
});
