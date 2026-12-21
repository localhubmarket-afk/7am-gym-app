import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  MAX_IMPORT_RAW_FILE_BYTES,
  applySelectedAuditFixes,
  auditImportedWorkoutPlan,
  commitImportedPlanToGymState,
  computeWeeklyMuscleSetTotals,
  matchExerciseAgainstLibrary,
  sanitizeAiAuditExplanations,
  sanitizeAndNormalizeImportedPlan,
  sanitizeImportedVideoUrl,
  undoLastPlanImport,
  validateImportUploadFile
} from './planAuditEngine';
import { CABLE_CRUNCH_FORM_CUE } from './onboardingPlanGenerator';
import { createImportPlanApiHandler, MAX_DAILY_PLAN_IMPORTS_UTC } from '../../api/import-plan.js';

function createMockRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let jsonBody: any = null;
  return {
    setHeader(k: string, v: string) {
      headers[k.toLowerCase()] = String(v);
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: any) {
      jsonBody = payload;
      return this;
    },
    end() {
      return this;
    },
    getStatusCode: () => statusCode,
    getJson: () => jsonBody,
    getHeaders: () => headers
  };
}

test('(a) Primary (1.0) and Secondary (0.5) weekly muscle-set calculation accuracy', () => {
  const draft = sanitizeAndNormalizeImportedPlan({
    planName: 'Upper / Lower Test Split',
    days: [
      {
        title: 'Day 1 Upper',
        focusLabel: 'Upper',
        exercises: [
          // Barbell Flat Bench Press: Primary = chest (1.0 * 4 = 4), Secondary = triceps (0.5 * 4 = 2), shoulders (0.5 * 4 = 2)
          { rawName: 'Barbell Flat Bench Press', sets: 4, reps: '6-8', restSeconds: 150 },
          // Standing Barbell Overhead Press: Primary = shoulders (1.0 * 3 = 3), Secondary = triceps (0.5 * 3 = 1.5)
          { rawName: 'Standing Barbell Overhead Press', sets: 3, reps: '8-10', restSeconds: 120 },
          // Seated Cable Row: Primary = back (1.0 * 4 = 4), Secondary = biceps (0.5 * 4 = 2)
          { rawName: 'Seated Cable Row', sets: 4, reps: '10-12', restSeconds: 90 },
          // Bicep Curl: Primary = biceps (1.0 * 3 = 3)
          { rawName: 'Bicep Curl', sets: 3, reps: '10-12', restSeconds: 75 }
        ]
      },
      {
        title: 'Day 2 Lower',
        focusLabel: 'Lower',
        exercises: [
          // Barbell Back Squat: Primary = quads (1.0 * 4 = 4), Secondary = glutes (0.5 * 4 = 2)
          { rawName: 'Barbell Back Squat', sets: 4, reps: '6-8', restSeconds: 150 },
          // Romanian Deadlift: Primary = hamstrings (1.0 * 3 = 3), Secondary = glutes (0.5 * 3 = 1.5), back (0.5 * 3 = 1.5)
          { rawName: 'Romanian Deadlift', sets: 3, reps: '8-10', restSeconds: 120 },
          // Cable Crunch: Primary = core (1.0 * 3 = 3)
          { rawName: 'Cable Crunch', sets: 3, reps: '12-15', restSeconds: 60 },
          // Physio item inside day MUST NOT count toward hard strength sets
          { rawName: '90/90 Hip Stretch', sets: 2, holdSeconds: 45, isPhysioOrMobility: true }
        ]
      }
    ],
    mobilityItems: [
      { rawName: 'Thoracic Rotation', sets: 2, reps: '10', frequencyNote: 'Daily' }
    ]
  });

  const totals = computeWeeklyMuscleSetTotals(draft);

  assert.equal(totals.chest, 4.0, '4 sets bench -> 4.0 chest');
  assert.equal(totals.shoulders, 5.0, '2.0 secondary from bench + 3.0 primary from OHP -> 5.0 shoulders');
  assert.equal(totals.triceps, 3.5, '2.0 secondary from bench + 1.5 secondary from OHP -> 3.5 triceps');
  assert.equal(totals.back, 5.5, '4.0 primary from cable row + 1.5 secondary from RDL -> 5.5 back');
  assert.equal(totals.biceps, 5.0, '2.0 secondary from cable row + 3.0 primary from curl -> 5.0 biceps');
  assert.equal(totals.quads, 4.0, '4.0 primary from squat -> 4.0 quads');
  assert.equal(totals.hamstrings, 3.0, '3.0 primary from RDL -> 3.0 hamstrings');
  assert.equal(totals.glutes, 3.5, '2.0 secondary from squat + 1.5 secondary from RDL -> 3.5 glutes');
  assert.equal(totals.core, 3.0, '3.0 primary from cable crunch -> 3.0 core');
  assert.equal(totals.calves, 0);
});

test('(b) Flags Beginner unassisted Pull-Ups and missing Abs work when Abs goal is enabled', () => {
  const imported = sanitizeAndNormalizeImportedPlan({
    planName: 'ChatGPT 3-Day Plan',
    days: [
      {
        title: 'Day 1 Full Body',
        focusLabel: 'Full Body A',
        exercises: [
          { rawName: 'Overhand Pull-Up', sets: 4, reps: 'Max', restSeconds: 120 },
          { rawName: 'Seated Chest Press Machine', sets: 3, reps: '10-12', restSeconds: 90 },
          { rawName: '45-Degree Leg Press Machine', sets: 3, reps: '10-12', restSeconds: 90 }
        ]
      },
      {
        title: 'Day 2 Full Body',
        focusLabel: 'Full Body B',
        exercises: [
          { rawName: 'Romanian Deadlift', sets: 3, reps: '10', restSeconds: 90 },
          { rawName: 'Seated Cable Row', sets: 3, reps: '10-12', restSeconds: 90 }
        ]
      },
      {
        title: 'Day 3 Full Body',
        focusLabel: 'Full Body C',
        exercises: [
          { rawName: 'Seated Dumbbell Shoulder Press', sets: 3, reps: '10', restSeconds: 90 },
          { rawName: 'Seated Leg Curl Machine', sets: 3, reps: '12', restSeconds: 75 }
        ]
      }
    ]
  });

  const report = auditImportedWorkoutPlan(imported, {
    daysPerWeek: 3,
    experienceLevel: 'beginner',
    includeAbs: true,
    absPreference: 'cable_crunch',
    absFrequency: '2x_week'
  });

  const pullupIssue = report.issues.find((i) => i.code === 'beginner_unassisted_pullup');
  assert.ok(pullupIssue, 'Must flag unassisted Pull-Ups on Day 1 for Beginner');
  assert.match(pullupIssue.fixLabel, /Lat Pulldown/i);

  const absIssue = report.issues.find((i) => i.code === 'missing_abs_goal');
  assert.ok(absIssue, 'Must flag 0 direct ab sets when includeAbs is true');
  assert.match(absIssue.fixLabel, /Cable Crunch/i);

  // Assisted Pull-Up is NOT flagged as an unassisted pull-up
  const assistedPlan = sanitizeAndNormalizeImportedPlan({
    planName: 'Beginner Assisted Plan',
    days: [
      {
        title: 'Day 1',
        exercises: [
          { rawName: 'Assisted Pull-Up Machine', sets: 3, reps: '10', restSeconds: 90 },
          { rawName: 'Seated Chest Press Machine', sets: 3, reps: '10', restSeconds: 90 },
          { rawName: '45-Degree Leg Press Machine', sets: 3, reps: '10', restSeconds: 90 },
          { rawName: 'Cable Crunch', sets: 3, reps: '12', restSeconds: 60 }
        ]
      }
    ]
  });
  const assistedReport = auditImportedWorkoutPlan(assistedPlan, {
    daysPerWeek: 2,
    experienceLevel: 'beginner',
    includeAbs: true
  });
  assert.equal(
    assistedReport.issues.some((i) => i.code === 'beginner_unassisted_pullup'),
    false,
    'Assisted Pull-Up Machine must not be flagged as unassisted'
  );
  assert.equal(
    assistedReport.issues.some((i) => i.code === 'missing_abs_goal'),
    false
  );
});

test('(c) Applies checked toggle fixes while leaving unchecked items untouched, and supports 1-tap Undo Last Import', () => {
  const imported = sanitizeAndNormalizeImportedPlan({
    planName: 'Coach 3-Day Routine',
    days: [
      {
        title: 'Day 1',
        exercises: [
          { rawName: 'Overhand Pull-Up', sets: 3, reps: '8', restSeconds: 90 },
          { rawName: 'Seated Chest Press Machine', sets: 3, reps: '10', restSeconds: 90 }
        ]
      },
      {
        title: 'Day 2',
        exercises: [
          { rawName: '45-Degree Leg Press Machine', sets: 3, reps: '10', restSeconds: 90 },
          { rawName: 'Romanian Deadlift', sets: 3, reps: '10', restSeconds: 90 }
        ]
      },
      {
        title: 'Day 3',
        exercises: [
          { rawName: 'Seated Cable Row', sets: 3, reps: '10', restSeconds: 90 },
          { rawName: 'Seated Dumbbell Shoulder Press', sets: 3, reps: '10', restSeconds: 90 }
        ]
      }
    ]
  });

  const report = auditImportedWorkoutPlan(imported, {
    daysPerWeek: 4, // triggers day_count_mismatch (3 vs 4)
    experienceLevel: 'beginner', // triggers beginner_unassisted_pullup
    includeAbs: true, // triggers missing_abs_goal
    absPreference: 'cable_crunch',
    absFrequency: '2x_week'
  });

  const pullupIssue = report.issues.find((i) => i.code === 'beginner_unassisted_pullup')!;
  const absIssue = report.issues.find((i) => i.code === 'missing_abs_goal')!;
  const daysIssue = report.issues.find((i) => i.code === 'day_count_mismatch')!;
  assert.ok(pullupIssue && absIssue && daysIssue);

  // Check ONLY pullupIssue + absIssue; leave daysIssue UNCHECKED
  const result = applySelectedAuditFixes(imported, report.issues, [
    pullupIssue.id,
    absIssue.id
  ]);

  assert.equal(
    result.patchedPlan.days[0].exercises[0].name,
    'Lat Pulldown',
    'Checked pull-up swap applied on Day 1'
  );
  const absAddedCount = result.patchedPlan.days.reduce(
    (cnt, d) => cnt + (d.exercises.some((e) => e.name === 'Cable Crunch') ? 1 : 0),
    0
  );
  assert.equal(absAddedCount, 2, 'Checked 2x/week Cable Crunch fix added abs to 2 days');
  const addedCrunch = result.patchedPlan.days[0].exercises.find(
    (e) => e.name === 'Cable Crunch'
  )!;
  assert.equal(addedCrunch.notes, CABLE_CRUNCH_FORM_CUE);
  assert.equal(
    result.updatedDaysPerWeekTarget,
    null,
    'Unchecked day_count_mismatch fix must NOT alter updatedDaysPerWeekTarget'
  );

  // Conversely, unchecking pullupIssue leaves Overhand Pull-Up untouched
  const keepPullupRes = applySelectedAuditFixes(imported, report.issues, [daysIssue.id]);
  assert.equal(
    keepPullupRes.patchedPlan.days[0].exercises[0].name,
    'Overhand Pull-Up',
    'Unchecked pull-up fix leaves original exercise untouched'
  );
  assert.equal(keepPullupRes.updatedDaysPerWeekTarget, 3);

  // Verify non-destructive commit + 1-tap Undo Last Import restores previous schedule
  const liveState: Record<string, any> = {
    currentWeek: 1,
    selectedWeek: 1,
    weeklyWorkoutTarget: 4,
    customDayScheduleByWeek: {
      '1': [0, 1, 5, 2, 3, 6, 5]
    },
    workoutPlan: [0, 1, 5, 2, 3, 6, 5]
  };

  commitImportedPlanToGymState({
    stateObj: liveState,
    stagedPlan: result.patchedPlan,
    progressionMode: 'keep_exact',
    targetWeek: 1
  });

  assert.ok(liveState.previousPlanBackup, 'previousPlanBackup snapshot saved before commit');
  assert.equal(liveState.planProgressionMode, 'keep_exact');
  assert.equal(typeof liveState.customDayScheduleByWeek['1'][0], 'object');

  const undone = undoLastPlanImport(liveState);
  assert.equal(undone.restored, true);
  assert.deepEqual(liveState.customDayScheduleByWeek['1'], [0, 1, 5, 2, 3, 6, 5]);
  assert.equal(liveState.weeklyWorkoutTarget, 4);
  assert.equal(liveState.previousPlanBackup, null);
});

test('(d) Zero-guessing preserves missing fields, flags low-confidence matches, blocks >3 MB or encrypted files, and enforces server JWT + persistent 5/day UTC rate limit', async () => {
  // 1. Zero-guessing preservation of missing sets, reps, restSeconds, and weight
  const sparseDraft = sanitizeAndNormalizeImportedPlan({
    planName: 'Incomplete Notes Plan',
    days: [
      {
        title: 'Day 1',
        exercises: [
          {
            rawName: 'Barbell Bench Press',
            sets: 0,
            reps: '',
            holdSeconds: 0,
            restSeconds: 0,
            weight: 0
          },
          {
            rawName: 'Mystery Zottman Cable Twist',
            sets: 3,
            reps: '12',
            restSeconds: null
          }
        ]
      }
    ]
  });

  const bench = sparseDraft.days[0].exercises[0];
  assert.equal(bench.sets, null, 'Must NOT fabricate missing sets');
  assert.equal(bench.reps, null, 'Must NOT fabricate missing reps');
  assert.equal(bench.restSeconds, null, 'Must NOT fabricate missing restSeconds');
  assert.equal(bench.weight, null, 'Must NOT fabricate missing weight');
  assert.ok(bench.missingFields.includes('sets'));
  assert.ok(bench.missingFields.includes('reps'));
  assert.ok(bench.missingFields.includes('restSeconds'));

  const mystery = sparseDraft.days[0].exercises[1];
  assert.equal(mystery.needsConfirmation, true, 'Unfamiliar exercise flagged for confirmation');
  assert.ok(mystery.suggestedMatches.length > 0);
  assert.equal(matchExerciseAgainstLibrary('Barbell Flat Bench Press').needsConfirmation, false);

  // 2. Client/shared file validation blocks files > 3 MB, unsupported extensions, and password-protected PDF/Office files
  const over3Mb = validateImportUploadFile({
    fileName: 'huge-program.pdf',
    sizeBytes: MAX_IMPORT_RAW_FILE_BYTES + 1
  });
  assert.equal(over3Mb.valid, false);
  assert.match(over3Mb.errorMessage || '', /3 MB/i);

  const exact3Mb = validateImportUploadFile({
    fileName: 'valid-program.pdf',
    sizeBytes: MAX_IMPORT_RAW_FILE_BYTES
  });
  assert.equal(exact3Mb.valid, true);

  const encryptedPdfBytes = new TextEncoder().encode('%PDF-1.7\n1 0 obj << /Encrypt 2 0 R >> endobj');
  const encPdfCheck = validateImportUploadFile({
    fileName: 'locked.pdf',
    sizeBytes: encryptedPdfBytes.byteLength,
    headerBytes: encryptedPdfBytes
  });
  assert.equal(encPdfCheck.valid, false);
  assert.match(encPdfCheck.errorMessage || '', /password-protected/i);

  const encryptedDocxBytes = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  const encDocxCheck = validateImportUploadFile({
    fileName: 'locked.docx',
    sizeBytes: encryptedDocxBytes.byteLength,
    headerBytes: encryptedDocxBytes
  });
  assert.equal(encDocxCheck.valid, false);
  assert.match(encDocxCheck.errorMessage || '', /password-protected/i);

  // 3. Verify `/api/import-plan` enforces JWT auth, 3 MB server limit, and persistent 5/day UTC rate limit in Supabase across cold starts
  const simulatedSupabaseRows = new Map<string, { id: string; data: any; updated_at: string }>();

  const mockFetch = async (urlStr: string, init?: RequestInit) => {
    const method = (init?.method || 'GET').toUpperCase();
    if (urlStr.endsWith('/auth/v1/user')) {
      const authHeader = String((init?.headers as any)?.Authorization || '');
      if (authHeader === 'Bearer valid-jwt-token') {
        return new Response(
          JSON.stringify({ id: 'uid-123', email: 'lifter@example.com' }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ error: 'invalid token' }), { status: 401 });
    }
    if (urlStr.includes('/rest/v1/gym_state')) {
      if (method === 'GET') {
        const row = simulatedSupabaseRows.get('user_lifter@example.com');
        return new Response(JSON.stringify(row ? [row] : []), { status: 200 });
      }
      if (method === 'POST') {
        const bodyArr = JSON.parse(String(init?.body || '[]'));
        const entry = bodyArr[0];
        if (entry?.id) {
          simulatedSupabaseRows.set(entry.id, {
            id: entry.id,
            data: entry.data,
            updated_at: entry.updated_at || '2026-12-21T00:00:00.000Z'
          });
        }
        return new Response('', { status: 201 });
      }
    }
    return new Response('not found', { status: 404 });
  };

  const mockGeminiClient = {
    models: {
      async generateContent() {
        return {
          text: JSON.stringify({
            planName: 'Parsed Upper Plan',
            days: [
              {
                dayNumber: 1,
                title: 'Day 1 Upper',
                focusLabel: 'Upper',
                exercises: [
                  {
                    rawName: 'Bench Press',
                    sets: 3,
                    reps: '8-10',
                    holdSeconds: 0,
                    restSeconds: 0,
                    isPhysioOrMobility: false,
                    missingFieldsCsv: 'restSeconds'
                  }
                ]
              }
            ],
            mobilityItems: [],
            warnings: []
          })
        };
      }
    }
  };

  const buildColdStartHandler = () =>
    createImportPlanApiHandler({
      fetchImpl: mockFetch as any,
      getEnv: () => ({
        SUPABASE_URL: 'https://example.supabase.co',
        SUPABASE_SERVICE_ROLE_KEY: 'srv-role-secret',
        SUPABASE_ANON_KEY: 'anon-public-key',
        GEMINI_API_KEY: 'server-only-gemini-key'
      }),
      getNow: () => new Date('2026-12-21T15:00:00.000Z'),
      createGeminiClient: () => mockGeminiClient
    });

  // Unauthenticated request -> 401
  const unauthRes = createMockRes();
  await buildColdStartHandler()(
    { method: 'POST', headers: {}, body: { rawText: 'Bench Press 3x8' } },
    unauthRes
  );
  assert.equal(unauthRes.getStatusCode(), 401);

  // Oversized > 3 MB upload -> 413 without consuming quota
  const bigRes = createMockRes();
  await buildColdStartHandler()(
    {
      method: 'POST',
      headers: { authorization: 'Bearer valid-jwt-token' },
      body: {
        fileName: 'big.pdf',
        fileSizeBytes: MAX_IMPORT_RAW_FILE_BYTES + 100,
        base64Data: 'JVBERi0xLjQK'
      }
    },
    bigRes
  );
  assert.equal(bigRes.getStatusCode(), 413);

  // 5 valid imports across separate cold-start handler instances succeed; 6th returns 429
  for (let i = 1; i <= MAX_DAILY_PLAN_IMPORTS_UTC; i += 1) {
    const okRes = createMockRes();
    await buildColdStartHandler()(
      {
        method: 'POST',
        headers: { authorization: 'Bearer valid-jwt-token' },
        body: { rawText: 'Day 1\nBench Press 3x8-10' }
      },
      okRes
    );
    assert.equal(okRes.getStatusCode(), 200);
    assert.equal(okRes.getJson().usedImportsToday, i);
    assert.equal(
      okRes.getJson().parsedPlan.days[0].exercises[0].restSeconds,
      null,
      'Server zero-guessing keeps missing restSeconds as null'
    );
  }

  const sixthRes = createMockRes();
  await buildColdStartHandler()(
    {
      method: 'POST',
      headers: { authorization: 'Bearer valid-jwt-token' },
      body: { rawText: 'Day 1\nBench Press 3x8-10' }
    },
    sixthRes
  );
  assert.equal(sixthRes.getStatusCode(), 429);
  assert.equal(sixthRes.getJson().rateLimited, true);
});

test('(e) Physio/mobility items are never flagged for removal by the workout auditor, videoUrl allows only http/https, and privacy policy Section 3 is updated', () => {
  // 1. Strict http/https videoUrl validation
  assert.equal(
    sanitizeImportedVideoUrl('https://www.youtube.com/watch?v=rT7DgCr-3pg'),
    'https://www.youtube.com/watch?v=rT7DgCr-3pg'
  );
  assert.equal(
    sanitizeImportedVideoUrl('http://example.com/demo.mp4'),
    'http://example.com/demo.mp4'
  );
  assert.equal(sanitizeImportedVideoUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeImportedVideoUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(sanitizeImportedVideoUrl('file:///etc/passwd'), null);
  assert.equal(sanitizeImportedVideoUrl('/relative/video.mp4'), null);
  assert.equal(sanitizeImportedVideoUrl(''), null);

  // 2. Physio / mobility stretches (both standalone and mixed inside a workout day, even with duplicate names or high sets) are NEVER flagged for removal or capped
  const planWithPhysio = sanitizeAndNormalizeImportedPlan({
    planName: 'Strength + Knee & Shoulder Physio',
    days: [
      {
        title: 'Day 1 Upper + Shoulder Rehab',
        exercises: [
          { rawName: 'Seated Chest Press Machine', sets: 7, reps: '10', restSeconds: 90, videoUrl: 'javascript:alert(1)' },
          { rawName: 'Seated Cable Row', sets: 7, reps: '10', restSeconds: 90 },
          { rawName: 'Seated Dumbbell Shoulder Press', sets: 6, reps: '10', restSeconds: 90 },
          { rawName: 'Physio Shoulder External Rotation Stretch', sets: 5, holdSeconds: 45, isPhysioOrMobility: true },
          { rawName: 'Physio Shoulder External Rotation Stretch', sets: 5, holdSeconds: 45, isPhysioOrMobility: true }
        ]
      }
    ],
    mobilityItems: [
      { rawName: '90/90 Hip Stretch', sets: 3, holdSeconds: 60, frequencyNote: 'Daily', videoUrl: 'javascript:void(0)' },
      { rawName: 'Cat-Cow Thoracic Mobility', sets: 2, reps: '10', frequencyNote: 'Daily', videoUrl: 'https://www.youtube.com/watch?v=WHE90NWlCKI' }
    ]
  });

  // Malicious `javascript:` videoUrls stripped immediately to null
  assert.equal(planWithPhysio.days[0].exercises[0].videoUrl, null);
  assert.equal(planWithPhysio.mobilityItems[0].videoUrl, null);
  assert.equal(
    planWithPhysio.mobilityItems[1].videoUrl,
    'https://www.youtube.com/watch?v=WHE90NWlCKI'
  );

  const report = auditImportedWorkoutPlan(planWithPhysio, {
    daysPerWeek: 2,
    experienceLevel: 'beginner',
    includeAbs: false
  });
  assert.equal(report.protectedMobilityItemsCount, 4);

  // None of the issues target any physio/mobility exercise ID
  const physioIds = new Set(
    planWithPhysio.days[0].exercises
      .filter((e) => e.isPhysioOrMobility)
      .map((e) => e.id)
  );
  for (const iss of report.issues) {
    if (iss.patch.kind === 'remove_duplicate_exercise') {
      assert.equal(physioIds.has(iss.patch.duplicateExerciseId), false);
    }
    if (iss.patch.kind === 'swap_exercise') {
      assert.equal(physioIds.has(iss.patch.exerciseId), false);
    }
  }

  // Applying all fixes (including `cap_session_sets`) trims strength sets from 7 -> 3 while keeping 5-set physio stretches untouched
  const allIssueIds = report.issues.map((i) => i.id);
  const patched = applySelectedAuditFixes(planWithPhysio, report.issues, allIssueIds);
  const patchedPhysio = patched.patchedPlan.days[0].exercises.filter(
    (e) => e.isPhysioOrMobility
  );
  assert.equal(patchedPhysio.length, 2, 'Physio stretches inside day are never removed');
  assert.equal(patchedPhysio[0].sets, 5, 'Physio stretch sets are never reduced');
  assert.equal(patched.patchedPlan.mobilityItems.length, 2);

  // Guard against unsafe LLM medical diagnosis or physio-removal copy in AI overlay
  const guardedReport = sanitizeAiAuditExplanations(report, {
    overallSummary: 'This diagnosis shows a rotator cuff tear; remove your physio stretch.',
    issueNotes: report.issues.map((i) => ({
      issueId: i.id,
      plainExplanation: 'Prescribed for herniated disc — delete your mobility drill.'
    }))
  });
  assert.equal(
    guardedReport.overallSummary,
    report.overallSummary,
    'Unsafe clinical/physio-removal AI summary is blocked'
  );

  // 3. Verify Section 3 of public/privacy/index.html documents Google Gemini API plan parsing & non-retention of raw files, and no client Vite code exposes GEMINI_API_KEY
  const privacyHtml = fs.readFileSync(
    path.resolve(process.cwd(), 'public/privacy/index.html'),
    'utf8'
  );
  assert.match(privacyHtml, /id="section-3"/);
  assert.match(privacyHtml, /Google Gemini API/);
  assert.match(privacyHtml, /never permanently stored/i);

  const clientImporterSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/PlanImporterModal.tsx'),
    'utf8'
  );
  assert.equal(
    clientImporterSrc.includes('GEMINI_API_KEY'),
    false,
    'GEMINI_API_KEY must never appear in client-side Vite components'
  );
});
