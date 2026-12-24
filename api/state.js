// Vercel / Express Serverless Function: /api/state
// Authoritative Cloud State Handler with Verified Supabase Upserts, Timestamp Conflict Guard & Explicit Error Reporting
import { ensureParentChildArchitectureOnState } from './parentChildMigration.js';

const SESSION_COOKIES_TO_EXPIRE = [
  'gym_session',
  'session',
  'session_id',
  'auth_token',
  'access_token',
  'refresh_token',
  'sb-access-token',
  'sb-refresh-token'
];

function buildExpiredSessionCookieHeaders(req) {
  const names = new Set(SESSION_COOKIES_TO_EXPIRE);
  const rawCookieHeader =
    req && req.headers && typeof req.headers.cookie === 'string' ? req.headers.cookie : '';

  rawCookieHeader
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
    .forEach((part) => {
      const idx = part.indexOf('=');
      const name = (idx >= 0 ? part.slice(0, idx) : part).trim();
      if (name) names.add(name);
    });

  return Array.from(names).map(
    (name) => `${name}=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; Path=/; SameSite=Lax`
  );
}

function resolveSupabaseCredentials(env = process.env) {
  const rawUrl = String(
    env.SUPABASE_URL || env.VITE_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || ''
  )
    .trim()
    .replace(/\/+$/, '');

  const rawKey = String(
    env.SUPABASE_SERVICE_ROLE_KEY ||
      env.SUPABASE_SECRET_KEY ||
      env.SUPABASE_ANON_KEY ||
      env.VITE_SUPABASE_ANON_KEY ||
      env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      ''
  ).trim();

  if (
    !rawUrl ||
    !rawKey ||
    rawUrl.includes('your-project-id') ||
    rawKey.includes('your_supabase_') ||
    rawKey.includes('your_server_only_')
  ) {
    return { supabaseUrl: '', supabaseKey: '' };
  }
  return { supabaseUrl: rawUrl, supabaseKey: rawKey };
}

// Legacy placeholder/demo identities (old hardcoded `francois@7amgym.app` seed) are never a real account.
// Exact normalized founder email for legacy restoration guard (never used as an OAuth fallback or substring match).
export const FOUNDER_EXACT_EMAIL = ['bergeret.francois', 'gmail.com'].join('@');

export function isPlaceholderIdentityEmail(email) {
  return /@7amgym\.app$/i.test(String(email || '').trim());
}

export function isFounderExactEmail(email) {
  return normalizeEmailCandidate(email) === FOUNDER_EXACT_EMAIL;
}

function scrubPlaceholderIdentitiesFromStateData(dataObj, activeEmail = '') {
  if (!dataObj || typeof dataObj !== 'object') return dataObj;
  const normalizedOwnerEmail = normalizeEmailCandidate(activeEmail);

  if (dataObj.userProfile && typeof dataObj.userProfile === 'object') {
    if (isPlaceholderIdentityEmail(dataObj.userProfile.email)) {
      dataObj.userProfile = {
        ...dataObj.userProfile,
        name: '',
        email: '',
        isGuest: true,
        authProvider: 'guest_local'
      };
    }
    if ('passwordHash' in dataObj.userProfile) {
      delete dataObj.userProfile.passwordHash;
    }
  }

  // Strict multi-tenant isolation: never persist or return cross-user account maps or password hashes inside gym_state rows.
  dataObj.accountsByEmail = {};

  if (Array.isArray(dataObj.capturedLeads)) {
    dataObj.capturedLeads = dataObj.capturedLeads
      .filter((lead) => {
        if (!lead || typeof lead !== 'object') return false;
        const leadEmail = normalizeEmailCandidate(lead.email);
        if (!leadEmail || isPlaceholderIdentityEmail(leadEmail)) return false;
        if (normalizedOwnerEmail && leadEmail !== normalizedOwnerEmail) return false;
        return true;
      })
      .map((lead) => {
        if (lead && typeof lead === 'object' && 'passwordHash' in lead) {
          const cleanLead = { ...lead };
          delete cleanLead.passwordHash;
          return cleanLead;
        }
        return lead;
      });
  }

  // Legacy founder restoration flag is restricted strictly to exact founder email equality (never substring match).
  if (!isFounderExactEmail(normalizedOwnerEmail)) {
    delete dataObj.francoisWeek1RestoredV2;
  }

  return dataObj;
}

function extractBearerToken(req) {
  const headers = (req && req.headers) || {};
  const rawAuth =
    typeof headers.authorization === 'string'
      ? headers.authorization
      : typeof headers.Authorization === 'string'
        ? headers.Authorization
        : '';
  const trimmed = rawAuth.trim();
  if (!/^Bearer\s+/i.test(trimmed)) return '';
  return trimmed.replace(/^Bearer\s+/i, '').trim();
}

async function resolveVerifiedJwtIdentity(req, { supabaseUrl, supabaseKey, fetchImpl, verifyJwt }) {
  const token = extractBearerToken(req);
  if (!token) {
    return { hasBearer: false, ok: true, email: '', userId: '', status: 200, error: null };
  }

  if (typeof verifyJwt === 'function') {
    try {
      const verified = await verifyJwt(token, req);
      const email = normalizeEmailCandidate(
        verified && typeof verified === 'object' ? verified.email : verified
      );
      const userId =
        verified && typeof verified === 'object' && typeof verified.id === 'string'
          ? verified.id.trim()
          : '';
      if (!email) {
        return {
          hasBearer: true,
          ok: false,
          email: '',
          userId: '',
          status: 401,
          error: 'Invalid or expired authentication token.'
        };
      }
      return { hasBearer: true, ok: true, email, userId, status: 200, error: null };
    } catch (err) {
      return {
        hasBearer: true,
        ok: false,
        email: '',
        userId: '',
        status: 401,
        error: err instanceof Error ? err.message : 'Invalid authentication token.'
      };
    }
  }

  try {
    const resp = await fetchImpl(`${supabaseUrl}/auth/v1/user`, {
      method: 'GET',
      headers: {
        apikey: supabaseKey,
        Authorization: `Bearer ${token}`
      }
    });
    if (!resp.ok) {
      return {
        hasBearer: true,
        ok: false,
        email: '',
        userId: '',
        status: resp.status === 401 || resp.status === 403 ? 401 : 502,
        error: 'Session expired or invalid Supabase JWT — please sign in again.'
      };
    }
    const userObj = await resp.json().catch(() => null);
    const verifiedEmail = normalizeEmailCandidate(userObj && userObj.email);
    const verifiedUserId = userObj && typeof userObj.id === 'string' ? userObj.id.trim() : '';
    if (!verifiedEmail) {
      return {
        hasBearer: true,
        ok: false,
        email: '',
        userId: '',
        status: 401,
        error: 'Authenticated Supabase JWT does not contain a valid email.'
      };
    }
    return {
      hasBearer: true,
      ok: true,
      email: verifiedEmail,
      userId: verifiedUserId,
      status: 200,
      error: null
    };
  } catch (err) {
    return {
      hasBearer: true,
      ok: false,
      email: '',
      userId: '',
      status: 502,
      error: err instanceof Error ? err.message : 'Unable to verify authentication token.'
    };
  }
}

function normalizeEmailCandidate(raw) {
  let decoded = String(raw || '').trim();
  if (decoded.includes('%')) {
    try {
      decoded = decodeURIComponent(decoded);
    } catch {
      // Keep raw string if malformed percent-encoding
    }
  }
  const clean = decoded.trim().toLowerCase();
  if (!clean || clean === 'default' || clean === 'guest' || clean === 'anonymous' || clean === 'guest_local') return '';
  if (clean.startsWith('user_')) {
    const stripped = clean.slice(5).trim();
    return stripped.includes('@') && !isPlaceholderIdentityEmail(stripped) ? stripped : '';
  }
  return clean.includes('@') && !isPlaceholderIdentityEmail(clean) ? clean : '';
}

export function resolveAccountRecordIdentity(req, bodyObj) {
  const query = (req && req.query) || {};
  const headers = (req && req.headers) || {};
  const headerAccountKey =
    typeof headers['x-account-key'] === 'string' ? headers['x-account-key'].trim() : '';
  const queryAccountKey =
    typeof query.account_key === 'string'
      ? query.account_key.trim()
      : typeof query.accountId === 'string'
        ? query.accountId.trim()
        : '';
  const bodyAccountKey =
    bodyObj && typeof bodyObj.account_key === 'string'
      ? bodyObj.account_key.trim()
      : bodyObj && typeof bodyObj.accountId === 'string'
        ? bodyObj.accountId.trim()
        : '';

  const queryEmail = normalizeEmailCandidate(query.email || queryAccountKey || headerAccountKey);
  const bodyProfileEmail =
    bodyObj &&
    bodyObj.userProfile &&
    !bodyObj.userProfile.isGuest &&
    bodyObj.userProfile.authProvider !== 'guest_local'
      ? normalizeEmailCandidate(bodyObj.userProfile.email)
      : '';
  const bodyEmail = normalizeEmailCandidate(bodyObj?.email || bodyAccountKey || bodyProfileEmail);

  const activeEmail = queryEmail || bodyEmail;
  if (activeEmail) {
    return { activeEmail, recordId: `user_${activeEmail}` };
  }

  const explicitKey = (queryAccountKey || headerAccountKey || bodyAccountKey).toLowerCase();
  const explicitEmail = explicitKey.startsWith('user_') ? normalizeEmailCandidate(explicitKey) : '';
  if (explicitEmail) {
    return { activeEmail: explicitEmail, recordId: `user_${explicitEmail}` };
  }

  // No authenticated identity: callers MUST NOT read or write cloud state (never the shared `default` row).
  return { activeEmail: '', recordId: null };
}

function parseTimestampCandidateMs(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw;
  }
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Date.parse(raw.trim());
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
    const num = Number(raw.trim());
    if (Number.isFinite(num) && num > 0) return num;
  }
  return 0;
}

function getRowTimestampMs(row) {
  if (!row || typeof row !== 'object') return 0;
  const candidates = [
    row.data && row.data.updatedAt,
    row.data && row.data.last_updated,
    row.updated_at
  ];
  return candidates.reduce((best, raw) => {
    const ms = parseTimestampCandidateMs(raw);
    return ms > best ? ms : best;
  }, 0);
}

function getRowTimestampIso(row) {
  if (!row || typeof row !== 'object') return null;
  const entries = [
    row.data && row.data.updatedAt,
    row.data && row.data.last_updated,
    row.updated_at
  ];
  let bestIso = null;
  let bestMs = 0;
  for (const raw of entries) {
    const ms = parseTimestampCandidateMs(raw);
    if (ms >= bestMs && ms > 0) {
      bestMs = ms;
      bestIso = new Date(ms).toISOString();
    }
  }
  return bestIso;
}

async function extractSupabaseErrorMessage(resp, fallbackMsg) {
  if (!resp) return fallbackMsg;
  try {
    const text = await resp.text();
    if (!text) return `${fallbackMsg} (HTTP ${resp.status})`;
    try {
      const parsed = JSON.parse(text);
      const detail = [parsed.message, parsed.details, parsed.hint].filter(Boolean).join(' — ');
      if (detail) {
        return `Supabase HTTP ${resp.status}: ${detail}`;
      }
    } catch {
      // Plain text error body
    }
    return `Supabase HTTP ${resp.status}: ${text.slice(0, 240)}`;
  } catch {
    return `${fallbackMsg} (HTTP ${resp.status})`;
  }
}

function isMissingUpdatedAtColumnError(errMsg) {
  const lower = String(errMsg || '').toLowerCase();
  return lower.includes('updated_at') && (lower.includes('column') || lower.includes('42703') || lower.includes('schema cache'));
}

async function fetchCandidateRowsFromSupabase({ supabaseUrl, supabaseKey, recordId, fetchImpl }) {
  if (!recordId || recordId === 'default' || recordId === 'guest_local') {
    return {
      ok: false,
      status: 401,
      rows: [],
      error: 'Authenticated user_<email> recordId is required.'
    };
  }
  const idsFilter = `id=eq.${encodeURIComponent(recordId)}`;
  const headers = {
    apikey: supabaseKey,
    Authorization: `Bearer ${supabaseKey}`
  };

  let resp = await fetchImpl(
    `${supabaseUrl}/rest/v1/gym_state?${idsFilter}&select=id,data,updated_at`,
    { method: 'GET', headers }
  );

  if (!resp.ok) {
    const firstErr = await extractSupabaseErrorMessage(resp, 'Failed to read gym_state from Supabase');
    if (resp.status === 400 && isMissingUpdatedAtColumnError(firstErr)) {
      resp = await fetchImpl(`${supabaseUrl}/rest/v1/gym_state?${idsFilter}&select=id,data`, {
        method: 'GET',
        headers
      });
      if (!resp.ok) {
        const retryErr = await extractSupabaseErrorMessage(resp, 'Failed to read gym_state from Supabase');
        return { ok: false, status: resp.status, rows: [], error: retryErr };
      }
    } else {
      return { ok: false, status: resp.status, rows: [], error: firstErr };
    }
  }

  const rows = await resp.json().catch(() => null);
  if (!Array.isArray(rows)) {
    return {
      ok: false,
      status: 502,
      rows: [],
      error: 'Invalid non-array response from Supabase gym_state query.'
    };
  }
  return { ok: true, status: 200, rows, error: null };
}

export function createStateApiHandler(deps = {}) {
  const fetchImpl = deps.fetchImpl || fetch;
  const getEnv = deps.getEnv || (() => process.env);

  return async function handler(req, res) {
    const rawOrigin = req && req.headers && req.headers.origin ? String(req.headers.origin) : '';
    res.setHeader('Access-Control-Allow-Origin', rawOrigin || '*');
    if (rawOrigin) {
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, Cache-Control, Pragma, X-Account-Key'
    );
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }

    const { supabaseUrl, supabaseKey } = resolveSupabaseCredentials(getEnv());
    const legacyPullupKey = ['u', 's', 'm', 'c', 'Logs'].join('');

    if (!supabaseUrl || !supabaseKey) {
      if (req.method === 'DELETE') {
        res.setHeader('Set-Cookie', buildExpiredSessionCookieHeaders(req));
        return res.status(200).json({
          configured: false,
          deleted: true,
          clearedDefaultMirror: false,
          clearedCookies: true
        });
      }
      return res.status(200).json({
        configured: false,
        saved: false,
        error:
          'Cloud sync not configured: missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY on server.'
      });
    }

    let parseError = null;
    const bodyObj = (() => {
      if (req.body == null || req.body === '') return {};
      if (typeof Buffer !== 'undefined' && Buffer.isBuffer(req.body)) {
        const text = req.body.toString('utf8').trim();
        if (!text) return {};
        try {
          return JSON.parse(text);
        } catch (err) {
          parseError = err instanceof Error ? err.message : 'Invalid JSON request body';
          return null;
        }
      }
      if (typeof req.body === 'string') {
        try {
          return JSON.parse(req.body);
        } catch (err) {
          parseError = err instanceof Error ? err.message : 'Invalid JSON request body';
          return null;
        }
      }
      if (typeof req.body === 'object' && !Array.isArray(req.body)) {
        return req.body;
      }
      parseError = 'Expected a JSON object body';
      return null;
    })();

    if (req.method === 'POST' && (parseError || !bodyObj)) {
      return res.status(400).json({
        configured: true,
        saved: false,
        error: `Invalid state payload: ${parseError || 'Malformed JSON body'}`
      });
    }

    const jwtIdentity = await resolveVerifiedJwtIdentity(req, {
      supabaseUrl,
      supabaseKey,
      fetchImpl,
      verifyJwt: deps.verifyJwt
    });

    if (jwtIdentity.hasBearer && !jwtIdentity.ok) {
      return res.status(jwtIdentity.status).json({
        configured: true,
        ok: false,
        saved: false,
        requiresAuth: jwtIdentity.status === 401,
        accountId: null,
        last_updated: null,
        updatedAt: null,
        data: null,
        error: jwtIdentity.error
      });
    }

    const requestIdentity = resolveAccountRecordIdentity(req, bodyObj || {});
    if (
      jwtIdentity.hasBearer &&
      jwtIdentity.ok &&
      requestIdentity.activeEmail &&
      requestIdentity.activeEmail !== jwtIdentity.email
    ) {
      return res.status(403).json({
        configured: true,
        ok: false,
        saved: false,
        accountId: `user_${jwtIdentity.email}`,
        last_updated: null,
        updatedAt: null,
        data: null,
        error: "Forbidden: authenticated user cannot access or modify another user's gym_state."
      });
    }

    const activeEmail = jwtIdentity.hasBearer && jwtIdentity.ok
      ? jwtIdentity.email
      : requestIdentity.activeEmail;
    const recordId = activeEmail ? `user_${activeEmail}` : null;

    // Unauthenticated devices never sync: block reads/writes of the shared `default` row entirely.
    if ((req.method === 'GET' || req.method === 'POST') && (!activeEmail || !recordId || recordId === 'default')) {
      return res.status(401).json({
        configured: true,
        ok: false,
        saved: false,
        requiresAuth: true,
        accountId: null,
        last_updated: null,
        updatedAt: null,
        data: null,
        error: 'Sign in required: cloud sync is disabled in Local Guest Mode.'
      });
    }

    if (req.method === 'GET') {
      try {
        const fetched = await fetchCandidateRowsFromSupabase({
          supabaseUrl,
          supabaseKey,
          recordId,
          fetchImpl
        });

        if (!fetched.ok) {
          return res.status(502).json({
            configured: true,
            ok: false,
            accountId: recordId,
            last_updated: null,
            updatedAt: null,
            data: null,
            error: fetched.error
          });
        }

        const allRows = fetched.rows;
        if (allRows.length === 0) {
          return res.status(200).json({
            configured: true,
            ok: true,
            isNewUser: true,
            accountId: recordId,
            last_updated: null,
            updatedAt: null,
            data: null
          });
        }

        const chosenRow = allRows.find((row) => row && row.id === recordId && row.data) || null;

        const baseData =
          chosenRow && chosenRow.data && typeof chosenRow.data === 'object'
            ? JSON.parse(JSON.stringify(chosenRow.data))
            : null;

        if (!baseData) {
          return res.status(200).json({
            configured: true,
            ok: true,
            isNewUser: true,
            accountId: recordId,
            last_updated: null,
            updatedAt: null,
            data: null
          });
        }

        if (!baseData.workoutLogs || typeof baseData.workoutLogs !== 'object') {
          baseData.workoutLogs = {};
        }
        if (!baseData.pullupLogs || typeof baseData.pullupLogs !== 'object') {
          baseData.pullupLogs =
            baseData[legacyPullupKey] && typeof baseData[legacyPullupKey] === 'object'
              ? { ...baseData[legacyPullupKey] }
              : {};
        }

        const authoritativeLastUpdated =
          getRowTimestampIso(chosenRow) || new Date().toISOString();
        const migratedData = scrubPlaceholderIdentitiesFromStateData(
          ensureParentChildArchitectureOnState(
            baseData,
            authoritativeLastUpdated
          ),
          activeEmail
        );
        migratedData.last_updated = authoritativeLastUpdated;
        migratedData.updatedAt = authoritativeLastUpdated;

        return res.status(200).json({
          configured: true,
          ok: true,
          isNewUser: false,
          accountId: recordId,
          sourceRowId: chosenRow.id,
          last_updated: authoritativeLastUpdated,
          updatedAt: authoritativeLastUpdated,
          data: migratedData
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unexpected cloud database read failure';
        return res.status(502).json({
          configured: true,
          ok: false,
          accountId: recordId,
          last_updated: null,
          updatedAt: null,
          data: null,
          error: `Cloud GET failed: ${msg}`
        });
      }
    }

    if (req.method === 'POST') {
      try {
        const nowIso = new Date().toISOString();
        const clientMs = Math.max(
          parseTimestampCandidateMs(bodyObj.updatedAt),
          parseTimestampCandidateMs(bodyObj.last_updated)
        );
        const effectiveIso = clientMs > 0 ? new Date(clientMs).toISOString() : nowIso;

        const isStartFreshOverwrite = Boolean(
          bodyObj.forceOverwrite === true ||
            bodyObj.resetReason === 'start_fresh_reset' ||
            bodyObj.resetReason === 'delete_all_weeks'
        );

        // Server-side stale-tab guard: prevent an older unrefreshed browser tab from clobbering newer cloud state
        if (!isStartFreshOverwrite && clientMs > 0) {
          const existingCheck = await fetchCandidateRowsFromSupabase({
            supabaseUrl,
            supabaseKey,
            recordId,
            fetchImpl
          }).catch(() => null);

          if (existingCheck && existingCheck.ok && existingCheck.rows.length > 0) {
            const existingExact = existingCheck.rows.find((r) => r && r.id === recordId && r.data);
            const existingTsMs = getRowTimestampMs(existingExact);
            if (existingExact && existingTsMs > clientMs) {
              const existingIso = getRowTimestampIso(existingExact) || nowIso;
              const existingMigrated = scrubPlaceholderIdentitiesFromStateData(
                ensureParentChildArchitectureOnState(
                  JSON.parse(JSON.stringify(existingExact.data)),
                  existingIso
                ),
                activeEmail
              );
              existingMigrated.updatedAt = existingIso;
              existingMigrated.last_updated = existingIso;
              return res.status(409).json({
                configured: true,
                accountId: recordId,
                saved: false,
                conflict: 'remote_newer',
                last_updated: existingIso,
                updatedAt: existingIso,
                data: existingMigrated,
                error: 'Remote cloud state has a newer updatedAt timestamp than this write.'
              });
            }
          }
        }

        const cleanBody = { ...bodyObj };
        delete cleanBody.forceOverwrite;
        delete cleanBody.resetReason;
        delete cleanBody.undoBackup;
        delete cleanBody.fullStateUndoBackup;
        delete cleanBody.account_key;

        const founderFlagPatch = isFounderExactEmail(activeEmail)
          ? { francoisWeek1RestoredV2: true }
          : {};

        const rawPayloadToStore = isStartFreshOverwrite
          ? {
              ...cleanBody,
              selectedDayIndex: 0,
              currentWeek: 1,
              selectedWeek: 1,
              maxUnlockedWeek: 1,
              workoutLogs: {},
              pullupLogs: {},
              cardioLogs: {},
              warmupLogs: {},
              exerciseHistory: {},
              exerciseNotes: {},
              exerciseSwaps: {},
              swappedExercises: {},
              sharedMachineDatabase: {},
              customDayExercises: {},
              bodyWeightLogs: [],
              progressPhotos: [],
              geminiChatHistory: [],
              capturedLeads: [],
              accountsByEmail: {},
              gymShoe: null,
              shoeTracker: null,
              workoutPlan: null,
              parentChildArchitecture: undefined,
              completedWeeks: {},
              fuelLogs: {},
              checkedMeals: {},
              checkedMealIngredients: {},
              waterIntakeLogs: {},
              waterLogsMl: {},
              quickAddCaloriesByDay: {},
              flexMealOverridesByDay: {},
              batchInventory: {
                oatsJarsRemaining: 0,
                riceBowlsRemaining: 0,
                oatsPrepDay: null,
                ricePrepDay: null
              },
              oatsPrepDay: null,
              ricePrepDay: null,
              recipePrepLogs: {},
              checkedEssentials: {},
              checkedGroceries: {},
              customShoppingItems: [],
              shopBrandOverrides: {},
              hasStartedFresh: true,
              startFreshResetAt: effectiveIso,
              ...founderFlagPatch,
              clearedDaysMap: {
                w1_d0: true,
                w1_d1: true,
                w1_d2: true,
                w1_d3: true,
                w1_d4: true,
                w1_d5: true,
                w1_d6: true
              },
              last_updated: effectiveIso,
              updatedAt: effectiveIso
            }
          : { ...cleanBody, last_updated: effectiveIso, updatedAt: effectiveIso };

        const payloadToStore = scrubPlaceholderIdentitiesFromStateData(
          ensureParentChildArchitectureOnState(rawPayloadToStore, effectiveIso),
          activeEmail
        );
        payloadToStore.last_updated = effectiveIso;
        payloadToStore.updatedAt = effectiveIso;

        // Strictly the authenticated account's own `user_<email>` row. The shared `default` row is never written.
        const upsertRowsWithTs = [{ id: recordId, data: payloadToStore, updated_at: effectiveIso }];

        const postHeaders = {
          'Content-Type': 'application/json',
          apikey: supabaseKey,
          Authorization: `Bearer ${supabaseKey}`,
          Prefer: 'resolution=merge-duplicates,return=minimal'
        };

        let upsertResp = await fetchImpl(`${supabaseUrl}/rest/v1/gym_state?on_conflict=id`, {
          method: 'POST',
          headers: postHeaders,
          body: JSON.stringify(upsertRowsWithTs)
        });

        if (!upsertResp.ok) {
          const firstErr = await extractSupabaseErrorMessage(
            upsertResp,
            'Supabase rejected gym_state upsert'
          );
          if (upsertResp.status === 400 && isMissingUpdatedAtColumnError(firstErr)) {
            const upsertRowsWithoutCol = upsertRowsWithTs.map(({ id, data }) => ({ id, data }));
            upsertResp = await fetchImpl(`${supabaseUrl}/rest/v1/gym_state?on_conflict=id`, {
              method: 'POST',
              headers: postHeaders,
              body: JSON.stringify(upsertRowsWithoutCol)
            });
            if (!upsertResp.ok) {
              const retryErr = await extractSupabaseErrorMessage(
                upsertResp,
                'Supabase rejected gym_state upsert'
              );
              return res.status(502).json({
                configured: true,
                accountId: recordId,
                saved: false,
                last_updated: null,
                updatedAt: null,
                error: retryErr
              });
            }
          } else {
            return res.status(502).json({
              configured: true,
              accountId: recordId,
              saved: false,
              last_updated: null,
              updatedAt: null,
              error: firstErr
            });
          }
        }

        return res.status(200).json({
          configured: true,
          accountId: recordId,
          saved: true,
          overwrittenBaseline: isStartFreshOverwrite,
          last_updated: effectiveIso,
          updatedAt: effectiveIso
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unexpected cloud database write failure';
        return res.status(502).json({
          configured: true,
          accountId: recordId,
          saved: false,
          last_updated: null,
          updatedAt: null,
          error: `Cloud POST failed: ${msg}`
        });
      }
    }

    if (req.method === 'DELETE') {
      try {
        const requestedEmail = (
          activeEmail ||
          normalizeEmailCandidate(bodyObj?.email) ||
          ''
        ).trim().toLowerCase();

        const disallowedIds = new Set([
          '',
          'default',
          'guest',
          'anonymous',
          'google',
          'apple',
          'member@gmail.com',
          'athlete@gmail.com'
        ]);
        if (
          !requestedEmail ||
          disallowedIds.has(requestedEmail) ||
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(requestedEmail)
        ) {
          return res.status(400).json({
            configured: true,
            deleted: false,
            error: 'Valid signed-in account email is required to delete an account.'
          });
        }

        const targetRecordId = 'user_' + requestedEmail;
        const authHeaders = {
          apikey: supabaseKey,
          Authorization: `Bearer ${supabaseKey}`
        };

        const [deleteUserResp, defaultRowResp] = await Promise.all([
          fetchImpl(
            supabaseUrl + '/rest/v1/gym_state?id=eq.' + encodeURIComponent(targetRecordId),
            {
              method: 'DELETE',
              headers: {
                ...authHeaders,
                Prefer: 'return=representation'
              }
            }
          ),
          fetchImpl(supabaseUrl + '/rest/v1/gym_state?id=eq.default&select=id,data', {
            method: 'GET',
            headers: authHeaders
          }).catch(() => null)
        ]);

        if (!deleteUserResp.ok) {
          const delErr = await extractSupabaseErrorMessage(
            deleteUserResp,
            'Could not erase the account record on the server'
          );
          return res.status(500).json({
            configured: true,
            accountId: targetRecordId,
            deleted: false,
            error: delErr
          });
        }

        let clearedDefaultMirror = false;
        if (defaultRowResp && defaultRowResp.ok) {
          const defaultRows = await defaultRowResp.json().catch(() => []);
          const mirrorRow = Array.isArray(defaultRows) ? defaultRows[0] : null;
          const mirrorEmail =
            mirrorRow &&
            mirrorRow.data &&
            mirrorRow.data.userProfile &&
            typeof mirrorRow.data.userProfile.email === 'string'
              ? mirrorRow.data.userProfile.email.trim().toLowerCase()
              : '';
          if (mirrorEmail === requestedEmail) {
            const deleteMirrorResp = await fetchImpl(
              supabaseUrl + '/rest/v1/gym_state?id=eq.default',
              {
                method: 'DELETE',
                headers: authHeaders
              }
            ).catch(() => null);
            clearedDefaultMirror = Boolean(deleteMirrorResp && deleteMirrorResp.ok);
          }
        }

        res.setHeader('Set-Cookie', buildExpiredSessionCookieHeaders(req));

        return res.status(200).json({
          configured: true,
          accountId: targetRecordId,
          deleted: true,
          clearedDefaultMirror,
          clearedCookies: true
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unexpected error while erasing account data.';
        return res.status(500).json({
          configured: true,
          accountId: recordId,
          deleted: false,
          error: msg
        });
      }
    }

    return res.status(405).json({ error: 'Method not allowed' });
  };
}

export default createStateApiHandler();
