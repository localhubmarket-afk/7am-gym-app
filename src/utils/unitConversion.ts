/**
 * Lossless Metric / Imperial Unit Conversion & Profile Preference Helpers
 *
 * Canonical storage rules:
 * - Height is stored canonically in centimeters (`heightCm` / `height`), with
 *   explicit display preference (`heightUnit` / `heightUnitPreference`: `'cm' | 'ft_in'`).
 * - Body weights (`start`, `current`, `target`) are stored canonically in kilograms
 *   (`startWeightKg`, `currentWeightKg`, `targetWeightKg`) alongside synced legacy
 *   `*WeightLbs` fields (`startWeightLbs`, `currentWeightLbs`, `targetWeightLbs`) so
 *   legacy saved accounts (e.g. `user_bergeret.francois@gmail.com`) never break and
 *   repeated toggling between `kg` and `lbs` causes zero rounding drift.
 */

export const CM_PER_INCH = 2.54;
export const LBS_PER_KG = 2.20462;

export type HeightUnit = 'cm' | 'ft_in';
export type WeightUnit = 'kg' | 'lbs';

export interface FeetInchesValue {
  feet: number;
  inches: number;
}

export interface OnboardingUnitPreferenceState {
  heightUnit: HeightUnit;
  weightUnit: WeightUnit;
  weightUnitManuallyOverridden: boolean;
}

export interface BiometricProfileDisplaySnapshot {
  heightUnit: HeightUnit;
  weightUnit: WeightUnit;
  heightCm: number;
  heightFt: number;
  heightIn: number;
  heightSummary: string;
  startWeight: number;
  currentWeight: number;
  targetWeight: number;
}

export function normalizeHeightUnit(raw: unknown, fallback: HeightUnit = 'cm'): HeightUnit {
  const s = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (s === 'ft_in' || s === 'ft/in' || s === 'ft' || s === 'in' || s === 'imperial') {
    return 'ft_in';
  }
  if (s === 'cm' || s === 'metric') {
    return 'cm';
  }
  return fallback;
}

export function normalizeWeightUnit(raw: unknown, fallback: WeightUnit = 'lbs'): WeightUnit {
  const s = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (s === 'kg' || s === 'kgs' || s === 'metric') {
    return 'kg';
  }
  if (s === 'lbs' || s === 'lb' || s === 'imperial') {
    return 'lbs';
  }
  return fallback;
}

export function roundToPrecision(value: number, step: 0.1 | 0.5 = 0.1): number {
  if (!Number.isFinite(value)) return 0;
  if (step === 0.5) {
    return Math.round(value * 2) / 2;
  }
  return Math.round(value * 10) / 10;
}

/**
 * Converts centimeters to `{ feet, inches }` with `inches` normalized strictly to `0–11`.
 * Example: `178 cm -> { feet: 5, inches: 10 }`, `189 cm -> { feet: 6, inches: 2 }`.
 */
export function cmToFeetInches(cm: number): FeetInchesValue {
  const safeCm = Number.isFinite(cm) && cm > 0 ? cm : 170;
  const totalInches = Math.max(0, Math.round(safeCm / CM_PER_INCH));
  const feet = Math.floor(totalInches / 12);
  const inches = totalInches % 12;
  return { feet, inches };
}

/**
 * Converts `{ feet, inches }` to centimeters (`1 in = 2.54 cm`), carrying any `inches >= 12` cleanly.
 * Example: `(5, 10) -> 178`, `(6, 2) -> 188`.
 */
export function feetInchesToCm(feet: number, inches: number): number {
  const safeFeet = Number.isFinite(feet) ? Math.max(0, Math.floor(feet)) : 0;
  const safeInches = Number.isFinite(inches) ? Math.max(0, inches) : 0;
  const totalInches = safeFeet * 12 + safeInches;
  if (totalInches <= 0) return 0;
  return Math.round(totalInches * CM_PER_INCH);
}

/**
 * Formats height summary string for profile subtitles (e.g. `"178 cm"` or `"5'10\""`).
 */
export function formatHeightSummary(heightCm: number | null | undefined, unit: HeightUnit): string {
  const safeCm =
    typeof heightCm === 'number' && Number.isFinite(heightCm) && heightCm > 0
      ? Math.round(heightCm)
      : 178;
  if (normalizeHeightUnit(unit) === 'ft_in') {
    const { feet, inches } = cmToFeetInches(safeCm);
    return `${feet}'${inches}"`;
  }
  return `${safeCm} cm`;
}

/**
 * Converts pounds to kilograms (`1 kg = 2.20462 lbs`), rounded cleanly to `0.1` (default) or `0.5`.
 * Examples: `172 lbs -> 78`, `135.6 lbs -> 61.5`, `162 lbs -> 73.5`.
 */
export function lbsToKg(lbs: number, step: 0.1 | 0.5 = 0.1): number {
  if (!Number.isFinite(lbs) || lbs <= 0) return 0;
  return roundToPrecision(lbs / LBS_PER_KG, step);
}

/**
 * Converts kilograms to pounds (`1 kg = 2.20462 lbs`), rounded cleanly to `0.1` (default) or `0.5`.
 * Examples: `78 kg -> 172`, `61.5 kg -> 135.6`, `73.5 kg -> 162`.
 */
export function kgToLbs(kg: number, step: 0.1 | 0.5 = 0.1): number {
  if (!Number.isFinite(kg) || kg <= 0) return 0;
  return roundToPrecision(kg * LBS_PER_KG, step);
}

export function convertBodyWeightValue(
  value: number,
  fromUnit: WeightUnit,
  toUnit: WeightUnit,
  step: 0.1 | 0.5 = 0.1
): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  const from = normalizeWeightUnit(fromUnit);
  const to = normalizeWeightUnit(toUnit);
  if (from === to) return roundToPrecision(value, step);
  return to === 'kg' ? lbsToKg(value, step) : kgToLbs(value, step);
}

/**
 * Smart linked pairing during Onboarding Step 1:
 * - Switching Height to `ft_in` auto-switches Weight to `lbs` if not manually overridden.
 * - Switching Height to `cm` auto-switches Weight to `kg` if not manually overridden.
 * - If the user already manually picked a Weight unit, keeps their independent override intact.
 */
export function selectOnboardingHeightUnit(
  prev: OnboardingUnitPreferenceState,
  nextHeightUnit: HeightUnit
): OnboardingUnitPreferenceState {
  const cleanHeight = normalizeHeightUnit(nextHeightUnit);
  if (prev.weightUnitManuallyOverridden) {
    return {
      heightUnit: cleanHeight,
      weightUnit: normalizeWeightUnit(prev.weightUnit),
      weightUnitManuallyOverridden: true
    };
  }
  return {
    heightUnit: cleanHeight,
    weightUnit: cleanHeight === 'ft_in' ? 'lbs' : 'kg',
    weightUnitManuallyOverridden: false
  };
}

/**
 * Manual weight unit override during Onboarding Step 1 (allows mixed units like `cm + lbs` or `ft/in + kg`).
 */
export function selectOnboardingWeightUnit(
  prev: OnboardingUnitPreferenceState,
  nextWeightUnit: WeightUnit
): OnboardingUnitPreferenceState {
  return {
    heightUnit: normalizeHeightUnit(prev.heightUnit),
    weightUnit: normalizeWeightUnit(nextWeightUnit),
    weightUnitManuallyOverridden: true
  };
}

/**
 * Resolves canonical height unit from a user state or profile object.
 */
export function readUserHeightUnit(stateOrProfile?: Record<string, any> | null): HeightUnit {
  if (!stateOrProfile || typeof stateOrProfile !== 'object') return 'cm';
  const prof =
    stateOrProfile.userProfile && typeof stateOrProfile.userProfile === 'object'
      ? stateOrProfile.userProfile
      : stateOrProfile;
  const raw =
    prof.heightUnitPreference ?? prof.heightUnit ?? stateOrProfile.heightUnit ?? 'cm';
  return normalizeHeightUnit(raw, 'cm');
}

/**
 * Resolves canonical weight unit from a user state or profile object.
 */
export function readUserWeightUnit(stateOrProfile?: Record<string, any> | null): WeightUnit {
  if (!stateOrProfile || typeof stateOrProfile !== 'object') return 'lbs';
  const prof =
    stateOrProfile.userProfile && typeof stateOrProfile.userProfile === 'object'
      ? stateOrProfile.userProfile
      : stateOrProfile;
  const raw =
    prof.unitPreference ?? prof.weightUnit ?? stateOrProfile.weightUnit ?? 'lbs';
  return normalizeWeightUnit(raw, 'lbs');
}

/**
 * Synchronizes height & weight unit preferences across `state.userProfile` and `state`
 * so `2. Body & Photos` and `4. Account` always reflect the exact same preferences
 * without mutating canonical metric/imperial measurements (zero drift on toggle).
 */
export function applyUserUnitPreferences(
  stateObj: Record<string, any>,
  patch: { heightUnit?: HeightUnit; weightUnit?: WeightUnit }
): { heightUnit: HeightUnit; weightUnit: WeightUnit } {
  if (!stateObj.userProfile || typeof stateObj.userProfile !== 'object') {
    stateObj.userProfile = {};
  }
  if (patch.heightUnit !== undefined) {
    const cleanHeight = normalizeHeightUnit(patch.heightUnit);
    stateObj.userProfile.heightUnit = cleanHeight;
    stateObj.userProfile.heightUnitPreference = cleanHeight;
    stateObj.heightUnit = cleanHeight;
  }
  if (patch.weightUnit !== undefined) {
    const cleanWeight = normalizeWeightUnit(patch.weightUnit);
    stateObj.userProfile.unitPreference = cleanWeight;
    stateObj.userProfile.weightUnit = cleanWeight;
    stateObj.weightUnit = cleanWeight;
  }
  return {
    heightUnit: readUserHeightUnit(stateObj),
    weightUnit: readUserWeightUnit(stateObj)
  };
}

function resolveCanonicalWeightInUnit(
  kgCandidate: unknown,
  lbsCandidate: unknown,
  targetUnit: WeightUnit,
  fallbackLbs: number
): number {
  const kgNum = Number(kgCandidate);
  const lbsNum = Number(lbsCandidate);
  if (Number.isFinite(kgNum) && kgNum > 0) {
    return targetUnit === 'kg'
      ? roundToPrecision(kgNum, 0.1)
      : kgToLbs(kgNum, 0.1);
  }
  if (Number.isFinite(lbsNum) && lbsNum > 0) {
    return targetUnit === 'kg'
      ? lbsToKg(lbsNum, 0.1)
      : roundToPrecision(lbsNum, 0.1);
  }
  return targetUnit === 'kg'
    ? lbsToKg(fallbackLbs, 0.1)
    : roundToPrecision(fallbackLbs, 0.1);
}

/**
 * Computes exact display values for `BIOMETRIC ATHLETE PROFILE` (`START`, `CURRENT`, `TARGET`, `HEIGHT`)
 * directly from canonical stored values so switching between `cm | ft/in` and `kg | lbs` causes zero drift.
 */
export function resolveBiometricProfileDisplay(
  profile?: Record<string, any> | null,
  options?: {
    latestTrendScaleWeight?: number | null;
    latestTrendUnit?: WeightUnit | null;
    fallbackHeightCm?: number;
    fallbackStartLbs?: number;
    fallbackCurrentLbs?: number;
    fallbackTargetLbs?: number;
  }
): BiometricProfileDisplaySnapshot {
  const p = profile && typeof profile === 'object' ? profile : {};
  const heightUnit = readUserHeightUnit(p);
  const weightUnit = readUserWeightUnit(p);
  const rawHeight = Number(p.heightCm ?? p.height);
  const heightCm =
    Number.isFinite(rawHeight) && rawHeight > 0
      ? Math.round(rawHeight * 10) / 10
      : options?.fallbackHeightCm ?? 178;
  const { feet: heightFt, inches: heightIn } = cmToFeetInches(heightCm);

  const startWeight = resolveCanonicalWeightInUnit(
    p.startWeightKg,
    p.startWeightLbs,
    weightUnit,
    options?.fallbackStartLbs ?? 185.0
  );

  const latestVal = Number(options?.latestTrendScaleWeight);
  const currentWeight =
    Number.isFinite(latestVal) && latestVal > 0
      ? convertBodyWeightValue(
          latestVal,
          normalizeWeightUnit(options?.latestTrendUnit ?? weightUnit),
          weightUnit,
          0.1
        )
      : resolveCanonicalWeightInUnit(
          p.currentWeightKg,
          p.currentWeightLbs,
          weightUnit,
          options?.fallbackCurrentLbs ?? 180.8
        );

  const targetWeight = resolveCanonicalWeightInUnit(
    p.targetWeightKg,
    p.targetWeightLbs,
    weightUnit,
    options?.fallbackTargetLbs ?? 175.0
  );

  return {
    heightUnit,
    weightUnit,
    heightCm,
    heightFt,
    heightIn,
    heightSummary: formatHeightSummary(heightCm, heightUnit),
    startWeight,
    currentWeight,
    targetWeight
  };
}

/**
 * Persists user-edited biometric inputs into canonical metric (`heightCm`, `*WeightKg`)
 * AND synced legacy `*WeightLbs` fields so no downstream chart or legacy field breaks.
 */
export function saveBiometricProfileInputs(
  profile: Record<string, any>,
  inputs: {
    heightUnit?: HeightUnit;
    weightUnit?: WeightUnit;
    startWeight?: number | null;
    currentWeight?: number | null;
    targetWeight?: number | null;
    heightCm?: number | null;
    heightFt?: number | null;
    heightIn?: number | null;
    goalType?: string | null;
  }
): Record<string, any> {
  const activeWeightUnit = normalizeWeightUnit(inputs.weightUnit ?? readUserWeightUnit(profile));
  const activeHeightUnit = normalizeHeightUnit(inputs.heightUnit ?? readUserHeightUnit(profile));

  profile.heightUnit = activeHeightUnit;
  profile.heightUnitPreference = activeHeightUnit;
  profile.unitPreference = activeWeightUnit;
  profile.weightUnit = activeWeightUnit;

  const storeWeightPair = (kgKey: string, lbsKey: string, val: unknown) => {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 0) return;
    if (activeWeightUnit === 'kg') {
      profile[kgKey] = roundToPrecision(n, 0.1);
      profile[lbsKey] = kgToLbs(n, 0.1);
    } else {
      profile[lbsKey] = roundToPrecision(n, 0.1);
      profile[kgKey] = lbsToKg(n, 0.1);
    }
  };

  storeWeightPair('startWeightKg', 'startWeightLbs', inputs.startWeight);
  storeWeightPair('currentWeightKg', 'currentWeightLbs', inputs.currentWeight);
  storeWeightPair('targetWeightKg', 'targetWeightLbs', inputs.targetWeight);

  if (activeHeightUnit === 'ft_in') {
    const ft = Number(inputs.heightFt);
    const inc = Number(inputs.heightIn ?? 0);
    if (Number.isFinite(ft) && ft >= 3 && ft <= 8) {
      const safeIn = Number.isFinite(inc) ? Math.max(0, Math.min(11, Math.round(inc))) : 0;
      const cm = feetInchesToCm(ft, safeIn);
      if (cm >= 100 && cm <= 250) {
        profile.heightCm = cm;
        profile.height = cm;
      }
    }
  } else {
    const cm = Number(inputs.heightCm);
    if (Number.isFinite(cm) && cm >= 100 && cm <= 250) {
      const cleanCm = Math.round(cm * 10) / 10;
      profile.heightCm = cleanCm;
      profile.height = cleanCm;
    }
  }

  if (typeof inputs.goalType === 'string' && inputs.goalType.trim()) {
    profile.goalType = inputs.goalType.trim();
  }

  return profile;
}
