/**
 * Zero-Friction Warm-Up Screen Hierarchy & Progressive Disclosure Helpers
 *
 * Behavioral UX goals:
 * 1. Elevate physical warm-up ("Quick Warm-Up Tips (Do First)") directly beneath
 *    the main warm-up title so movement cues require zero taps.
 * 2. Keep the Warm-Up Timer prominent immediately below Quick Warm-Up Tips.
 * 3. Demote administrative prep ("Arrival & Locker Checklist" + Locker PIN/Photo)
 *    below the timer inside a collapsed-by-default drawer with a plain ELI12
 *    toggle label containing zero numeric counters.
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
  closed: 'Tap to show gym prep checklist',
  open: 'Tap to hide gym prep checklist'
} as const;

export const MOBILITY_DRILLS_DRAWER_LABELS = {
  closed: 'Show full mobility drills & warm-up sets',
  open: 'Hide full mobility drills & warm-up sets'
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
 * Mobility Drills Drawer -> Collapsed-by-Default Gym Prep Drawer -> Phase 3 Active Day.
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

  if (cardStart < 0) reasons.push('Missing #warmup-card-container');
  if (titlePos < 0) reasons.push('Missing #warmup-title');
  if (tipsPos < 0) reasons.push('Missing #warmup-quick-tips-strip');
  if (timerPos < 0) reasons.push('Missing #warmup-clock-timer-panel');
  if (drillsTogglePos < 0) reasons.push('Missing #warmup-drills-drawer-toggle');
  if (drillsPanelPos < 0) reasons.push('Missing #warmup-panel');
  if (lockerSlotPos < 0) reasons.push('Missing #warmup-locker-checklist-slot');
  if (activeDayPos < 0) reasons.push('Missing #active-day-workout-container');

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

  // Ensure the noisy top-level "Tap to open checklist" subtitle is completely removed
  if (html.includes('Tap to open checklist')) {
    reasons.push('Top-level "Tap to open checklist" clutter must be removed');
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
