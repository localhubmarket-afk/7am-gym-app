import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  MOBILITY_TIMINGS,
  clampMobilityReps,
  clampMobilitySets,
  computeRemainingWallClockSeconds,
  deleteMobilityRoutine,
  formatHoldDuration,
  formatLocalIsoDate,
  isMobilityCompletedOnDate,
  stepHoldSeconds,
  toggleMobilityCompletedForDate,
  upsertMobilityRoutine,
  validateMobilityVideoUrl,
  type MobilityRoutineDraft,
  type MobilityRoutineItem,
  type MobilityTiming
} from '../utils/mobilityRoutines';

export interface DailyMobilityPhysioCardProps {
  routines: MobilityRoutineItem[];
  onChangeRoutines: (nextRoutines: MobilityRoutineItem[], reason: string) => void;
  todayIso?: string;
}

type TimingFilter = 'All' | MobilityTiming;

interface ActiveHoldTimerState {
  routineId: string;
  durationSeconds: number;
  remainingSeconds: number;
  endsAtMs: number | null;
  running: boolean;
  finished: boolean;
}

const MUTE_STORAGE_KEY = '7am_gym_mobility_timer_muted_v1';

function readInitialMutedPreference(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function getOrUnlockAudioContext(
  ctxRef: React.MutableRefObject<AudioContext | null>
): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  try {
    if (!ctxRef.current) {
      ctxRef.current = new AudioCtx();
    }
    if (ctxRef.current.state === 'suspended') {
      // Called synchronously inside the Start tap handler to unlock iOS Safari audio
      void ctxRef.current.resume().catch(() => {});
    }
    return ctxRef.current;
  } catch {
    return null;
  }
}

function playGentleHoldCompleteChime(ctx: AudioContext | null): void {
  if (!ctx) return;
  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const notes = [523.25, 659.25]; // Calm C5 -> E5 chime
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.16);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.16 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.16 + 0.36);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.16);
      osc.stop(now + idx * 0.16 + 0.38);
    });
  } catch {
    // Ignore restricted audio environments
  }
}

function createEmptyDraft(defaultTiming: MobilityTiming = 'Bedtime'): MobilityRoutineDraft {
  return {
    name: '',
    timing: defaultTiming,
    sets: 2,
    holdSeconds: 30,
    reps: 0,
    notes: '',
    videoUrl: ''
  };
}

export const DailyMobilityPhysioCard: React.FC<DailyMobilityPhysioCardProps> = ({
  routines,
  onChangeRoutines,
  todayIso
}) => {
  const activeToday = todayIso || formatLocalIsoDate();
  const safeRoutines = Array.isArray(routines) ? routines : [];

  // Always collapsed by default when empty so lifting workouts stay clutter-free
  const [isExpanded, setIsExpanded] = useState<boolean>(false);
  const [selectedFilter, setSelectedFilter] = useState<TimingFilter>('All');
  const [isFormOpen, setIsFormOpen] = useState<boolean>(false);
  const [draft, setDraft] = useState<MobilityRoutineDraft>(() => createEmptyDraft('Bedtime'));
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState<boolean>(() => readInitialMutedPreference());
  const [timerState, setTimerState] = useState<ActiveHoldTimerState | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const mutedRef = useRef<boolean>(isMuted);

  useEffect(() => {
    mutedRef.current = isMuted;
  }, [isMuted]);

  // Wall-clock hold timer polling (immune to JS tick drift or background throttling)
  useEffect(() => {
    if (!timerState || !timerState.running || timerState.endsAtMs === null) return;
    const targetEndsAtMs = timerState.endsAtMs;
    const tick = () => {
      const remaining = computeRemainingWallClockSeconds(targetEndsAtMs, Date.now());
      if (remaining <= 0) {
        if (!mutedRef.current) {
          playGentleHoldCompleteChime(audioCtxRef.current);
        }
        setTimerState((prev) =>
          prev && prev.running
            ? {
                ...prev,
                remainingSeconds: 0,
                endsAtMs: null,
                running: false,
                finished: true
              }
            : prev
        );
      } else {
        setTimerState((prev) =>
          prev && prev.running && prev.remainingSeconds !== remaining
            ? { ...prev, remainingSeconds: remaining }
            : prev
        );
      }
    };

    tick();
    const intervalId = window.setInterval(tick, 200);
    return () => window.clearInterval(intervalId);
  }, [timerState?.running, timerState?.endsAtMs]);

  const doneTodayCount = useMemo(
    () => safeRoutines.filter((item) => isMobilityCompletedOnDate(item, activeToday)).length,
    [safeRoutines, activeToday]
  );

  const filteredRoutines = useMemo(() => {
    if (selectedFilter === 'All') return safeRoutines;
    return safeRoutines.filter((item) => item.timing === selectedFilter);
  }, [safeRoutines, selectedFilter]);

  const handleToggleMute = () => {
    setIsMuted((prev) => {
      const next = !prev;
      if (!next) {
        // Synchronously unlock Web Audio inside user gesture when turning chime ON (iOS Safari)
        getOrUnlockAudioContext(audioCtxRef);
      }
      try {
        localStorage.setItem(MUTE_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  };

  const handleOpenAddForm = () => {
    const initialTiming: MobilityTiming =
      selectedFilter === 'All' ? 'Bedtime' : selectedFilter;
    setDraft(createEmptyDraft(initialTiming));
    setFormError(null);
    setConfirmDeleteId(null);
    setIsExpanded(true);
    setIsFormOpen(true);
  };

  const handleOpenEditForm = (item: MobilityRoutineItem) => {
    setDraft({
      id: item.id,
      name: item.name,
      timing: item.timing,
      sets: item.sets,
      holdSeconds: item.holdSeconds ?? 0,
      reps: item.reps ?? 0,
      notes: item.notes || '',
      videoUrl: item.videoUrl || ''
    });
    setFormError(null);
    setConfirmDeleteId(null);
    setIsExpanded(true);
    setIsFormOpen(true);
  };

  const handleSaveDraft = (e: React.FormEvent) => {
    e.preventDefault();
    const result = upsertMobilityRoutine(safeRoutines, draft);
    if (result.error || !result.saved) {
      setFormError(result.error || 'Could not save stretch. Please check the fields.');
      return;
    }
    setFormError(null);
    setIsFormOpen(false);
    setDraft(createEmptyDraft(result.saved.timing));
    onChangeRoutines(result.routines, draft.id ? 'mobility_edited' : 'mobility_added');
  };

  const handleDeleteRoutine = (routineId: string) => {
    if (timerState?.routineId === routineId) {
      setTimerState(null);
    }
    const next = deleteMobilityRoutine(safeRoutines, routineId);
    setConfirmDeleteId(null);
    onChangeRoutines(next, 'mobility_deleted');
  };

  const handleToggleDoneToday = (routineId: string) => {
    const localDateNow = todayIso || formatLocalIsoDate();
    const next = toggleMobilityCompletedForDate(safeRoutines, routineId, localDateNow);
    onChangeRoutines(next, 'mobility_toggled_done');
  };

  const handleStartHoldTimer = (item: MobilityRoutineItem) => {
    const duration = item.holdSeconds && item.holdSeconds > 0 ? item.holdSeconds : 0;
    if (duration <= 0) return;

    // Synchronously initialize/resume Web Audio inside user gesture for iOS Safari audio unlock
    if (!mutedRef.current) {
      getOrUnlockAudioContext(audioCtxRef);
    }

    const nowMs = Date.now();
    setTimerState((prev) => {
      const baseRemaining =
        prev && prev.routineId === item.id && prev.remainingSeconds > 0 && !prev.finished
          ? prev.remainingSeconds
          : duration;
      return {
        routineId: item.id,
        durationSeconds: duration,
        remainingSeconds: baseRemaining,
        endsAtMs: nowMs + baseRemaining * 1000,
        running: true,
        finished: false
      };
    });
  };

  const handlePauseHoldTimer = (item: MobilityRoutineItem) => {
    setTimerState((prev) => {
      if (!prev || prev.routineId !== item.id || !prev.running) return prev;
      const remaining =
        prev.endsAtMs !== null
          ? computeRemainingWallClockSeconds(prev.endsAtMs, Date.now())
          : prev.remainingSeconds;
      return {
        ...prev,
        remainingSeconds: remaining,
        endsAtMs: null,
        running: false,
        finished: remaining <= 0
      };
    });
  };

  const handleResetHoldTimer = (item: MobilityRoutineItem) => {
    const duration = item.holdSeconds && item.holdSeconds > 0 ? item.holdSeconds : 0;
    if (duration <= 0) return;
    setTimerState({
      routineId: item.id,
      durationSeconds: duration,
      remainingSeconds: duration,
      endsAtMs: null,
      running: false,
      finished: false
    });
  };

  return (
    <section
      id="daily-mobility-physio-card"
      data-testid="daily-mobility-physio-card"
      aria-label="Daily Mobility and Physio Routine"
      className="rounded-2xl border border-teal-400/45 bg-slate-900/95 p-3.5 shadow-sm space-y-3 text-left"
    >
      {/* Compact Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          id="toggle-mobility-physio-btn"
          data-testid="toggle-mobility-physio-btn"
          aria-expanded={isExpanded}
          aria-controls="daily-mobility-physio-body"
          onClick={() => setIsExpanded((prev) => !prev)}
          className="min-h-[44px] flex-1 min-w-[180px] flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 text-left hover:bg-slate-800/70 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
        >
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-2">
              <h2 className="text-sm font-extrabold text-white leading-snug">
                Daily Mobility &amp; Physio
              </h2>
              {safeRoutines.length > 0 && (
                <span className="text-xs font-bold text-teal-300 tabular-nums">
                  · {doneTodayCount}/{safeRoutines.length} done today
                </span>
              )}
            </div>
            <p className="text-xs text-slate-300 leading-snug mt-0.5">
              {safeRoutines.length === 0
                ? 'Bedtime stretches, physio drills & form videos — kept separate from lifting stats.'
                : 'Separate from lifting volume and PRs. Tap to open stretches and hold timers.'}
            </p>
          </div>
          <span
            aria-hidden="true"
            className="text-xs font-extrabold text-teal-300 shrink-0 pl-1"
          >
            {isExpanded ? 'Hide ▲' : 'Show ▼'}
          </span>
        </button>

        <button
          type="button"
          id="mobility-quick-add-btn"
          data-testid="mobility-quick-add-btn"
          onClick={handleOpenAddForm}
          className="min-h-[44px] min-w-[44px] shrink-0 rounded-xl border border-teal-400/60 bg-teal-500/20 hover:bg-teal-500/30 px-3 py-2 text-xs font-extrabold text-teal-100 transition whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
        >
          + Add Stretch / Physio
        </button>
      </div>

      {/* Expanded Body */}
      {isExpanded && (
        <div
          id="daily-mobility-physio-body"
          data-testid="daily-mobility-physio-body"
          className="space-y-3 pt-2 border-t border-slate-800"
        >
          {/* Timing Filter Pills + Hold Timer Sound Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label="Filter stretches by time of day"
              className="flex flex-wrap items-center gap-1.5"
            >
              {(['All', ...MOBILITY_TIMINGS] as TimingFilter[]).map((pill) => {
                const isActive = selectedFilter === pill;
                return (
                  <button
                    key={pill}
                    type="button"
                    data-testid={`mobility-filter-${pill.toLowerCase()}`}
                    aria-pressed={isActive}
                    onClick={() => setSelectedFilter(pill)}
                    className={`min-h-[44px] px-3 py-1.5 rounded-xl text-xs font-extrabold border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300 ${
                      isActive
                        ? 'bg-teal-400 text-slate-950 border-teal-300'
                        : 'bg-slate-950 text-slate-200 border-slate-700 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    {pill}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              data-testid="mobility-timer-mute-btn"
              aria-pressed={!isMuted}
              onClick={handleToggleMute}
              className={`min-h-[44px] min-w-[44px] px-3 py-1.5 rounded-xl text-xs font-extrabold border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300 ${
                isMuted
                  ? 'bg-slate-950 text-slate-300 border-slate-700 hover:bg-slate-800'
                  : 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50 hover:bg-emerald-500/30'
              }`}
            >
              {isMuted ? 'Chime: Muted' : 'Chime: ON'}
            </button>
          </div>

          {/* Add / Edit Stretch Form (Uses Large Tap Steppers for All Numbers) */}
          {isFormOpen && (
            <form
              data-testid="mobility-editor-form"
              onSubmit={handleSaveDraft}
              className="rounded-2xl border border-teal-400/50 bg-slate-950 p-3.5 space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs sm:text-sm font-extrabold text-teal-200">
                  {draft.id ? 'Edit Stretch or Physio Drill' : 'New Stretch or Physio Drill'}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setIsFormOpen(false);
                    setFormError(null);
                  }}
                  aria-label="Close stretch editor"
                  className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-extrabold px-2.5 py-1.5"
                >
                  Cancel
                </button>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="mobility-name-input"
                  className="block text-xs font-extrabold text-slate-100"
                >
                  Exercise Name
                </label>
                <input
                  id="mobility-name-input"
                  data-testid="mobility-name-input"
                  type="text"
                  maxLength={120}
                  autoComplete="off"
                  placeholder="e.g., 90/90 Hip Stretch or Chin Tucks"
                  value={draft.name}
                  onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
                  className="min-h-[44px] w-full rounded-xl border border-slate-600 bg-slate-900 px-3 py-2 text-sm font-semibold text-white placeholder-slate-400 focus:outline-none focus:border-teal-400"
                />
              </div>

              <div className="space-y-1.5">
                <span className="block text-xs font-extrabold text-slate-100">When to do it</span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {MOBILITY_TIMINGS.map((timingOpt) => {
                    const active = draft.timing === timingOpt;
                    return (
                      <button
                        key={timingOpt}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setDraft((prev) => ({ ...prev, timing: timingOpt }))}
                        className={`min-h-[44px] rounded-xl border px-2.5 py-2 text-xs font-extrabold transition ${
                          active
                            ? 'bg-teal-400 text-slate-950 border-teal-300'
                            : 'bg-slate-900 text-slate-200 border-slate-700 hover:bg-slate-800'
                        }`}
                      >
                        {timingOpt}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Numeric Tap Steppers (Zero numeric text inputs — WCAG 2.2 / COGA) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {/* Sets Stepper */}
                <div className="rounded-xl border border-slate-700 bg-slate-900 p-2.5 space-y-1.5">
                  <div className="text-xs font-extrabold text-slate-200">Sets</div>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      data-testid="mobility-sets-minus"
                      aria-label="Decrease sets"
                      onClick={() =>
                        setDraft((prev) => ({ ...prev, sets: clampMobilitySets(prev.sets - 1) }))
                      }
                      className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white text-base font-extrabold"
                    >
                      −
                    </button>
                    <span
                      data-testid="mobility-sets-value"
                      className="text-sm font-extrabold text-teal-300 tabular-nums"
                    >
                      {draft.sets}
                    </span>
                    <button
                      type="button"
                      data-testid="mobility-sets-plus"
                      aria-label="Increase sets"
                      onClick={() =>
                        setDraft((prev) => ({ ...prev, sets: clampMobilitySets(prev.sets + 1) }))
                      }
                      className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white text-base font-extrabold"
                    >
                      +
                    </button>
                  </div>
                </div>

                {/* Hold Seconds Stepper (Strictly 5-second increments) */}
                <div className="rounded-xl border border-slate-700 bg-slate-900 p-2.5 space-y-1.5">
                  <div className="text-xs font-extrabold text-slate-200">Hold Time (5s steps)</div>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      data-testid="mobility-hold-minus"
                      aria-label="Decrease hold time by 5 seconds"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          holdSeconds: stepHoldSeconds(prev.holdSeconds, -1)
                        }))
                      }
                      className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white text-xs font-extrabold"
                    >
                      −5s
                    </button>
                    <span
                      data-testid="mobility-hold-value"
                      className="text-sm font-extrabold text-teal-300 tabular-nums"
                    >
                      {draft.holdSeconds && draft.holdSeconds > 0 ? `${draft.holdSeconds}s` : 'Off'}
                    </span>
                    <button
                      type="button"
                      data-testid="mobility-hold-plus"
                      aria-label="Increase hold time by 5 seconds"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          holdSeconds: stepHoldSeconds(prev.holdSeconds, 1)
                        }))
                      }
                      className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white text-xs font-extrabold"
                    >
                      +5s
                    </button>
                  </div>
                </div>

                {/* Optional Reps Stepper */}
                <div className="rounded-xl border border-slate-700 bg-slate-900 p-2.5 space-y-1.5">
                  <div className="text-xs font-extrabold text-slate-200">Reps (Optional)</div>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      data-testid="mobility-reps-minus"
                      aria-label="Decrease reps"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          reps: clampMobilityReps((prev.reps ?? 0) - 1)
                        }))
                      }
                      className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white text-base font-extrabold"
                    >
                      −
                    </button>
                    <span
                      data-testid="mobility-reps-value"
                      className="text-sm font-extrabold text-teal-300 tabular-nums"
                    >
                      {draft.reps && draft.reps > 0 ? `${draft.reps}` : 'Off'}
                    </span>
                    <button
                      type="button"
                      data-testid="mobility-reps-plus"
                      aria-label="Increase reps"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          reps: clampMobilityReps((prev.reps ?? 0) + 1)
                        }))
                      }
                      className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white text-base font-extrabold"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="mobility-notes-input"
                  className="block text-xs font-extrabold text-slate-100"
                >
                  Pinned Physio Cues / Notes
                </label>
                <textarea
                  id="mobility-notes-input"
                  data-testid="mobility-notes-input"
                  rows={2}
                  maxLength={600}
                  autoComplete="off"
                  placeholder="e.g., Breathe out slowly. Keep lower back flat on the floor."
                  value={draft.notes}
                  onChange={(e) => setDraft((prev) => ({ ...prev, notes: e.target.value }))}
                  className="w-full rounded-xl border border-slate-600 bg-slate-900 px-3 py-2 text-xs font-semibold leading-relaxed text-white placeholder-slate-400 focus:outline-none focus:border-teal-400"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="mobility-video-url-input"
                  className="block text-xs font-extrabold text-slate-100"
                >
                  Video Link (Optional — YouTube or https:// link)
                </label>
                <input
                  id="mobility-video-url-input"
                  data-testid="mobility-video-url-input"
                  type="url"
                  inputMode="url"
                  autoComplete="off"
                  placeholder="https://youtu.be/..."
                  value={draft.videoUrl || ''}
                  onChange={(e) => setDraft((prev) => ({ ...prev, videoUrl: e.target.value }))}
                  className="min-h-[44px] w-full rounded-xl border border-slate-600 bg-slate-900 px-3 py-2 text-xs font-semibold text-white placeholder-slate-400 focus:outline-none focus:border-teal-400"
                />
              </div>

              {formError && (
                <p
                  role="alert"
                  data-testid="mobility-form-error"
                  className="rounded-xl border border-rose-400/60 bg-rose-950/75 px-3 py-2 text-xs font-bold text-rose-100"
                >
                  {formError}
                </p>
              )}

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="submit"
                  data-testid="mobility-save-btn"
                  className="min-h-[48px] flex-1 rounded-xl border border-green-500 bg-green-700 hover:bg-green-800 px-4 py-2 text-xs font-extrabold text-white transition"
                >
                  {draft.id ? 'Save Changes' : 'Save Stretch'}
                </button>
              </div>
            </form>
          )}

          {/* Stretch & Physio List */}
          {filteredRoutines.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3.5 text-xs text-slate-300 leading-relaxed">
              {safeRoutines.length === 0
                ? 'No stretches saved yet. Tap "+ Add Stretch / Physio" to save your bedtime or physio drills.'
                : `No stretches under "${selectedFilter}" yet. Switch filter or add one above.`}
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredRoutines.map((item) => {
                const doneToday = isMobilityCompletedOnDate(item, activeToday);
                const videoCheck = validateMobilityVideoUrl(item.videoUrl);
                const safeVideoUrl = videoCheck.valid && videoCheck.url ? videoCheck.url : '';
                const hasHoldTimer = Boolean(item.holdSeconds && item.holdSeconds > 0);
                const isTimerForThis = timerState?.routineId === item.id;
                const displaySeconds = isTimerForThis
                  ? timerState.remainingSeconds
                  : item.holdSeconds || 0;
                const isRunningThis = Boolean(isTimerForThis && timerState.running);
                const isFinishedThis = Boolean(isTimerForThis && timerState.finished);

                const prescriptionParts: string[] = [
                  `${item.sets} ${item.sets === 1 ? 'set' : 'sets'}`
                ];
                if (item.holdSeconds && item.holdSeconds > 0) {
                  prescriptionParts.push(`${item.holdSeconds}s hold`);
                }
                if (item.reps && item.reps > 0) {
                  prescriptionParts.push(`${item.reps} reps`);
                }

                return (
                  <article
                    key={item.id}
                    data-testid={`mobility-item-${item.id}`}
                    className={`rounded-2xl border p-3 space-y-2.5 transition ${
                      doneToday
                        ? 'border-emerald-400/60 bg-emerald-950/35'
                        : 'border-slate-700 bg-slate-950/90'
                    }`}
                  >
                    {/* Title + Done Toggle */}
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold tabular-nums">
                          <span className="text-teal-300 font-extrabold">{item.timing}</span>
                          <span aria-hidden="true" className="text-slate-500">·</span>
                          <span className="text-slate-300">{prescriptionParts.join(' · ')}</span>
                        </div>
                        <h3 className="text-sm font-extrabold text-white leading-snug">
                          {item.name}
                        </h3>
                        {item.notes && (
                          <p className="rounded-xl border border-teal-400/35 bg-slate-900/90 px-2.5 py-2 text-xs leading-relaxed text-slate-200">
                            {item.notes}
                          </p>
                        )}
                      </div>

                      <button
                        type="button"
                        data-testid={`mobility-done-btn-${item.id}`}
                        aria-pressed={doneToday}
                        onClick={() => handleToggleDoneToday(item.id)}
                        className={`min-h-[44px] min-w-[78px] shrink-0 rounded-xl border px-3 py-2 text-xs font-extrabold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 ${
                          doneToday
                            ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                            : 'bg-slate-800 hover:bg-slate-700 text-white border-slate-600'
                        }`}
                      >
                        {doneToday ? '✓ Done' : 'Done'}
                      </button>
                    </div>

                    {/* Simple Wall-Clock Countdown Hold Timer (for items with holdSeconds) */}
                    {hasHoldTimer && (
                      <div className="rounded-xl border border-slate-800 bg-slate-900/90 p-2.5 flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span
                            data-testid={`mobility-timer-readout-${item.id}`}
                            className={`font-mono text-base font-extrabold tabular-nums ${
                              isFinishedThis
                                ? 'text-emerald-300'
                                : isRunningThis
                                  ? 'text-teal-300'
                                  : 'text-white'
                            }`}
                          >
                            {formatHoldDuration(displaySeconds)}
                          </span>
                          <span
                            role="status"
                            aria-live="polite"
                            className="text-xs font-bold text-slate-300"
                          >
                            {isFinishedThis
                              ? 'Hold complete!'
                              : isRunningThis
                                ? 'Holding...'
                                : 'Hold timer'}
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          {isRunningThis ? (
                            <button
                              type="button"
                              data-testid={`mobility-timer-pause-${item.id}`}
                              onClick={() => handlePauseHoldTimer(item)}
                              className="min-h-[44px] min-w-[44px] rounded-xl border border-amber-400/50 bg-amber-500/20 hover:bg-amber-500/30 px-3 py-1.5 text-xs font-extrabold text-amber-100"
                            >
                              Pause
                            </button>
                          ) : (
                            <button
                              type="button"
                              data-testid={`mobility-timer-start-${item.id}`}
                              onClick={() => handleStartHoldTimer(item)}
                              className="min-h-[44px] min-w-[44px] rounded-xl border border-teal-400/60 bg-teal-500 hover:bg-teal-400 px-3.5 py-1.5 text-xs font-extrabold text-slate-950"
                            >
                              {isTimerForThis &&
                              !isFinishedThis &&
                              displaySeconds < (item.holdSeconds || 0)
                                ? 'Resume'
                                : 'Start'}
                            </button>
                          )}
                          <button
                            type="button"
                            data-testid={`mobility-timer-reset-${item.id}`}
                            onClick={() => handleResetHoldTimer(item)}
                            className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-600 bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs font-bold text-slate-200"
                          >
                            Reset
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Action Row: Watch Video + Edit + Delete */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/80">
                      <div className="flex flex-wrap items-center gap-2">
                        {safeVideoUrl && (
                          <a
                            href={safeVideoUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            data-testid={`mobility-video-link-${item.id}`}
                            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-sky-400/50 bg-sky-500/15 hover:bg-sky-500/25 px-3 py-1.5 text-xs font-extrabold text-sky-200 transition"
                          >
                            Watch Video ↗
                          </a>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          data-testid={`mobility-edit-btn-${item.id}`}
                          onClick={() => handleOpenEditForm(item)}
                          className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-700 bg-slate-900 hover:bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-200"
                        >
                          Edit
                        </button>

                        {confirmDeleteId === item.id ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              data-testid={`mobility-confirm-delete-btn-${item.id}`}
                              onClick={() => handleDeleteRoutine(item.id)}
                              className="min-h-[44px] min-w-[44px] rounded-xl border border-rose-400 bg-rose-600 hover:bg-rose-500 px-3 py-1.5 text-xs font-extrabold text-white"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 px-2.5 py-1.5 text-xs font-bold text-slate-200"
                            >
                              Keep
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            data-testid={`mobility-delete-btn-${item.id}`}
                            onClick={() => setConfirmDeleteId(item.id)}
                            className="min-h-[44px] min-w-[44px] rounded-xl border border-rose-500/40 bg-rose-950/40 hover:bg-rose-900/50 px-3 py-1.5 text-xs font-bold text-rose-200"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
};

export default DailyMobilityPhysioCard;
