import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { shouldShowResumeWorkoutBanner } from './flexibleWorkoutUx.ts';
import {
  ACTIVE_WORKOUT_SESSION_KEY,
  buildResumeWorkoutBannerCopy,
  hasSavedWorkoutInLocalDatabase
} from './workoutResumeSession.ts';
import {
  buildVerifiedWholeFoodDailyPlan,
  computeDeterministicNutritionalAudit,
  enforceCompleteNutritionPayload,
  validateBackendNutritionPayload
} from './nutritionSchemaValidator.ts';
import {
  scanContentForBrokenLinksAndTypos,
  validateAtwaterCalorieMath,
  validateEli12Readability
} from './contentValidationProtocol.ts';
import nutritionApiHandler from '../../api/nutrition.js';
import geminiApiHandler from '../../api/gemini.js';

function createMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem(k: string) {
      return map.has(k) ? map.get(k)! : null;
    },
    setItem(k: string, v: string) {
      map.set(k, String(v));
    },
    removeItem(k: string) {
      map.delete(k);
    }
  };
}

describe('Global Project Rules (AGENTS.md)', () => {
  it('saves exact YAML frontmatter and Behavioral UX Principles in AGENTS.md', () => {
    const agentsPath = path.resolve(process.cwd(), 'AGENTS.md');
    assert.equal(fs.existsSync(agentsPath), true, 'AGENTS.md must exist at project root');
    const content = fs.readFileSync(agentsPath, 'utf8');

    assert.match(content, /^---\r?\ntrigger: glob\r?\nglobs: "\*\.js, \*\.jsx, \*\.html"\r?\n---/);
    assert.equal(content.includes('# Behavioral UX Principles'), true);
    assert.equal(content.includes('- Always hide long lists of tasks behind micro-start screens.'), true);
    assert.equal(
      content.includes('- Do not use text inputs for workout logging. Always use large + and - buttons.'),
      true
    );
    assert.equal(
      content.includes('- Only show session recovery banners if a saved workout exists in the local database.'),
      true
    );
    assert.equal(content.includes('- Always let the user manually override suggested numbers.'), true);
  });
});

describe('Action 1: Active Workout Saved Banner & Stepper-First Logging', () => {
  it('only shows Active Workout Saved when a saved workout exists in local DB, >= 1 set is finished, and workout is incomplete', () => {
    const emptyStorage = createMemoryStorage();
    assert.equal(hasSavedWorkoutInLocalDatabase(emptyStorage), false);

    // Unstarted workout in local DB (0 done sets) -> false
    const unstartedStorage = createMemoryStorage({
      bws_v1_state: JSON.stringify({
        workoutLogs: {
          w1_d0_bench_s1: { weight: '135', reps: '8', done: false }
        }
      })
    });
    assert.equal(hasSavedWorkoutInLocalDatabase(unstartedStorage), false);

    // Saved workout with 1 finished set -> true
    const savedPartialStorage = createMemoryStorage({
      bws_v1_state: JSON.stringify({
        workoutLogs: {
          w1_d0_bench_s1: { weight: '135', reps: '8', done: true }
        }
      })
    });
    assert.equal(hasSavedWorkoutInLocalDatabase(savedPartialStorage), true);

    // Session snapshot with 0 sets -> banner copy & visibility strictly false
    const zeroSetSnap: any = {
      week: 1,
      dayIndex: 0,
      dayLabel: 'Week 1 • Day 1',
      activeExerciseId: 'bench',
      activeExerciseName: 'Barbell Bench Press',
      activeExerciseIndex: 0,
      nextExerciseId: 'bench',
      nextExerciseName: 'Barbell Bench Press',
      nextExerciseIndex: 0,
      completedSets: 0,
      totalSets: 15,
      timerRunning: true,
      timerRemainingSec: 90,
      timerEndTimestampMs: Date.now() + 90_000,
      savedAtMs: Date.now(),
      savedAtIso: new Date().toISOString(),
      lastAction: 'render_workout'
    };
    assert.equal(buildResumeWorkoutBannerCopy(zeroSetSnap).visible, false);
    assert.equal(
      shouldShowResumeWorkoutBanner({
        snapshot: zeroSetSnap,
        hasSavedWorkoutInLocalDb: true,
        currentWeek: 1,
        currentDayIdx: 0
      }),
      false
    );

    // Session snapshot with 1/15 sets finished and saved in local DB -> strictly true
    const partialSnap = { ...zeroSetSnap, completedSets: 1 };
    assert.equal(buildResumeWorkoutBannerCopy(partialSnap).visible, true);
    assert.equal(
      shouldShowResumeWorkoutBanner({
        snapshot: partialSnap,
        hasSavedWorkoutInLocalDb: true,
        startingNewWorkout: false,
        currentWeek: 1,
        currentDayIdx: 0,
        isRestDay: false
      }),
      true
    );

    // Hidden immediately when starting a new workout
    assert.equal(
      shouldShowResumeWorkoutBanner({
        snapshot: partialSnap,
        hasSavedWorkoutInLocalDb: true,
        startingNewWorkout: true,
        currentWeek: 1,
        currentDayIdx: 0
      }),
      false
    );

    // Hidden when all 15/15 sets are finished
    const finishedSnap = { ...zeroSetSnap, completedSets: 15 };
    const finishedSessionStorage = createMemoryStorage({
      [ACTIVE_WORKOUT_SESSION_KEY]: JSON.stringify(finishedSnap)
    });
    assert.equal(hasSavedWorkoutInLocalDatabase(finishedSessionStorage), false);
    assert.equal(buildResumeWorkoutBannerCopy(finishedSnap).visible, false);
    assert.equal(
      shouldShowResumeWorkoutBanner({
        snapshot: finishedSnap,
        hasSavedWorkoutInLocalDb: true,
        currentWeek: 1,
        currentDayIdx: 0
      }),
      false
    );
  });

  it('positions #workout-resume-banner below schedule tabs and uses large + and - steppers with manual override in ExerciseSetLogger', () => {
    const html = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
    const tabsPos = html.indexOf('id="gym-week-day-selector-card"');
    const bannerPos = html.indexOf('id="workout-resume-banner"');
    const phase1Pos = html.indexOf('id="day-management-interception-panel"');
    assert.ok(tabsPos > 0 && bannerPos > tabsPos && bannerPos < phase1Pos);

    const loggerSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/ExerciseSetLogger.tsx'),
      'utf8'
    );
    assert.equal(loggerSrc.includes('weight-btn-minus-crimson'), true);
    assert.equal(loggerSrc.includes('weight-btn-plus-forest'), true);
    assert.equal(loggerSrc.includes('reps-btn-neutral-gray'), true);
    assert.equal(loggerSrc.includes('Edit Numbers'), true, 'Must let user manually override suggested numbers');
  });
});

describe('Action 2: Content Validation (ELI12 Readability, Atwater Math, Zero Feature Deletion)', () => {
  it('validates ELI12 short sentences, catches clinical jargon, and checks Atwater 4-4-9 calorie math', () => {
    const cleanEli12 = validateEli12Readability(
      'Tap the plus button to add weight. Your finished sets save right away on your phone.'
    );
    assert.equal(cleanEli12.passed, true);

    const jargonCopy = validateEli12Readability(
      'Adjust your undulating periodization mesocycle to maximize sarcoplasmic glycogenolysis.'
    );
    assert.equal(jargonCopy.passed, false);
    assert.ok(jargonCopy.jargonFound.includes('mesocycle'));

    const validMath = validateAtwaterCalorieMath({
      calories: 430,
      proteinGrams: 28,
      carbsGrams: 52,
      fatGrams: 12
    });
    assert.equal(validMath.valid, true);

    const badMath = validateAtwaterCalorieMath({
      calories: 120,
      proteinGrams: 45,
      carbsGrams: 40,
      fatGrams: 15
    });
    assert.equal(badMath.valid, false);

    const linkAndTypoScan = scanContentForBrokenLinksAndTypos(
      '<p>Welcome back! Pick up right where you left off.</p>'
    );
    assert.equal(linkAndTypoScan.passed, true);
  });
});

describe('Action 3: Strict Backend Nutrition JSON Schema & Anti-Macro-Shortcut Enforcement', () => {
  it('accepts valid whole-food plans matching the exact nutritional_audit + daily_meals schema', () => {
    const canonicalExample = {
      nutritional_audit: {
        liquid_meals_count: 1,
        carbohydrate_sources: ['oats', 'lentils', 'sweet potato'],
        has_legumes: true,
        has_dark_greens: true,
        has_omega_3: true,
        has_b12: true
      },
      daily_meals: [
        {
          id: 'meal_1',
          name: 'Morning Protein Shake',
          meal_type: 'liquid',
          calories: 150,
          protein_g: 32,
          carbs_g: 3,
          fat_g: 1,
          ingredients: ['35g pea protein isolate', '350 ml cold water']
        },
        {
          id: 'meal_2',
          name: 'Overnight Oats with Chia & Fortified Soy Milk',
          meal_type: 'solid',
          calories: 420,
          protein_g: 26,
          carbs_g: 52,
          fat_g: 12,
          ingredients: ['55g rolled oats', '200 ml fortified soy milk (vitamin B12)', '12g chia seeds']
        },
        {
          id: 'meal_3',
          name: 'Red Lentil, Sweet Potato & Spinach Bowl',
          meal_type: 'solid',
          calories: 530,
          protein_g: 32,
          carbs_g: 74,
          fat_g: 10,
          ingredients: [
            '200g cooked lentils',
            '180g sweet potato',
            '100g spinach and kale',
            '15g nutritional yeast (B12)'
          ]
        }
      ]
    };

    const result = validateBackendNutritionPayload(canonicalExample);
    assert.equal(result.valid, true, `Unexpected validation errors: ${result.errors.join('; ')}`);
    assert.deepEqual(Object.keys(canonicalExample), ['nutritional_audit', 'daily_meals']);
  });

  it('rejects macro-shortcut errors (multiple shakes, missing micronutrients, or hallucinated audit flags)', () => {
    // 1. Lazy 3-protein-shake shortcut
    const threeShakesShortcut = {
      nutritional_audit: {
        liquid_meals_count: 3,
        carbohydrate_sources: ['oats', 'lentils'],
        has_legumes: true,
        has_dark_greens: true,
        has_omega_3: true,
        has_b12: true
      },
      daily_meals: [
        {
          id: 'm1',
          name: 'Shake 1',
          meal_type: 'liquid',
          calories: 200,
          protein_g: 40,
          carbs_g: 5,
          fat_g: 2,
          ingredients: ['pea protein', 'water']
        },
        {
          id: 'm2',
          name: 'Shake 2',
          meal_type: 'liquid',
          calories: 200,
          protein_g: 40,
          carbs_g: 5,
          fat_g: 2,
          ingredients: ['pea protein', 'water']
        },
        {
          id: 'm3',
          name: 'Shake 3',
          meal_type: 'liquid',
          calories: 200,
          protein_g: 40,
          carbs_g: 5,
          fat_g: 2,
          ingredients: ['pea protein', 'water']
        }
      ]
    };
    const shakeCheck = validateBackendNutritionPayload(threeShakesShortcut);
    assert.equal(shakeCheck.valid, false);
    assert.ok(shakeCheck.errors.some((e) => e.includes('liquid_meals_count')));

    // 2. Hallucinated has_dark_greens: true when meals have zero greens
    const hallucinatedGreens = {
      nutritional_audit: {
        liquid_meals_count: 0,
        carbohydrate_sources: ['oats', 'lentils'],
        has_legumes: true,
        has_dark_greens: true,
        has_omega_3: true,
        has_b12: true
      },
      daily_meals: [
        {
          id: 'm1',
          name: 'Oats and Lentils Only',
          meal_type: 'solid',
          calories: 480,
          protein_g: 28,
          carbs_g: 65,
          fat_g: 11,
          ingredients: ['rolled oats', 'cooked lentils', 'chia seeds', 'nutritional yeast']
        }
      ]
    };
    const greensCheck = validateBackendNutritionPayload(hallucinatedGreens);
    assert.equal(greensCheck.valid, false);
    assert.ok(greensCheck.errors.some((e) => e.includes('has_dark_greens')));

    // 3. Server-side enforceCompleteNutritionPayload automatically repairs shortcut plans into a verified whole-food plan
    const repaired = enforceCompleteNutritionPayload(threeShakesShortcut, { diet: 'vegan' });
    assert.equal(repaired.usedFallback, true);
    assert.equal(validateBackendNutritionPayload(repaired.payload).valid, true);
    assert.equal(repaired.payload.nutritional_audit.liquid_meals_count, 1);
    assert.equal(repaired.payload.nutritional_audit.has_legumes, true);
    assert.equal(repaired.payload.nutritional_audit.has_dark_greens, true);
    assert.equal(repaired.payload.nutritional_audit.has_omega_3, true);
    assert.equal(repaired.payload.nutritional_audit.has_b12, true);
  });

  it('returns the exact required JSON schema from /api/nutrition handler', async () => {
    let statusCode = 0;
    let jsonBody: any = null;
    const mockReq = {
      method: 'POST',
      body: { diet: 'vegan', targetCalories: 1650, targetProtein: 135 }
    };
    const mockRes = {
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(payload: any) {
        jsonBody = payload;
        return this;
      }
    };

    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    try {
      await nutritionApiHandler(mockReq, mockRes);
    } finally {
      if (prevKey !== undefined) process.env.GEMINI_API_KEY = prevKey;
    }

    assert.equal(statusCode, 200);
    assert.ok(jsonBody);
    assert.deepEqual(Object.keys(jsonBody), ['nutritional_audit', 'daily_meals']);
    const check = validateBackendNutritionPayload(jsonBody);
    assert.equal(check.valid, true, `API output failed schema validation: ${check.errors.join('; ')}`);
    const deterministic = computeDeterministicNutritionalAudit(jsonBody.daily_meals);
    assert.deepEqual(jsonBody.nutritional_audit, deterministic);
    assert.ok(buildVerifiedWholeFoodDailyPlan('omnivore').nutritional_audit.has_b12);

    // Also verify /api/gemini (action: 'nutrition_plan') returns the exact same strict JSON schema
    let geminiStatus = 0;
    let geminiBody: any = null;
    await geminiApiHandler(
      { method: 'POST', body: { action: 'nutrition_plan', diet: 'vegan' } },
      {
        status(code: number) {
          geminiStatus = code;
          return this;
        },
        json(payload: any) {
          geminiBody = payload;
          return this;
        }
      }
    );
    assert.equal(geminiStatus, 200);
    assert.deepEqual(Object.keys(geminiBody), ['nutritional_audit', 'daily_meals']);
    assert.equal(validateBackendNutritionPayload(geminiBody).valid, true);
  });
});
