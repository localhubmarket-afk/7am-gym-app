// Authenticated Vercel / Express Serverless Endpoint: /api/import-plan
// Phase 1 AI Workout & Mobility Plan Importer
// 1. Verifies caller's Supabase Auth JWT server-side
// 2. Enforces persistent per-user daily rate limit (max 5 imports per UTC day) in Supabase `gym_state`
// 3. Enforces strict 3 MB raw file limit + password-protection guard (never stores raw files permanently)
// 4. Calls Google Gemini API (`process.env.GEMINI_API_KEY`) using Structured Outputs (`application/json` + flat `responseSchema` in config only)
// 5. Enforces Zero-Guessing Rule, `http(s)`-only videoUrl validation, and 7am Gym exercise library matching
import { inflateRawSync } from 'node:zlib';
import { GoogleGenAI, Type } from '@google/genai';

export const MAX_IMPORT_RAW_FILE_BYTES = 3 * 1024 * 1024; // 3 MB raw file cap
export const MAX_DAILY_PLAN_IMPORTS_UTC = 5;

const PRIMARY_IMPORT_MODEL = 'gemini-2.5-flash';
const FALLBACK_IMPORT_MODEL = 'gemini-3.1-flash-lite';

const ALLOWED_EXTENSIONS = new Set([
  '.pdf',
  '.docx',
  '.xlsx',
  '.csv',
  '.txt',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp'
]);

const SERVER_LIBRARY_ALIASES = [
  { id: 'lib_bb_bench_press', name: 'Barbell Flat Bench Press', terms: ['bench press', 'barbell bench press', 'flat bench press', 'bb bench'] },
  { id: 'lib_db_bench_press', name: 'Dumbbell Flat Bench Press', terms: ['dumbbell bench press', 'db bench press', 'flat dumbbell press'] },
  { id: 'lib_incline_db_press', name: 'Incline Dumbbell Bench Press', terms: ['incline dumbbell press', 'incline db press', 'incline bench press'] },
  { id: 'lib_chest_press_machine', name: 'Seated Chest Press Machine', terms: ['chest press machine', 'seated chest press', 'machine chest press'] },
  { id: 'lib_push_up', name: 'Push-Up', terms: ['push-up', 'push up', 'pushups', 'push-ups'] },
  { id: 'lib_cable_chest_fly', name: 'Cable Chest Fly', terms: ['cable fly', 'chest fly', 'pec deck', 'cable crossover'] },
  { id: 'lib_overhead_press', name: 'Standing Barbell Overhead Press', terms: ['overhead press', 'ohp', 'military press', 'barbell shoulder press'] },
  { id: 'lib_db_shoulder_press', name: 'Seated Dumbbell Shoulder Press', terms: ['dumbbell shoulder press', 'db shoulder press', 'shoulder press machine'] },
  { id: 'lib_lateral_raise', name: 'Lateral Raise', terms: ['lateral raise', 'dumbbell lateral raise', 'cable lateral raise', 'side lateral raise'] },
  { id: 'lib_overhand_pullup', name: 'Overhand Pull-Up', terms: ['pull-up', 'pull-ups', 'pull up', 'pullups', 'overhand pull-ups', 'chin-up', 'chin-ups'] },
  { id: 'lib_assisted_pullup', name: 'Assisted Pull-Up Machine', terms: ['assisted pull-up', 'assisted pull-ups', 'band-assisted pull-up'] },
  { id: 'lib_lat_pulldown', name: 'Lat Pulldown', terms: ['lat pulldown', 'wide-grip lat pulldown', 'cable lat pulldown', 'pulldown'] },
  { id: 'lib_seated_cable_row', name: 'Seated Cable Row', terms: ['seated cable row', 'cable row'] },
  { id: 'lib_barbell_row', name: 'Barbell Bent-Over Row', terms: ['barbell row', 'bent-over row', 'bent over row', 'pendlay row'] },
  { id: 'lib_db_row', name: 'Chest-Supported Dumbbell Row', terms: ['dumbbell row', 'one-arm dumbbell row', 'db row', 'chest-supported row', 't-bar row'] },
  { id: 'lib_face_pull', name: 'Cable Face Pull', terms: ['face pull', 'face pulls', 'rear delt fly', 'reverse pec deck'] },
  { id: 'lib_bb_back_squat', name: 'Barbell Back Squat', terms: ['back squat', 'barbell squat', 'squat', 'front squat'] },
  { id: 'lib_leg_press', name: '45-Degree Leg Press Machine', terms: ['leg press', 'leg press machine', 'hack squat', 'goblet squat'] },
  { id: 'lib_split_squat', name: 'Dumbbell Bulgarian Split Squat', terms: ['bulgarian split squat', 'split squat', 'walking lunge', 'lunges'] },
  { id: 'lib_romanian_deadlift', name: 'Romanian Deadlift', terms: ['romanian deadlift', 'rdl', 'barbell rdl', 'dumbbell rdl'] },
  { id: 'lib_deadlift', name: 'Conventional Barbell Deadlift', terms: ['deadlift', 'barbell deadlift', 'conventional deadlift', 'trap bar deadlift'] },
  { id: 'lib_hip_thrust', name: 'Barbell Hip Thrust', terms: ['hip thrust', 'glute bridge', 'glute drive'] },
  { id: 'lib_leg_curl', name: 'Seated Leg Curl Machine', terms: ['leg curl', 'seated leg curl', 'lying leg curl', 'hamstring curl'] },
  { id: 'lib_leg_extension', name: 'Leg Extension Machine', terms: ['leg extension', 'quad extension'] },
  { id: 'lib_calf_raise', name: 'Standing Calf Raise Machine', terms: ['calf raise', 'standing calf raise', 'seated calf raise'] },
  { id: 'lib_bicep_curl', name: 'Bicep Curl', terms: ['bicep curl', 'dumbbell curl', 'barbell curl', 'ez-bar curl', 'hammer curl', 'incline dumbbell curl'] },
  { id: 'lib_tricep_pushdown', name: 'Cable Rope Tricep Pushdown', terms: ['tricep pushdown', 'rope pushdown', 'overhead tricep extension', 'skullcrusher', 'dips'] },
  { id: 'lib_cable_crunch', name: 'Cable Crunch', terms: ['cable crunch', 'kneeling cable crunch', 'cable abdominal crunch'] },
  { id: 'lib_reverse_crunch', name: 'Reverse Crunch', terms: ['reverse crunch', 'crunch'] },
  { id: 'lib_hanging_leg_raise', name: 'Hanging Leg Raise', terms: ['hanging leg raise', 'hanging knee raise', 'leg raise'] },
  { id: 'lib_plank_dead_bug', name: 'Plank / Dead Bug', terms: ['plank', 'dead bug', 'plank / dead bug', 'side plank', 'bird dog'] },
  { id: 'lib_ab_wheel', name: 'Ab Wheel Rollout', terms: ['ab wheel', 'ab wheel rollout', 'ab rollout'] }
];

// System instruction contains behavioral rules ONLY — schema is strictly passed via `config.responseSchema` (never duplicated in text)
const PLAN_EXTRACTION_SYSTEM_INSTRUCTION = [
  'You convert a user-supplied workout plan or physical therapy / mobility stretching sheet into normalized training entries.',
  'STRICT RULES:',
  '1. ZERO-GUESSING RULE: NEVER invent, estimate, or fill in missing weights, sets, rep targets, hold durations, or rest times. If a value is not explicitly written in the source, output 0 for numeric fields or an empty string for text fields, and list the missing field names in missingFieldsCsv (comma-separated from: sets,reps,holdSeconds,restSeconds,weight).',
  '2. Scope is strictly strength workouts and mobility / physio stretches. Ignore meal plans or nutrition tables.',
  '3. Mark physical therapy, rehab drills, foam rolling, or mobility stretches with isPhysioOrMobility = true, or place standalone daily stretch routines in mobilityItems.',
  '4. Keep exact exercise names from the user input in rawName.',
  '5. Never provide medical diagnoses or clinical injury advice.'
].join('\n');

const AUDIT_EXPLANATION_SYSTEM_INSTRUCTION = [
  'You write concise, encouraging Grade 6-8 plain-English explanations for already-computed workout audit findings.',
  'STRICT RULES:',
  '1. NEVER calculate new set totals or alter numbers — use only the exact computed findings provided.',
  '2. NEVER provide medical diagnoses, clinical injury prescriptions, or medical advice.',
  '3. NEVER suggest modifying, reducing, or removing any physio, rehab, or mobility stretching items.',
  '4. Keep each explanation to 1 or 2 short, friendly sentences.'
].join('\n');

/**
 * Flat, shallow Structured Output schema passed ONLY in `config.responseSchema`.
 */
export function buildImportPlanExtractionSchema() {
  return {
    type: Type.OBJECT,
    properties: {
      planName: { type: Type.STRING },
      days: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            dayNumber: { type: Type.INTEGER },
            title: { type: Type.STRING },
            focusLabel: { type: Type.STRING },
            exercises: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  rawName: { type: Type.STRING },
                  sets: { type: Type.INTEGER },
                  reps: { type: Type.STRING },
                  holdSeconds: { type: Type.INTEGER },
                  restSeconds: { type: Type.INTEGER },
                  weight: { type: Type.NUMBER },
                  weightUnit: { type: Type.STRING },
                  rir: { type: Type.INTEGER },
                  supersetGroup: { type: Type.STRING },
                  notes: { type: Type.STRING },
                  videoUrl: { type: Type.STRING },
                  isPhysioOrMobility: { type: Type.BOOLEAN },
                  missingFieldsCsv: { type: Type.STRING }
                },
                required: [
                  'rawName',
                  'sets',
                  'reps',
                  'holdSeconds',
                  'restSeconds',
                  'isPhysioOrMobility',
                  'missingFieldsCsv'
                ]
              }
            }
          },
          required: ['dayNumber', 'title', 'focusLabel', 'exercises']
        }
      },
      mobilityItems: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            rawName: { type: Type.STRING },
            sets: { type: Type.INTEGER },
            reps: { type: Type.STRING },
            holdSeconds: { type: Type.INTEGER },
            frequencyNote: { type: Type.STRING },
            notes: { type: Type.STRING },
            videoUrl: { type: Type.STRING }
          },
          required: ['rawName', 'sets', 'reps', 'holdSeconds', 'frequencyNote']
        }
      },
      warnings: {
        type: Type.ARRAY,
        items: { type: Type.STRING }
      }
    },
    required: ['planName', 'days', 'mobilityItems', 'warnings']
  };
}

export function buildAuditExplanationSchema() {
  return {
    type: Type.OBJECT,
    properties: {
      overallSummary: { type: Type.STRING },
      issueNotes: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            issueId: { type: Type.STRING },
            plainExplanation: { type: Type.STRING }
          },
          required: ['issueId', 'plainExplanation']
        }
      }
    },
    required: ['overallSummary', 'issueNotes']
  };
}

function resolveSupabaseCredentials(env = process.env) {
  const supabaseUrl = String(
    env.SUPABASE_URL || env.VITE_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || ''
  )
    .trim()
    .replace(/\/+$/, '');

  const serviceKey = String(
    env.SUPABASE_SERVICE_ROLE_KEY ||
      env.SUPABASE_SECRET_KEY ||
      env.SUPABASE_ANON_KEY ||
      env.VITE_SUPABASE_ANON_KEY ||
      env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      ''
  ).trim();

  const anonKey = String(
    env.SUPABASE_ANON_KEY ||
      env.VITE_SUPABASE_ANON_KEY ||
      env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      serviceKey ||
      ''
  ).trim();

  if (
    !supabaseUrl ||
    !serviceKey ||
    supabaseUrl.includes('your-project-id') ||
    serviceKey.includes('your_supabase_')
  ) {
    return { supabaseUrl: '', serviceKey: '', anonKey: '' };
  }
  return { supabaseUrl, serviceKey, anonKey };
}

function extractBearerToken(req) {
  const header =
    req && req.headers && (req.headers.authorization || req.headers.Authorization)
      ? String(req.headers.authorization || req.headers.Authorization).trim()
      : '';
  if (!header.toLowerCase().startsWith('bearer ')) return '';
  return header.slice(7).trim();
}

function normalizeVerifiedEmail(raw) {
  const clean = String(raw || '').trim().toLowerCase();
  if (
    !clean ||
    clean === 'default' ||
    clean === 'guest' ||
    clean === 'guest_local' ||
    clean === 'anonymous' ||
    /@7amgym\.app$/i.test(clean)
  ) {
    return '';
  }
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean) ? clean : '';
}

export function sanitizeHttpVideoUrlServer(rawUrl) {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048 || /[\s<>'"`]/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (!parsed.hostname || !parsed.hostname.includes('.')) return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function matchServerLibraryName(rawName, isMobility) {
  if (isMobility) {
    return { matchedLibraryId: 'lib_physio_mobility', matchedLibraryName: rawName, confidence: 0.95, needsConfirmation: false };
  }
  const clean = String(rawName || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s/-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) {
    return { matchedLibraryId: null, matchedLibraryName: null, confidence: 0, needsConfirmation: true };
  }
  const isAssisted = clean.includes('assisted');
  let best = null;
  let bestScore = 0;

  for (const entry of SERVER_LIBRARY_ALIASES) {
    if (entry.id === 'lib_overhand_pullup' && isAssisted) continue;
    if (entry.id === 'lib_assisted_pullup' && !isAssisted) continue;
    for (const term of [entry.name.toLowerCase(), ...entry.terms]) {
      if (clean === term) {
        best = entry;
        bestScore = 1.0;
        break;
      }
      if (clean.includes(term) || term.includes(clean)) {
        const ratio = Math.min(clean.length, term.length) / Math.max(clean.length, term.length);
        const sc = 0.84 + 0.14 * ratio;
        if (sc > bestScore) {
          bestScore = sc;
          best = entry;
        }
      }
    }
  }

  if (best && bestScore >= 0.8) {
    return {
      matchedLibraryId: best.id,
      matchedLibraryName: best.name,
      confidence: Number(bestScore.toFixed(2)),
      needsConfirmation: false
    };
  }
  return {
    matchedLibraryId: best ? best.id : null,
    matchedLibraryName: best ? best.name : null,
    confidence: Number(bestScore.toFixed(2)),
    needsConfirmation: true
  };
}

/**
 * Extracts readable XML text from unencrypted `.docx` (`word/document.xml`) or `.xlsx` (`xl/sharedStrings.xml` + sheets)
 * ZIP buffers entirely in memory without writing temporary files.
 */
export function extractTextFromOfficeZipBuffer(buf, ext) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) return '';
  // Reject OLE encrypted Office containers (D0 CF 11 E0)
  if (buf[0] === 0xd0 && buf[1] === 0xcf && buf[2] === 0x11 && buf[3] === 0xe0) {
    const err = new Error(
      'This Office file is password-protected. Please remove the password first or copy and paste your plan text.'
    );
    err.statusCode = 400;
    throw err;
  }
  if (buf[0] !== 0x50 || buf[1] !== 0x4b) {
    return '';
  }

  const xmlChunks = [];
  let offset = 0;
  while (offset + 30 <= buf.length) {
    const sig = buf.readUInt32LE(offset);
    if (sig !== 0x04034b50) break;
    const compression = buf.readUInt16LE(offset + 8);
    const compSize = buf.readUInt32LE(offset + 18);
    const nameLen = buf.readUInt16LE(offset + 26);
    const extraLen = buf.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    if (dataStart + compSize > buf.length) break;

    const entryName = buf.subarray(nameStart, nameStart + nameLen).toString('utf8');
    const isTargetXml =
      ext === '.docx'
        ? entryName === 'word/document.xml'
        : entryName === 'xl/sharedStrings.xml' || /^xl\/worksheets\/sheet\d+\.xml$/i.test(entryName);

    if (isTargetXml && compSize > 0) {
      try {
        const rawSlice = buf.subarray(dataStart, dataStart + compSize);
        const xmlBuf =
          compression === 0
            ? rawSlice
            : compression === 8
              ? inflateRawSync(rawSlice)
              : null;
        if (xmlBuf) {
          const xmlStr = xmlBuf
            .toString('utf8')
            .replace(/<\/(?:w:p|row|si|t)>/gi, '\n')
            .replace(/<[^>]+>/g, ' ')
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/[ \t]{2,}/g, ' ');
          xmlChunks.push(xmlStr.trim());
        }
      } catch {
        // Ignore unreadable zip entry
      }
    }
    offset = dataStart + compSize;
  }
  return xmlChunks.filter(Boolean).join('\n').trim();
}

function sanitizeServerParsedPlan(rawParsed, fileNameFallback) {
  const src = rawParsed && typeof rawParsed === 'object' ? rawParsed : {};
  const planName =
    String(src.planName || fileNameFallback || 'Imported Plan').trim().slice(0, 80) ||
    'Imported Plan';

  const posInt = (v, cap) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.min(cap, Math.round(n)) : null;
  };
  const posFloat = (v, cap) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? Math.min(cap, Math.round(n * 100) / 100) : null;
  };

  const days = [];
  const rawDays = Array.isArray(src.days) ? src.days : [];
  rawDays.slice(0, 7).forEach((d, dIdx) => {
    if (!d || typeof d !== 'object') return;
    const rawExs = Array.isArray(d.exercises) ? d.exercises : [];
    const exercises = [];

    rawExs.slice(0, 25).forEach((ex) => {
      if (!ex || typeof ex !== 'object') return;
      const rawName = String(ex.rawName || ex.name || '').trim().slice(0, 100);
      if (!rawName) return;
      const isMobility = Boolean(ex.isPhysioOrMobility);
      const sets = posInt(ex.sets, 20);
      const repsStr = typeof ex.reps === 'string' ? ex.reps.trim() : '';
      const reps = repsStr && repsStr !== '0' && repsStr.toLowerCase() !== 'null' ? repsStr.slice(0, 32) : null;
      const holdSeconds = posInt(ex.holdSeconds, 1800);
      const restSeconds = posInt(ex.restSeconds, 900);
      const weight = posFloat(ex.weight, 2500);
      const weightUnit =
        ex.weightUnit === 'kg' ? 'kg' : ex.weightUnit === 'lbs' ? 'lbs' : null;
      const rirNum = Number(ex.rir);
      const rir =
        ex.rir !== null &&
        ex.rir !== undefined &&
        ex.rir !== '' &&
        Number.isFinite(rirNum) &&
        rirNum >= 0 &&
        rirNum <= 6 &&
        !(rirNum === 0 && String(ex.missingFieldsCsv || '').includes('rir'))
          ? Math.round(rirNum)
          : null;

      const missing = new Set();
      if (typeof ex.missingFieldsCsv === 'string') {
        ex.missingFieldsCsv
          .split(',')
          .map((t) => t.trim())
          .forEach((t) => {
            if (['sets', 'reps', 'holdSeconds', 'restSeconds', 'weight'].includes(t)) {
              missing.add(t);
            }
          });
      }
      if (sets === null) missing.add('sets');
      if (reps === null && holdSeconds === null) {
        missing.add(isMobility ? 'holdSeconds' : 'reps');
      }
      if (!isMobility && restSeconds === null) {
        missing.add('restSeconds');
      }

      const lib = matchServerLibraryName(rawName, isMobility);

      exercises.push({
        rawName,
        name: !lib.needsConfirmation && lib.matchedLibraryName ? lib.matchedLibraryName : rawName,
        matchedLibraryId: lib.matchedLibraryId,
        matchedLibraryName: lib.matchedLibraryName,
        matchConfidence: lib.confidence,
        needsConfirmation: isMobility ? false : lib.needsConfirmation,
        sets,
        reps,
        holdSeconds,
        restSeconds,
        weight,
        weightUnit: weight !== null ? weightUnit || 'lbs' : null,
        rir: rir === 0 ? null : rir,
        supersetGroup:
          typeof ex.supersetGroup === 'string' && ex.supersetGroup.trim()
            ? ex.supersetGroup.trim().slice(0, 12)
            : null,
        notes: String(ex.notes || '').trim().slice(0, 280),
        videoUrl: sanitizeHttpVideoUrlServer(ex.videoUrl),
        isPhysioOrMobility: isMobility,
        missingFields: Array.from(missing)
      });
    });

    if (exercises.length > 0) {
      days.push({
        dayNumber: dIdx + 1,
        title: String(d.title || `Day ${dIdx + 1}`).trim().slice(0, 64) || `Day ${dIdx + 1}`,
        focusLabel:
          String(d.focusLabel || `Workout ${dIdx + 1}`).trim().slice(0, 40) ||
          `Workout ${dIdx + 1}`,
        exercises
      });
    }
  });

  const mobilityItems = [];
  const rawMob = Array.isArray(src.mobilityItems) ? src.mobilityItems : [];
  rawMob.slice(0, 30).forEach((m) => {
    if (!m || typeof m !== 'object') return;
    const rawName = String(m.rawName || m.name || '').trim().slice(0, 100);
    if (!rawName) return;
    const sets = posInt(m.sets, 15);
    const repsStr = typeof m.reps === 'string' ? m.reps.trim() : '';
    const reps = repsStr && repsStr !== '0' && repsStr.toLowerCase() !== 'null' ? repsStr.slice(0, 32) : null;
    const holdSeconds = posInt(m.holdSeconds, 1800);
    const missing = [];
    if (sets === null) missing.push('sets');
    if (reps === null && holdSeconds === null) missing.push('holdSeconds');

    mobilityItems.push({
      rawName,
      name: rawName,
      sets,
      reps,
      holdSeconds,
      frequencyNote: String(m.frequencyNote || 'Daily').trim().slice(0, 60),
      notes: String(m.notes || '').trim().slice(0, 280),
      videoUrl: sanitizeHttpVideoUrlServer(m.videoUrl),
      isPhysioOrMobility: true,
      missingFields: missing
    });
  });

  const warnings = Array.isArray(src.warnings)
    ? src.warnings
        .map((w) => String(w || '').trim())
        .filter(Boolean)
        .slice(0, 10)
    : [];

  return {
    planName,
    days,
    mobilityItems,
    warnings
  };
}

async function verifyCallerSupabaseJwt({ supabaseUrl, anonKey, serviceKey, bearerToken, fetchImpl }) {
  if (!bearerToken) {
    return { ok: false, status: 401, email: '', userId: '', error: 'Sign in required to use the AI Plan Importer.' };
  }
  const verifyResp = await fetchImpl(`${supabaseUrl}/auth/v1/user`, {
    method: 'GET',
    headers: {
      apikey: anonKey || serviceKey,
      Authorization: `Bearer ${bearerToken}`
    }
  });
  if (!verifyResp.ok) {
    return {
      ok: false,
      status: 401,
      email: '',
      userId: '',
      error: 'Your sign-in session expired. Please log in again to import a plan.'
    };
  }
  const userJson = await verifyResp.json().catch(() => null);
  const email = normalizeVerifiedEmail(userJson && userJson.email);
  const userId = String((userJson && userJson.id) || '').trim();
  if (!email || !userId) {
    return {
      ok: false,
      status: 401,
      email: '',
      userId: '',
      error: 'Valid authenticated account email is required to import a plan.'
    };
  }
  return { ok: true, status: 200, email, userId, error: null };
}

/**
 * Persistent Per-User UTC Daily Rate Limit stored in Supabase `gym_state` (`user_<email>`).
 * Survives Vercel cold starts without any in-memory Map.
 */
async function checkAndIncrementPersistentDailyRateLimit({
  supabaseUrl,
  serviceKey,
  email,
  nowDate,
  fetchImpl,
  consumeQuota = true
}) {
  const recordId = `user_${email}`;
  const todayUtc = nowDate.toISOString().slice(0, 10);
  const nowIso = nowDate.toISOString();
  const headers = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json'
  };

  const readResp = await fetchImpl(
    `${supabaseUrl}/rest/v1/gym_state?id=eq.${encodeURIComponent(recordId)}&select=id,data,updated_at`,
    { method: 'GET', headers }
  );

  if (!readResp.ok) {
    return {
      ok: false,
      status: 502,
      allowed: false,
      usedToday: 0,
      remainingToday: 0,
      error: 'Could not verify daily import quota in cloud database. Please try again.'
    };
  }

  const rows = await readResp.json().catch(() => []);
  const existingRow = Array.isArray(rows) ? rows.find((r) => r && r.id === recordId) : null;
  const existingData =
    existingRow && existingRow.data && typeof existingRow.data === 'object'
      ? { ...existingRow.data }
      : {
          userProfile: { email, isGuest: false },
          onboardingCompleted: false
        };

  const prevRl =
    existingData.importPlanRateLimit && typeof existingData.importPlanRateLimit === 'object'
      ? existingData.importPlanRateLimit
      : null;
  const usedToday =
    prevRl && prevRl.utcDate === todayUtc ? Math.max(0, Math.floor(Number(prevRl.count) || 0)) : 0;

  if (usedToday >= MAX_DAILY_PLAN_IMPORTS_UTC) {
    return {
      ok: true,
      status: 429,
      allowed: false,
      usedToday,
      remainingToday: 0,
      error: `You have used all ${MAX_DAILY_PLAN_IMPORTS_UTC} AI plan imports for today (UTC). Please try again tomorrow.`
    };
  }

  if (!consumeQuota) {
    return {
      ok: true,
      status: 200,
      allowed: true,
      usedToday,
      remainingToday: MAX_DAILY_PLAN_IMPORTS_UTC - usedToday,
      error: null
    };
  }

  const nextCount = usedToday + 1;
  existingData.importPlanRateLimit = {
    utcDate: todayUtc,
    count: nextCount,
    lastImportAt: nowIso
  };

  const preservedUpdatedAt =
    (existingRow && typeof existingRow.updated_at === 'string' && existingRow.updated_at) ||
    (typeof existingData.updatedAt === 'string' && existingData.updatedAt) ||
    nowIso;

  let writeResp = await fetchImpl(`${supabaseUrl}/rest/v1/gym_state?on_conflict=id`, {
    method: 'POST',
    headers: {
      ...headers,
      Prefer: 'resolution=merge-duplicates,return=minimal'
    },
    body: JSON.stringify([
      {
        id: recordId,
        data: existingData,
        updated_at: preservedUpdatedAt
      }
    ])
  });

  if (!writeResp.ok && writeResp.status === 400) {
    writeResp = await fetchImpl(`${supabaseUrl}/rest/v1/gym_state?on_conflict=id`, {
      method: 'POST',
      headers: {
        ...headers,
        Prefer: 'resolution=merge-duplicates,return=minimal'
      },
      body: JSON.stringify([
        {
          id: recordId,
          data: existingData
        }
      ])
    });
  }

  if (!writeResp.ok) {
    return {
      ok: false,
      status: 502,
      allowed: false,
      usedToday,
      remainingToday: 0,
      error: 'Could not update daily import counter in cloud database. Please try again.'
    };
  }

  return {
    ok: true,
    status: 200,
    allowed: true,
    usedToday: nextCount,
    remainingToday: Math.max(0, MAX_DAILY_PLAN_IMPORTS_UTC - nextCount),
    error: null
  };
}

async function callGeminiWithFallback(ai, params) {
  try {
    const response = await ai.models.generateContent({
      model: PRIMARY_IMPORT_MODEL,
      ...params
    });
    return { response, modelUsed: PRIMARY_IMPORT_MODEL };
  } catch (firstErr) {
    const status = firstErr && typeof firstErr.status === 'number' ? firstErr.status : 0;
    const msg = String(firstErr instanceof Error ? firstErr.message : firstErr || '');
    const retryable =
      status === 429 ||
      status === 500 ||
      status === 502 ||
      status === 503 ||
      status === 504 ||
      /\b(503|429|UNAVAILABLE|RESOURCE_EXHAUSTED|not found)\b/i.test(msg);
    if (!retryable) throw firstErr;
    const response = await ai.models.generateContent({
      model: FALLBACK_IMPORT_MODEL,
      ...params
    });
    return { response, modelUsed: FALLBACK_IMPORT_MODEL };
  }
}

export function createImportPlanApiHandler(deps = {}) {
  const fetchImpl = deps.fetchImpl || fetch;
  const getEnv = deps.getEnv || (() => process.env);
  const getNow = deps.getNow || (() => new Date());
  const createGeminiClient =
    deps.createGeminiClient ||
    ((apiKey) =>
      new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } }
      }));

  return async function handler(req, res) {
    const rawOrigin = req && req.headers && req.headers.origin ? String(req.headers.origin) : '';
    res.setHeader('Access-Control-Allow-Origin', rawOrigin || '*');
    if (rawOrigin) {
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
    }
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Cache-Control');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    if (req.method !== 'POST') {
      return res.status(405).json({ ok: false, error: 'Method not allowed' });
    }

    const env = getEnv();
    const { supabaseUrl, serviceKey, anonKey } = resolveSupabaseCredentials(env);
    if (!supabaseUrl || !serviceKey) {
      return res.status(503).json({
        ok: false,
        configured: false,
        error: 'Cloud authentication is not configured on the server.'
      });
    }

    const geminiApiKey = String(env.GEMINI_API_KEY || '').trim();
    const injectedAi = req && req.__testGeminiClient ? req.__testGeminiClient : null;
    if (!geminiApiKey && !injectedAi) {
      return res.status(503).json({
        ok: false,
        configured: false,
        error: 'GEMINI_API_KEY is not configured on the server.'
      });
    }

    // 1. Server-side Supabase JWT verification
    const bearerToken = extractBearerToken(req);
    const verified = await verifyCallerSupabaseJwt({
      supabaseUrl,
      anonKey,
      serviceKey,
      bearerToken,
      fetchImpl
    });
    if (!verified.ok) {
      return res.status(verified.status).json({
        ok: false,
        requiresAuth: true,
        error: verified.error
      });
    }

    // Parse JSON body safely
    let body = {};
    try {
      body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    } catch {
      return res.status(400).json({
        ok: false,
        error: 'Invalid JSON request body.'
      });
    }

    const action = String(body.action || 'parse_plan').trim().toLowerCase();

    // Optional bounded plain-English explanation pass for deterministic audit findings (does NOT consume extra daily import quota)
    if (action === 'explain_audit') {
      const deterministicFindings =
        body.deterministicAudit && typeof body.deterministicAudit === 'object'
          ? body.deterministicAudit
          : null;
      if (!deterministicFindings) {
        return res.status(400).json({
          ok: false,
          error: 'deterministicAudit payload is required.'
        });
      }
      try {
        const ai = injectedAi || createGeminiClient(geminiApiKey);
        const { response } = await callGeminiWithFallback(ai, {
          contents: `Write short, friendly plain-English explanations for these locked deterministic workout audit findings:\n${JSON.stringify(
            deterministicFindings
          ).slice(0, 12000)}`,
          config: {
            systemInstruction: AUDIT_EXPLANATION_SYSTEM_INSTRUCTION,
            responseMimeType: 'application/json',
            responseSchema: buildAuditExplanationSchema()
          }
        });
        const parsedNotes = JSON.parse((response.text || '{}').trim());
        return res.status(200).json({
          ok: true,
          aiOverlay: {
            overallSummary:
              typeof parsedNotes.overallSummary === 'string'
                ? parsedNotes.overallSummary.slice(0, 320)
                : '',
            issueNotes: Array.isArray(parsedNotes.issueNotes) ? parsedNotes.issueNotes : []
          }
        });
      } catch {
        return res.status(200).json({
          ok: true,
          aiOverlay: null
        });
      }
    }

    // 2. Validate input payload & 3 MB raw file size cap BEFORE consuming daily rate-limit quota
    const rawTextInput = typeof body.rawText === 'string' ? body.rawText.trim() : '';
    const fileName = typeof body.fileName === 'string' ? body.fileName.trim().slice(0, 140) : '';
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';
    const base64Data = typeof body.base64Data === 'string' ? body.base64Data.trim() : '';
    const declaredSize = Number(body.fileSizeBytes || 0);

    if (!rawTextInput && !base64Data) {
      return res.status(400).json({
        ok: false,
        error: 'Please paste a workout or mobility plan, or upload a file up to 3 MB.'
      });
    }

    if (rawTextInput.length > 120000) {
      return res.status(413).json({
        ok: false,
        error: 'Pasted text is too long. Please shorten it to a single weekly plan or mobility sheet.'
      });
    }

    let geminiContents = null;
    if (base64Data) {
      if (declaredSize > MAX_IMPORT_RAW_FILE_BYTES) {
        return res.status(413).json({
          ok: false,
          error:
            'This file is larger than the 3 MB limit. Please upload a smaller file or paste your plan text directly.'
        });
      }

      const cleanBase64 = base64Data.replace(/^data:[^;]+;base64,/i, '');
      const fileBuf = Buffer.from(cleanBase64, 'base64');
      if (fileBuf.byteLength === 0) {
        return res.status(400).json({
          ok: false,
          error: 'Uploaded file was empty. Please choose a valid file.'
        });
      }
      if (fileBuf.byteLength > MAX_IMPORT_RAW_FILE_BYTES) {
        return res.status(413).json({
          ok: false,
          error:
            'This file is larger than the 3 MB limit. Please upload a smaller file or paste your plan text directly.'
        });
      }

      const lowerFileName = fileName.toLowerCase();
      const dotIdx = lowerFileName.lastIndexOf('.');
      const ext = dotIdx >= 0 ? lowerFileName.slice(dotIdx) : '';
      if (ext && !ALLOWED_EXTENSIONS.has(ext)) {
        return res.status(400).json({
          ok: false,
          error:
            'Unsupported file type. Please upload a .pdf, .docx, .xlsx, .csv, .txt, .png, .jpg, or .webp file.'
        });
      }

      if (ext === '.pdf') {
        const headerPreview = fileBuf.subarray(0, Math.min(fileBuf.length, 65536)).toString('latin1');
        if (/\/Encrypt\b/.test(headerPreview)) {
          return res.status(400).json({
            ok: false,
            error:
              'This PDF is password-protected. Please unlock it first or copy and paste your plan text.'
          });
        }
        geminiContents = [
          {
            role: 'user',
            parts: [
              {
                inlineData: {
                  mimeType: 'application/pdf',
                  data: cleanBase64
                }
              },
              {
                text: 'Extract every workout day, exercise, and physio/mobility item from this uploaded PDF without guessing any missing values.'
              }
            ]
          }
        ];
      } else if (ext === '.docx' || ext === '.xlsx') {
        let officeText = '';
        try {
          officeText = extractTextFromOfficeZipBuffer(fileBuf, ext);
        } catch (officeErr) {
          return res.status(officeErr.statusCode || 400).json({
            ok: false,
            error:
              officeErr instanceof Error
                ? officeErr.message
                : 'Could not read that Office document. Please paste the plan text directly.'
          });
        }
        if (!officeText) {
          return res.status(400).json({
            ok: false,
            error:
              'Could not find readable text inside that document. Please copy and paste your workout text instead.'
          });
        }
        geminiContents = `Extract every workout day, exercise, and physio/mobility item from this ${ext} document without guessing missing values:\n\n${officeText.slice(
          0,
          80000
        )}`;
      } else if (ext === '.csv' || ext === '.txt' || mimeType.startsWith('text/')) {
        const decodedText = fileBuf.toString('utf8').trim();
        if (!decodedText) {
          return res.status(400).json({
            ok: false,
            error: 'That text file was empty. Please choose a file with workout or stretch entries.'
          });
        }
        geminiContents = `Extract every workout day, exercise, and physio/mobility item from this ${
          ext || 'text'
        } file without guessing missing values:\n\n${decodedText.slice(0, 80000)}`;
      } else {
        // Image (.png, .jpg, .jpeg, .webp)
        const resolvedImageMime =
          ext === '.png'
            ? 'image/png'
            : ext === '.webp'
              ? 'image/webp'
              : mimeType.startsWith('image/')
                ? mimeType
                : 'image/jpeg';
        geminiContents = [
          {
            role: 'user',
            parts: [
              {
                inlineData: {
                  mimeType: resolvedImageMime,
                  data: cleanBase64
                }
              },
              {
                text: 'Extract every workout day, exercise, and physio/mobility item visible in this uploaded photo/screenshot without guessing any missing values.'
              }
            ]
          }
        ];
      }
    } else {
      geminiContents = `Extract every workout day, exercise, and physio/mobility item from this pasted plan without guessing any missing values:\n\n${rawTextInput}`;
    }

    // 3. Enforce persistent per-user daily rate limit (max 5 imports per UTC day in Supabase)
    const quota = await checkAndIncrementPersistentDailyRateLimit({
      supabaseUrl,
      serviceKey,
      email: verified.email,
      nowDate: getNow(),
      fetchImpl,
      consumeQuota: true
    });

    if (!quota.ok || !quota.allowed) {
      return res.status(quota.status).json({
        ok: false,
        rateLimited: quota.status === 429,
        limitPerDay: MAX_DAILY_PLAN_IMPORTS_UTC,
        remainingImportsToday: quota.remainingToday,
        error: quota.error
      });
    }

    // 4. Call Google Gemini API using Structured Outputs (`application/json` + flat `responseSchema`)
    try {
      const ai = injectedAi || createGeminiClient(geminiApiKey);
      const { response, modelUsed } = await callGeminiWithFallback(ai, {
        contents: geminiContents,
        config: {
          systemInstruction: PLAN_EXTRACTION_SYSTEM_INSTRUCTION,
          responseMimeType: 'application/json',
          responseSchema: buildImportPlanExtractionSchema()
        }
      });

      const rawText = String(response && response.text ? response.text : '').trim();
      if (!rawText) {
        return res.status(502).json({
          ok: false,
          error: 'The AI parser returned an empty response. Please try again.'
        });
      }

      const rawJson = JSON.parse(rawText);
      const sanitizedPlan = sanitizeServerParsedPlan(rawJson, fileName || null);

      if (sanitizedPlan.days.length === 0 && sanitizedPlan.mobilityItems.length === 0) {
        return res.status(422).json({
          ok: false,
          remainingImportsToday: quota.remainingToday,
          error:
            'No workout exercises or mobility stretches were detected. Check that your text or file contains exercise names (not just a meal plan).'
        });
      }

      return res.status(200).json({
        ok: true,
        model: modelUsed,
        limitPerDay: MAX_DAILY_PLAN_IMPORTS_UTC,
        usedImportsToday: quota.usedToday,
        remainingImportsToday: quota.remainingToday,
        parsedPlan: {
          ...sanitizedPlan,
          sourceType: base64Data ? 'uploaded_file' : 'pasted_text',
          sourceFileName: fileName || null
        }
      });
    } catch (err) {
      const msg = String(err instanceof Error ? err.message : err || '');
      const friendly = /429|RESOURCE_EXHAUSTED/i.test(msg)
        ? 'The AI parser is busy right now. Please wait a few seconds and try again.'
        : 'Could not parse that plan right now. Please check your text or file and try again.';
      return res.status(502).json({
        ok: false,
        remainingImportsToday: quota.remainingToday,
        error: friendly
      });
    }
  };
}

export default createImportPlanApiHandler();
