import React, { useEffect, useRef, useState } from 'react';
import {
  ALLOWED_IMPORT_EXTENSIONS,
  GYM_EXERCISE_LIBRARY,
  MAX_IMPORT_RAW_FILE_BYTES,
  applySelectedAuditFixes,
  auditImportedWorkoutPlan,
  sanitizeAiAuditExplanations,
  sanitizeAndNormalizeImportedPlan,
  validateImportUploadFile,
  type ImportedPlanDraft,
  type PlanAuditReport,
  type PlanAuditUserTargets,
  type PostImportProgressionMode
} from '../utils/planAuditEngine';

export interface PlanImporterCommitPayload {
  finalPlan: ImportedPlanDraft;
  progressionMode: PostImportProgressionMode;
  updatedDaysPerWeekTarget: number | null;
}

export interface PlanImporterModalProps {
  isOpen: boolean;
  initialFocusContext?: 'workout' | 'mobility' | 'onboarding';
  userTargets: PlanAuditUserTargets;
  hasPreviousPlanBackup: boolean;
  getAccessToken: () => Promise<string | null>;
  onClose: () => void;
  onRequestLogin?: () => void;
  onCommitPlan: (payload: PlanImporterCommitPayload) => void;
  onUndoLastImport: () => void;
}

const SAMPLE_PASTE_EXAMPLE = `Day 1 - Upper Body
Bench Press 3x8-10 (Rest 120s)
Seated Cable Row 3x10-12 (Rest 90s)
Overhead Press 3x8-10
Tricep Pushdown 3x12

Day 2 - Lower Body
Barbell Back Squat 3x6-8 (Rest 150s)
Romanian Deadlift 3x8-10
Seated Leg Curl 3x12

Daily Physio Mobility
90/90 Hip Stretch 2x45s
Thoracic Rotation 2x10`;

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...Array.from(slice));
  }
  return btoa(binary);
}

export const PlanImporterModal: React.FC<PlanImporterModalProps> = ({
  isOpen,
  initialFocusContext = 'workout',
  userTargets,
  hasPreviousPlanBackup,
  getAccessToken,
  onClose,
  onRequestLogin,
  onCommitPlan,
  onUndoLastImport
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [inputTab, setInputTab] = useState<'paste' | 'upload'>('paste');
  const [pastedText, setPastedText] = useState('');
  const [selectedFileMeta, setSelectedFileMeta] = useState<{
    name: string;
    sizeBytes: number;
    mimeType: string;
    base64Data: string;
  } | null>(null);

  const [isParsing, setIsParsing] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requiresSignIn, setRequiresSignIn] = useState(false);
  const [remainingQuota, setRemainingQuota] = useState<number | null>(null);

  const [draftPlan, setDraftPlan] = useState<ImportedPlanDraft | null>(null);
  const [auditReport, setAuditReport] = useState<PlanAuditReport | null>(null);
  const [selectedIssueIds, setSelectedIssueIds] = useState<Record<string, boolean>>({});
  const [progressionMode, setProgressionMode] =
    useState<PostImportProgressionMode>('progressive_overload');

  useEffect(() => {
    if (!isOpen) return;
    setErrorMessage(null);
    setRequiresSignIn(false);
  }, [isOpen]);

  // Recompute deterministic audit whenever the user edits exercises in the staging table
  const recomputeDeterministicAudit = (
    nextDraft: ImportedPlanDraft,
    preserveChecks: boolean = true
  ) => {
    const report = auditImportedWorkoutPlan(nextDraft, userTargets);
    setAuditReport(report);
    setSelectedIssueIds((prev) => {
      const nextChecks: Record<string, boolean> = {};
      for (const iss of report.issues) {
        nextChecks[iss.id] =
          preserveChecks && iss.id in prev ? prev[iss.id] : iss.defaultChecked;
      }
      return nextChecks;
    });
    return report;
  };

  if (!isOpen) return null;

  const handleChooseFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMessage(null);
    setRequiresSignIn(false);

    // Pre-check size before reading full bytes
    const preCheck = validateImportUploadFile({
      fileName: file.name,
      sizeBytes: file.size,
      mimeType: file.type
    });
    if (!preCheck.valid) {
      setSelectedFileMeta(null);
      setErrorMessage(preCheck.errorMessage);
      return;
    }

    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      const fullCheck = validateImportUploadFile({
        fileName: file.name,
        sizeBytes: bytes.byteLength,
        mimeType: file.type,
        headerBytes: bytes
      });
      if (!fullCheck.valid) {
        setSelectedFileMeta(null);
        setErrorMessage(fullCheck.errorMessage);
        return;
      }

      setSelectedFileMeta({
        name: file.name,
        sizeBytes: bytes.byteLength,
        mimeType: file.type || 'application/octet-stream',
        base64Data: arrayBufferToBase64(buf)
      });
    } catch {
      setSelectedFileMeta(null);
      setErrorMessage('Could not read that file. Please try another file or paste your plan text.');
    }
  };

  const handleRunImportAndAudit = async () => {
    setErrorMessage(null);
    setRequiresSignIn(false);

    if (inputTab === 'paste' && !pastedText.trim()) {
      setErrorMessage('Please paste your workout plan or physio stretching sheet first.');
      return;
    }
    if (inputTab === 'upload' && !selectedFileMeta) {
      setErrorMessage('Please choose a file or photo (up to 3 MB) to upload first.');
      return;
    }

    const token = await getAccessToken();
    if (!token) {
      setRequiresSignIn(true);
      setErrorMessage('Please sign in to your account to parse plans with the secure AI Importer.');
      return;
    }

    setIsParsing(true);
    try {
      const requestBody =
        inputTab === 'upload' && selectedFileMeta
          ? {
              action: 'parse_plan',
              fileName: selectedFileMeta.name,
              fileSizeBytes: selectedFileMeta.sizeBytes,
              mimeType: selectedFileMeta.mimeType,
              base64Data: selectedFileMeta.base64Data
            }
          : {
              action: 'parse_plan',
              rawText: pastedText.trim()
            };

      const resp = await fetch('/api/import-plan', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(requestBody)
      });

      const data = await resp.json().catch(() => ({}));
      if (typeof data.remainingImportsToday === 'number') {
        setRemainingQuota(data.remainingImportsToday);
      }

      if (!resp.ok || !data.ok || !data.parsedPlan) {
        if (resp.status === 401 || data.requiresAuth) {
          setRequiresSignIn(true);
        }
        setErrorMessage(
          String(data.error || 'Could not parse that plan. Please check your input and try again.')
        );
        return;
      }

      const normalized = sanitizeAndNormalizeImportedPlan(data.parsedPlan, {
        sourceType: inputTab === 'upload' ? 'uploaded_file' : 'pasted_text',
        sourceFileName: selectedFileMeta?.name || null
      });
      setDraftPlan(normalized);

      const deterministicReport = recomputeDeterministicAudit(normalized, false);

      // Hybrid Step 2: Ask Gemini to write concise plain-English explanations over locked deterministic findings
      if (deterministicReport.issues.length > 0) {
        try {
          const explainResp = await fetch('/api/import-plan', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({
              action: 'explain_audit',
              deterministicAudit: {
                weeklyMuscleSets: deterministicReport.weeklyMuscleSets,
                importedTrainingDaysCount: deterministicReport.importedTrainingDaysCount,
                targetTrainingDaysCount: deterministicReport.targetTrainingDaysCount,
                protectedMobilityItemsCount: deterministicReport.protectedMobilityItemsCount,
                issues: deterministicReport.issues.map((i) => ({
                  issueId: i.id,
                  title: i.title,
                  fixLabel: i.fixLabel
                }))
              }
            })
          });
          const explainJson = await explainResp.json().catch(() => null);
          if (explainResp.ok && explainJson?.ok && explainJson.aiOverlay) {
            setAuditReport((cur) =>
              cur ? sanitizeAiAuditExplanations(cur, explainJson.aiOverlay) : cur
            );
          }
        } catch {
          // Keep deterministic plain-English explanations intact
        }
      }
    } catch {
      setErrorMessage(
        'Network error while reaching /api/import-plan. Check your connection and try again.'
      );
    } finally {
      setIsParsing(false);
    }
  };

  const updateExerciseField = (
    dayIdx: number,
    exId: string,
    updater: (prev: ImportedPlanDraft['days'][number]['exercises'][number]) => ImportedPlanDraft['days'][number]['exercises'][number]
  ) => {
    if (!draftPlan) return;
    const nextDraft: ImportedPlanDraft = {
      ...draftPlan,
      days: draftPlan.days.map((d, idx) =>
        idx !== dayIdx
          ? d
          : {
              ...d,
              exercises: d.exercises.map((ex) => (ex.id === exId ? updater(ex) : ex))
            }
      )
    };
    setDraftPlan(nextDraft);
    recomputeDeterministicAudit(nextDraft, true);
  };

  const handleConfirmLibraryMatch = (dayIdx: number, exId: string, chosenName: string) => {
    const libSpec = GYM_EXERCISE_LIBRARY.find((l) => l.name === chosenName) || null;
    updateExerciseField(dayIdx, exId, (prev) => ({
      ...prev,
      name: chosenName,
      matchedLibraryId: libSpec ? libSpec.id : prev.matchedLibraryId,
      matchedLibraryName: libSpec ? libSpec.name : chosenName,
      needsConfirmation: false,
      primaryMuscles: libSpec ? [...libSpec.primaryMuscles] : prev.primaryMuscles,
      secondaryMuscles: libSpec ? [...libSpec.secondaryMuscles] : prev.secondaryMuscles,
      movementPattern: libSpec ? libSpec.movementPattern : prev.movementPattern
    }));
  };

  const handleToggleIssueFix = (issueId: string) => {
    setSelectedIssueIds((prev) => ({
      ...prev,
      [issueId]: !prev[issueId]
    }));
  };

  const handleSaveCommittedPlan = () => {
    if (!draftPlan || !auditReport) return;
    const activeIds = Object.entries(selectedIssueIds)
      .filter(([, checked]) => Boolean(checked))
      .map(([id]) => id);
    const patched = applySelectedAuditFixes(draftPlan, auditReport.issues, activeIds);
    onCommitPlan({
      finalPlan: patched.patchedPlan,
      progressionMode,
      updatedDaysPerWeekTarget: patched.updatedDaysPerWeekTarget
    });
  };

  const selectedFixCount = auditReport
    ? auditReport.issues.filter((i) => selectedIssueIds[i.id]).length
    : 0;

  return (
    <div
      id="ai-plan-importer-modal"
      data-testid="ai-plan-importer-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-plan-importer-title"
      className="fixed inset-0 z-[78] bg-slate-950/95 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
    >
      <div className="bg-slate-900 border-2 border-sky-400/60 rounded-2xl max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl text-slate-100">
        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-800 flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <span className="inline-block text-[0.6875rem] font-extrabold uppercase tracking-wider text-sky-300">
              {initialFocusContext === 'mobility'
                ? 'Mobility & Physio Importer'
                : initialFocusContext === 'onboarding'
                  ? 'Import Existing Plan'
                  : 'Workout & Mobility Importer'}
            </span>
            <h2 id="ai-plan-importer-title" className="text-base sm:text-lg font-extrabold text-white mt-0.5">
              Import &amp; Audit Workout or Physio Plan
            </h2>
            <p className="text-xs text-slate-300 mt-0.5 leading-snug">
              Paste a ChatGPT / coach plan or upload a file (max 3 MB). Review every detail before saving.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close plan importer"
            className="min-h-[48px] min-w-[48px] px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-extrabold shrink-0"
          >
            ✕
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-4 overflow-y-auto space-y-4 flex-1">
          {hasPreviousPlanBackup && (
            <div className="rounded-xl border border-amber-400/60 bg-amber-950/35 p-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-amber-100">
                Need your previous schedule back? Restore it in one tap.
              </p>
              <button
                type="button"
                onClick={onUndoLastImport}
                data-testid="modal-undo-last-import-btn"
                className="min-h-[44px] min-w-[44px] px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold transition"
              >
                ↺ Undo Last Import
              </button>
            </div>
          )}

          {/* STEP A: Input Mode Tabs (Shown when not yet staged, or user can return to edit input) */}
          {!draftPlan ? (
            <div className="space-y-3">
              <div
                role="tablist"
                aria-label="Import input method"
                className="grid grid-cols-2 gap-2"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={inputTab === 'paste'}
                  data-testid="import-tab-paste-btn"
                  onClick={() => {
                    setInputTab('paste');
                    setErrorMessage(null);
                  }}
                  className={`min-h-[48px] px-3 py-2.5 rounded-xl border-2 text-xs font-extrabold transition ${
                    inputTab === 'paste'
                      ? 'border-emerald-400 bg-emerald-600/25 text-emerald-100'
                      : 'border-slate-700 bg-slate-950 text-slate-200 hover:bg-slate-800'
                  }`}
                >
                  Paste Text / ChatGPT Plan
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={inputTab === 'upload'}
                  data-testid="import-tab-upload-btn"
                  onClick={() => {
                    setInputTab('upload');
                    setErrorMessage(null);
                  }}
                  className={`min-h-[48px] px-3 py-2.5 rounded-xl border-2 text-xs font-extrabold transition ${
                    inputTab === 'upload'
                      ? 'border-emerald-400 bg-emerald-600/25 text-emerald-100'
                      : 'border-slate-700 bg-slate-950 text-slate-200 hover:bg-slate-800'
                  }`}
                >
                  Upload File / Photo
                </button>
              </div>

              {inputTab === 'paste' ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label
                      htmlFor="plan-importer-paste-input"
                      className="text-xs font-extrabold text-slate-200"
                    >
                      Paste your workout plan or physio stretching sheet
                    </label>
                    <button
                      type="button"
                      onClick={() => setPastedText(SAMPLE_PASTE_EXAMPLE)}
                      className="min-h-[44px] px-3 py-1.5 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-xs font-bold text-sky-200 transition"
                    >
                      Load Sample Text
                    </button>
                  </div>
                  <textarea
                    id="plan-importer-paste-input"
                    data-testid="plan-importer-paste-input"
                    name="gym_nonauth_plan_importer_paste"
                    rows={7}
                    value={pastedText}
                    onChange={(e) => setPastedText(e.target.value)}
                    autoComplete="off"
                    data-lpignore="true"
                    data-1p-ignore="true"
                    placeholder={SAMPLE_PASTE_EXAMPLE}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-xs sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-emerald-400"
                  />
                </div>
              ) : (
                <div className="rounded-xl border border-slate-700 bg-slate-950 p-4 space-y-3">
                  <div className="space-y-1">
                    <div className="text-xs font-extrabold text-white">
                      Accepted files: .pdf, .docx, .xlsx, .csv, .txt, .png, .jpg, .webp
                    </div>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      Maximum file size: <strong>{Math.round(MAX_IMPORT_RAW_FILE_BYTES / (1024 * 1024))} MB</strong>. Raw files are parsed in memory and never stored permanently.
                    </p>
                  </div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    data-testid="plan-importer-file-input"
                    accept={ALLOWED_IMPORT_EXTENSIONS.join(',')}
                    onChange={handleChooseFile}
                    className="hidden"
                    aria-label="Choose workout plan or physio file up to 3 MB"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    data-testid="plan-importer-choose-file-btn"
                    className="w-full min-h-[48px] px-4 py-2.5 rounded-xl border-2 border-sky-400/70 bg-sky-950/60 hover:bg-sky-900/60 text-sky-100 text-xs sm:text-sm font-extrabold transition"
                  >
                    {selectedFileMeta
                      ? `Selected: ${selectedFileMeta.name} (${Math.max(
                          1,
                          Math.round(selectedFileMeta.sizeBytes / 1024)
                        )} KB)`
                      : 'Choose File or Photo (Max 3 MB)'}
                  </button>
                </div>
              )}

              {errorMessage && (
                <div
                  role="alert"
                  data-testid="plan-importer-error-box"
                  className="rounded-xl border border-rose-400/70 bg-rose-950/50 p-3 space-y-2 text-xs font-bold text-rose-100"
                >
                  <p>{errorMessage}</p>
                  {requiresSignIn && onRequestLogin && (
                    <button
                      type="button"
                      onClick={onRequestLogin}
                      className="min-h-[44px] px-3.5 py-2 rounded-xl bg-sky-400 hover:bg-sky-300 text-slate-950 text-xs font-extrabold transition"
                    >
                      Log In to Use AI Plan Importer
                    </button>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[0.75rem] text-slate-300">
                  {remainingQuota !== null
                    ? `${remainingQuota} of 5 daily AI imports remaining today (UTC)`
                    : 'Daily limit: 5 AI plan imports per UTC day'}
                </span>
                <button
                  type="button"
                  disabled={isParsing}
                  onClick={handleRunImportAndAudit}
                  data-testid="plan-importer-parse-btn"
                  className="min-h-[48px] px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-60 text-slate-950 text-xs sm:text-sm font-extrabold shadow transition"
                >
                  {isParsing ? 'Parsing & Auditing Plan...' : 'Parse & Audit Plan →'}
                </button>
              </div>
            </div>
          ) : (
            /* STEP B: Two-Part Non-Destructive Staging Review Screen */
            <div className="space-y-4" data-testid="plan-importer-staging-screen">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-700 bg-slate-950 p-3">
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-emerald-300">
                    Staging Preview (Nothing saved yet)
                  </div>
                  <div className="text-sm font-extrabold text-white truncate">
                    {draftPlan.planName}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDraftPlan(null);
                    setAuditReport(null);
                  }}
                  className="min-h-[44px] px-3 py-1.5 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 transition"
                >
                  ← Edit Raw Input
                </button>
              </div>

              {/* Post-Import Progression Mode Selector */}
              <section
                aria-label="Post-import progression mode"
                className="rounded-xl border border-slate-700 bg-slate-950 p-3 space-y-2"
              >
                <div className="text-xs font-extrabold text-white">
                  Post-Import Progression Mode
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    aria-pressed={progressionMode === 'keep_exact'}
                    data-testid="progression-mode-keep-exact-btn"
                    onClick={() => setProgressionMode('keep_exact')}
                    className={`min-h-[48px] p-2.5 rounded-xl border-2 text-left text-xs transition ${
                      progressionMode === 'keep_exact'
                        ? 'border-emerald-400 bg-emerald-600/20 text-emerald-100 font-extrabold'
                        : 'border-slate-700 bg-slate-900 text-slate-200 font-bold'
                    }`}
                  >
                    <span className="block">Keep Exact</span>
                    <span className="block text-[0.6875rem] font-normal text-slate-300 mt-0.5">
                      Lock imported sets &amp; rep targets as written.
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={progressionMode === 'progressive_overload'}
                    data-testid="progression-mode-overload-btn"
                    onClick={() => setProgressionMode('progressive_overload')}
                    className={`min-h-[48px] p-2.5 rounded-xl border-2 text-left text-xs transition ${
                      progressionMode === 'progressive_overload'
                        ? 'border-emerald-400 bg-emerald-600/20 text-emerald-100 font-extrabold'
                        : 'border-slate-700 bg-slate-900 text-slate-200 font-bold'
                    }`}
                  >
                    <span className="block">Progressive Overload</span>
                    <span className="block text-[0.6875rem] font-normal text-slate-300 mt-0.5">
                      Enable smart weight &amp; rep progression guidance.
                    </span>
                  </button>
                </div>
              </section>

              {/* PART 1: Parsed Plan Preview (Editable Exercises, Missing-Field Highlights, Disambiguation) */}
              <section aria-label="Parsed Plan Preview" className="space-y-3">
                <h3 className="text-sm font-extrabold text-white">
                  1. Parsed Plan Preview ({draftPlan.days.length} Workout Day
                  {draftPlan.days.length === 1 ? '' : 's'})
                </h3>

                {draftPlan.days.map((day, dIdx) => (
                  <div
                    key={day.id}
                    className="rounded-xl border border-slate-700 bg-slate-950 p-3 space-y-2.5"
                  >
                    <div className="text-xs font-extrabold text-sky-300">
                      Day {day.dayNumber}: {day.title} ({day.focusLabel})
                    </div>
                    <div className="space-y-2.5">
                      {day.exercises.map((ex) => (
                        <div
                          key={ex.id}
                          className="rounded-xl border border-slate-800 bg-slate-900/90 p-2.5 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs sm:text-sm font-extrabold text-white">
                              {ex.name}
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {ex.isPhysioOrMobility && (
                                <span className="px-2 py-0.5 rounded-md bg-teal-500/20 border border-teal-400/50 text-[0.6875rem] font-extrabold text-teal-200">
                                  Physio / Mobility (Protected)
                                </span>
                              )}
                              {ex.missingFields.length > 0 && (
                                <span className="px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-400/60 text-[0.6875rem] font-extrabold text-amber-200">
                                  Missing in source: {ex.missingFields.join(', ')}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Low-confidence disambiguation prompt */}
                          {ex.needsConfirmation && (
                            <div className="rounded-lg border border-amber-400/50 bg-amber-950/30 p-2 space-y-1.5">
                              <p className="text-[0.75rem] font-bold text-amber-100">
                                Confirm exercise match for &ldquo;{ex.rawName}&rdquo;:
                              </p>
                              <div className="flex flex-wrap gap-2">
                                {ex.suggestedMatches.map((suggestion) => (
                                  <button
                                    key={suggestion}
                                    type="button"
                                    onClick={() =>
                                      handleConfirmLibraryMatch(dIdx, ex.id, suggestion)
                                    }
                                    className="min-h-[44px] px-2.5 py-1.5 rounded-lg bg-emerald-600/25 hover:bg-emerald-600/40 border border-emerald-400/60 text-xs font-extrabold text-emerald-100 transition"
                                  >
                                    Use {suggestion}
                                  </button>
                                ))}
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateExerciseField(dIdx, ex.id, (prev) => ({
                                      ...prev,
                                      needsConfirmation: false
                                    }))
                                  }
                                  className="min-h-[44px] px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 text-xs font-bold text-slate-200 transition"
                                >
                                  Keep &ldquo;{ex.rawName}&rdquo;
                                </button>
                              </div>
                            </div>
                          )}

                          {/* Large +/- Steppers for Sets and Rest + Editable Reps */}
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <div className="flex items-center justify-between gap-1 rounded-lg bg-slate-950 border border-slate-700 p-1">
                              <button
                                type="button"
                                aria-label={`Decrease sets for ${ex.name}`}
                                onClick={() =>
                                  updateExerciseField(dIdx, ex.id, (prev) => {
                                    const nextSets = Math.max(1, (prev.sets ?? 3) - 1);
                                    return {
                                      ...prev,
                                      sets: nextSets,
                                      missingFields: prev.missingFields.filter((f) => f !== 'sets')
                                    };
                                  })
                                }
                                className="min-h-[44px] min-w-[44px] rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-sm font-extrabold"
                              >
                                −
                              </button>
                              <span className="text-xs font-extrabold text-white text-center px-1">
                                {ex.sets !== null ? `${ex.sets} sets` : 'Sets: —'}
                              </span>
                              <button
                                type="button"
                                aria-label={`Increase sets for ${ex.name}`}
                                onClick={() =>
                                  updateExerciseField(dIdx, ex.id, (prev) => {
                                    const nextSets = Math.min(12, (prev.sets ?? 2) + 1);
                                    return {
                                      ...prev,
                                      sets: nextSets,
                                      missingFields: prev.missingFields.filter((f) => f !== 'sets')
                                    };
                                  })
                                }
                                className="min-h-[44px] min-w-[44px] rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 text-sm font-extrabold"
                              >
                                +
                              </button>
                            </div>

                            <div className="flex items-center rounded-lg bg-slate-950 border border-slate-700 px-2.5 min-h-[48px]">
                              <label className="sr-only" htmlFor={`reps-${ex.id}`}>
                                Reps or hold target for {ex.name}
                              </label>
                              <input
                                id={`reps-${ex.id}`}
                                type="text"
                                autoComplete="off"
                                value={
                                  ex.reps ??
                                  (ex.holdSeconds !== null ? `${ex.holdSeconds}s` : '')
                                }
                                placeholder="Reps (not set)"
                                onChange={(e) => {
                                  const val = e.target.value.trim();
                                  updateExerciseField(dIdx, ex.id, (prev) => ({
                                    ...prev,
                                    reps: val || null,
                                    missingFields: val
                                      ? prev.missingFields.filter(
                                          (f) => f !== 'reps' && f !== 'holdSeconds'
                                        )
                                      : prev.missingFields
                                  }));
                                }}
                                className="w-full bg-transparent text-center text-xs font-extrabold text-white placeholder-slate-400 focus:outline-none"
                              />
                            </div>

                            <div className="flex items-center justify-between gap-1 rounded-lg bg-slate-950 border border-slate-700 p-1">
                              <button
                                type="button"
                                aria-label={`Decrease rest seconds for ${ex.name}`}
                                onClick={() =>
                                  updateExerciseField(dIdx, ex.id, (prev) => {
                                    const nextRest = Math.max(15, (prev.restSeconds ?? 90) - 15);
                                    return {
                                      ...prev,
                                      restSeconds: nextRest,
                                      missingFields: prev.missingFields.filter(
                                        (f) => f !== 'restSeconds'
                                      )
                                    };
                                  })
                                }
                                className="min-h-[44px] min-w-[44px] rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-sm font-extrabold"
                              >
                                −
                              </button>
                              <span className="text-xs font-extrabold text-white text-center px-1">
                                {ex.restSeconds !== null ? `${ex.restSeconds}s rest` : 'Rest: —'}
                              </span>
                              <button
                                type="button"
                                aria-label={`Increase rest seconds for ${ex.name}`}
                                onClick={() =>
                                  updateExerciseField(dIdx, ex.id, (prev) => {
                                    const nextRest = Math.min(300, (prev.restSeconds ?? 75) + 15);
                                    return {
                                      ...prev,
                                      restSeconds: nextRest,
                                      missingFields: prev.missingFields.filter(
                                        (f) => f !== 'restSeconds'
                                      )
                                    };
                                  })
                                }
                                className="min-h-[44px] min-w-[44px] rounded-lg bg-slate-800 hover:bg-slate-700 text-emerald-300 text-sm font-extrabold"
                              >
                                +
                              </button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}

                {/* Dedicated Physio / Mobility Section (Protected from Modification/Removal) */}
                {draftPlan.mobilityItems.length > 0 && (
                  <div className="rounded-xl border border-teal-400/50 bg-teal-950/25 p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-teal-200">
                        Physio &amp; Mobility Stretches ({draftPlan.mobilityItems.length})
                      </span>
                      <span className="text-[0.6875rem] font-bold text-teal-300">
                        Kept 100% intact (never altered by workout audit)
                      </span>
                    </div>
                    <ul className="space-y-1.5 text-xs text-slate-200">
                      {draftPlan.mobilityItems.map((m) => (
                        <li
                          key={m.id}
                          className="rounded-lg bg-slate-950/80 border border-slate-800 px-3 py-2 flex flex-wrap items-center justify-between gap-2"
                        >
                          <span className="font-extrabold text-white">{m.name}</span>
                          <span className="text-slate-300">
                            {m.sets !== null ? `${m.sets} sets` : 'Sets not specified'} ·{' '}
                            {m.holdSeconds !== null
                              ? `${m.holdSeconds}s hold`
                              : m.reps || 'Duration not specified'}{' '}
                            ({m.frequencyNote})
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>

              {/* PART 2: Audit Findings & Per-Issue Toggleable Fixes */}
              {auditReport && (
                <section
                  aria-label="Audit Findings and Toggleable Fixes"
                  data-testid="plan-audit-findings-section"
                  className="rounded-xl border-2 border-amber-400/50 bg-slate-950 p-3.5 space-y-3"
                >
                  <div className="space-y-1">
                    <h3 className="text-sm font-extrabold text-white">
                      2. Hybrid Plan Audit &amp; Recommended Fixes
                    </h3>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      {auditReport.overallSummary}
                    </p>
                  </div>

                  {/* Weekly Muscle-Set Summary Pills (Primary = 1.0, Secondary = 0.5) */}
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(auditReport.weeklyMuscleSets)
                      .filter(([, sets]) => sets > 0)
                      .map(([muscle, sets]) => (
                        <span
                          key={muscle}
                          className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-[0.6875rem] font-bold text-slate-200"
                        >
                          {muscle.charAt(0).toUpperCase() + muscle.slice(1)}: {sets} sets/wk
                        </span>
                      ))}
                  </div>

                  {auditReport.issues.length === 0 ? (
                    <div className="rounded-xl border border-emerald-400/50 bg-emerald-950/30 p-3 text-xs font-bold text-emerald-200">
                      No target mismatches detected. Your plan is ready to save as-is.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {auditReport.issues.map((issue) => {
                        const isChecked = Boolean(selectedIssueIds[issue.id]);
                        return (
                          <label
                            key={issue.id}
                            htmlFor={`audit-fix-cb-${issue.id}`}
                            className={`min-h-[52px] rounded-xl border-2 p-3 flex items-start gap-3 cursor-pointer transition ${
                              isChecked
                                ? 'border-emerald-400 bg-emerald-950/25'
                                : 'border-slate-700 bg-slate-900/80'
                            }`}
                          >
                            <input
                              id={`audit-fix-cb-${issue.id}`}
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => handleToggleIssueFix(issue.id)}
                              className="mt-0.5 w-5 h-5 rounded border-slate-500 bg-slate-950 text-emerald-500 focus:ring-emerald-400 shrink-0"
                            />
                            <span className="space-y-1 text-xs">
                              <span className="block font-extrabold text-white">
                                {issue.fixLabel}
                              </span>
                              <span className="block text-slate-300 leading-relaxed">
                                {issue.plainExplanation}
                              </span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}
            </div>
          )}
        </div>

        {/* Footer when in Staging Review */}
        {draftPlan && (
          <div className="px-4 py-3 border-t border-slate-800 bg-slate-950 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <span className="text-xs font-bold text-slate-300">
              {auditReport && auditReport.issues.length > 0
                ? `${selectedFixCount} of ${auditReport.issues.length} recommended fixes checked`
                : 'Ready to save with 1-tap Undo backup'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[48px] px-4 py-2 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 text-xs font-extrabold text-slate-200 transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveCommittedPlan}
                data-testid="plan-importer-commit-btn"
                className="min-h-[48px] px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs sm:text-sm font-extrabold shadow transition"
              >
                Save Plan to My Account
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
