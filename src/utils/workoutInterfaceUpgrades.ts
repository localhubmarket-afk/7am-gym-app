/**
 * Neon Max Workout Flow & Smart Logging Engine
 * Pure, unit-tested helpers for:
 * 1. Smart Prompts for Missed Sets (never auto-fills Set 1)
 * 2. Device-Clock-Synced Warm-Up Timer (zero drift via Date.now())
 * 3. Next Exercise Preview Resolver (directly below Warm-Up Timer)
 * 4. Historical Most-Recent Successful Weight Resolver (from synced logs + history)
 * 5. Verified Machine Photo Registry + Offline Built-In SVG Machine Diagram Fallback
 */

export const MISSED_SET_ONE_MODAL_QUESTION =
  'Did you skip set one, or did you forget to log it?';

export interface WorkoutSetLogEntry {
  weight?: string | number;
  reps?: string | number;
  unit?: 'lbs' | 'kg' | string;
  done?: boolean;
  skipped?: boolean;
  updatedAt?: number | string;
  completedAt?: number | string;
  loggedAt?: number | string;
}

export interface MissedSetOneCheckInput {
  setIdx: number;
  setOneEntry?: WorkoutSetLogEntry | null;
  isTargetSetAlreadyDone?: boolean;
}

export interface MissedSetOneCheckResult {
  shouldPrompt: boolean;
  question: string;
  reason: string | null;
}

/**
 * Detects when a user tries to log Set 2 (or later) while Set 1 remains blank/unlogged
 * and has not been explicitly marked skipped. Never auto-fills Set 1.
 */
export function detectMissedSetOneCondition(
  input: MissedSetOneCheckInput
): MissedSetOneCheckResult {
  const setIdx = Number(input.setIdx || 0);
  if (input.isTargetSetAlreadyDone) {
    return { shouldPrompt: false, question: MISSED_SET_ONE_MODAL_QUESTION, reason: null };
  }
  if (!Number.isFinite(setIdx) || setIdx < 2) {
    return { shouldPrompt: false, question: MISSED_SET_ONE_MODAL_QUESTION, reason: null };
  }

  const s1 = input.setOneEntry || null;
  if (s1 && (Boolean(s1.done) || Boolean(s1.skipped))) {
    return { shouldPrompt: false, question: MISSED_SET_ONE_MODAL_QUESTION, reason: null };
  }

  return {
    shouldPrompt: true,
    question: MISSED_SET_ONE_MODAL_QUESTION,
    reason: 'set_one_blank_when_logging_later_set'
  };
}

/**
 * Marks Set 1 explicitly skipped while keeping weight and reps blank (zero auto-fill).
 */
export function buildSkippedSetOneLog(
  existingEntry?: WorkoutSetLogEntry | null,
  unit: 'lbs' | 'kg' = 'lbs',
  nowMs: number = Date.now()
): WorkoutSetLogEntry {
  return {
    weight: '',
    reps: '',
    done: false,
    skipped: true,
    unit: (existingEntry && existingEntry.unit) || unit,
    updatedAt: nowMs
  };
}

/**
 * Checks whether an exercise is completed:
 * Every set must be resolved (done or skipped) and at least one set must be completed.
 */
export function isExerciseResolvedDone(
  entries: Array<WorkoutSetLogEntry | null | undefined>,
  totalSets: number
): boolean {
  if (!Number.isFinite(totalSets) || totalSets <= 0) return false;
  if (!Array.isArray(entries) || entries.length < totalSets) return false;
  let doneCount = 0;
  for (let i = 0; i < totalSets; i++) {
    const entry = entries[i];
    if (!entry || (!entry.done && !entry.skipped)) {
      return false;
    }
    if (entry.done) doneCount += 1;
  }
  return doneCount > 0;
}

export interface DeviceClockWarmupTimerInput {
  nowMs: number;
  startedAtMs: number | null;
  accumulatedMs: number;
  targetDurationSec: number;
  running: boolean;
}

export interface DeviceClockWarmupTimerSnapshot {
  elapsedSec: number;
  remainingSec: number;
  formattedRemaining: string;
  formattedElapsed: string;
  deviceClockText: string;
  progressPercent: number;
  isComplete: boolean;
}

export function formatMmSs(totalSec: number): string {
  const safe = Math.max(0, Math.floor(Number(totalSec) || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatDeviceClock12Hr(nowMs: number): string {
  const d = new Date(Number.isFinite(nowMs) ? nowMs : Date.now());
  let hrs = d.getHours();
  const mins = String(d.getMinutes()).padStart(2, '0');
  const secs = String(d.getSeconds()).padStart(2, '0');
  const suffix = hrs >= 12 ? 'PM' : 'AM';
  hrs = hrs % 12;
  if (hrs === 0) hrs = 12;
  return `${hrs}:${mins}:${secs} ${suffix}`;
}

/**
 * Computes warm-up timer progress anchored directly to the device wall clock (Date.now()).
 * Prevents mobile tab-throttling drift when the screen turns off or changes apps.
 */
export function computeDeviceClockWarmupTimer(
  input: DeviceClockWarmupTimerInput
): DeviceClockWarmupTimerSnapshot {
  const nowMs = Number.isFinite(input.nowMs) ? input.nowMs : Date.now();
  const targetSec = Math.max(60, Math.floor(Number(input.targetDurationSec) || 600));
  const baseMs = Math.max(0, Number(input.accumulatedMs) || 0);
  const activeDeltaMs =
    input.running && typeof input.startedAtMs === 'number' && Number.isFinite(input.startedAtMs)
      ? Math.max(0, nowMs - input.startedAtMs)
      : 0;
  const totalElapsedMs = baseMs + activeDeltaMs;
  const elapsedSec = Math.floor(totalElapsedMs / 1000);
  const remainingSec = Math.max(0, targetSec - elapsedSec);
  const progressPercent = Math.min(100, Math.round((elapsedSec / targetSec) * 100));

  return {
    elapsedSec,
    remainingSec,
    formattedRemaining: formatMmSs(remainingSec),
    formattedElapsed: formatMmSs(elapsedSec),
    deviceClockText: formatDeviceClock12Hr(nowMs),
    progressPercent,
    isComplete: elapsedSec >= targetSec
  };
}

export interface NextExerciseCandidate {
  id: string;
  name: string;
  sets: number;
  isPullup?: boolean;
  isDone?: boolean;
}

export interface NextExercisePreviewInput {
  isRestDay?: boolean;
  hasPullupGroupToday: boolean;
  isPullupGroupDone: boolean;
  pullupGroupName?: string;
  remainingExercises: NextExerciseCandidate[];
}

export interface NextExercisePreviewResult {
  nextExerciseName: string;
  displayText: string;
  isPullupsNext: boolean;
  allDone: boolean;
}

/**
 * Determines the exact next upcoming exercise name displayed directly below the Warm-Up Timer.
 * Follows the unified sequence: Warm-Up -> Pull-Ups Group -> Remaining Exercises.
 */
export function resolveNextExercisePreviewName(
  input: NextExercisePreviewInput
): NextExercisePreviewResult {
  if (input.isRestDay) {
    return {
      nextExerciseName: 'Active Recovery & Mobility',
      displayText: 'Next Exercise: Active Recovery & Mobility',
      isPullupsNext: false,
      allDone: false
    };
  }

  if (input.hasPullupGroupToday && !input.isPullupGroupDone) {
    const pName = String(input.pullupGroupName || 'Overhand Pull-Ups').trim() || 'Overhand Pull-Ups';
    return {
      nextExerciseName: pName,
      displayText: `Next Exercise: ${pName}`,
      isPullupsNext: true,
      allDone: false
    };
  }

  const list = Array.isArray(input.remainingExercises) ? input.remainingExercises : [];
  for (const ex of list) {
    if (ex && !ex.isPullup && !ex.isDone && String(ex.name || '').trim()) {
      const cleanName = String(ex.name).trim();
      return {
        nextExerciseName: cleanName,
        displayText: `Next Exercise: ${cleanName}`,
        isPullupsNext: false,
        allDone: false
      };
    }
  }

  return {
    nextExerciseName: 'All Exercises Complete',
    displayText: 'Next Exercise: All Exercises Complete',
    isPullupsNext: false,
    allDone: true
  };
}

export interface HistoricalWeightLookupInput {
  exerciseId: string;
  canonicalExerciseId?: string | null;
  targetUnit: 'lbs' | 'kg';
  currentWeek?: number;
  currentDayIdx?: number;
  workoutLogs?: Record<string, WorkoutSetLogEntry | undefined> | null;
  exerciseHistory?: Record<string, Array<{
    week?: number;
    dayIdx?: number;
    updatedAt?: number | string;
    completedAt?: number | string;
    sets?: Array<{
      setIdx?: number;
      weight?: string | number;
      reps?: string | number;
      unit?: string;
      done?: boolean;
      skipped?: boolean;
    }>;
  }>> | null;
}

export interface HistoricalWeightResult {
  weight: number;
  formattedWeight: string;
  unit: 'lbs' | 'kg';
  reps: string;
  sourceLabel: string;
  foundInHistory: boolean;
}

function roundGymWeight(value: number, unit: 'lbs' | 'kg'): number {
  const step = unit === 'kg' ? 1.25 : 2.5;
  const rounded = Math.round(value / step) * step;
  return Math.max(step, Number(rounded.toFixed(2)));
}

function convertWeightUnit(
  rawWeight: number,
  fromUnit: string | undefined,
  toUnit: 'lbs' | 'kg'
): number {
  const normFrom = String(fromUnit || toUnit).toLowerCase() === 'kg' ? 'kg' : 'lbs';
  if (normFrom === toUnit) return Number(rawWeight.toFixed(2));
  if (normFrom === 'lbs' && toUnit === 'kg') {
    return roundGymWeight(rawWeight / 2.20462, 'kg');
  }
  return roundGymWeight(rawWeight * 2.20462, 'lbs');
}

function toTimestampMs(raw: number | string | undefined): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) return parsed;
    const num = Number(raw);
    if (Number.isFinite(num)) return num;
  }
  return 0;
}

function parseWorkoutLogKeyParts(key: string): {
  week: number;
  slotOrDay: number;
  exId: string;
  setIdx: number;
} | null {
  // Matches `w2_d5_ai_bonus_mon_bench_1`, `w2_d5_bonus_slot1_mon_bench_1`, `w2_0_mon_bench_1`, `w2_d1_mon_bench_s1`, and legacy `0_mon_bench_1`
  const mBonus = /^w(\d+)_d(\d+)_ai_bonus_(.+)_(?:s)?(\d+)$/i.exec(key);
  if (mBonus) {
    return {
      week: parseInt(mBonus[1], 10),
      slotOrDay: parseInt(mBonus[2], 10),
      exId: mBonus[3],
      setIdx: parseInt(mBonus[4], 10)
    };
  }
  const mBonusSlot = /^w(\d+)_d(\d+)_bonus_slot\d+_(.+)_(?:s)?(\d+)$/i.exec(key);
  if (mBonusSlot) {
    return {
      week: parseInt(mBonusSlot[1], 10),
      slotOrDay: parseInt(mBonusSlot[2], 10),
      exId: mBonusSlot[3],
      setIdx: parseInt(mBonusSlot[4], 10)
    };
  }
  const mWeek = /^w(\d+)_(?:d)?(\d+)_(.+)_(?:s)?(\d+)$/i.exec(key);
  if (mWeek) {
    return {
      week: parseInt(mWeek[1], 10),
      slotOrDay: parseInt(mWeek[2], 10),
      exId: mWeek[3],
      setIdx: parseInt(mWeek[4], 10)
    };
  }
  const mLegacy = /^(\d+)_(.+)_(\d+)$/i.exec(key);
  if (mLegacy) {
    return {
      week: 1,
      slotOrDay: parseInt(mLegacy[1], 10),
      exId: mLegacy[2],
      setIdx: parseInt(mLegacy[3], 10)
    };
  }
  return null;
}

function isHistoricalEntryTooHeavy(entry: Record<string, unknown> | null | undefined): boolean {
  if (!entry || typeof entry !== 'object') return false;
  if (entry.tooHeavy === true || entry.rirBucket === '0') return true;
  const text = `${String(entry.feedback || '')} ${String(entry.effort || '')}`.trim();
  return /\b(too[\s_-]*heavy|0\s*rir)\b/i.test(text);
}

/**
 * Queries synced workoutLogs and exerciseHistory (hydrated from Supabase /api/state)
 * for the user's most recent completed session for an exercise across ALL weeks and days
 * (including earlier days in the SAME week) and returns the last working set weight
 * in the user's active unit while respecting explicit "Too Heavy" feedback.
 */
export function resolveMostRecentSuccessfulWeight(
  input: HistoricalWeightLookupInput & {
    exerciseName?: string;
    currentSlotIdx?: number | null;
  }
): HistoricalWeightResult | null {
  const targetExId = String(input.exerciseId || '').trim().toLowerCase();
  const targetCanon = String(input.canonicalExerciseId || '').trim().toLowerCase();
  const targetNormName = String(input.exerciseName || '')
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const targetUnit: 'lbs' | 'kg' = input.targetUnit === 'kg' ? 'kg' : 'lbs';
  const curWeek = Number(input.currentWeek || 0);
  const curDay = typeof input.currentDayIdx === 'number' ? input.currentDayIdx : -1;
  const hasCurSlot = typeof input.currentSlotIdx === 'number' && input.currentSlotIdx >= 0;
  const curSlot = hasCurSlot ? Math.floor(input.currentSlotIdx as number) : -1;

  interface SetRec {
    weight: number;
    reps: string;
    setIdx: number;
    isTooHeavy: boolean;
  }

  interface SessionBucket {
    week: number;
    dayOrSlot: number;
    ts: number;
    sets: SetRec[];
  }

  const isExcludedCurrent = (w: number, d: number): boolean => {
    if (curWeek <= 0 || w !== curWeek) return false;
    if (curDay >= 0 && d === curDay) return true;
    if (hasCurSlot && d === curSlot) return true;
    return false;
  };

  const buckets: Record<string, SessionBucket> = {};

  // 1. Scan flat workoutLogs dictionary (direct Supabase & local logs)
  const logs = input.workoutLogs || {};
  Object.entries(logs).forEach(([logKey, entry]) => {
    if (!entry || typeof entry !== 'object') return;
    const entryRec = entry as Record<string, unknown>;
    if (entry.skipped) return;
    const isCompleted = entry.done === true || (entry.done === undefined && entryRec.isLogged === true);
    if (!isCompleted || entryRec.isLogged === false) return;

    const parts = parseWorkoutLogKeyParts(logKey);
    if (!parts) return;
    const partIdLower = parts.exId.toLowerCase();
    const entryNormName = String(entryRec.exName || '')
      .toLowerCase()
      .replace(/\([^)]*\)/g, ' ')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    const matchesId =
      partIdLower === targetExId ||
      (targetCanon && partIdLower === targetCanon) ||
      (targetExId && partIdLower.endsWith(`_${targetExId}`)) ||
      (targetNormName.length >= 3 && entryNormName === targetNormName);
    if (!matchesId) return;

    if (isExcludedCurrent(parts.week, parts.slotOrDay)) return;

    const parsedW = parseFloat(String(entry.weight ?? ''));
    if (!Number.isFinite(parsedW) || parsedW <= 0) return;
    const converted = convertWeightUnit(parsedW, entry.unit, targetUnit);
    const ts = toTimestampMs(entry.completedAt || entry.loggedAt || entry.updatedAt);
    const bKey = `w${parts.week}_d${parts.slotOrDay}`;
    if (!buckets[bKey]) {
      buckets[bKey] = { week: parts.week, dayOrSlot: parts.slotOrDay, ts, sets: [] };
    } else if (ts > buckets[bKey].ts) {
      buckets[bKey].ts = ts;
    }
    buckets[bKey].sets.push({
      weight: converted,
      reps: String(entry.reps ?? '').trim(),
      setIdx: parts.setIdx,
      isTooHeavy: isHistoricalEntryTooHeavy(entryRec)
    });
  });

  // 2. Scan structured exerciseHistory sessions (synced across weeks & devices)
  const historyMap = input.exerciseHistory || {};
  const historyBuckets = new Set<string>();
  if (targetCanon && Array.isArray(historyMap[targetCanon])) historyBuckets.add(targetCanon);
  if (targetExId && Array.isArray(historyMap[targetExId])) historyBuckets.add(targetExId);
  Object.keys(historyMap).forEach((k) => {
    const kl = k.toLowerCase();
    if (kl === targetCanon || kl === targetExId) historyBuckets.add(k);
  });

  historyBuckets.forEach((bucketKey) => {
    const sessions = historyMap[bucketKey];
    if (!Array.isArray(sessions)) return;
    sessions.forEach((sess) => {
      if (!sess || !Array.isArray(sess.sets)) return;
      const sWeek = Number(sess.week || 0);
      const sDay = typeof sess.dayIdx === 'number' ? sess.dayIdx : 0;
      if (isExcludedCurrent(sWeek, sDay)) return;
      const bKey = `w${sWeek}_d${sDay}`;
      if (buckets[bKey] && buckets[bKey].sets.length > 0) return;

      const sessTs = toTimestampMs(sess.completedAt || sess.updatedAt);
      const validSets: SetRec[] = [];
      sess.sets.forEach((st, idx) => {
        if (!st || st.skipped || st.done === false) return;
        const parsedW = parseFloat(String(st.weight ?? ''));
        if (!Number.isFinite(parsedW) || parsedW <= 0) return;
        const converted = convertWeightUnit(parsedW, st.unit, targetUnit);
        validSets.push({
          weight: converted,
          reps: String(st.reps ?? '').trim(),
          setIdx: Number(st.setIdx || idx + 1),
          isTooHeavy: isHistoricalEntryTooHeavy(st as Record<string, unknown>)
        });
      });
      if (validSets.length > 0) {
        buckets[bKey] = { week: sWeek, dayOrSlot: sDay, ts: sessTs, sets: validSets };
      }
    });
  });

  const allSessions = Object.values(buckets).filter((b) => b.sets.length > 0);
  if (allSessions.length === 0) return null;

  const isStrictlyPrior = (s: SessionBucket): boolean =>
    curWeek <= 0 || s.week < curWeek || (s.week === curWeek && (curDay < 0 || s.dayOrSlot < curDay));

  const timestamped = allSessions
    .filter((s) => s.ts > 0)
    .slice()
    .sort((a, b) => {
      if (b.ts !== a.ts) return b.ts - a.ts;
      const priorDiff = (isStrictlyPrior(b) ? 1 : 0) - (isStrictlyPrior(a) ? 1 : 0);
      if (priorDiff !== 0) return priorDiff;
      if (b.week !== a.week) return b.week - a.week;
      return b.dayOrSlot - a.dayOrSlot;
    });

  const untimestampedAll = allSessions.filter((s) => s.ts <= 0);
  const untimestampedPrior = untimestampedAll
    .filter((s) => isStrictlyPrior(s))
    .slice()
    .sort((a, b) => (b.week !== a.week ? b.week - a.week : b.dayOrSlot - a.dayOrSlot));

  const bestTs = timestamped[0] || null;
  const bestUnts = untimestampedPrior[0] || null;
  let bestSession: SessionBucket | null = null;
  if (bestTs && bestUnts) {
    if (
      bestUnts.week > bestTs.week ||
      (bestUnts.week === bestTs.week && isStrictlyPrior(bestTs) && bestUnts.dayOrSlot > bestTs.dayOrSlot)
    ) {
      bestSession = bestUnts;
    } else {
      bestSession = bestTs;
    }
  } else {
    bestSession =
      bestTs ||
      bestUnts ||
      untimestampedAll.slice().sort((a, b) => (b.week !== a.week ? b.week - a.week : b.dayOrSlot - a.dayOrSlot))[0] ||
      null;
  }

  if (!bestSession) return null;
  bestSession.sets.sort((a, b) => a.setIdx - b.setIdx);
  let chosen = bestSession.sets[bestSession.sets.length - 1];
  if (chosen.isTooHeavy) {
    for (let i = bestSession.sets.length - 1; i >= 0; i--) {
      if (!bestSession.sets[i].isTooHeavy && bestSession.sets[i].weight < chosen.weight) {
        chosen = bestSession.sets[i];
        break;
      }
    }
  }

  const sourceLabel =
    bestSession.week > 0
      ? `Wk ${bestSession.week} • Day ${bestSession.dayOrSlot + 1}`
      : 'Last Session';

  return {
    weight: chosen.weight,
    formattedWeight: String(chosen.weight),
    unit: targetUnit,
    reps: chosen.reps,
    sourceLabel,
    foundInHistory: true
  };
}

export type VerifiedMachinePhotoFamily =
  | 'barbell_rack'
  | 'cable_pulldown'
  | 'leg_machine'
  | 'press_machine'
  | 'pullup_station'
  | 'resistance_bands';

export type MachineEquipmentFamily =
  | VerifiedMachinePhotoFamily
  | 'hip_thrust_illustration'
  | 'thruster_illustration'
  | 'cable_pulley_illustration'
  | 'free_weight_illustration'
  | 'bodyweight_core_illustration';

export const MACHINE_PHOTO_PATHS: Record<VerifiedMachinePhotoFamily, string> = {
  barbell_rack: '/assets/machines/barbell-bench-rack.jpg',
  cable_pulldown: '/assets/machines/cable-lat-pulldown.jpg',
  leg_machine: '/assets/machines/seated-leg-press-curl.jpg',
  press_machine: '/assets/machines/chest-shoulder-press.jpg',
  pullup_station: '/assets/machines/pullup-bar-station.jpg',
  resistance_bands: '/assets/machines/resistance-bands.jpg'
};

export interface MachinePhotoAsset {
  family: MachineEquipmentFamily;
  photoUrl: string | null;
  hasExactPhotoMatch: boolean;
  offlineSvgFallback: string;
  alt: string;
  caption: string;
}

function escapeXmlAttr(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isVerifiedMachinePhotoFamily(
  family: MachineEquipmentFamily
): family is VerifiedMachinePhotoFamily {
  return Object.prototype.hasOwnProperty.call(MACHINE_PHOTO_PATHS, family);
}

/**
 * Generates a crisp, high-contrast built-in offline SVG diagram data URI.
 * Automatically displayed when an exercise uses a clean custom illustration
 * (to avoid mismatched machine photos) or if the user is offline.
 */
export function buildOfflineMachineDiagramDataUri(
  family: MachineEquipmentFamily,
  label: string
): string {
  const safeTitle = escapeXmlAttr(String(label || 'Exercise Setup').slice(0, 38));
  let iconPaths = '';
  let subtitleText = 'OFFLINE MACHINE DIAGRAM';

  if (family === 'barbell_rack') {
    iconPaths = `
      <line x1="90" y1="44" x2="90" y2="178" stroke="#94a3b8" stroke-width="6" stroke-linecap="round"/>
      <line x1="230" y1="44" x2="230" y2="178" stroke="#94a3b8" stroke-width="6" stroke-linecap="round"/>
      <line x1="58" y1="88" x2="262" y2="88" stroke="#38bdf8" stroke-width="7" stroke-linecap="round"/>
      <rect x="64" y="64" width="16" height="48" rx="4" fill="#10b981"/>
      <rect x="240" y="64" width="16" height="48" rx="4" fill="#10b981"/>
      <rect x="112" y="138" width="96" height="16" rx="6" fill="#e2e8f0"/>
      <line x1="126" y1="154" x2="120" y2="178" stroke="#94a3b8" stroke-width="5"/>
      <line x1="194" y1="154" x2="200" y2="178" stroke="#94a3b8" stroke-width="5"/>
    `;
  } else if (family === 'cable_pulldown') {
    iconPaths = `
      <rect x="126" y="44" width="68" height="132" rx="8" fill="#1e293b" stroke="#64748b" stroke-width="4"/>
      <rect x="140" y="96" width="40" height="66" rx="4" fill="#334155" stroke="#38bdf8" stroke-width="2"/>
      <circle cx="160" cy="122" r="5" fill="#fbbf24"/>
      <line x1="160" y1="54" x2="160" y2="86" stroke="#38bdf8" stroke-width="4"/>
      <path d="M98 76 L160 66 L222 76" fill="none" stroke="#10b981" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="136" y="168" width="48" height="12" rx="4" fill="#e2e8f0"/>
    `;
  } else if (family === 'leg_machine') {
    iconPaths = `
      <path d="M104 68 L118 134 L178 134" fill="none" stroke="#e2e8f0" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
      <line x1="172" y1="134" x2="196" y2="174" stroke="#38bdf8" stroke-width="7" stroke-linecap="round"/>
      <circle cx="202" cy="166" r="12" fill="#10b981"/>
      <rect x="218" y="62" width="42" height="114" rx="6" fill="#1e293b" stroke="#64748b" stroke-width="4"/>
      <circle cx="239" cy="112" r="5" fill="#fbbf24"/>
    `;
  } else if (family === 'pullup_station') {
    iconPaths = `
      <line x1="94" y1="56" x2="94" y2="178" stroke="#94a3b8" stroke-width="6" stroke-linecap="round"/>
      <line x1="226" y1="56" x2="226" y2="178" stroke="#94a3b8" stroke-width="6" stroke-linecap="round"/>
      <path d="M72 64 L112 52 L208 52 L248 64" fill="none" stroke="#10b981" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="128" y="128" width="64" height="14" rx="5" fill="#38bdf8"/>
      <rect x="142" y="146" width="36" height="32" rx="4" fill="#334155" stroke="#64748b" stroke-width="2"/>
    `;
  } else if (family === 'resistance_bands') {
    iconPaths = `
      <ellipse cx="112" cy="116" rx="44" ry="26" fill="none" stroke="#10b981" stroke-width="11"/>
      <ellipse cx="112" cy="116" rx="44" ry="26" fill="none" stroke="#34d399" stroke-width="3"/>
      <path d="M178 72 C226 62, 250 156, 198 166 C158 172, 152 82, 178 72 Z" fill="none" stroke="#38bdf8" stroke-width="9" stroke-linecap="round"/>
      <path d="M214 68 C258 62, 274 158, 228 168 C194 174, 188 78, 214 68 Z" fill="none" stroke="#fbbf24" stroke-width="7" stroke-linecap="round"/>
    `;
  } else if (family === 'hip_thrust_illustration') {
    subtitleText = 'HIP THRUST SETUP DIAGRAM';
    iconPaths = `
      <rect x="52" y="122" width="54" height="48" rx="6" fill="#334155" stroke="#94a3b8" stroke-width="4"/>
      <line x1="106" y1="126" x2="188" y2="126" stroke="#e2e8f0" stroke-width="10" stroke-linecap="round"/>
      <circle cx="96" cy="110" r="11" fill="#e2e8f0"/>
      <line x1="188" y1="126" x2="218" y2="170" stroke="#38bdf8" stroke-width="9" stroke-linecap="round"/>
      <line x1="212" y1="170" x2="240" y2="170" stroke="#94a3b8" stroke-width="6" stroke-linecap="round"/>
      <circle cx="152" cy="122" r="16" fill="#10b981" stroke="#34d399" stroke-width="3"/>
      <circle cx="152" cy="122" r="5" fill="#0f172a"/>
      <path d="M152 94 L152 64 M142 74 L152 62 L162 74" fill="none" stroke="#fbbf24" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
    `;
  } else if (family === 'thruster_illustration') {
    subtitleText = 'THRUSTER MOVEMENT DIAGRAM';
    iconPaths = `
      <circle cx="160" cy="68" r="11" fill="#e2e8f0"/>
      <line x1="160" y1="80" x2="160" y2="130" stroke="#e2e8f0" stroke-width="8" stroke-linecap="round"/>
      <path d="M160 130 L138 172 M160 130 L182 172" fill="none" stroke="#38bdf8" stroke-width="7" stroke-linecap="round"/>
      <path d="M126 98 L142 94 L160 88 L178 94 L194 98" fill="none" stroke="#10b981" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="108" y="88" width="18" height="20" rx="4" fill="#10b981"/>
      <rect x="194" y="88" width="18" height="20" rx="4" fill="#10b981"/>
      <path d="M116 78 L116 48 M108 56 L116 46 L124 56" fill="none" stroke="#fbbf24" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M204 78 L204 48 M196 56 L204 46 L212 56" fill="none" stroke="#fbbf24" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
    `;
  } else if (family === 'cable_pulley_illustration') {
    subtitleText = 'CABLE PULLEY SETUP DIAGRAM';
    iconPaths = `
      <rect x="86" y="42" width="36" height="136" rx="6" fill="#1e293b" stroke="#64748b" stroke-width="4"/>
      <rect x="94" y="96" width="20" height="62" rx="3" fill="#334155" stroke="#38bdf8" stroke-width="2"/>
      <circle cx="104" cy="118" r="4" fill="#fbbf24"/>
      <circle cx="132" cy="144" r="7" fill="#10b981"/>
      <line x1="104" y1="54" x2="132" y2="144" stroke="#38bdf8" stroke-width="4" stroke-linecap="round"/>
      <line x1="132" y1="144" x2="226" y2="108" stroke="#10b981" stroke-width="5" stroke-linecap="round"/>
      <path d="M216 98 L232 106 L222 120" fill="none" stroke="#fbbf24" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
    `;
  } else if (family === 'free_weight_illustration') {
    subtitleText = 'FREE-WEIGHT SETUP DIAGRAM';
    iconPaths = `
      <rect x="86" y="92" width="22" height="56" rx="5" fill="#10b981"/>
      <rect x="110" y="102" width="14" height="36" rx="4" fill="#34d399"/>
      <line x1="124" y1="120" x2="196" y2="120" stroke="#e2e8f0" stroke-width="10" stroke-linecap="round"/>
      <rect x="196" y="102" width="14" height="36" rx="4" fill="#34d399"/>
      <rect x="212" y="92" width="22" height="56" rx="5" fill="#10b981"/>
    `;
  } else if (family === 'bodyweight_core_illustration') {
    subtitleText = 'BODYWEIGHT & CORE DIAGRAM';
    iconPaths = `
      <rect x="64" y="158" width="192" height="12" rx="6" fill="#334155" stroke="#38bdf8" stroke-width="2"/>
      <circle cx="110" cy="112" r="12" fill="#e2e8f0"/>
      <line x1="122" y1="118" x2="210" y2="132" stroke="#10b981" stroke-width="9" stroke-linecap="round"/>
      <line x1="126" y1="122" x2="116" y2="156" stroke="#38bdf8" stroke-width="7" stroke-linecap="round"/>
      <line x1="210" y1="132" x2="226" y2="156" stroke="#38bdf8" stroke-width="7" stroke-linecap="round"/>
    `;
  } else {
    // press_machine
    iconPaths = `
      <path d="M126 62 L126 146 L176 146" fill="none" stroke="#e2e8f0" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M156 76 L204 106 L186 122" fill="none" stroke="#10b981" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>
      <rect x="210" y="54" width="46" height="122" rx="6" fill="#1e293b" stroke="#64748b" stroke-width="4"/>
      <circle cx="233" cy="108" r="5" fill="#fbbf24"/>
    `;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 240" role="img" aria-label="${safeTitle} setup diagram"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0f172a"/><stop offset="100%" stop-color="#1e293b"/></linearGradient></defs><rect width="320" height="240" rx="16" fill="url(#bg)"/><rect x="12" y="12" width="296" height="216" rx="12" fill="none" stroke="#334155" stroke-width="2"/>${iconPaths}<text x="160" y="206" text-anchor="middle" fill="#f8fafc" font-family="system-ui, -apple-system, sans-serif" font-size="13" font-weight="700">${safeTitle}</text><text x="160" y="222" text-anchor="middle" fill="#38bdf8" font-family="system-ui, -apple-system, sans-serif" font-size="10" font-weight="700">${subtitleText}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function inferMachineEquipmentFamily(input: {
  exerciseId?: string;
  exerciseName?: string;
  equipType?: string;
  equipLabel?: string;
  isSwappedMachine?: boolean;
}): MachineEquipmentFamily {
  const combined = [
    input.exerciseId || '',
    input.exerciseName || '',
    input.equipType || '',
    input.equipLabel || ''
  ]
    .join(' ')
    .toLowerCase();

  const isExplicitMachine =
    Boolean(input.isSwappedMachine) ||
    /\b(machine|smith\s+machine|selectorized|plate[- ]loaded|converging|hack\s+squat|leg\s+press|leg\s+ext(ension)?|leg\s+curl|hamstring\s+curl|pec\s+deck|hammer\s+strength|chest\s+press\s+machine|shoulder\s+press\s+machine|incline\s+press\s+machine|row\s+machine|calf\s+machine)\b/i.test(
      combined
    );

  const isExplicitCable = /\b(cable|pulley|lat\s+pulldown|lat_pulldown|face\s+pull|rope\s+pushdown|triceps?\s+pushdown|cable\s+crunch|cable_ab_crunch|cable\s+row|seated\s+cable)\b/i.test(
    combined
  );

  const isFreeWeightBenchOrNotch =
    !isExplicitMachine &&
    !isExplicitCable &&
    /\b(incline_db|flat_db_bench|calf_plate_db|incline\s+bench|adjustable\s+bench|notch\s*\d*|chest[- ]supported(\s+dumbbell)?\s+row)\b/i.test(
      combined
    ) &&
    !/\b(barbell\s+bench|flat\s+barbell\s+bench|incline\s+barbell|barbell_bench|barbell_rack|power\s+rack)\b/i.test(
      combined
    );

  // 1. Resistance Bands
  if (
    /\b(band|banded|mini_band|mini[- ]band|resistance\s+band|pull[- ]?apart|over[- ]and[- ]back)\b/i.test(
      combined
    )
  ) {
    return 'resistance_bands';
  }

  // 2. Pull-Up Station
  if (/\b(pull[- ]?ups?|chin[- ]?ups?|assisted\s+pull|dead\s+hang|pullup_bar)\b/i.test(combined)) {
    return 'pullup_station';
  }

  // 3. Dedicated Hip Thrust / Thruster Guard (NEVER show chest-shoulder-press or seated-leg-press-curl photo)
  if (/\b(hip[\s_-]*thrust|glute[\s_-]*bridge|glute[\s_-]*drive|sat_hip_thrust)\b/i.test(combined)) {
    return 'hip_thrust_illustration';
  }
  if (/\bthruster(s)?\b/i.test(combined)) {
    return 'thruster_illustration';
  }

  // 4. Bodyweight & Core Floor Movements (Prevent cable/press machine photo collisions on Reverse Crunch, Plank, etc.)
  if (
    !isExplicitMachine &&
    !isExplicitCable &&
    /\b(plank|side\s+plank|dead\s+bug|reverse\s+crunch|hanging\s+leg\s+raise|ab\s+wheel|rollout|bird\s+dog|hollow\s+hold|push[- ]?up|dip|burpee|mountain\s+climber|sit[- ]?up|bicycle\s+crunch|bodyweight|floor_mat)\b/i.test(
      combined
    )
  ) {
    return 'bodyweight_core_illustration';
  }

  // 5. Strict Free-Weight & Adjustable Bench Guard (NEVER show pin-loaded machine photo for Incline Bench / Dumbbells / Free Weights)
  if (
    isFreeWeightBenchOrNotch ||
    (!isExplicitMachine &&
      !isExplicitCable &&
      /\b(dumbbell|dumbbells|\bdb\b|kettlebell|\bkb\b|goblet|bulgarian|split\s+squat|lunge|lunges|romanian\s+deadlift|\brdl\b|lateral\s+raise|bicep\s+curl|incline\s+curl|hammer\s+curl|preacher\s+curl|arnold\s+press|skull\s*crusher|farmer|swing|step[- ]?up|flat\s+bench\s*\+|stacked\s+plates)\b/i.test(
        combined
      ))
  ) {
    return 'free_weight_illustration';
  }

  // 6. Verified Seated/Plate Leg Machines ONLY (Strict exact match: Leg Extension, Leg Curl, Leg Press, Hack Squat)
  if (
    /\b(leg\s+ext(ension)?|leg_extension|leg_ext_machine|leg\s+curl|leg_curl|leg_curl_machine|hamstring\s+curl|leg\s+press|leg_press|hack\s+squat)\b/i.test(
      combined
    )
  ) {
    return 'leg_machine';
  }

  // 7. Verified Seated Lat Pulldown Machine ONLY (NEVER match generic "cable", "pulley", Cable Lateral Raise, Face Pull, Cable Fly, or Cable Crunch to Lat Pulldown!)
  if (/\b(lat\s+pulldown|lat_pulldown|pulldown\s+machine)\b/i.test(combined)) {
    return 'cable_pulldown';
  }

  // 7B. Other Cable / Pulley Exercises (Single Cable Pulley, Cable Lateral Raise, Face Pull, Rope Pushdown, Cable Fly, Seated Cable Row, Cable Crunch)
  if (isExplicitCable || /\b(cable|pulley|pushdown|pressdown|face\s+pull)\b/i.test(combined)) {
    return 'cable_pulley_illustration';
  }

  // 8. Verified Barbell Bench / Rack Lifts ONLY
  if (
    !isExplicitMachine &&
    /\b(barbell\s+bench|flat\s+barbell\s+bench|incline\s+barbell|barbell_bench|barbell_rack|barbell_floor|power\s+rack|barbell\s+back\s+squat|back\s+squat|front\s+squat|barbell\s+deadlift|conventional\s+deadlift|barbell\s+overhead\s+press|overhead\s+press|\bohp\b)\b/i.test(
      combined
    )
  ) {
    return 'barbell_rack';
  }

  // 9. Verified Chest / Shoulder Press Machines ONLY (Strictly require explicit press + machine keywords; NEVER catch-all, row, or free-weight bench!)
  if (
    isExplicitMachine &&
    /\b(chest\s+press|shoulder\s+press|incline\s+press|converging\s+press|overhead\s+press\s+machine)\b/i.test(
      combined
    ) &&
    !/\b(dumbbell|dumbbells|\bdb\b|barbell|kettlebell|\bkb\b|notch|incline_db|flat_db_bench|row|fly|pec\s+deck)\b/i.test(
      combined
    )
  ) {
    return 'press_machine';
  }

  // 10. Clean Neutral Fallback (Zero unrelated machine photo)
  return 'free_weight_illustration';
}

/**
 * Resolves a verified local machine photo URL when an exact equipment match exists,
 * or returns `photoUrl: null` with a matching clean SVG setup illustration so an
 * unrelated machine photo is NEVER shown.
 */
export function resolveMachinePhotoAsset(input: {
  exerciseId?: string;
  exerciseName?: string;
  equipType?: string;
  equipLabel?: string;
  isSwappedMachine?: boolean;
}): MachinePhotoAsset {
  const family = inferMachineEquipmentFamily(input);
  const displayLabel =
    String(input.equipLabel || input.exerciseName || 'Exercise Setup').trim() || 'Exercise Setup';
  const hasExactPhotoMatch = isVerifiedMachinePhotoFamily(family);
  return {
    family,
    photoUrl: hasExactPhotoMatch ? MACHINE_PHOTO_PATHS[family] : null,
    hasExactPhotoMatch,
    offlineSvgFallback: buildOfflineMachineDiagramDataUri(family, displayLabel),
    alt: hasExactPhotoMatch
      ? `${displayLabel} setup reference photo`
      : `${displayLabel} setup illustration`,
    caption: displayLabel
  };
}

/**
 * Decides whether the Equipment Reference image block should render.
 * - Verified exact local machine photos render normally.
 * - Free-weight bench / dumbbell / non-machine exercises without an exact verified local
 *   photo suppress the Equipment Reference image card whenever a valid YouTube / tutorial
 *   video is already displayed, preventing misleading machine photos.
 */
export function shouldRenderEquipmentReferenceImageCard(input: {
  resolvedPhoto: Pick<MachinePhotoAsset, 'hasExactPhotoMatch' | 'photoUrl'>;
  hasValidExerciseVideo: boolean;
}): boolean {
  if (input.resolvedPhoto && input.resolvedPhoto.hasExactPhotoMatch && Boolean(input.resolvedPhoto.photoUrl)) {
    return true;
  }
  return !Boolean(input.hasValidExerciseVideo);
}

export interface PinnedTimerDefaultVisibilityInput {
  manualBarExpanded?: boolean | null;
  manualOptionsOpen?: boolean | null;
  timerRunning?: boolean;
}

export interface PinnedTimerDefaultVisibilityResult {
  isTimerBarVisible: boolean;
  isTimerOptionsOpen: boolean;
  timerOptionsToggleLabel: string;
}

/**
 * Fix 3: Main rest timer readout and Start / Pause / Reset controls are visible
 * by default during a workout, while secondary options (presets, -15s/+15s,
 * sound/mute, jump/full-timer links) stay collapsed behind "Timer Options".
 */
export function resolvePinnedTimerDefaultVisibility(
  input: PinnedTimerDefaultVisibilityInput = {}
): PinnedTimerDefaultVisibilityResult {
  const isTimerRunning = Boolean(input.timerRunning);
  const isTimerBarVisible =
    input.manualBarExpanded === false && !isTimerRunning ? false : true;
  const isTimerOptionsOpen = Boolean(input.manualOptionsOpen === true);
  return {
    isTimerBarVisible,
    isTimerOptionsOpen,
    timerOptionsToggleLabel: isTimerOptionsOpen ? 'Timer Options ▴' : 'Timer Options ▾'
  };
}

export interface ActiveDayDefaultVisibilityInput {
  defaultAllHidden?: boolean | null;
  microStartActive?: boolean;
  dayOptionsOpen?: boolean | null;
  exerciseOptionsOpen?: boolean | null;
  cardExplicitState?: 'expanded' | 'collapsed' | null;
  isActiveExercise?: boolean;
}

export interface ActiveDayDefaultVisibilityResult {
  areDayExercisesVisible: boolean;
  singleAccordionMode: boolean;
  isExerciseCardExpanded: boolean;
  areDayOptionsOpen: boolean;
  areExerciseOptionsOpen: boolean;
}

/**
 * Keeps today's full exercise list visible by default (zero "View Full List" gate),
 * with single-exercise accordion behavior: only the active / first incomplete card
 * starts expanded while other exercises render as compact rows, and secondary options
 * stay collapsed behind clean toggles.
 */
export function resolveActiveDayDefaultVisibility(
  input: ActiveDayDefaultVisibilityInput = {}
): ActiveDayDefaultVisibilityResult {
  const areDayExercisesVisible = !Boolean(input.microStartActive);
  let isExerciseCardExpanded = input.isActiveExercise !== false;
  if (input.cardExplicitState === 'collapsed') {
    isExerciseCardExpanded = false;
  } else if (input.cardExplicitState === 'expanded') {
    isExerciseCardExpanded = true;
  } else if (input.defaultAllHidden === true) {
    isExerciseCardExpanded = false;
  }
  return {
    areDayExercisesVisible,
    singleAccordionMode: true,
    isExerciseCardExpanded,
    areDayOptionsOpen: Boolean(input.dayOptionsOpen === true),
    areExerciseOptionsOpen: Boolean(input.exerciseOptionsOpen === true)
  };
}

/**
 * Single-Exercise Accordion: resolves whether a specific exercise card is collapsed.
 * Only ONE exercise card starts expanded by default (the active / first incomplete exercise),
 * and any explicit user toggle overrides that card's state.
 */
export function resolveSingleAccordionCardCollapsed(input: {
  dayIdx: number;
  exId: string;
  activeAccordionExId: string | null;
  cardCollapsedState?: Record<string, 'expanded' | 'collapsed'> | null;
}): boolean {
  const map = input.cardCollapsedState && typeof input.cardCollapsedState === 'object' ? input.cardCollapsedState : {};
  const key = `${input.dayIdx}_${input.exId}`;
  if (map[key] === 'collapsed') return true;
  if (map[key] === 'expanded') return false;
  if (!input.activeAccordionExId) return true;
  return input.exId !== input.activeAccordionExId;
}

/**
 * Single-Exercise Accordion toggle: when opening exercise B, automatically collapses
 * every other exercise on that day so only ONE exercise card is ever expanded at a time.
 */
export function toggleSingleAccordionExercise(input: {
  dayIdx: number;
  exId: string;
  dayExerciseIds: string[];
  currentCollapsed: boolean;
  cardCollapsedState?: Record<string, 'expanded' | 'collapsed'> | null;
}): {
  nextCollapsed: boolean;
  activeFocusedExId: string | null;
  nextCardCollapsedState: Record<string, 'expanded' | 'collapsed'>;
} {
  const nextMap: Record<string, 'expanded' | 'collapsed'> = {
    ...(input.cardCollapsedState && typeof input.cardCollapsedState === 'object' ? input.cardCollapsedState : {})
  };
  const key = `${input.dayIdx}_${input.exId}`;
  const nextCollapsed = !input.currentCollapsed;

  if (!nextCollapsed) {
    // Opening this card -> collapse every sibling card on this day
    const dayPrefix = `${input.dayIdx}_`;
    Object.keys(nextMap).forEach((existingKey) => {
      if (existingKey.startsWith(dayPrefix) && existingKey !== key) {
        nextMap[existingKey] = 'collapsed';
      }
    });
    (Array.isArray(input.dayExerciseIds) ? input.dayExerciseIds : []).forEach((otherId) => {
      if (otherId && otherId !== input.exId) {
        nextMap[`${input.dayIdx}_${otherId}`] = 'collapsed';
      }
    });
    nextMap[key] = 'expanded';
    return {
      nextCollapsed: false,
      activeFocusedExId: input.exId,
      nextCardCollapsedState: nextMap
    };
  }

  nextMap[key] = 'collapsed';
  return {
    nextCollapsed: true,
    activeFocusedExId: null,
    nextCardCollapsedState: nextMap
  };
}

export interface ExplicitWeightLabelInput {
  exerciseId?: string;
  exerciseName?: string;
  equipType?: string;
  equipLabel?: string;
  unit?: string;
  isPinMode?: boolean;
  isBarbell?: boolean;
  isMachine?: boolean;
  machineLoadMode?: 'plate_2sides' | 'pin_stack' | string;
  isUnilateral?: boolean;
  barWeight?: number | null;
  perSideWeight?: number | null;
}

export interface ExplicitWeightLabelResult {
  label: string;
  helperText: string;
  mode: 'pin' | 'barbell_total' | 'dumbbell_per' | 'unilateral_per_side' | 'machine_total' | 'total';
}

/**
 * Identifies selectorized / pin-stack machines (such as Seated Calf Press / Extension Machine,
 * Leg Extension, Leg Curl, Lat Pulldown, and Hip Abduction) that use a single total-weight pin stack
 * and must NEVER display a bilateral `/side × 2` plate split.
 */
export function isSelectorizedPinLoadedMachineName(rawText?: string | null): boolean {
  const text = String(rawText || '').trim().toLowerCase();
  if (!text) return false;
  if (/\b(plate[- ]?loaded|hammer\s+strength|45[°\s]*leg\s+press|angled\s+hack\s+squat|bent[- ]?knee\s+lever\s+calf)\b/i.test(text)) {
    return false;
  }
  return /\b(seated\s+calf\s+press|calf\s+press\s*\/\s*extension|calf\s+extension\s+machine|selectorized|pin[- ]?stack|pin[- ]?loaded|leg\s+ext(ension)?|leg\s+curl|lat\s+pulldown|seated\s+cable|hip\s+abduct|pec\s+deck|chest\s+press\s+machine|shoulder\s+press\s+machine|standing\s+calf\s+raise\s+machine|assisted\s+pull[- ]?up)\b/i.test(
    text
  );
}

/**
 * Resolves explicit, equipment-aware weight stepper labels that match existing
 * tonnage math 100% (without altering stored set weights):
 * - Barbell -> TOTAL WEIGHT (LBS) + "45 bar + X/side" helper
 * - Dumbbell -> PER DUMBBELL (LBS)
 * - Single-arm cable / unilateral -> PER SIDE (LBS)
 * - Explicitly bilateral plate-loaded machines -> TOTAL WEIGHT (LBS) + "X/side × 2" helper
 * - Selectorized / pin-loaded machines (including Seated Calf Press / Extension Machine) -> clean TOTAL WEIGHT (LBS) with zero `/side` split
 */
export function resolveExplicitWeightInputLabel(
  input: ExplicitWeightLabelInput
): ExplicitWeightLabelResult {
  const unitClean = String(input.unit || 'lbs').trim().toUpperCase() === 'KG' ? 'KG' : 'LBS';
  const unitLower = unitClean.toLowerCase();

  if (input.isPinMode) {
    return {
      label: 'PIN / PLATE #',
      helperText: '',
      mode: 'pin'
    };
  }

  const combined = [
    input.exerciseId || '',
    input.exerciseName || '',
    input.equipType || '',
    input.equipLabel || ''
  ]
    .join(' ')
    .toLowerCase();

  const isSelectorizedMachine =
    input.machineLoadMode === 'pin_stack' ||
    isSelectorizedPinLoadedMachineName(combined);

  if (input.isMachine && isSelectorizedMachine) {
    return {
      label: `TOTAL WEIGHT (${unitClean})`,
      helperText: '',
      mode: 'machine_total'
    };
  }

  const isExplicitBilateralPlateLoadedMachine = Boolean(
    input.isMachine &&
      input.machineLoadMode === 'plate_2sides' &&
      !isSelectorizedMachine
  );
  if (isExplicitBilateralPlateLoadedMachine) {
    const perSide =
      typeof input.perSideWeight === 'number' && Number.isFinite(input.perSideWeight) && input.perSideWeight >= 0
        ? input.perSideWeight
        : null;
    return {
      label: `TOTAL WEIGHT (${unitClean})`,
      helperText: perSide !== null ? `${perSide} ${unitLower}/side × 2` : 'both sides combined',
      mode: 'machine_total'
    };
  }

  if (input.isMachine) {
    return {
      label: `TOTAL WEIGHT (${unitClean})`,
      helperText: '',
      mode: 'machine_total'
    };
  }

  const isBarbellLift =
    Boolean(input.isBarbell && !input.isMachine) ||
    (!input.isMachine &&
      /\b(barbell|barbell_bench|barbell_rack|barbell_floor|hip_thrust|sat_hip_thrust|mon_bench|mon_ohp|tue_squat|sat_deadlift)\b/i.test(
        combined
      ) &&
      !/\b(dumbbell|dumbbells|\bdb\b)\b/i.test(combined));

  if (isBarbellLift) {
    const barW =
      typeof input.barWeight === 'number' && Number.isFinite(input.barWeight) && input.barWeight > 0
        ? input.barWeight
        : unitClean === 'KG'
          ? 20
          : 45;
    const perSide =
      typeof input.perSideWeight === 'number' && Number.isFinite(input.perSideWeight) && input.perSideWeight >= 0
        ? input.perSideWeight
        : null;
    return {
      label: `TOTAL WEIGHT (${unitClean})`,
      helperText: perSide !== null ? `${barW} bar + ${perSide}/side` : `${barW} ${unitLower} bar + plates`,
      mode: 'barbell_total'
    };
  }

  const isDumbbellLift =
    !input.isMachine &&
    /\b(dumbbell|dumbbells|\bdb\b|incline_db|flat_db_bench|calf_plate_db)\b/i.test(combined);
  if (isDumbbellLift) {
    return {
      label: `PER DUMBBELL (${unitClean})`,
      helperText: '',
      mode: 'dumbbell_per'
    };
  }

  const isSingleArmCableOrUnilateral =
    Boolean(input.isUnilateral) ||
    /\b(single\s*arm|one\s*arm|single[- ]cable|cable_single|cable\s+lateral|mon_lat_raise|unilateral|per\s+side|single\s+leg|dual\s+cable)\b/i.test(
      combined
    );
  if (isSingleArmCableOrUnilateral) {
    return {
      label: `PER SIDE (${unitClean})`,
      helperText: '',
      mode: 'unilateral_per_side'
    };
  }

  return {
    label: `TOTAL WEIGHT (${unitClean})`,
    helperText: '',
    mode: 'total'
  };
}

export interface MachinePhotoValidationReport {
  passed: boolean;
  checkedCount: number;
  brokenItems: Array<{ exerciseId: string; reason: string }>;
}

/**
 * Content Validation QA helper ensuring every exercise resolves either to a verified
 * local machine photo URL (when an exact match exists) or to a clean null photoUrl +
 * offline-safe SVG diagram illustration (zero broken links and zero mismatched photos).
 */
export function validateMachinePhotoRegistry(
  exercises: Array<{ id: string; name: string; equipType?: string; equipLabel?: string }>
): MachinePhotoValidationReport {
  const brokenItems: Array<{ exerciseId: string; reason: string }> = [];
  const list = Array.isArray(exercises) ? exercises : [];

  list.forEach((ex) => {
    const asset = resolveMachinePhotoAsset({
      exerciseId: ex.id,
      exerciseName: ex.name,
      equipType: ex.equipType,
      equipLabel: ex.equipLabel
    });
    if (asset.hasExactPhotoMatch) {
      if (!asset.photoUrl || !asset.photoUrl.startsWith('/assets/machines/') || !asset.photoUrl.endsWith('.jpg')) {
        brokenItems.push({ exerciseId: ex.id, reason: `Invalid machine photo URL: ${asset.photoUrl}` });
      }
    } else if (asset.photoUrl !== null) {
      brokenItems.push({
        exerciseId: ex.id,
        reason: `Expected null photoUrl for non-machine fallback, received: ${asset.photoUrl}`
      });
    }
    if (!asset.offlineSvgFallback || !asset.offlineSvgFallback.startsWith('data:image/svg+xml')) {
      brokenItems.push({ exerciseId: ex.id, reason: 'Missing offline SVG diagram fallback.' });
    }
    if (!asset.alt || asset.alt.trim().length < 5) {
      brokenItems.push({ exerciseId: ex.id, reason: 'Missing descriptive alt text.' });
    }
  });

  return {
    passed: brokenItems.length === 0 && list.length > 0,
    checkedCount: list.length,
    brokenItems
  };
}
