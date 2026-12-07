// Phase 2: AI Image Verification & Biomechanical Parent-Slot Alignment Engine
// Pure ESM module shared by /api/verify-machine and /api/gemini.

import { DEFAULT_PARENT_SLOT_REGISTRY } from './parentChildMigration.js';

export const ALLOWED_EQUIPMENT_TYPES = [
  'barbell',
  'dumbbell',
  'pin_stack_machine',
  'plate_loaded_machine',
  'cable_machine',
  'smith_machine',
  'bodyweight',
  'resistance_band',
  'cardio_machine'
];

export const ALLOWED_LOAD_MODES = [
  'barbell_plates',
  'dumbbell_pair',
  'pin_stack',
  'plate_2sides',
  'cable_stack',
  'bodyweight'
];

export const ALLOWED_VERIFICATION_STATUSES = [
  'verified',
  'mismatch_warning',
  'invalid_image',
  'low_confidence'
];

export const MACHINE_VERIFICATION_SYSTEM_INSTRUCTION = [
  'You are a biomechanics and gym equipment computer-vision verifier for an accessible strength training app.',
  'Given a user photo and a target Parent Slot (movement pattern + primary target muscle, e.g., Hip Thrust / Glutes):',
  '1. Determine whether the image clearly shows real gym or resistance exercise equipment (isValidGymEquipment). If it shows a selfie, food, empty floor, locker, or unreadable blur, set isValidGymEquipment=false.',
  '2. Identify the exact machine or station (machineName, equipmentType, loadMode) and its biomechanical movement pattern (detectedMovementPattern) and primary muscle trained (detectedTargetMuscle).',
  '3. Compare the detected machine against the Parent Slot movement pattern and target muscle:',
  '   - Set matchesParentSlot=true ONLY if the machine biomechanically trains the same primary muscle group or movement family (for example: Nautilus Glute Drive, Hip Thrust Machine, or Smith Machine Hip Thrust matches Hip Thrust / Glutes; Seated Chest Press matches Horizontal Chest Press / Chest).',
  '   - Set matchesParentSlot=false if the machine trains a different body region or movement pattern (for example: Lat Pulldown or Leg Extension photographed under Hip Thrust / Glutes).',
  '4. Write verificationMessage and setupCue in clear Grade 6-8 plain English (under 22 words each, zero medical jargon).'
].join('\n');

export function buildGeminiMachineVerificationResponseSchema(Type) {
  return {
    type: Type.OBJECT,
    properties: {
      isValidGymEquipment: {
        type: Type.BOOLEAN,
        description: 'True only if the photo clearly depicts gym or exercise equipment.'
      },
      matchesParentSlot: {
        type: Type.BOOLEAN,
        description: 'True only if the detected machine trains the Parent Slot movement pattern and target muscle.'
      },
      matchedCatalogKey: {
        type: Type.STRING,
        description: 'Closest catalogKey from candidateMachines if applicable, otherwise empty string.'
      },
      machineName: {
        type: Type.STRING,
        description: 'Specific machine or equipment name, e.g. Plate-Loaded Glute Drive Machine.'
      },
      equipmentType: {
        type: Type.STRING,
        enum: ALLOWED_EQUIPMENT_TYPES
      },
      loadMode: {
        type: Type.STRING,
        enum: ALLOWED_LOAD_MODES
      },
      detectedMovementPattern: {
        type: Type.STRING,
        description: 'Detected movement pattern label, e.g. Hip Thrust / Glute Bridge or Vertical Pull.'
      },
      detectedTargetMuscle: {
        type: Type.STRING,
        description: 'Primary target muscle trained by the photographed machine, e.g. Glutes or Lats.'
      },
      confidenceScore: {
        type: Type.NUMBER,
        description: 'Confidence score from 0.0 to 1.0.'
      },
      setupCue: {
        type: Type.STRING,
        description: 'One short Grade 6-8 setup cue under 20 words.'
      },
      verificationMessage: {
        type: Type.STRING,
        description: 'One short Grade 6-8 sentence explaining why the machine matched or mismatched the Parent Slot.'
      }
    },
    required: [
      'isValidGymEquipment',
      'matchesParentSlot',
      'matchedCatalogKey',
      'machineName',
      'equipmentType',
      'loadMode',
      'detectedMovementPattern',
      'detectedTargetMuscle',
      'confidenceScore',
      'setupCue',
      'verificationMessage'
    ]
  };
}

function cleanSlug(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

const MUSCLE_FAMILY_BUCKETS = [
  { bucket: 'glutes_posterior', regex: /\b(glute|hip\s*thrust|glute\s*bridge|glute\s*drive|abduct)\b/i },
  { bucket: 'hamstrings_hinge', regex: /\b(hamstring|leg\s*curl|rdl|romanian|deadlift|posterior\s*chain)\b/i },
  { bucket: 'quads_squat', regex: /\b(quad|squat|leg\s*press|hack|leg\s*ext|lunge|split\s*squat)\b/i },
  { bucket: 'calves', regex: /\b(calf|calves|gastrocnemius|soleus|plantarflex)\b/i },
  { bucket: 'chest_push', regex: /\b(chest|pec|bench|incline\s*press|fly|flye)\b/i },
  { bucket: 'shoulders', regex: /\b(shoulder|deltoid|delt|overhead\s*press|ohp|lateral\s*raise|face\s*pull)\b/i },
  { bucket: 'back_pull', regex: /\b(lat|lats|upper\s*back|mid\s*back|pulldown|pull[- ]?up|row|rhomboid|trap)\b/i },
  { bucket: 'biceps', regex: /\b(bicep|brachialis|hammer\s*curl|preacher|curl)\b/i },
  { bucket: 'triceps', regex: /\b(tricep|pushdown|overhead\s*extension|skull)\b/i },
  { bucket: 'core', regex: /\b(ab|abs|abdominal|core|oblique|crunch|plank|dead\s*bug)\b/i },
  { bucket: 'cardio', regex: /\b(cardio|treadmill|bike|cycling|elliptical|rower|recovery)\b/i }
];

function detectMuscleBuckets(text) {
  const clean = String(text || '');
  const matched = new Set();
  for (const item of MUSCLE_FAMILY_BUCKETS) {
    if (item.regex.test(clean)) {
      matched.add(item.bucket);
    }
  }
  return matched;
}

/**
 * Deterministic biomechanical cross-check ensuring an AI vision response cannot
 * falsely mark an incompatible body-part machine (e.g., Lat Pulldown on a Glutes slot)
 * as `matchesParentSlot: true`.
 */
export function evaluateBiomechanicalSlotAlignment(slotContext, detected) {
  const expectedText = `${slotContext.slotName || ''} ${slotContext.movementPattern || ''} ${slotContext.movementPatternLabel || ''} ${slotContext.targetMuscle || ''}`;
  const detectedText = `${detected.machineName || ''} ${detected.detectedMovementPattern || ''} ${detected.detectedTargetMuscle || ''}`;

  const expectedBuckets = detectMuscleBuckets(expectedText);
  const detectedBuckets = detectMuscleBuckets(detectedText);

  if (expectedBuckets.size === 0 || detectedBuckets.size === 0) {
    return Boolean(detected.matchesParentSlot);
  }

  // Allow overlap across synergistic lower-body hip/glute/hamstring/quad compounds when appropriate
  for (const b of detectedBuckets) {
    if (expectedBuckets.has(b)) {
      return Boolean(detected.matchesParentSlot !== false);
    }
  }

  // Synergistic compound allowance: e.g. Glute-focused split squat / leg press or Deadlift / Glutes
  if (
    (expectedBuckets.has('glutes_posterior') && detectedBuckets.has('hamstrings_hinge') && /\b(hip|glute)\b/i.test(detectedText)) ||
    (expectedBuckets.has('hamstrings_hinge') && detectedBuckets.has('glutes_posterior') && /\b(hinge|rdl|deadlift|back\s*extension)\b/i.test(detectedText))
  ) {
    return Boolean(detected.matchesParentSlot !== false);
  }

  // Disjoint muscle buckets (e.g. Chest vs Quads, Glutes vs Lats) -> strict mismatch
  return false;
}

export function resolveParentSlotContext(body = {}) {
  const rawExId = cleanSlug(
    String(body.legacyExerciseId || body.exerciseId || '')
      .replace(/^slot_/, '')
      .replace(/^var_/, '')
      .replace(/__.*$/, '')
  );
  const rawParentSlotId = String(body.parentSlotId || '').trim();
  const inferredExId =
    rawExId ||
    cleanSlug(rawParentSlotId.replace(/^slot_/, '')) ||
    cleanSlug(body.exerciseName || 'exercise');

  const seed = DEFAULT_PARENT_SLOT_REGISTRY[inferredExId] || null;
  const parentSlotId = /^slot_[a-z0-9_]+$/i.test(rawParentSlotId)
    ? rawParentSlotId.toLowerCase()
    : `slot_${inferredExId}`;

  return {
    parentSlotId,
    legacyExerciseId: inferredExId,
    slotName: String(body.slotName || (seed && seed.slotName) || body.exerciseName || 'Programmed Movement').trim(),
    movementPattern: String(body.expectedMovementPattern || (seed && seed.movementPattern) || 'horizontal_push').trim(),
    movementPatternLabel: String(
      body.expectedMovementPatternLabel ||
        (seed && seed.movementPatternLabel) ||
        body.expectedMovementPattern ||
        'Programmed Movement'
    ).trim(),
    targetMuscle: String(body.expectedTargetMuscle || (seed && seed.targetMuscle) || 'Target Muscle').trim()
  };
}

/**
 * Normalizes and validates raw Gemini vision output into a strict Phase 2 verification
 * payload + proposed Child Variant ID (guaranteed never to overwrite `var_<exId>__default`).
 */
export function normalizeMachineVerificationPayload(rawParsed = {}, slotContextInput = {}) {
  const slotContext = resolveParentSlotContext(slotContextInput);
  const isValidGymEquipment = rawParsed.isValidGymEquipment !== false;
  const machineName = String(rawParsed.machineName || 'Custom Gym Machine').trim() || 'Custom Gym Machine';

  const equipmentType = ALLOWED_EQUIPMENT_TYPES.includes(String(rawParsed.equipmentType || '').trim())
    ? String(rawParsed.equipmentType).trim()
    : mapLegacyModalityToEquipmentType(rawParsed.equipmentModality, rawParsed.loadMode);

  const loadMode = ALLOWED_LOAD_MODES.includes(String(rawParsed.loadMode || '').trim())
    ? String(rawParsed.loadMode).trim()
    : inferLoadModeFromEquipmentType(equipmentType);

  const rawConfidence = Number(rawParsed.confidenceScore);
  const confidenceScore = Number.isFinite(rawConfidence)
    ? Math.max(0, Math.min(1, Math.round(rawConfidence * 100) / 100))
    : 0.85;

  const detectedMovementPattern =
    String(rawParsed.detectedMovementPattern || slotContext.movementPatternLabel).trim() ||
    slotContext.movementPatternLabel;
  const detectedTargetMuscle =
    String(rawParsed.detectedTargetMuscle || slotContext.targetMuscle).trim() ||
    slotContext.targetMuscle;

  const biomechanicallyAligned = isValidGymEquipment
    ? evaluateBiomechanicalSlotAlignment(slotContext, {
        machineName,
        detectedMovementPattern,
        detectedTargetMuscle,
        matchesParentSlot: rawParsed.matchesParentSlot !== false
      })
    : false;

  let verificationStatus = 'verified';
  if (!isValidGymEquipment) {
    verificationStatus = 'invalid_image';
  } else if (!biomechanicallyAligned) {
    verificationStatus = 'mismatch_warning';
  } else if (confidenceScore < 0.55) {
    verificationStatus = 'low_confidence';
  }

  const variantSlugBase =
    cleanSlug(rawParsed.matchedCatalogKey || machineName) || 'verified_machine';
  const safeVariantSlug = variantSlugBase === 'default' ? 'verified_machine' : variantSlugBase;
  const proposedChildVariantId = `var_${slotContext.legacyExerciseId}__${safeVariantSlug}`;

  const defaultMessage =
    verificationStatus === 'invalid_image'
      ? 'No clear gym machine was found in this photo. Take a clear photo of the machine seat and frame.'
      : verificationStatus === 'mismatch_warning'
        ? `Heads up: This looks like ${machineName} (${detectedTargetMuscle}), which does not match ${slotContext.slotName} (${slotContext.targetMuscle}).`
        : verificationStatus === 'low_confidence'
          ? `Possible match: ${machineName}. Please double-check before saving this machine variant.`
          : `Verified: ${machineName} matches ${slotContext.slotName} (${slotContext.targetMuscle}).`;

  const verificationMessage =
    verificationStatus === 'mismatch_warning' || verificationStatus === 'invalid_image'
      ? defaultMessage
      : String(rawParsed.verificationMessage || '').trim() || defaultMessage;

  const confidenceLabel =
    verificationStatus === 'verified'
      ? confidenceScore >= 0.8
        ? 'High Match'
        : 'Good Match'
      : verificationStatus === 'low_confidence'
        ? 'Best Guess'
        : verificationStatus === 'mismatch_warning'
          ? 'Mismatch Warning'
          : 'Invalid Photo';

  return {
    parentSlotId: slotContext.parentSlotId,
    legacyExerciseId: slotContext.legacyExerciseId,
    slotName: slotContext.slotName,
    expectedMovementPattern: slotContext.movementPattern,
    expectedTargetMuscle: slotContext.targetMuscle,
    proposedChildVariantId,
    variantSlug: safeVariantSlug,
    isValidGymEquipment,
    matchesParentSlot: biomechanicallyAligned,
    verificationStatus,
    confidenceScore,
    confidenceLabel,
    matchedCatalogKey: String(rawParsed.matchedCatalogKey || '').trim(),
    machineName,
    equipmentType,
    equipmentModality: mapEquipmentTypeToLegacyModality(equipmentType),
    movementLoopKey: inferLoopKeyFromPattern(detectedMovementPattern, slotContext.movementPattern),
    loadMode,
    detectedMovementPattern,
    detectedTargetMuscle,
    setupCue:
      String(rawParsed.setupCue || '').trim() ||
      'Adjust the seat and pads so the handles line up comfortably with your joints.',
    verificationMessage,
    allowManualOverride: isValidGymEquipment
  };
}

function mapLegacyModalityToEquipmentType(modality, loadMode) {
  const m = String(modality || '').toLowerCase();
  const l = String(loadMode || '').toLowerCase();
  if (m === 'barbell') return 'barbell';
  if (m === 'dumbbell') return 'dumbbell';
  if (m === 'cable' || l === 'cable_stack') return 'cable_machine';
  if (m === 'bodyweight') return 'bodyweight';
  if (m === 'cardio_machine') return 'cardio_machine';
  if (l === 'plate_2sides') return 'plate_loaded_machine';
  return 'pin_stack_machine';
}

function inferLoadModeFromEquipmentType(equipmentType) {
  switch (equipmentType) {
    case 'barbell':
    case 'smith_machine':
      return 'barbell_plates';
    case 'dumbbell':
      return 'dumbbell_pair';
    case 'plate_loaded_machine':
      return 'plate_2sides';
    case 'cable_machine':
      return 'cable_stack';
    case 'bodyweight':
    case 'resistance_band':
    case 'cardio_machine':
      return 'bodyweight';
    default:
      return 'pin_stack';
  }
}

function mapEquipmentTypeToLegacyModality(equipmentType) {
  switch (equipmentType) {
    case 'barbell':
      return 'barbell';
    case 'dumbbell':
      return 'dumbbell';
    case 'cable_machine':
      return 'cable';
    case 'bodyweight':
    case 'resistance_band':
      return 'bodyweight';
    case 'cardio_machine':
      return 'cardio_machine';
    default:
      return 'machine';
  }
}

function inferLoopKeyFromPattern(detectedPattern, slotPattern) {
  const combined = `${detectedPattern || ''} ${slotPattern || ''}`.toLowerCase();
  if (/\b(cardio|mobility|recovery)\b/.test(combined)) return 'cardio';
  if (/\b(squat|hinge|thrust|bridge|lunge|deadlift)\b/.test(combined)) return 'squat';
  if (/\b(pull|row)\b/.test(combined)) return 'pull';
  if (/\b(isolation|curl|extension|fly|abduction|calf|core|crunch|plank)\b/.test(combined)) {
    return 'isolation';
  }
  return 'push';
}
