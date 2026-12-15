import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  GUEST_GYM_STATE_STORAGE_KEY,
  applyOnboardingSubmissionToState,
  createNeutralDefaultGymState,
  inferOnboardingCompletedFromCloudState,
  readScopedGymStateFromStorage,
  resetInMemoryStateForAccountTransition,
  resolveScopedGymStateStorageKey,
  shouldTriggerNewUserOnboarding,
  writeScopedGymStateToStorage
} from './workoutSyncEngine';
import { reconcileGuestAndCloudStateByUpdatedAt } from './loginGateAndAuthFlow';
import { executeLogoutSessionTermination } from './logoutFlow';
import { serializeStateForPersistence } from './workoutLogic';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    }
  };
}

test('(a) Brand-new user with no server row starts with neutral defaults (not "Vegan" or hardcoded shoes) and triggers onboarding', () => {
  const newEmail = 'localhubmarket@gmail.com';
  const neutral = createNeutralDefaultGymState(newEmail);

  assert.equal(neutral.userProfile.name, '');
  assert.equal(neutral.userProfile.displayName, '');
  assert.equal(neutral.userProfile.email, newEmail);
  assert.equal(neutral.userProfile.diet, '');
  assert.equal(neutral.userProfile.height, null);
  assert.equal(neutral.userProfile.heightCm, null);
  assert.equal(neutral.userProfile.currentWeightLbs, null);
  assert.equal(neutral.diet, '');
  assert.equal(neutral.baseDiet, '');
  assert.equal(neutral.selectedDiet, '');
  assert.equal(neutral.dietPreference, '');
  assert.equal(neutral.gymShoe, null);
  assert.equal(neutral.shoeTracker, null);
  assert.equal(neutral.workoutPlan, null);
  assert.equal(neutral.programWizardConfig, null);
  assert.equal(neutral.onboardingCompleted, false);
  assert.deepEqual(neutral.completedWeeks, {});
  assert.equal(neutral.maxUnlockedWeek, 1);

  // Also verify index.html initial state has zero hardcoded "Vegan", "Metcon 9", or heightCm: 178 defaults
  const indexHtmlPath = path.resolve(process.cwd(), 'index.html');
  const html = fs.readFileSync(indexHtmlPath, 'utf8');
  const defaultStateMatch = html.match(
    /const DEFAULT_STATE = (\{[\s\S]*?\});\s*\/\*__BAKED_STATE_END__\*\//
  );
  assert.ok(defaultStateMatch, 'DEFAULT_STATE block exists in index.html');
  const bakedBlock = defaultStateMatch[1];
  assert.equal(bakedBlock.includes("'Vegan'"), false, 'DEFAULT_STATE must not default to Vegan');
  assert.equal(bakedBlock.includes('"Vegan"'), false, 'DEFAULT_STATE must not default to Vegan');
  assert.equal(bakedBlock.includes('Metcon 9'), false, 'DEFAULT_STATE must not hardcode Nike Metcon 9');
  assert.equal(bakedBlock.includes('heightCm: 178'), false, 'DEFAULT_STATE must not hardcode heightCm: 178');
  assert.ok(html.includes('id="wizard-profile-stats-step"'), 'Onboarding wizard includes profile/stats/shoes step');

  // Reconciling a brand-new user with `/api/state` returning `{ data: null }` must NOT push defaults to Supabase and MUST trigger onboarding
  const reconciled = reconcileGuestAndCloudStateByUpdatedAt({
    sessionUser: { email: newEmail, user_metadata: { given_name: 'Alex' } },
    localState: neutral,
    wasGuestSession: false,
    cloudPayload: {
      configured: true,
      ok: true,
      data: null,
      updatedAt: null
    }
  });

  assert.equal(reconciled.winner, 'clean_new_account');
  assert.equal(reconciled.shouldPushToCloud, false);
  assert.equal(reconciled.requiresOnboarding, true);
  assert.equal(reconciled.reconciledState.onboardingCompleted, false);
  assert.equal(reconciled.reconciledState.diet, '');
  assert.equal(reconciled.reconciledState.baseDiet, '');
  assert.equal(reconciled.reconciledState.selectedDiet, '');
  assert.equal(reconciled.reconciledState.gymShoe, null);
  assert.equal(reconciled.reconciledState.workoutPlan, null);
  assert.equal(reconciled.reconciledState.userProfile.heightCm, null);
  assert.equal(shouldTriggerNewUserOnboarding(reconciled.reconciledState, true), true);

  // Completing onboarding saves the new user's own choices to `gym_state_localhubmarket@gmail.com` and marks `onboardingCompleted: true`
  const storage = createMemoryStorage();
  const onboardedState = applyOnboardingSubmissionToState({
    stateObj: reconciled.reconciledState,
    email: newEmail,
    name: 'Alex',
    heightCm: 172,
    weightLbs: 155,
    diet: 'Omnivore (Cheapest)',
    intolerances: ['Nut-Free'],
    gymShoe: null,
    workoutPlan: { daysPerWeek: 4, primaryFocus: 'balanced', difficulty: 'medium' },
    programWizardConfig: { daysPerWeek: 4, primaryFocus: 'balanced', difficulty: 'medium' },
    storage
  });

  assert.equal(onboardedState.onboardingCompleted, true);
  assert.equal(shouldTriggerNewUserOnboarding(onboardedState, true), false);
  assert.equal(onboardedState.userProfile.name, 'Alex');
  assert.equal(onboardedState.userProfile.displayName, 'Alex');
  assert.equal(onboardedState.userProfile.heightCm, 172);
  assert.equal(onboardedState.diet, 'Omnivore (Cheapest)');
  assert.equal(onboardedState.gymShoe, null);

  const scopedSaved = readScopedGymStateFromStorage(storage, newEmail);
  assert.ok(scopedSaved);
  assert.equal(scopedSaved.userProfile.email, newEmail);
  assert.equal(scopedSaved.diet, 'Omnivore (Cheapest)');
  assert.equal(scopedSaved.onboardingCompleted, true);
});

test('(b) Signing out of Account A and signing into Account B in the same browser never copies Account A localStorage into Account B', async () => {
  const storage = createMemoryStorage();
  const sessionStore = createMemoryStorage();

  const accountAEmail = 'bergeret.francois@gmail.com';
  const accountBEmail = 'localhubmarket@gmail.com';

  // Account A has personal Vegan diet, Nike Metcon 9 shoes, 178cm height, and logged workouts
  const accountAState: Record<string, any> = {
    ...createNeutralDefaultGymState(accountAEmail),
    onboardingCompleted: true,
    onboardingComplete: true,
    currentWeek: 3,
    selectedWeek: 3,
    maxUnlockedWeek: 3,
    diet: 'Vegan',
    baseDiet: 'Vegan',
    selectedDiet: 'Vegan',
    dietPreference: 'vegan',
    gymShoe: {
      brand: 'Nike',
      model: 'Metcon 9',
      category: 'cross_trainer',
      purchaseDate: '2026-01-10'
    },
    workoutPlan: { daysPerWeek: 5, primaryFocus: 'chest', difficulty: 'hard' },
    workoutLogs: {
      w3_0_mon_bench_1: { weight: '205', reps: '8', done: true, unit: 'lbs' }
    },
    userProfile: {
      ...createNeutralDefaultGymState(accountAEmail).userProfile,
      name: 'François',
      displayName: 'François',
      email: accountAEmail,
      diet: 'Vegan',
      height: 178,
      heightCm: 178,
      currentWeightLbs: 168.5
    },
    updatedAt: '2026-12-14T18:00:00.000Z',
    last_updated: '2026-12-14T18:00:00.000Z'
  };

  // Persist Account A in its own scoped key, plus simulate leftover legacy shared cache
  const accountAKey = writeScopedGymStateToStorage(storage, accountAState, accountAEmail);
  assert.equal(accountAKey, 'gym_state_bergeret.francois@gmail.com');
  storage.setItem('bws_vegan_7am_app_v1', serializeStateForPersistence(accountAState));

  // Sign out of Account A
  const liveInMemoryState: Record<string, any> = JSON.parse(JSON.stringify(accountAState));
  const logoutResult = await executeLogoutSessionTermination({
    stateObj: liveInMemoryState,
    liveSessionEmail: accountAEmail,
    localStorageImpl: storage,
    sessionStorageImpl: sessionStore,
    attemptPreLogoutSync: false
  });
  assert.equal(logoutResult.loggedOut, true);
  assert.equal(liveInMemoryState.diet, '');
  assert.equal(liveInMemoryState.gymShoe, null);
  assert.equal(liveInMemoryState.workoutPlan, null);
  assert.equal(storage.getItem('bws_vegan_7am_app_v1'), null);

  // Guest storage is isolated under `gym_state_guest` with neutral defaults, while Account A's `gym_state_<email>` stays intact
  assert.equal(resolveScopedGymStateStorageKey(null), GUEST_GYM_STATE_STORAGE_KEY);
  const preservedAccountA = readScopedGymStateFromStorage(storage, accountAEmail);
  assert.ok(preservedAccountA);
  assert.equal(preservedAccountA.diet, 'Vegan');
  assert.equal(preservedAccountA.gymShoe.model, 'Metcon 9');

  // Now sign into brand-new Account B in the same browser: scoped storage read for Account B must be null
  const cachedForAccountB = readScopedGymStateFromStorage(storage, accountBEmail);
  assert.equal(cachedForAccountB, null);

  // Even if an abrupt account switch happened while `accountAState` was still in memory, reconciliation & transition reset discard Account A completely
  const staleMemoryCopy = JSON.parse(JSON.stringify(accountAState));
  const reconciledAccountB = reconcileGuestAndCloudStateByUpdatedAt({
    sessionUser: { email: accountBEmail, user_metadata: { given_name: 'Jordan' } },
    localState: staleMemoryCopy,
    wasGuestSession: true,
    cloudPayload: {
      configured: true,
      ok: true,
      data: null,
      updatedAt: null
    }
  });

  assert.equal(reconciledAccountB.winner, 'clean_new_account');
  assert.equal(reconciledAccountB.shouldPushToCloud, false);
  assert.equal(reconciledAccountB.requiresOnboarding, true);
  assert.equal(reconciledAccountB.reconciledState.userProfile.email, accountBEmail);
  assert.equal(reconciledAccountB.reconciledState.userProfile.name, '');
  assert.equal(reconciledAccountB.reconciledState.userProfile.heightCm, null);
  assert.equal(reconciledAccountB.reconciledState.diet, '');
  assert.equal(reconciledAccountB.reconciledState.baseDiet, '');
  assert.equal(reconciledAccountB.reconciledState.selectedDiet, '');
  assert.equal(reconciledAccountB.reconciledState.gymShoe, null);
  assert.equal(reconciledAccountB.reconciledState.workoutPlan, null);
  assert.deepEqual(reconciledAccountB.reconciledState.workoutLogs, {});
  assert.equal(reconciledAccountB.reconciledState.onboardingCompleted, false);

  const serializedAccountBPayload = serializeStateForPersistence(reconciledAccountB.reconciledState);
  assert.equal(serializedAccountBPayload.includes('Vegan'), false);
  assert.equal(serializedAccountBPayload.includes('Metcon 9'), false);
  assert.equal(serializedAccountBPayload.includes('bergeret.francois@gmail.com'), false);
  assert.equal(serializedAccountBPayload.includes('w3_0_mon_bench_1'), false);

  // Also verify in-memory transition helper wipes every Account A field immediately
  const directTransitionTarget = JSON.parse(JSON.stringify(accountAState));
  resetInMemoryStateForAccountTransition(directTransitionTarget, accountBEmail);
  assert.equal(directTransitionTarget.userProfile.email, accountBEmail);
  assert.equal(directTransitionTarget.diet, '');
  assert.equal(directTransitionTarget.gymShoe, null);
  assert.deepEqual(directTransitionTarget.workoutLogs, {});
});

test('(c) Loading an existing populated Supabase row for Account A preserves all data and skips onboarding', () => {
  const existingEmail = 'bergeret.francois@gmail.com';

  // Legacy populated Supabase row (saved before explicit `onboardingCompleted` boolean existed)
  const existingSupabaseRowData: Record<string, any> = {
    currentWeek: 3,
    selectedWeek: 3,
    maxUnlockedWeek: 3,
    selectedDayIndex: 2,
    diet: 'Vegan',
    baseDiet: 'Vegan',
    selectedDiet: 'Vegan',
    gymShoe: {
      brand: 'Nike',
      model: 'Metcon 9',
      category: 'cross_trainer',
      purchaseDate: '2026-01-10'
    },
    programWizardConfig: {
      daysPerWeek: 5,
      primaryFocus: 'balanced',
      difficulty: 'medium',
      baseDiet: 'Vegan',
      intolerances: []
    },
    workoutLogs: {
      w1_0_mon_bench_1: { weight: '185', reps: '8', done: true, unit: 'lbs' },
      w3_2_wed_squat_1: { weight: '225', reps: '6', done: true, unit: 'lbs' }
    },
    checkedMeals: {
      w3_2_breakfast: true
    },
    userProfile: {
      name: 'François',
      displayName: 'François',
      email: existingEmail,
      diet: 'Vegan',
      height: 178,
      heightCm: 178,
      currentWeightLbs: 168.5
    },
    updatedAt: '2026-12-14T20:30:00.000Z',
    last_updated: '2026-12-14T20:30:00.000Z'
  };

  assert.equal(inferOnboardingCompletedFromCloudState(existingSupabaseRowData), true);

  const neutralBootState = createNeutralDefaultGymState(existingEmail);
  const reconciled = reconcileGuestAndCloudStateByUpdatedAt({
    sessionUser: { email: existingEmail, user_metadata: { given_name: 'François' } },
    localState: neutralBootState,
    wasGuestSession: false,
    cloudPayload: {
      configured: true,
      ok: true,
      id: `user_${existingEmail}`,
      updatedAt: '2026-12-14T20:30:00.000Z',
      last_updated: '2026-12-14T20:30:00.000Z',
      data: existingSupabaseRowData
    }
  });

  assert.equal(reconciled.winner, 'cloud');
  assert.equal(reconciled.shouldPushToCloud, false);
  assert.equal(reconciled.requiresOnboarding, false);
  assert.equal(reconciled.reconciledState.onboardingCompleted, true);
  assert.equal(shouldTriggerNewUserOnboarding(reconciled.reconciledState, true), false);

  // All personal data on the existing account is 100% preserved
  assert.equal(reconciled.reconciledState.diet, 'Vegan');
  assert.equal(reconciled.reconciledState.baseDiet, 'Vegan');
  assert.deepEqual(reconciled.reconciledState.gymShoe, existingSupabaseRowData.gymShoe);
  assert.equal(reconciled.reconciledState.userProfile.displayName, 'François');
  assert.equal(reconciled.reconciledState.userProfile.heightCm, 178);
  assert.equal(reconciled.reconciledState.currentWeek, 3);
  assert.equal(
    reconciled.reconciledState.workoutLogs.w3_2_wed_squat_1.weight,
    '225'
  );
  assert.equal(reconciled.reconciledState.checkedMeals.w3_2_breakfast, true);
});
