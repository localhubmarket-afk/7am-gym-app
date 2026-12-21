# Clutter-Free Daily Mobility & Physio Routine Module

Finalize and polish the standalone, collapsible **Daily Mobility & Physio** card so users can track bedtime stretches, physio drills, countdown hold timers, pinned cues, and safe external video links without cluttering strength workouts or distorting lifting volume and PR stats.

## User Review & Critical Decisions

> [!IMPORTANT]
> The core state schema, collapsible card, mount point, and unit tests are already scaffolded in the workspace. This plan completes a focused WCAG 2.2 AA polish, verifies strict scope isolation, and runs full build, lint, and unit-test verification. Click **Proceed** when ready:

- **Strict Scope Compliance**: Keep changes confined strictly to the Daily Mobility & Physio UI component and its unit tests—zero modifications to onboarding, workout plan generation, auth, `/api/state`, PWA manifest/Service Worker, or configuration files, and zero impact on existing saved workouts for `user_bergeret.francois@gmail.com`.
- **Clutter-Free Collapsed Default**: Keep the **Daily Mobility & Physio** card separated below the main lifting list and collapsed by default when empty, exposing only a clean title bar and a lightweight **+ Add Stretch / Physio** button.
- **Clean Typography & WCAG 2.2 AA Polish**: Keep the interactive timing filter buttons (`All`, `Bedtime`, `Morning`, `Warm-Up`, `Cool-Down`), 5-second tap steppers (zero numeric text inputs), wall-clock hold timer, and `>= 44×44px` **Done** / **Watch Video** controls while refining pinned cue borders and static metadata typography for low cognitive load.

---

## 1. Overview & Core Concept

- **What It Does**: Gives lifters a dedicated, low-friction home for physiotherapy exercises and bedtime or morning stretches—complete with sets, timed holds (5-second steppers + countdown timer), optional reps, pinned form cues, daily check-offs, and external video links.
- **Target Audience / Persona**: Users recovering from injuries or following daily mobility/physio prescriptions alongside their strength program, including ADHD/dyslexia/COGA users who benefit from short labels, large tap steppers, and progressive disclosure.
- **Key Value**: Separates recovery habits from heavy lifting so strength tonnage, set counts, and 1RM PRs stay 100% accurate while daily mobility syncs safely to the user's cloud profile.

---

## 2. User Experience & Visual Design

### Key User Flows

1. **Zero-State (No Stretches Yet)**: Below the lifting workout, a slim collapsed **Daily Mobility & Physio** card displays a short plain-English description, a **Show ▼** toggle, and a **+ Add Stretch / Physio** button (`>= 44×44px`).
2. **Adding or Editing a Stretch**: Tapping **+ Add Stretch / Physio** expands the card and opens the editor form with exercise name, 4 timing buttons (`Bedtime`, `Morning`, `Warm-Up`, `Cool-Down`), large `−`/`+` tap steppers for **Sets**, **Hold Time (5s steps)**, and **Reps (Optional)**, pinned cue notes, and an optional external video link.
3. **Daily Execution & Hold Timer**: Filtering by timing shows matching stretches with unboxed metadata (`Bedtime · 2 sets · 45s hold`), pinned physio cues directly under the title, a wall-clock countdown timer (`Start` / `Pause` / `Reset` + optional muteable chime), a safe **Watch Video ↗** link when a URL is saved, and a 1-tap **Done** button (`>= 44×44px`) that logs today's date (`YYYY-MM-DD`).

### Visual Identity & Theme

- **Aesthetic Direction**: Calm, low-clutter utilitarian recovery card visually distinct from heavy lifting cards using soft teal accents (`teal-400` / `emerald-400`) on dark slate surfaces (`slate-900` / `slate-950`) with WCAG 2.2 AA contrast (`>= 4.5:1`).
- **Typography & Hierarchy**: Clean unboxed metadata (`Bedtime · 2 sets · 45s hold`) with tabular numerals (`tabular-nums`) for all timers and counts; uniform hairline borders on pinned physio cue boxes (no asymmetric thick left border bars).
- **Touch Ergonomics**: Every interactive button—header toggle, quick-add, timing filters, `−`/`+` steppers, timer controls, **Done** toggle, **Watch Video**, **Edit**, and **Remove**—enforces a minimum `44×44px` hitbox with visible `focus-visible` rings.

### Interactive Feedback & Motion

- **Wall-Clock Timer Accuracy**: Countdown computes remaining time directly from target end timestamp (`Date.now()`), preventing drift if the phone screen sleeps or throttles background timers, with a gentle optional chime and persistent mute toggle.
- **Forgiving Controls**: Two-step **Remove → Delete / Keep** confirmation prevents accidental deletion; tapping **Done** toggles today's completion cleanly on or off without ever duplicating date entries.

---

## 3. Key Product Decisions & Trade-Offs

- **Decision 1: Strict Separation From Strength Analytics & Lifting Cards**
  - *Chosen Approach*: Store stretches in a top-level `mobilityRoutines` array on `gym_state` (defaulting cleanly to `[]` for legacy cloud rows) and render the card outside the main active lifting section.
  - *Why*: Strength volume, tonnage, logged set counts, and 1RM PR calculators read strictly from `workoutLogs` and `pullupLogs`, guaranteeing zero distortion of lifting stats while reusing existing per-user Supabase cloud sync (`user_<email>`).
  - *Alternatives Considered*: Mixing mobility items into `workoutLogs` with a special flag — rejected because it risks polluting lifting history, PR charts, and adherence math.

- **Decision 2: Text & Validated External URLs Only (Zero Raw Video Storage)**
  - *Chosen Approach*: Allow only plain text cues and strictly validated `http://` or `https://` links opened via `target="_blank" rel="noopener noreferrer"`.
  - *Why*: Keeps `gym_state` cloud rows tiny and fast to sync while blocking unsafe URL schemes.
  - *Alternatives Considered*: Accepting file uploads or base64 clips — rejected due to cloud payload bloat and strict scope rules.

---

## 4. Technical Architecture & Data Strategy *(Technical Reference)*

### Architecture & Component Diagram

```
┌──────────────────────────────────────────────────────────┐
│ Existing User Gym State (`user_<email>` via Cloud Sync)  │
│  • workoutLogs / pullupLogs  ──► Strength Volume & PRs   │
│  • mobilityRoutines: []      ──► Isolated Hydration      │
└───────────────────────────────┬──────────────────────────┘
                                │ (Legacy missing -> [])
                                ▼
┌──────────────────────────────────────────────────────────┐
│ Standalone Daily Mobility & Physio Card (Below Lifting)  │
│  • Collapsed by Default when Empty + Quick Add Button    │
│  • Timing Filter Bar: [All][Bedtime][Morning][Warm][Cool]│
│  • Editor Form: Name + Timing + Tap Steppers + Notes/URL │
│  • Stretch Items:                                        │
│     ├─ Unboxed Timing/Prescription + Pinned Cue Notes    │
│     ├─ 1-Tap Done Toggle (≥44px, YYYY-MM-DD deduped)     │
│     ├─ Wall-Clock Hold Countdown Timer (Start/Pause/Rst) │
│     └─ Safe Watch Video Link (https/http, noopener)      │
└──────────────────────────────────────────────────────────┘
```

### Data Model & State

- **Routine Item Shape**: `{ id, name, timing, sets, holdSeconds?, reps?, notes, videoUrl?, completedDates[] }` where `timing` is `"Bedtime" | "Morning" | "Warm-Up" | "Cool-Down"` and `completedDates` stores deduplicated `YYYY-MM-DD` strings.
- **Backward Compatibility**: Missing or non-array `mobilityRoutines` on legacy cloud rows hydrate non-destructively to `[]` without modifying existing workouts, pull-up logs, or profile data.

### Security & Verification Safeguards

- **Strict URL Scheme Validation**: External video links are validated both before saving and before rendering to allow only clean `https://` and `http://` URLs with valid hostnames, blocking `javascript:`, `data:`, `vbscript:`, `file:`, and malformed inputs.
- **Safe Rendering & External Links**: All user-entered stretch names, cues, and links render through standard React text/attribute bindings (no raw HTML injection), and external video links always open safely with `target="_blank" rel="noopener noreferrer"`.
- **End-to-End Automated Verification**: Unit tests verify URL validation, deduplicated daily check-offs, zero impact on strength volume/tonnage/PRs, legacy cloud hydration (`[]`), and standalone UI mount boundaries, followed by full project build and lint checks.
