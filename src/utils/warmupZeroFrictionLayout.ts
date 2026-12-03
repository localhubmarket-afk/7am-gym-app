/**
 * Zero-Friction Warm-Up Screen Hierarchy, Compact Mobility Rows & Progressive Disclosure Helpers
 *
 * Behavioral UX goals:
 * 1. Elevate physical warm-up ("Quick Warm-Up Tips (Do First)") directly beneath
 *    the main warm-up title so movement cues require zero taps.
 * 2. Keep the Warm-Up Timer prominent immediately below Quick Warm-Up Tips.
 * 3. Use concise, scannable drawer toggle labels ("Mobility Drills & Warm-Up Sets"
 *    and "Gym Prep Checklist") with chevron indicators and zero numeric clutter.
 * 4. Render Part 1 mobility drills as slim horizontal rows (checkbox + 52x52px
 *    silent loop preview | bold title + unboxed rep/time target | Video button)
 *    while relocating paragraph instructions into an on-demand Drill Detail Modal.
 */

export const WARMUP_SECTION_ORDER = [
  'header',
  'quick_tips',
  'timer',
  'mobility_drills_drawer',
  'gym_prep_drawer'
] as const;

export type WarmupSectionId = (typeof WARMUP_SECTION_ORDER)[number];

export const GYM_PREP_DRAWER_LABELS = {
  closed: 'Gym Prep Checklist',
  open: 'Gym Prep Checklist'
} as const;

export const MOBILITY_DRILLS_DRAWER_LABELS = {
  closed: 'Mobility Drills & Warm-Up Sets',
  open: 'Mobility Drills & Warm-Up Sets'
} as const;

export interface GymPrepDrawerViewSpec {
  isOpen: boolean;
  toggleLabel: string;
  chevron: '▲' | '▼';
  ariaExpanded: 'true' | 'false';
}

export interface MobilityDrillsDrawerViewSpec {
  isOpen: boolean;
  toggleLabel: string;
  chevron: '▲' | '▼';
  ariaExpanded: 'true' | 'false';
  helperNote: string;
}

export interface MobilityDrillInput {
  id?: string;
  name: string;
  reps: string;
  notes?: string;
  videoUrl?: string;
}

export interface MobilityDrillMediaSpec {
  loopSrc: string;
  loopAlt: string;
  motionCategory: 'upper_pull' | 'upper_push' | 'lower_mobility' | 'core_stability';
}

export interface CompactMobilityRowViewSpec {
  id: string;
  name: string;
  repsTarget: string;
  loopSrc: string;
  loopAlt: string;
  detailInstructions: string;
  videoUrl: string;
  isDone: boolean;
}

/**
 * Deterministic silent loop asset map for mobility warm-up drills.
 * Uses local silent looping GIFs so background audio is never interrupted
 * and zero fragile external URLs are needed.
 */
export const MOBILITY_DRILL_LOOP_MEDIA: Record<string, { loopSrc: string; motionCategory: MobilityDrillMediaSpec['motionCategory'] }> = {
  arm_circles: { loopSrc: '/assets/demos/push-press-loop.gif', motionCategory: 'upper_push' },
  band_over_backs: { loopSrc: '/assets/demos/pull-row-loop.gif', motionCategory: 'upper_pull' },
  band_pull_aparts: { loopSrc: '/assets/demos/pull-row-loop.gif', motionCategory: 'upper_pull' },
  pullup_band_pull_aparts: { loopSrc: '/assets/demos/pull-row-loop.gif', motionCategory: 'upper_pull' },
  band_ext_rot: { loopSrc: '/assets/demos/isolation-core-loop.gif', motionCategory: 'upper_pull' },
  weighted_ext_rot: { loopSrc: '/assets/demos/isolation-core-loop.gif', motionCategory: 'upper_pull' },
  pullup_scapular_hang: { loopSrc: '/assets/demos/pull-row-loop.gif', motionCategory: 'upper_pull' },
  fwd_leg_swings: { loopSrc: '/assets/demos/cardio-stride-loop.gif', motionCategory: 'lower_mobility' },
  side_leg_swings: { loopSrc: '/assets/demos/cardio-stride-loop.gif', motionCategory: 'lower_mobility' },
  deep_squat_hold: { loopSrc: '/assets/demos/squat-hinge-loop.gif', motionCategory: 'lower_mobility' },
  dead_bug: { loopSrc: '/assets/demos/isolation-core-loop.gif', motionCategory: 'core_stability' }
};

/**
 * Resolves the silent 52x52px looping visual preview for any mobility drill.
 */
export function resolveMobilityDrillMedia(drill: MobilityDrillInput): MobilityDrillMediaSpec {
  const safeId = String((drill && drill.id) || '').trim().toLowerCase();
  const safeName = String((drill && drill.name) || 'Mobility Drill').trim() || 'Mobility Drill';

  if (safeId && MOBILITY_DRILL_LOOP_MEDIA[safeId]) {
    const mapped = MOBILITY_DRILL_LOOP_MEDIA[safeId];
    return {
      loopSrc: mapped.loopSrc,
      loopAlt: `Silent demo loop for ${safeName}`,
      motionCategory: mapped.motionCategory
    };
  }

  const lowerName = safeName.toLowerCase();
  if (/(squat|hinge|hip|lunge)/.test(lowerName)) {
    return { loopSrc: '/assets/demos/squat-hinge-loop.gif', loopAlt: `Silent demo loop for ${safeName}`, motionCategory: 'lower_mobility' };
  }
  if (/(swing|leg|stride|ankle)/.test(lowerName)) {
    return { loopSrc: '/assets/demos/cardio-stride-loop.gif', loopAlt: `Silent demo loop for ${safeName}`, motionCategory: 'lower_mobility' };
  }
  if (/(band|pull|hang|scapular|row|back)/.test(lowerName)) {
    return { loopSrc: '/assets/demos/pull-row-loop.gif', loopAlt: `Silent demo loop for ${safeName}`, motionCategory: 'upper_pull' };
  }
  if (/(bug|core|rotation|rot)/.test(lowerName)) {
    return { loopSrc: '/assets/demos/isolation-core-loop.gif', loopAlt: `Silent demo loop for ${safeName}`, motionCategory: 'core_stability' };
  }
  return {
    loopSrc: '/assets/demos/push-press-loop.gif',
    loopAlt: `Silent demo loop for ${safeName}`,
    motionCategory: 'upper_push'
  };
}

/**
 * Builds the slim horizontal row view model for a Part 1 mobility drill.
 * Keeps paragraph instructions strictly inside detailInstructions (modal-only).
 */
export function buildCompactMobilityRowData(
  drill: MobilityDrillInput,
  isDone: boolean
): CompactMobilityRowViewSpec {
  const media = resolveMobilityDrillMedia(drill);
  const safeId = String((drill && drill.id) || '').trim() || 'drill';
  const safeName = String((drill && drill.name) || 'Mobility Drill').trim();
  const safeReps = String((drill && drill.reps) || '').trim();
  const safeNotes = String((drill && drill.notes) || 'Move slowly through a smooth, pain-free range of motion.').trim();
  const safeVideo = String((drill && drill.videoUrl) || '').trim();
  return {
    id: safeId,
    name: safeName,
    repsTarget: safeReps,
    loopSrc: media.loopSrc,
    loopAlt: media.loopAlt,
    detailInstructions: safeNotes,
    videoUrl: safeVideo,
    isDone: Boolean(isDone)
  };
}

/**
 * Resolves the Gym Prep (Arrival & Locker Checklist) drawer state for a day key.
 * Strictly defaults to COLLAPSED (false) so administrative prep never blocks
 * physical warm-up initiation.
 */
export function resolveGymPrepDrawerState(
  drawerOpenByDay: Record<string, boolean> | null | undefined,
  dayKey: string
): GymPrepDrawerViewSpec {
  const safeKey = String(dayKey || '').trim();
  const isOpen = Boolean(safeKey && drawerOpenByDay && drawerOpenByDay[safeKey] === true);
  return {
    isOpen,
    toggleLabel: isOpen ? GYM_PREP_DRAWER_LABELS.open : GYM_PREP_DRAWER_LABELS.closed,
    chevron: isOpen ? '▲' : '▼',
    ariaExpanded: isOpen ? 'true' : 'false'
  };
}

/**
 * Pure toggle helper for the Gym Prep drawer. Returns an updated map plus the
 * next resolved view spec without mutating the caller's object.
 */
export function toggleGymPrepDrawerForDay(
  drawerOpenByDay: Record<string, boolean> | null | undefined,
  dayKey: string
): GymPrepDrawerViewSpec & { nextMap: Record<string, boolean> } {
  const safeKey = String(dayKey || '').trim() || 'default';
  const baseMap: Record<string, boolean> =
    drawerOpenByDay && typeof drawerOpenByDay === 'object' ? { ...drawerOpenByDay } : {};
  const nextIsOpen = !(baseMap[safeKey] === true);
  baseMap[safeKey] = nextIsOpen;
  const spec = resolveGymPrepDrawerState(baseMap, safeKey);
  return {
    ...spec,
    nextMap: baseMap
  };
}

/**
 * Resolves the lower-priority Mobility Drills & Warm-Up Sets drawer toggle
 * positioned below the Warm-Up Timer.
 */
export function resolveMobilityDrillsToggleSpec(params: {
  isOpen: boolean;
  includesPullupPrepOnLowerDay?: boolean;
}): MobilityDrillsDrawerViewSpec {
  const isOpen = Boolean(params && params.isOpen);
  const includesPullupPrep = Boolean(params && params.includesPullupPrepOnLowerDay);
  return {
    isOpen,
    toggleLabel: isOpen ? MOBILITY_DRILLS_DRAWER_LABELS.open : MOBILITY_DRILLS_DRAWER_LABELS.closed,
    chevron: isOpen ? '▲' : '▼',
    ariaExpanded: isOpen ? 'true' : 'false',
    helperNote: includesPullupPrep ? 'Includes pull-up shoulder prep' : ''
  };
}

/**
 * Enforces the user's preference: plain ELI12 label with zero numeric counters.
 */
export function verifyGymPrepLabelHasNoNumbers(label: string): boolean {
  const clean = String(label || '').trim();
  if (!clean) return false;
  return !/\d/.test(clean);
}

/**
 * Validates the exact DOM vertical order inside #warmup-card-container:
 * Title Header -> Quick Warm-Up Tips (Do First) -> Warm-Up Timer ->
 * Mobility Drills Drawer -> Collapsed-by-Default Gym Prep Drawer -> Phase 3 Active Day,
 * plus concise drawer labels and the Drill Detail Modal.
 */
export function validateWarmupZeroFrictionDomOrder(html: string): {
  valid: boolean;
  reasons: string[];
} {
  const reasons: string[] = [];
  const cardStart = html.indexOf('id="warmup-card-container"');
  const titlePos = html.indexOf('id="warmup-title"');
  const tipsPos = html.indexOf('id="warmup-quick-tips-strip"');
  const timerPos = html.indexOf('id="warmup-clock-timer-panel"');
  const drillsTogglePos = html.indexOf('id="warmup-drills-drawer-toggle"');
  const drillsPanelPos = html.indexOf('id="warmup-panel"');
  const lockerSlotPos = html.indexOf('id="warmup-locker-checklist-slot"');
  const activeDayPos = html.indexOf('id="active-day-workout-container"');
  const drillModalPos = html.indexOf('id="mobility-drill-detail-modal"');

  if (cardStart < 0) reasons.push('Missing #warmup-card-container');
  if (titlePos < 0) reasons.push('Missing #warmup-title');
  if (tipsPos < 0) reasons.push('Missing #warmup-quick-tips-strip');
  if (timerPos < 0) reasons.push('Missing #warmup-clock-timer-panel');
  if (drillsTogglePos < 0) reasons.push('Missing #warmup-drills-drawer-toggle');
  if (drillsPanelPos < 0) reasons.push('Missing #warmup-panel');
  if (lockerSlotPos < 0) reasons.push('Missing #warmup-locker-checklist-slot');
  if (activeDayPos < 0) reasons.push('Missing #active-day-workout-container');
  if (drillModalPos < 0) reasons.push('Missing #mobility-drill-detail-modal');

  if (reasons.length === 0) {
    if (!(cardStart < titlePos && titlePos < tipsPos)) {
      reasons.push('Quick Warm-Up Tips must sit immediately below the main warm-up title');
    }
    if (!(tipsPos < timerPos)) {
      reasons.push('Warm-Up Timer must sit directly below Quick Warm-Up Tips');
    }
    if (!(timerPos < drillsTogglePos && drillsTogglePos < drillsPanelPos)) {
      reasons.push('Mobility Drills drawer toggle and panel must sit below the Warm-Up Timer');
    }
    if (!(timerPos < lockerSlotPos && lockerSlotPos < activeDayPos)) {
      reasons.push('Arrival & Locker Checklist drawer must sit below the Warm-Up Timer inside the Warm-Up card');
    }
  }

  // Ensure verbose drawer labels and old top-level checklist clutter are removed
  if (html.includes('Tap to open checklist')) {
    reasons.push('Top-level "Tap to open checklist" clutter must be removed');
  }
  if (html.includes('Show full mobility drills &amp; warm-up sets') || html.includes('Show full mobility drills & warm-up sets')) {
    reasons.push('Verbose mobility drawer toggle label must be simplified to "Mobility Drills & Warm-Up Sets"');
  }
  if (html.includes('Tap to show gym prep checklist')) {
    reasons.push('Verbose gym prep drawer toggle label must be simplified to "Gym Prep Checklist"');
  }

  // Ensure master Warm-Up header is strictly static (no button toggle, no yellow chevron, no nested drawer)
  const staticHeaderMatch = html.match(/<div[^>]*id="warmup-static-header"[^>]*>/i);
  if (!staticHeaderMatch) {
    reasons.push('Master Warm-Up header must render as a static <div id="warmup-static-header"> container');
  } else {
    if (/aria-expanded=|aria-controls=|role="button"/i.test(staticHeaderMatch[0])) {
      reasons.push('Master Warm-Up header must not carry interactive toggle or button ARIA attributes');
    }
  }
  if (html.includes('id="toggle-warmup-btn"')) {
    reasons.push('Interactive #toggle-warmup-btn must be removed to eliminate nested drawers');
  }
  if (html.includes('id="warmup-chevron"')) {
    reasons.push('Yellow dropdown #warmup-chevron must be removed from the master Warm-Up header');
  }

  // Ensure Quick Warm-Up Tips strip is not hidden by default
  const tipsTagMatch = html.match(/<div[^>]*id="warmup-quick-tips-strip"[^>]*>/i);
  if (tipsTagMatch && /\bhidden\b/.test(tipsTagMatch[0])) {
    reasons.push('Quick Warm-Up Tips strip must be immediately visible without hidden class');
  }

  return {
    valid: reasons.length === 0,
    reasons
  };
}
