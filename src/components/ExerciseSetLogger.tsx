import React, { useRef, useState } from 'react';
import {
  validateLoggedReps,
  validateLoggedWeight,
  type ValidationLimits
} from '../utils/inputValidation';
import {
  getSetDraftStorageKey,
  resolveWeightStepIncrement,
  stepRepsValue,
  stepWeightValue
} from '../utils/flexibleWorkoutUx';
import { withStableViewportScroll } from '../utils/viewportStability';

export interface ExerciseSetLoggerProps {
  cardId: string;
  exerciseName: string;
  setNumber: number;
  unit?: 'lbs' | 'kg';
  initialWeight?: string;
  initialReps?: string;
  suggestedWeight?: string;
  suggestedReps?: string;
  isDone?: boolean;
  validationLimits?: Partial<ValidationLimits>;
  onLogSet: (payload: { weight: number; reps: number; done: boolean }) => void;
}

/**
 * Viewport-Stable, Stepper-First Exercise Set Logger (AGENTS.md & WCAG 2.2 / COGA)
 * - Primary logging uses large >= 48x48px + and - stepper buttons (no free-text typing required).
 * - Always lets the user manually override suggested numbers via an optional override control.
 * - Keeps the screen anchored in place when logging a set (zero involuntary scroll jumps).
 */
export { getSetDraftStorageKey };

function readSetDraftFromSession(
  cardId: string,
  setNumber: number
): { weightText?: string; repsText?: string } | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(getSetDraftStorageKey(cardId, setNumber));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function saveSetDraftToSession(
  cardId: string,
  setNumber: number,
  weightText: string,
  repsText: string
): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(
        getSetDraftStorageKey(cardId, setNumber),
        JSON.stringify({ weightText, repsText })
      );
    }
  } catch {}
}

function clearSetDraftFromSession(cardId: string, setNumber: number): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(getSetDraftStorageKey(cardId, setNumber));
    }
  } catch {}
}

export const ExerciseSetLogger: React.FC<ExerciseSetLoggerProps> = ({
  cardId,
  exerciseName,
  setNumber,
  unit = 'lbs',
  initialWeight = '',
  initialReps = '',
  suggestedWeight = '45',
  suggestedReps = '8',
  isDone = false,
  validationLimits,
  onLogSet
}) => {
  const rowRef = useRef<HTMLDivElement | null>(null);
  const [weightText, setWeightText] = useState(() => {
    if (initialWeight) return initialWeight;
    const draft = readSetDraftFromSession(cardId, setNumber);
    return (draft && draft.weightText) || suggestedWeight;
  });
  const [repsText, setRepsText] = useState(() => {
    if (initialReps) return initialReps;
    const draft = readSetDraftFromSession(cardId, setNumber);
    return (draft && draft.repsText) || suggestedReps;
  });
  const [manualOverrideOpen, setManualOverrideOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const weightStep = resolveWeightStepIncrement({
    unit,
    defaultWeightLbs: Number(weightText || suggestedWeight) || 45
  });

  const handleStepWeight = (delta: number) => {
    const next = stepWeightValue({
      currentValue: weightText,
      placeholderValue: suggestedWeight,
      delta,
      unit
    });
    setWeightText(next);
    saveSetDraftToSession(cardId, setNumber, next, repsText);
    if (errorMessage) setErrorMessage(null);
  };

  const handleStepReps = (delta: number) => {
    const next = stepRepsValue({
      currentValue: repsText,
      placeholderValue: suggestedReps,
      delta
    });
    setRepsText(next);
    saveSetDraftToSession(cardId, setNumber, weightText, next);
    if (errorMessage) setErrorMessage(null);
  };

  const handleToggleLog = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    const nextDone = !isDone;

    if (nextDone) {
      const weightCheck = validateLoggedWeight(weightText, unit, validationLimits);
      if (!weightCheck.valid || weightCheck.numericValue === null) {
        setErrorMessage(weightCheck.errorMessage);
        return;
      }

      const repsCheck = validateLoggedReps(repsText, validationLimits);
      if (!repsCheck.valid || repsCheck.numericValue === null) {
        setErrorMessage(repsCheck.errorMessage);
        return;
      }

      setErrorMessage(null);
      setWeightText(weightCheck.sanitizedValue);
      setRepsText(repsCheck.sanitizedValue);
      clearSetDraftFromSession(cardId, setNumber);

      const anchorEl =
        typeof document !== 'undefined' ? document.getElementById(cardId) || rowRef.current : rowRef.current;

      withStableViewportScroll(anchorEl, () => {
        onLogSet({
          weight: weightCheck.numericValue as number,
          reps: repsCheck.numericValue as number,
          done: true
        });
      });
      return;
    }

    setErrorMessage(null);
    const anchorEl =
      typeof document !== 'undefined' ? document.getElementById(cardId) || rowRef.current : rowRef.current;

    withStableViewportScroll(anchorEl, () => {
      onLogSet({
        weight: Number(weightText) || 0,
        reps: Number(repsText) || 1,
        done: false
      });
    });
  };

  return (
    <div
      ref={rowRef}
      id={`${cardId}-set-${setNumber}`}
      className="rounded-xl border border-slate-700 bg-slate-900 p-3 space-y-2.5 text-left"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-extrabold text-slate-200">
          {exerciseName} • Set {setNumber}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setManualOverrideOpen((prev) => !prev)}
            aria-expanded={manualOverrideOpen}
            className="min-h-[44px] min-w-[44px] rounded-lg border border-slate-600 bg-slate-800 hover:bg-slate-700 px-2.5 py-1.5 text-xs font-bold text-slate-200 transition"
          >
            {manualOverrideOpen ? 'Done Editing' : 'Edit Numbers'}
          </button>
          <span className="text-xs font-bold text-slate-300">
            {isDone ? 'Saved' : 'Ready to log'}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {/* Large + and - Weight Stepper */}
        <div className="space-y-1">
          <span className="block text-sm font-bold text-slate-200">Weight ({unit})</span>
          <div className="weight-stepper-deep-blue flex items-center justify-between gap-2 rounded-xl border border-blue-800 bg-[#172554] p-1">
            <button
              type="button"
              onClick={() => handleStepWeight(-weightStep)}
              aria-label={`Decrease Set ${setNumber} weight by ${weightStep} ${unit}`}
              className="weight-btn-minus-crimson min-h-[48px] min-w-[48px] shrink-0 rounded-lg bg-[#991B1B] hover:bg-[#B91C1C] text-lg font-extrabold text-white transition"
            >
              −
            </button>
            {manualOverrideOpen ? (
              <input
                type="number"
                inputMode="decimal"
                step="any"
                min="0"
                name={`workout_weight_${cardId}_s${setNumber}`}
                autoComplete="off"
                value={weightText}
                onChange={(e) => {
                  setWeightText(e.target.value);
                  if (errorMessage) setErrorMessage(null);
                }}
                aria-label={`Override Set ${setNumber} weight in ${unit}`}
                className="w-full min-h-[48px] bg-transparent text-center text-base font-extrabold text-white tabular-nums"
              />
            ) : (
              <output
                aria-label={`Set ${setNumber} weight in ${unit}`}
                className="flex-1 text-center text-base font-extrabold text-white tabular-nums"
              >
                {weightText || '0'}
              </output>
            )}
            <button
              type="button"
              onClick={() => handleStepWeight(weightStep)}
              aria-label={`Increase Set ${setNumber} weight by ${weightStep} ${unit}`}
              className="weight-btn-plus-forest min-h-[48px] min-w-[48px] shrink-0 rounded-lg bg-[#166534] hover:bg-[#15803D] text-lg font-extrabold text-white transition"
            >
              +
            </button>
          </div>
        </div>

        {/* Large + and - Reps Stepper */}
        <div className="space-y-1">
          <span className="block text-sm font-bold text-slate-200">Reps</span>
          <div className="reps-stepper-light-gray flex items-center justify-between gap-2 rounded-xl border border-gray-400 bg-[#E5E7EB] p-1">
            <button
              type="button"
              onClick={() => handleStepReps(-1)}
              aria-label={`Decrease Set ${setNumber} reps by 1`}
              className="reps-btn-neutral-gray min-h-[48px] min-w-[48px] shrink-0 rounded-lg bg-[#4B5563] hover:bg-[#374151] text-lg font-extrabold text-white transition"
            >
              −
            </button>
            {manualOverrideOpen ? (
              <input
                type="number"
                inputMode="numeric"
                step="1"
                min="0"
                name={`workout_reps_${cardId}_s${setNumber}`}
                autoComplete="off"
                value={repsText}
                onChange={(e) => {
                  setRepsText(e.target.value);
                  if (errorMessage) setErrorMessage(null);
                }}
                aria-label={`Override Set ${setNumber} reps`}
                className="w-full min-h-[48px] bg-transparent text-center text-base font-extrabold text-[#111827] tabular-nums"
              />
            ) : (
              <output
                aria-label={`Set ${setNumber} reps`}
                className="flex-1 text-center text-base font-extrabold text-[#111827] tabular-nums"
              >
                {repsText || '0'}
              </output>
            )}
            <button
              type="button"
              onClick={() => handleStepReps(1)}
              aria-label={`Increase Set ${setNumber} reps by 1`}
              className="reps-btn-neutral-gray min-h-[48px] min-w-[48px] shrink-0 rounded-lg bg-[#4B5563] hover:bg-[#374151] text-lg font-extrabold text-white transition"
            >
              +
            </button>
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={handleToggleLog}
        aria-pressed={isDone}
        className={`w-full min-h-[48px] min-w-[104px] px-4 py-2.5 rounded-xl text-base font-extrabold transition ${
          isDone
            ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
            : 'bg-sky-400 text-slate-950 hover:bg-sky-300'
        }`}
      >
        {isDone ? '✓ Logged' : 'Log Set'}
      </button>

      {errorMessage && (
        <div
          role="alert"
          className="rounded-xl border border-amber-400/80 bg-amber-500/15 px-3 py-2.5 text-sm font-bold text-amber-100 leading-relaxed"
        >
          {errorMessage}
        </div>
      )}
    </div>
  );
};

export default ExerciseSetLogger;
