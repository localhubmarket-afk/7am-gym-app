/**
 * Phase 2: AI Image Verification Gatekeeper & Isolated Machine Variant Progression Engine
 *
 * Builds directly on Phase 1 (`parentChildMachineSchema.ts`) to support:
 * 1. Biomechanical AI Image Verification Gatekeeping:
 *    - Validates uploaded equipment photos against the Parent Slot's movement pattern & target muscle.
 *    - Blocks invalid non-equipment images (`invalid_image`).
 *    - Flags cross-muscle mismatches (`mismatch_warning`) and blocks silent activation unless
 *      the user explicitly exercises manual override (`forceManualOverride: true`, AGENTS.md Rule #4).
 *    - Creates or reconnects an isolated Child Variant (`var_<exId>__<machineSlug>`) under the
 *      Parent Slot without altering the Default Child Variant's `machinePhoto`, `videoUrl`, or logs.
 * 2. Strict Isolated Machine Progression:
 *    - Computes next-session suggested weight and target reps strictly from historical sets bound
 *      to `childVariantId` (never `parentSlotId` and never sibling variants).
 *    - Starts newly verified machine variants in `cold_start_calibration` (`suggestedWeight: null`)
 *      so barbell weights never pollute pin-stack or leverage machine progression.
 */

import { getCuratedMachineByKey } from './dualMediaAndMachineMatching';
import {
  type ChildVariantRecord,
  type ChildVariantSetLog,
  type ParentChildArchitectureState,
  type ParentSlotRecord,
  type VariantEquipmentType,
  type VariantLoadMode,
  assertStrictlyBoundToChildVariant,
  buildCustomChildVariantId,
  buildParentSlotId,
  getIsolatedProgressionForChildVariant
} from './parentChildMachineSchema';

export type VerificationStatus =
  | 'verified'
  | 'mismatch_warning'
  | 'invalid_image'
  | 'low_confidence';

export type VariantVerificationAuditBadge =
  | 'legacy_default'
  | 'ai_verified'
  | 'mismatch_overridden'
  | 'manual_selection';

export interface AiMachineVerificationPayload {
  parentSlotId?: string;
  legacyExerciseId?: string;
  proposedChildVariantId?: string;
  variantSlug?: string;
  isValidGymEquipment: boolean;
  matchesParentSlot: boolean;
  verificationStatus: VerificationStatus;
  confidenceScore: number;
  confidenceLabel?: string;
  matchedCatalogKey?: string;
  machineName: string;
  equipmentType: VariantEquipmentType;
  loadMode: VariantLoadMode;
  detectedMovementPattern: string;
  detectedTargetMuscle: string;
  setupCue?: string;
  verificationMessage: string;
  allowManualOverride?: boolean;
}

export interface VerifiedChildVariantMetadata {
  badge: VariantVerificationAuditBadge;
  verifiedAt: string;
  confidenceScore: number;
  matchesParentSlot: boolean;
  detectedMovementPattern: string;
  detectedTargetMuscle: string;
  setupCue: string;
  verificationMessage: string;
  manualOverrideUsed: boolean;
}

export interface VerifiedChildVariantRecord extends ChildVariantRecord {
  verificationAudit?: VerifiedChildVariantMetadata;
}

export interface ApplyVerifiedMachineResult {
  applied: boolean;
  requiresUserOverrideConfirmation: boolean;
  rejectedInvalidImage: boolean;
  reason: string;
  updatedArch: ParentChildArchitectureState;
  activatedVariant: VerifiedChildVariantRecord | null;
}

function parseRepRangeBounds(prescribedReps: string): { minReps: number; maxReps: number } {
  const clean = String(prescribedReps || '').trim();
  const rangeMatch = /(\d+)\s*[-–]\s*(\d+)/.exec(clean);
  if (rangeMatch) {
    const lo = Math.max(1, parseInt(rangeMatch[1], 10));
    const hi = Math.max(lo, parseInt(rangeMatch[2], 10));
    return { minReps: lo, maxReps: hi };
  }
  const singleMatch = /(\d+)/.exec(clean);
  if (singleMatch) {
    const val = Math.max(1, parseInt(singleMatch[1], 10));
    return { minReps: val, maxReps: val };
  }
  return { minReps: 8, maxReps: 12 };
}

function resolveLoadStepIncrement(loadMode: VariantLoadMode, unit: 'lbs' | 'kg'): number {
  if (loadMode === 'bodyweight') return 0;
  if (unit === 'kg') {
    return loadMode === 'dumbbell_pair' ? 2 : 2.5;
  }
  if (loadMode === 'dumbbell_pair') return 5;
  return 5;
}

/**
 * Applies an AI image verification result to a Parent Slot, creating (or reconnecting to)
 * an isolated Child Variant while protecting the Default Child Variant's media and logs.
 */
export function applyAiVerifiedMachineVariantToSlot(
  arch: ParentChildArchitectureState,
  params: {
    parentSlotIdOrExerciseId: string;
    machinePhoto: string;
    fallbackVideoUrl?: string;
    verification: AiMachineVerificationPayload;
    gymLocation?: string;
    forceManualOverride?: boolean;
    nowIso?: string;
  }
): ApplyVerifiedMachineResult {
  const rawTarget = String(params.parentSlotIdOrExerciseId || '').trim();
  const resolvedParentSlotId = arch.parentSlotsById[rawTarget]
    ? rawTarget
    : arch.parentSlotIdByLegacyExerciseId[rawTarget] || buildParentSlotId(rawTarget);

  const slot: ParentSlotRecord | undefined = arch.parentSlotsById[resolvedParentSlotId];
  if (!slot) {
    throw new Error(`Parent Slot "${resolvedParentSlotId}" was not found in parentChildArchitecture.`);
  }

  const v = params.verification;
  const nowIso = params.nowIso || new Date().toISOString();
  const forceOverride = Boolean(params.forceManualOverride);

  // 1. Hard gate: reject non-equipment photos unless user explicitly overrides manually
  if (!v.isValidGymEquipment || v.verificationStatus === 'invalid_image') {
    if (!forceOverride) {
      return {
        applied: false,
        requiresUserOverrideConfirmation: false,
        rejectedInvalidImage: true,
        reason:
          v.verificationMessage ||
          'No gym machine was detected in this photo. Please take a clear photo of the machine.',
        updatedArch: arch,
        activatedVariant: null
      };
    }
  }

  // 2. Biomechanical mismatch gate: require explicit manual override confirmation
  if ((!v.matchesParentSlot || v.verificationStatus === 'mismatch_warning') && !forceOverride) {
    return {
      applied: false,
      requiresUserOverrideConfirmation: true,
      rejectedInvalidImage: false,
      reason:
        v.verificationMessage ||
        `This machine trains ${v.detectedTargetMuscle}, which does not match ${slot.slotName} (${slot.targetMuscle}). Confirm override if you still want to use it.`,
      updatedArch: arch,
      activatedVariant: null
    };
  }

  // 3. Build deterministic non-default Child Variant ID so Default Child Variant is NEVER overwritten
  const slugSource =
    String(v.variantSlug || v.matchedCatalogKey || v.machineName || 'machine_variant')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'machine_variant';
  const safeSlug = slugSource === 'default' ? 'verified_machine' : slugSource;
  const childVariantId = buildCustomChildVariantId(slot.legacyExerciseId, safeSlug);
  assertStrictlyBoundToChildVariant(childVariantId, arch.parentSlotsById);

  const curated = v.matchedCatalogKey ? getCuratedMachineByKey(v.matchedCatalogKey) : null;
  const defaultChild = slot.childVariants[slot.defaultChildVariantId];
  const existingVariant = slot.childVariants[childVariantId] as VerifiedChildVariantRecord | undefined;

  const resolvedVideoUrl =
    (curated && curated.tutorialVideoUrl) ||
    existingVariant?.videoUrl ||
    String(params.fallbackVideoUrl || '').trim() ||
    defaultChild?.videoUrl ||
    'https://youtu.be/WHE90NWlCKI';

  const resolvedPhoto =
    String(params.machinePhoto || '').trim() ||
    existingVariant?.machinePhoto ||
    defaultChild?.machinePhoto ||
    '/assets/machines/chest-shoulder-press.jpg';

  const badge: VariantVerificationAuditBadge =
    !v.matchesParentSlot && forceOverride ? 'mismatch_overridden' : 'ai_verified';

  const nextVariant: VerifiedChildVariantRecord = {
    childVariantId,
    parentSlotId: slot.parentSlotId,
    variantName: String(v.machineName || curated?.machineName || 'Verified Gym Machine').trim(),
    equipmentType: v.equipmentType || 'pin_stack_machine',
    equipmentLabel: String(v.machineName || curated?.shortLabel || 'Gym Machine').trim(),
    loadMode: v.loadMode || curated?.loadMode || 'pin_stack',
    gymLocation: params.gymLocation || existingVariant?.gymLocation || 'default',
    isDefaultVariant: false,
    machinePhoto: resolvedPhoto,
    videoUrl: resolvedVideoUrl,
    media: {
      machinePhoto: resolvedPhoto,
      videoUrl: resolvedVideoUrl,
      originalMediaPreserved: true
    },
    verificationAudit: {
      badge,
      verifiedAt: nowIso,
      confidenceScore: Number.isFinite(v.confidenceScore) ? v.confidenceScore : 0.85,
      matchesParentSlot: Boolean(v.matchesParentSlot),
      detectedMovementPattern: v.detectedMovementPattern || slot.movementPatternLabel,
      detectedTargetMuscle: v.detectedTargetMuscle || slot.targetMuscle,
      setupCue:
        v.setupCue ||
        curated?.setupCue ||
        'Adjust seat height so handles line up comfortably with your joints.',
      verificationMessage: v.verificationMessage,
      manualOverrideUsed: forceOverride
    },
    createdAt: existingVariant?.createdAt || nowIso,
    updatedAt: nowIso
  };

  const updatedSlot: ParentSlotRecord = {
    ...slot,
    activeChildVariantId: childVariantId,
    childVariants: {
      ...slot.childVariants,
      [childVariantId]: nextVariant
    },
    updatedAt: nowIso
  };

  return {
    applied: true,
    requiresUserOverrideConfirmation: false,
    rejectedInvalidImage: false,
    reason: v.verificationMessage || `Activated ${nextVariant.variantName}.`,
    updatedArch: {
      ...arch,
      parentSlotsById: {
        ...arch.parentSlotsById,
        [slot.parentSlotId]: updatedSlot
      }
    },
    activatedVariant: nextVariant
  };
}

/**
 * Switches the active Child Variant under a Parent Slot without mutating or deleting
 * any sibling Child Variant's media or historical progression logs.
 */
export function switchActiveChildVariantForParentSlot(
  arch: ParentChildArchitectureState,
  parentSlotIdOrExerciseId: string,
  targetChildVariantId: string,
  nowIso: string = new Date().toISOString()
): ParentChildArchitectureState {
  const verifiedChildId = assertStrictlyBoundToChildVariant(
    targetChildVariantId,
    arch.parentSlotsById
  );
  const resolvedParentSlotId = arch.parentSlotsById[parentSlotIdOrExerciseId]
    ? parentSlotIdOrExerciseId
    : arch.parentSlotIdByLegacyExerciseId[parentSlotIdOrExerciseId] ||
      buildParentSlotId(parentSlotIdOrExerciseId);

  const slot = arch.parentSlotsById[resolvedParentSlotId];
  if (!slot) {
    throw new Error(`Parent Slot "${resolvedParentSlotId}" does not exist.`);
  }
  if (!slot.childVariants[verifiedChildId]) {
    throw new Error(
      `Child Variant "${verifiedChildId}" is not registered under Parent Slot "${slot.parentSlotId}".`
    );
  }

  return {
    ...arch,
    parentSlotsById: {
      ...arch.parentSlotsById,
      [slot.parentSlotId]: {
        ...slot,
        activeChildVariantId: verifiedChildId,
        updatedAt: nowIso
      }
    }
  };
}

/**
 * Restores a Parent Slot back to its Default Child Variant while retaining all
 * secondary Child Variants and their isolated historical logs for future sessions.
 */
export function resetParentSlotToDefaultChildVariant(
  arch: ParentChildArchitectureState,
  parentSlotIdOrExerciseId: string,
  nowIso: string = new Date().toISOString()
): ParentChildArchitectureState {
  const resolvedParentSlotId = arch.parentSlotsById[parentSlotIdOrExerciseId]
    ? parentSlotIdOrExerciseId
    : arch.parentSlotIdByLegacyExerciseId[parentSlotIdOrExerciseId] ||
      buildParentSlotId(parentSlotIdOrExerciseId);
  const slot = arch.parentSlotsById[resolvedParentSlotId];
  if (!slot) return arch;
  return switchActiveChildVariantForParentSlot(
    arch,
    slot.parentSlotId,
    slot.defaultChildVariantId,
    nowIso
  );
}

export type IsolatedProgressionDecision =
  | 'cold_start_calibration'
  | 'increase_weight'
  | 'build_reps'
  | 'hold_weight'
  | 'deload_weight';

export interface IsolatedChildVariantProgressionResult {
  childVariantId: string;
  parentSlotId: string;
  variantName: string;
  loadMode: VariantLoadMode;
  hasPriorHistory: boolean;
  priorSessionCount: number;
  lastSessionWeek: number | null;
  lastSessionDayIdx: number | null;
  lastSessionSets: ChildVariantSetLog[];
  suggestedWeight: number | null;
  suggestedReps: number;
  unit: 'lbs' | 'kg';
  decision: IsolatedProgressionDecision;
  explanation: string;
  manualOverrideAllowed: true;
}

/**
 * Computes isolated Double Progression & RIR target numbers strictly for `childVariantId`.
 *
 * - Rejects `parentSlotId` inputs (`slot_*`).
 * - Never reads or mixes logs from sibling Child Variants under the same Parent Slot.
 * - Returns `cold_start_calibration` (`suggestedWeight: null`) when a new machine variant
 *   has zero prior completed sets so barbell loads never bleed into machine stacks.
 */
export function computeIsolatedChildVariantProgression(
  arch: ParentChildArchitectureState,
  params: {
    childVariantId: string;
    currentWeek?: number;
    currentDayIdx?: number;
    preferredUnit?: 'lbs' | 'kg';
  }
): IsolatedChildVariantProgressionResult {
  const verifiedChildId = assertStrictlyBoundToChildVariant(
    params.childVariantId,
    arch.parentSlotsById
  );

  // Locate owning Parent Slot & Child Variant definition
  let owningSlot: ParentSlotRecord | null = null;
  let variantRecord: ChildVariantRecord | null = null;
  for (const slot of Object.values(arch.parentSlotsById)) {
    if (slot.childVariants && slot.childVariants[verifiedChildId]) {
      owningSlot = slot;
      variantRecord = slot.childVariants[verifiedChildId];
      break;
    }
  }
  if (!owningSlot || !variantRecord) {
    throw new Error(`Child Variant "${verifiedChildId}" is not registered under any Parent Slot.`);
  }

  const repBounds = parseRepRangeBounds(owningSlot.prescribedReps);
  const allVariantLogs = getIsolatedProgressionForChildVariant(arch, verifiedChildId).filter(
    (log) => {
      if (!log.done) return false;
      if (params.currentWeek !== undefined && params.currentDayIdx !== undefined) {
        if (log.week > params.currentWeek) return false;
        if (log.week === params.currentWeek && log.dayIdx >= params.currentDayIdx) return false;
      }
      return true;
    }
  );

  const fallbackUnit: 'lbs' | 'kg' = params.preferredUnit === 'kg' ? 'kg' : 'lbs';

  if (allVariantLogs.length === 0) {
    return {
      childVariantId: verifiedChildId,
      parentSlotId: owningSlot.parentSlotId,
      variantName: variantRecord.variantName,
      loadMode: variantRecord.loadMode,
      hasPriorHistory: false,
      priorSessionCount: 0,
      lastSessionWeek: null,
      lastSessionDayIdx: null,
      lastSessionSets: [],
      suggestedWeight: variantRecord.loadMode === 'bodyweight' ? 0 : null,
      suggestedReps: repBounds.minReps,
      unit: fallbackUnit,
      decision: 'cold_start_calibration',
      explanation: `First session on ${variantRecord.variantName}. Pick a comfortable starting weight with + and − for ${repBounds.minReps}–${repBounds.maxReps} reps.`,
      manualOverrideAllowed: true
    };
  }

  // Group strictly isolated logs by `(week, dayIdx)` session and pick the most recent session
  const sessionsMap = new Map<string, ChildVariantSetLog[]>();
  for (const log of allVariantLogs) {
    const key = `w${log.week}_d${log.dayIdx}`;
    const arr = sessionsMap.get(key) || [];
    arr.push(log);
    sessionsMap.set(key, arr);
  }
  const sessionEntries = Array.from(sessionsMap.values()).sort((a, b) => {
    const la = a[0];
    const lb = b[0];
    return lb.week - la.week || lb.dayIdx - la.dayIdx;
  });

  const latestSessionSets = sessionEntries[0].slice().sort((a, b) => a.setNumber - b.setNumber);
  const refSet = latestSessionSets[latestSessionSets.length - 1];
  const unit: 'lbs' | 'kg' = refSet.unit === 'kg' ? 'kg' : 'lbs';
  const lastWeight = Math.max(0, parseFloat(refSet.weight) || 0);
  const stepIncrement = resolveLoadStepIncrement(variantRecord.loadMode, unit);

  const parsedReps = latestSessionSets.map((s) => Math.max(0, parseInt(s.reps, 10) || 0));
  const minLoggedReps = Math.min(...parsedReps);
  const avgRirValues = latestSessionSets
    .map((s) => s.rir)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const lastRir = avgRirValues.length > 0 ? avgRirValues[avgRirValues.length - 1] : null;

  // Bodyweight variant progression (rep progression)
  if (variantRecord.loadMode === 'bodyweight') {
    const nextReps = Math.max(repBounds.minReps, minLoggedReps + 1);
    return {
      childVariantId: verifiedChildId,
      parentSlotId: owningSlot.parentSlotId,
      variantName: variantRecord.variantName,
      loadMode: variantRecord.loadMode,
      hasPriorHistory: true,
      priorSessionCount: sessionEntries.length,
      lastSessionWeek: refSet.week,
      lastSessionDayIdx: refSet.dayIdx,
      lastSessionSets: latestSessionSets,
      suggestedWeight: 0,
      suggestedReps: nextReps,
      unit,
      decision: 'build_reps',
      explanation: `Aim for ${nextReps} reps per set on ${variantRecord.variantName}.`,
      manualOverrideAllowed: true
    };
  }

  // RIR-driven deload protection if last session hit failure below minimum prescribed reps
  if (minLoggedReps < repBounds.minReps && lastRir !== null && lastRir === 0 && lastWeight > stepIncrement) {
    const deloaded = Math.max(0, Math.round((lastWeight - stepIncrement) * 10) / 10);
    return {
      childVariantId: verifiedChildId,
      parentSlotId: owningSlot.parentSlotId,
      variantName: variantRecord.variantName,
      loadMode: variantRecord.loadMode,
      hasPriorHistory: true,
      priorSessionCount: sessionEntries.length,
      lastSessionWeek: refSet.week,
      lastSessionDayIdx: refSet.dayIdx,
      lastSessionSets: latestSessionSets,
      suggestedWeight: deloaded,
      suggestedReps: repBounds.minReps,
      unit,
      decision: 'deload_weight',
      explanation: `Drop slightly to ${deloaded} ${unit} × ${repBounds.minReps} reps on ${variantRecord.variantName} to keep clean form.`,
      manualOverrideAllowed: true
    };
  }

  // Double Progression top-of-range hit across logged sets -> bump weight for this Child Variant ONLY
  const hitTopOfRepRange =
    latestSessionSets.length >= Math.min(2, owningSlot.prescribedSets) &&
    minLoggedReps >= repBounds.maxReps &&
    (lastRir === null || lastRir >= 1);

  if (hitTopOfRepRange) {
    const bumpedWeight = Math.round((lastWeight + stepIncrement) * 10) / 10;
    return {
      childVariantId: verifiedChildId,
      parentSlotId: owningSlot.parentSlotId,
      variantName: variantRecord.variantName,
      loadMode: variantRecord.loadMode,
      hasPriorHistory: true,
      priorSessionCount: sessionEntries.length,
      lastSessionWeek: refSet.week,
      lastSessionDayIdx: refSet.dayIdx,
      lastSessionSets: latestSessionSets,
      suggestedWeight: bumpedWeight,
      suggestedReps: repBounds.minReps,
      unit,
      decision: 'increase_weight',
      explanation: `You hit ${minLoggedReps} reps on ${variantRecord.variantName}! Move up to ${bumpedWeight} ${unit} for ${repBounds.minReps} reps.`,
      manualOverrideAllowed: true
    };
  }

  // Otherwise hold weight on this specific Child Variant and add +1 rep toward top of range
  const targetReps = Math.min(repBounds.maxReps, Math.max(repBounds.minReps, minLoggedReps + 1));
  const decision: IsolatedProgressionDecision =
    targetReps > minLoggedReps ? 'build_reps' : 'hold_weight';

  return {
    childVariantId: verifiedChildId,
    parentSlotId: owningSlot.parentSlotId,
    variantName: variantRecord.variantName,
    loadMode: variantRecord.loadMode,
    hasPriorHistory: true,
    priorSessionCount: sessionEntries.length,
    lastSessionWeek: refSet.week,
    lastSessionDayIdx: refSet.dayIdx,
    lastSessionSets: latestSessionSets,
    suggestedWeight: lastWeight,
    suggestedReps: targetReps,
    unit,
    decision,
    explanation: `Keep ${lastWeight} ${unit} on ${variantRecord.variantName} and aim for ${targetReps} reps.`,
    manualOverrideAllowed: true
  };
}
