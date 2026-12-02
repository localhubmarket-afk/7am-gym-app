import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { evaluateWeightJumpSanityCheck } from './workoutSanityCheck';
import { getSetDraftStorageKey } from './flexibleWorkoutUx';
import { ONBOARDING_QUIZ_DRAFT_KEY } from './onboardingQuiz';

const rootDir = path.resolve(import.meta.dirname, '..', '..');

test('Pillar 1 (WCAG 2.2 AA & COGA): Body steppers, Locker keypad, Warm-up 48px rows, Plate 44px steppers, Login 48px, and rem CSS tokens', () => {
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const css = fs.readFileSync(path.join(rootDir, 'src', 'styles', 'accessibility.css'), 'utf8');
  const loginBar = fs.readFileSync(path.join(rootDir, 'src', 'components', 'WizardLoginBypassBar.tsx'), 'utf8');
  const swapModal = fs.readFileSync(path.join(rootDir, 'src', 'components', 'SwapIngredientModal.tsx'), 'utf8');
  const voicePanel = fs.readFileSync(path.join(rootDir, 'src', 'components', 'VoiceToLogPanel.tsx'), 'utf8');

  // 1. Body Weight & Height Stepper Groups
  for (const inputId of [
    'bio-start-weight-inp',
    'bio-current-weight-inp',
    'bio-target-weight-inp',
    'bio-height-cm-inp',
    'weight-log-val-inp'
  ]) {
    assert.ok(
      html.includes(`data-bio-step-target="${inputId}"`),
      `Expected + and - tap steppers wired to #${inputId}`
    );
  }
  assert.ok(html.includes('bio-num-step-btn min-h-[44px] min-w-[44px]'), 'Biometric steppers must enforce >= 44x44px touch targets');

  // 2. Gym Locker Modal numeric keypad + -1/+1 buttons + 48x48px close button
  assert.ok(html.includes('id="gym-locker-close-btn" class="min-h-[48px] min-w-[48px]'), 'Locker close button must be >= 48x48px');
  assert.ok(html.includes('id="gym-locker-step-minus"'), 'Locker modal must have -1 stepper button');
  assert.ok(html.includes('id="gym-locker-step-plus"'), 'Locker modal must have +1 stepper button');
  const lockerPinIdx = html.indexOf('id="gym-locker-pin-input"');
  const lockerPinSlice = html.slice(lockerPinIdx, lockerPinIdx + 120);
  assert.ok(lockerPinSlice.includes('inputmode="numeric"'), 'Locker pin input must use inputmode="numeric"');

  // 3. Warm-Up 48px rows, w-6 h-6 checkboxes, and min-h-[44px] px-3 Video links
  assert.ok(html.includes('warmup-drill-checkbox w-6 h-6'), 'Warm-up checkboxes must be enlarged to w-6 h-6 (1.5rem)');
  assert.ok(html.includes('min-h-[44px] px-3 py-1.5 inline-flex items-center gap-1 text-xs font-extrabold text-emerald-300'), 'Warm-up Video links must have min-h-[44px] px-3');

  // 4. Custom Plates (.bar3-step-btn) >= 44x44px & Login >= 48px
  assert.ok(html.includes('bar3-step-btn min-h-[44px] min-w-[44px]'), 'Custom plate steppers must enforce min-h-[44px] min-w-[44px]');
  assert.ok(loginBar.includes('min-h-[48px]'), 'WizardLoginBypassBar login button must have min-h-[48px]');
  assert.ok(html.includes('id="submit-smart-login-btn" class="w-full min-h-[48px]'), 'Smart login submit button must have min-h-[48px]');

  // 5. Micro-label contrast & rem-only CSS classes
  assert.ok(css.includes('.warmup-ramp-row'), 'accessibility.css must define .warmup-ramp-row');
  assert.ok(css.includes('.meal-card-completed-collapsed'), 'accessibility.css must define .meal-card-completed-collapsed');
  assert.equal(/font-size\s*:\s*\d+(?:\.\d+)?px/i.test(css), false, 'accessibility.css must contain zero px font-sizes');
  assert.equal(swapModal.includes('text-slate-400'), false, 'SwapIngredientModal micro-label upgraded from text-slate-400');
  assert.equal(voicePanel.includes('text-slate-400'), false, 'VoiceToLogPanel Heard label upgraded from text-slate-400');
});

test('Pillar 2 (Cognitive Load & Chunking): Fuel Next-Meal Focus, Shop Aisle Complete collapse, Low-Spoons top presets, and 1-10 Oats jars', () => {
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const lowSpoons = fs.readFileSync(path.join(rootDir, 'src', 'components', 'LowSpoonsTriagePanel.tsx'), 'utf8');

  // 1. Fuel Screen chunking & Edit Logged Meal
  assert.ok(html.includes('fuelFocusNextMealOnly'), 'State must track fuelFocusNextMealOnly');
  assert.ok(html.includes('id="toggle-fuel-next-meal-focus-btn"'), 'Fuel tab must render Next Meal Focus toggle');
  assert.ok(html.includes('meal-card-completed-collapsed'), 'Completed meals must auto-collapse with meal-card-completed-collapsed');
  assert.ok(html.includes('Edit Logged Meal'), 'Collapsed completed meals must render 1-tap Edit Logged Meal button');

  // 2. Shopping List Aisle Complete auto-collapse
  assert.ok(html.includes('✓ Aisle Complete'), 'Completed shopping aisles must collapse into Aisle Complete summary bar');
  assert.ok(html.includes('data-reopen-completed-aisle='), 'Completed shopping aisles must provide 1-tap reopen toggle');

  // 3. Low-Spoons Check-In: 1-tap presets ABOVE <details> wrapping <textarea>
  const trim20Idx = lowSpoons.indexOf('data-testid="low-spoons-direct-trim20-btn"');
  const machinesIdx = lowSpoons.indexOf('data-testid="low-spoons-direct-machines-btn"');
  const detailsIdx = lowSpoons.indexOf('Want custom AI matching? Tap to describe how you feel');
  const textareaIdx = lowSpoons.indexOf('<textarea');
  assert.ok(trim20Idx > 0 && machinesIdx > 0 && detailsIdx > 0 && textareaIdx > 0);
  assert.ok(
    trim20Idx < detailsIdx && machinesIdx < detailsIdx && detailsIdx < textareaIdx,
    '1-tap Low-Spoons preset buttons must sit above the <details> AI <textarea> check-in'
  );

  // 4. Flexible 1 to 10 Oats Jars + / - Steppers (while preserving 3, 4, 5 presets)
  assert.ok(html.includes('id="oats-batch-days-minus"'), 'Must render oats batch minus stepper');
  assert.ok(html.includes('id="oats-batch-days-plus"'), 'Must render oats batch plus stepper');
  assert.ok(html.includes('Math.max(1, Math.min(10,'), 'Must clamp overnight oats batch size safely from 1 to 10 jars');
  assert.ok(html.includes('data-oats-days="3"') && html.includes('data-oats-days="4"') && html.includes('data-oats-days="5"'), 'Must preserve existing 3, 4, 5 day presets');
});

test('Pillar 3 (Visual Hierarchy): Warm-Up amber stripe + WARM-UP badge, and unified solid sky-400 active Log Set button', () => {
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  assert.ok(html.includes('border-2 border-amber-400/50'), 'Warm-up sets must display crisp uniform amber border');
  assert.ok(html.includes('bg-amber-950/20'), 'Warm-up sets must use warm amber tint');
  assert.ok(html.includes('>WARM-UP<'), 'Warm-up sets must display WARM-UP badge');

  // Active target set button unified to bg-sky-400 hover:bg-sky-300 text-slate-950
  const setDoneBtnIdx = html.indexOf('isCurrentTargetSet');
  assert.ok(setDoneBtnIdx > 0);
  assert.equal(
    html.includes("? 'bg-amber-600/20 hover:bg-amber-600/30 text-amber-100 border border-amber-500/70 shadow-sm'"),
    false,
    'Translucent amber active set button must be unified to solid high-contrast sky-400'
  );
});

test('Pillar 4 (Error Prevention & Graceful Failure): 2.5x Weight Jump Sanity Guard (1350 vs 135) & Offline Shoe 4-Button Picker', () => {
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');

  // Catching 1350 lbs typo on a 135 lbs suggested lift even with empty workoutLogs!
  const firstTap = evaluateWeightJumpSanityCheck({
    exerciseId: 'mon_bench',
    setKey: 'w1_0_mon_bench_1',
    enteredWeight: 1350,
    suggestedWeight: 135,
    unit: 'lbs',
    workoutLogs: {},
    exerciseHistory: {},
    pendingConfirmationKey: null
  });
  assert.equal(firstTap.allowed, false);
  assert.equal(firstTap.requiresSecondTap, true);
  assert.ok(firstTap.warningMessage && firstTap.warningMessage.includes('1350 lbs'));
  assert.equal(firstTap.confirmationKey, 'w1_0_mon_bench_1::1350');

  // Confirming on second tap allows override without breaking program logic
  const secondTap = evaluateWeightJumpSanityCheck({
    exerciseId: 'mon_bench',
    setKey: 'w1_0_mon_bench_1',
    enteredWeight: 1350,
    suggestedWeight: 135,
    unit: 'lbs',
    workoutLogs: {},
    exerciseHistory: {},
    pendingConfirmationKey: firstTap.confirmationKey
  });
  assert.equal(secondTap.allowed, true);
  assert.equal(secondTap.bypassedWarning, true);

  // Normal progressive overload (140 vs 135) passes immediately
  const normalStep = evaluateWeightJumpSanityCheck({
    exerciseId: 'mon_bench',
    setKey: 'w1_0_mon_bench_1',
    enteredWeight: 140,
    suggestedWeight: 135,
    unit: 'lbs',
    workoutLogs: {}
  });
  assert.equal(normalStep.allowed, true);

  assert.ok(html.includes('window.evaluateWeightJumpSanityCheck'), '.set-done-btn must invoke window.evaluateWeightJumpSanityCheck');
  assert.ok(html.includes('id="shoe-offline-fallback-picker"'), 'Offline shoe photo catch must reveal 4-button shoe type picker');
  for (const label of ['Cross-Trainer', 'Flat Lifter', 'Running Shoe', 'Lifting Heel']) {
    assert.ok(html.includes(label), `Offline shoe fallback picker must include ${label}`);
  }
});

test('Pillar 5 (State Recovery): Quiz draft key, Live Cardio timer persistence, SW offline photos, and sessionStorage set drafts', () => {
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const quizTsx = fs.readFileSync(path.join(rootDir, 'src', 'components', 'IkeaOnboardingQuiz.tsx'), 'utf8');
  const loggerTsx = fs.readFileSync(path.join(rootDir, 'src', 'components', 'ExerciseSetLogger.tsx'), 'utf8');
  const rootSw = fs.readFileSync(path.join(rootDir, 'sw.js'), 'utf8');
  const publicSw = fs.readFileSync(path.join(rootDir, 'public', 'sw.js'), 'utf8');

  // 1. Setup Quiz draft persistence
  assert.equal(ONBOARDING_QUIZ_DRAFT_KEY, '7am_onboarding_quiz_draft_v1');
  assert.ok(quizTsx.includes("localStorage.getItem(ONBOARDING_QUIZ_DRAFT_KEY)"));
  assert.ok(quizTsx.includes("localStorage.setItem("));
  assert.ok(quizTsx.includes("localStorage.removeItem(ONBOARDING_QUIZ_DRAFT_KEY)"));

  // 2. Live Cardio Stopwatch localStorage persistence
  assert.ok(html.includes('state.activeLiveCardioTimers'), 'Live Cardio stopwatch must persist in state.activeLiveCardioTimers');
  assert.ok(html.includes('accumulatedSec:'), 'Live Cardio stopwatch must persist accumulatedSec and startedAtMs');

  // 3. Offline Equipment Photos in Service Workers
  const expectedPhotos = [
    'barbell-bench-rack.jpg',
    'cable-lat-pulldown.jpg',
    'chest-shoulder-press.jpg',
    'pullup-bar-station.jpg',
    'seated-leg-press-curl.jpg',
    'resistance-bands.jpg'
  ];
  for (const photo of expectedPhotos) {
    assert.ok(rootSw.includes(photo), `sw.js ASSETS must cache ${photo}`);
    assert.ok(publicSw.includes(photo), `public/sw.js APP_SHELL_ASSETS must cache ${photo}`);
  }

  // 4. Unlogged Stepper Adjustments in ExerciseSetLogger.tsx
  assert.equal(getSetDraftStorageKey('bench_card', 2), '7am_set_draft_bench_card_s2');
  assert.ok(loggerTsx.includes('sessionStorage.setItem('), 'ExerciseSetLogger must cache stepper adjustments in sessionStorage');
  assert.ok(loggerTsx.includes('saveSetDraftToSession(cardId, setNumber, next, repsText)'), 'handleStepWeight must cache draft');
  assert.ok(loggerTsx.includes('saveSetDraftToSession(cardId, setNumber, weightText, next)'), 'handleStepReps must cache draft');
});
