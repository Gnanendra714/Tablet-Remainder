#!/usr/bin/env node
/**
 * Tablet Time — Dedicated Staging Validation Runner (Node.js 22+, zero extra deps)
 *
 * Tests a DEPLOYED staging Supabase project using two independent families:
 *   - Family A: parent + caregiver
 *   - Family B: unrelated parent + caregiver
 *
 * SAFETY:
 *   - Refuses to run without STAGING_SUPABASE_URL, STAGING_ANON_KEY, and staging test accounts.
 *   - Refuses to run if STAGING_SUPABASE_URL matches PROD_SUPABASE_URL.
 *   - Refuses to run against the previously shared project ref `nuzgrjwuwabragfwjtee`
 *     unless ALLOW_SHARED_PROJECT_AS_STAGING=1 is explicitly set.
 *   - Never logs tokens, passwords, or keys.
 */

const required = [
  'STAGING_SUPABASE_URL',
  'STAGING_ANON_KEY',
  'STAGING_SERVICE_ROLE_KEY',
  'CARE_ALERTS_CRON_SECRET',
  'E2E_PARENT_EMAIL',
  'E2E_PARENT_PASSWORD',
  'E2E_CAREGIVER_EMAIL',
  'E2E_CAREGIVER_PASSWORD',
  'E2E_FAMILY_B_PARENT_EMAIL',
  'E2E_FAMILY_B_PARENT_PASSWORD',
  'E2E_FAMILY_B_CAREGIVER_EMAIL',
  'E2E_FAMILY_B_CAREGIVER_PASSWORD',
];

const missing = required.filter((k) => !process.env[k]?.trim());
if (missing.length > 0) {
  console.error(`BLOCKED: Missing required staging environment variables:\n  - ${missing.join('\n  - ')}`);
  console.error('See STAGING_DEPLOYMENT.md for setup instructions. Never use production credentials.');
  process.exit(2);
}

const SUPABASE_URL = process.env.STAGING_SUPABASE_URL.trim().replace(/\/+$/, '');
const ANON_KEY = process.env.STAGING_ANON_KEY.trim();
const SERVICE_KEY = process.env.STAGING_SERVICE_ROLE_KEY.trim();
const CRON_SECRET = process.env.CARE_ALERTS_CRON_SECRET.trim();
const PROD_URL = (process.env.PROD_SUPABASE_URL || '').trim().replace(/\/+$/, '');

if (PROD_URL && SUPABASE_URL === PROD_URL) {
  console.error('ABORT: STAGING_SUPABASE_URL matches PROD_SUPABASE_URL. Refusing to run.');
  process.exit(2);
}
if (
  SUPABASE_URL.includes('nuzgrjwuwabragfwjtee') &&
  process.env.ALLOW_SHARED_PROJECT_AS_STAGING !== '1'
) {
  console.error(
    'ABORT: Target matches previously shared ref nuzgrjwuwabragfwjtee. ' +
      'Create a dedicated staging Supabase project and pass its URL.'
  );
  process.exit(2);
}

const results = [];
function record(name, status, detail = '') {
  results.push({ name, status, detail });
  const suffix = detail ? ` — ${detail}` : '';
  console.log(`[${status}] ${name}${suffix}`);
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function runCheck(name, fn) {
  try {
    const detail = await fn();
    record(name, 'PASS', typeof detail === 'string' ? detail : '');
    return true;
  } catch (err) {
    record(name, 'FAIL', err instanceof Error ? err.message : String(err));
    return false;
  }
}

async function signIn(email, password) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { apikey: ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json().catch(() => ({}));
  assert(res.ok && data.access_token && data.user?.id, `Sign-in failed (${res.status})`);
  return { token: data.access_token, userId: data.user.id };
}

function userHeaders(token, json = true) {
  const h = { Authorization: `Bearer ${token}`, apikey: ANON_KEY };
  if (json) h['Content-Type'] = 'application/json';
  return h;
}

function serviceHeaders(json = true) {
  const h = { Authorization: `Bearer ${SERVICE_KEY}`, apikey: SERVICE_KEY };
  if (json) h['Content-Type'] = 'application/json';
  return h;
}

async function rest(path, { method = 'GET', token, service = false, body, extraHeaders = {} } = {}) {
  const headers = service ? serviceHeaders(body !== undefined) : userHeaders(token, body !== undefined);
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method,
    headers: { ...headers, ...extraHeaders },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, ok: res.ok, data, headers: res.headers };
}

async function edge(name, { method = 'POST', token, body, pathQuery = '', headers = {} } = {}) {
  const reqHeaders = { ...headers };
  if (token) {
    reqHeaders.Authorization = `Bearer ${token}`;
    reqHeaders.apikey = ANON_KEY;
  }
  if (body !== undefined && !reqHeaders['Content-Type']) {
    reqHeaders['Content-Type'] = 'application/json';
  }
  const url = `${SUPABASE_URL}/functions/v1/${name}${pathQuery}`;
  const res = await fetch(url, {
    method,
    headers: reqHeaders,
    body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await res.json().catch(() => null)
    : await res.arrayBuffer();
  return { status: res.status, ok: res.ok, data, headers: res.headers };
}

// Valid 1x1 PNG (68 bytes) for magic-byte upload test
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const runSuffix = Date.now().toString(36).toUpperCase().slice(-6);
const createdProfileIds = [];

async function ensureProfile(userId, email, displayName, role) {
  await rest('profiles', {
    method: 'POST',
    service: true,
    extraHeaders: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: { id: userId, email, display_name: displayName, role },
  });
}

async function main() {
  console.log(`Running Tablet Time staging validation against ${SUPABASE_URL}`);

  const famAParent = await signIn(process.env.E2E_PARENT_EMAIL, process.env.E2E_PARENT_PASSWORD);
  const famACG = await signIn(process.env.E2E_CAREGIVER_EMAIL, process.env.E2E_CAREGIVER_PASSWORD);
  const famBParent = await signIn(
    process.env.E2E_FAMILY_B_PARENT_EMAIL,
    process.env.E2E_FAMILY_B_PARENT_PASSWORD
  );
  const famBCG = await signIn(
    process.env.E2E_FAMILY_B_CAREGIVER_EMAIL,
    process.env.E2E_FAMILY_B_CAREGIVER_PASSWORD
  );

  // Ensure authoritative staging profiles exist with expected roles
  await ensureProfile(famAParent.userId, process.env.E2E_PARENT_EMAIL, 'Staging Parent A', 'parent');
  await ensureProfile(famACG.userId, process.env.E2E_CAREGIVER_EMAIL, 'Staging CG A', 'caregiver');
  await ensureProfile(
    famBParent.userId,
    process.env.E2E_FAMILY_B_PARENT_EMAIL,
    'Staging Parent B',
    'parent'
  );
  await ensureProfile(
    famBCG.userId,
    process.env.E2E_FAMILY_B_CAREGIVER_EMAIL,
    'Staging CG B',
    'caregiver'
  );

  // 1. Create isolated care profiles for Family A & Family B (default INR, Asia/Kolkata)
  const cpARes = await rest('care_profiles', {
    method: 'POST',
    token: famAParent.token,
    extraHeaders: { Prefer: 'return=representation' },
    body: {
      parent_name: `Stage Parent A ${runSuffix}`,
      age: 74,
      relation_label: 'Self',
      parent_uid: famAParent.userId,
      owner_uid: famAParent.userId,
      timezone: 'Asia/Kolkata',
      default_currency: 'INR',
    },
  });
  assert(cpARes.ok && Array.isArray(cpARes.data) && cpARes.data[0]?.id, 'Failed to create Family A profile');
  const profileAId = cpARes.data[0].id;
  createdProfileIds.push(profileAId);

  const cpBRes = await rest('care_profiles', {
    method: 'POST',
    token: famBParent.token,
    extraHeaders: { Prefer: 'return=representation' },
    body: {
      parent_name: `Stage Parent B ${runSuffix}`,
      age: 77,
      relation_label: 'Self',
      parent_uid: famBParent.userId,
      owner_uid: famBParent.userId,
      timezone: 'Asia/Kolkata',
      default_currency: 'INR',
    },
  });
  assert(cpBRes.ok && Array.isArray(cpBRes.data) && cpBRes.data[0]?.id, 'Failed to create Family B profile');
  const profileBId = cpBRes.data[0].id;
  createdProfileIds.push(profileBId);

  // Connect Family A CG with view_schedules + view_appointments ONLY (no edit_medications, no view_records, no manage_appointments)
  const connARes = await rest('care_connections', {
    method: 'POST',
    token: famAParent.token,
    extraHeaders: { Prefer: 'return=representation' },
    body: {
      care_profile_id: profileAId,
      caregiver_uid: famACG.userId,
      name: 'Staging CG A',
      relationship: 'Daughter',
      status: 'approved',
      updated_by_uid: famAParent.userId,
    },
  });
  assert(connARes.ok && connARes.data[0]?.id, 'Failed to create Family A connection');
  await rest('caregiver_permissions', {
    method: 'POST',
    token: famAParent.token,
    extraHeaders: { Prefer: 'return=minimal' },
    body: {
      connection_id: connARes.data[0].id,
      view_schedules: true,
      edit_medications: false,
      view_records: false,
      edit_records: false,
      view_appointments: true,
      manage_appointments: false,
      updated_by_uid: famAParent.userId,
    },
  });

  // Connect Family B CG with full 6 flags ONLY on Family B
  const connBRes = await rest('care_connections', {
    method: 'POST',
    token: famBParent.token,
    extraHeaders: { Prefer: 'return=representation' },
    body: {
      care_profile_id: profileBId,
      caregiver_uid: famBCG.userId,
      name: 'Staging CG B',
      relationship: 'Son',
      status: 'approved',
      updated_by_uid: famBParent.userId,
    },
  });
  assert(connBRes.ok && connBRes.data[0]?.id, 'Failed to create Family B connection');
  await rest('caregiver_permissions', {
    method: 'POST',
    token: famBParent.token,
    extraHeaders: { Prefer: 'return=minimal' },
    body: {
      connection_id: connBRes.data[0].id,
      view_schedules: true,
      edit_medications: true,
      view_records: true,
      edit_records: true,
      view_appointments: true,
      manage_appointments: true,
      updated_by_uid: famBParent.userId,
    },
  });

  // 2. Medication CRUD, weekday schedule, dose confirm, skip, refill (INR)
  let medAId = '';
  await runCheck('Medication CRUD + INR default + weekday schedule', async () => {
    const mRes = await rest('medications', {
      method: 'POST',
      token: famAParent.token,
      extraHeaders: { Prefer: 'return=representation' },
      body: {
        care_profile_id: profileAId,
        name: `StageMed ${runSuffix}`,
        dosage: '5 mg',
        form: 'tablet',
        stock_count: 10,
        low_stock_threshold: 12,
        estimated_cost: 245.5,
        currency: 'INR',
        created_by_uid: famAParent.userId,
      },
    });
    assert(mRes.ok && mRes.data[0]?.id, `Insert med failed (${mRes.status})`);
    assert(mRes.data[0].currency === 'INR', 'Default currency mismatch');
    medAId = mRes.data[0].id;

    const sRes = await rest('medication_schedules', {
      method: 'POST',
      token: famAParent.token,
      extraHeaders: { Prefer: 'return=representation' },
      body: {
        medication_id: medAId,
        care_profile_id: profileAId,
        scheduled_time: '08:00',
        time_slot: 'morning',
        days_of_week: [1, 3, 5],
      },
    });
    assert(sRes.ok, `Schedule insert failed (${sRes.status})`);
    return `med=${medAId}`;
  });

  await runCheck('Dose confirmation (atomic stock deduct) + skipped dose + duplicate block', async () => {
    const taken = await rest('rpc/confirm_dose_and_deduct_stock', {
      method: 'POST',
      token: famAParent.token,
      body: {
        p_care_profile_id: profileAId,
        p_medication_id: medAId,
        p_scheduled_date: '2026-12-23',
        p_scheduled_time: '08:00',
        p_status: 'taken',
      },
    });
    assert(taken.ok && Number(taken.data?.newStockCount) === 9, `Dose confirm failed (${taken.status})`);

    const dup = await rest('rpc/confirm_dose_and_deduct_stock', {
      method: 'POST',
      token: famAParent.token,
      body: {
        p_care_profile_id: profileAId,
        p_medication_id: medAId,
        p_scheduled_date: '2026-12-23',
        p_scheduled_time: '08:00',
        p_status: 'taken',
      },
    });
    assert(!dup.ok, 'Duplicate dose confirmation unexpectedly succeeded');

    const skip = await rest('rpc/confirm_dose_and_deduct_stock', {
      method: 'POST',
      token: famAParent.token,
      body: {
        p_care_profile_id: profileAId,
        p_medication_id: medAId,
        p_scheduled_date: '2026-12-23',
        p_scheduled_time: '20:00',
        p_status: 'skipped',
        p_notes: 'Staging skip test',
      },
    });
    assert(skip.ok && Number(skip.data?.newStockCount) === 9, 'Skipped dose unexpectedly deducted stock');
  });

  await runCheck('Refill stock RPC with INR cost', async () => {
    const ref = await rest('rpc/refill_medication_stock', {
      method: 'POST',
      token: famAParent.token,
      body: {
        p_care_profile_id: profileAId,
        p_medication_id: medAId,
        p_added_quantity: 5,
        p_cost: 120.0,
        p_currency: 'INR',
        p_notes: 'Staging refill',
      },
    });
    assert(ref.ok && Number(ref.data?.newStock) === 14, `Refill failed (${ref.status})`);
  });

  // 3. Appointment + Health Record creation
  let apptAId = '';
  let recAId = '';
  await runCheck('Appointment & Health Record creation (INR consultation fee)', async () => {
    const aRes = await rest('appointments', {
      method: 'POST',
      token: famAParent.token,
      extraHeaders: { Prefer: 'return=representation' },
      body: {
        care_profile_id: profileAId,
        doctor_name: 'Dr. Staging Rao',
        specialty: 'Cardiology',
        hospital_name: 'Staging Clinic',
        appointment_at: '2026-12-30T10:00',
        consultation_fee: 800,
        currency: 'INR',
        created_by_uid: famAParent.userId,
      },
    });
    assert(aRes.ok && aRes.data[0]?.id, `Appointment create failed (${aRes.status})`);
    apptAId = aRes.data[0].id;

    const rRes = await rest('health_records', {
      method: 'POST',
      token: famAParent.token,
      extraHeaders: { Prefer: 'return=representation' },
      body: {
        care_profile_id: profileAId,
        category: 'lab_report',
        title: `Stage Lab Report ${runSuffix}`,
        created_by_uid: famAParent.userId,
      },
    });
    assert(rRes.ok && rRes.data[0]?.id, `Health record create failed (${rRes.status})`);
    recAId = rRes.data[0].id;
  });

  // 4. Cross-family isolation & caregiver permission checks
  await runCheck('Cross-family RLS isolation (Family B sees zero Family A rows)', async () => {
    for (const table of ['care_profiles', 'medications', 'appointments', 'health_records']) {
      const col = table === 'care_profiles' ? 'id' : 'care_profile_id';
      const q = `${table}?${col}=eq.${profileAId}&select=id`;
      const pCheck = await rest(q, { token: famBParent.token });
      assert(pCheck.ok && Array.isArray(pCheck.data) && pCheck.data.length === 0, `Family B parent leaked ${table}`);
      const cCheck = await rest(q, { token: famBCG.token });
      assert(cCheck.ok && Array.isArray(cCheck.data) && cCheck.data.length === 0, `Family B CG leaked ${table}`);
    }
  });

  await runCheck('Family A viewer CG permissions enforced (sees schedules/appts, denied records & writes)', async () => {
    const meds = await rest(`medications?care_profile_id=eq.${profileAId}&select=id`, { token: famACG.token });
    assert(meds.ok && meds.data.length === 1, 'Viewer CG should see Family A medication');
    const appts = await rest(`appointments?care_profile_id=eq.${profileAId}&select=id`, { token: famACG.token });
    assert(appts.ok && appts.data.length === 1, 'Viewer CG should see Family A appointment');
    const recs = await rest(`health_records?care_profile_id=eq.${profileAId}&select=id`, { token: famACG.token });
    assert(recs.ok && recs.data.length === 0, 'Viewer CG leaked health records without view_records');
    const upd = await rest(`appointments?id=eq.${apptAId}`, {
      method: 'PATCH',
      token: famACG.token,
      extraHeaders: { Prefer: 'return=representation' },
      body: { doctor_name: 'Tampered' },
    });
    assert(upd.ok && Array.isArray(upd.data) && upd.data.length === 0, 'Viewer CG modified appointment');
  });

  // 5. Storage Edge Functions (upload, magic bytes, get, cross-family 403, invalid JSON 400, delete)
  let uploadedPath = '';
  await runCheck('Edge Functions: upload-care-document + magic-byte reject + get/delete gates', async () => {
    const badMagic = await edge('upload-care-document', {
      token: famAParent.token,
      body: {
        profileId: profileAId,
        folder: 'records',
        fileName: 'spoof.png',
        contentType: 'image/png',
        dataBase64: btoa('not-a-real-png-payload'),
      },
    });
    assert(badMagic.status === 400, `Expected 400 on spoofed magic bytes, got ${badMagic.status}`);

    const badJson = await edge('upload-care-document', {
      token: famAParent.token,
      body: '{bad-json',
    });
    assert(badJson.status === 400, `Expected 400 on invalid JSON, got ${badJson.status}`);

    const up = await edge('upload-care-document', {
      token: famAParent.token,
      body: {
        profileId: profileAId,
        folder: 'records',
        fileName: 'stage-check.png',
        contentType: 'image/png',
        dataBase64: TINY_PNG_BASE64,
      },
    });
    assert(up.status === 201 && up.data?.storagePath, `Upload failed (${up.status})`);
    uploadedPath = up.data.storagePath;

    const getOk = await edge('get-care-document', {
      method: 'GET',
      token: famAParent.token,
      pathQuery: `?path=${encodeURIComponent(uploadedPath)}`,
    });
    assert(getOk.status === 200, `Parent download failed (${getOk.status})`);

    const getViewer = await edge('get-care-document', {
      method: 'GET',
      token: famACG.token,
      pathQuery: `?path=${encodeURIComponent(uploadedPath)}`,
    });
    assert(getViewer.status === 403, `Viewer without view_records should get 403, got ${getViewer.status}`);

    const getFamB = await edge('get-care-document', {
      method: 'GET',
      token: famBCG.token,
      pathQuery: `?path=${encodeURIComponent(uploadedPath)}`,
    });
    assert(getFamB.status === 403, `Family B CG should get 403, got ${getFamB.status}`);

    const badDelJson = await edge('delete-care-document', {
      method: 'POST',
      token: famAParent.token,
      body: '{bad-json',
    });
    assert(badDelJson.status === 400, `Expected 400 on delete bad JSON, got ${badDelJson.status}`);

    const trav = await edge('get-care-document', {
      method: 'GET',
      token: famAParent.token,
      pathQuery: `?path=${encodeURIComponent(`careProfiles/${profileAId}/records/../secret.png`)}`,
    });
    assert(trav.status === 400, `Expected 400 on path traversal, got ${trav.status}`);

    const del = await edge('delete-care-document', {
      method: 'POST',
      token: famAParent.token,
      body: { path: uploadedPath },
    });
    assert(del.status === 200 && del.data?.ok === true, `Delete failed (${del.status})`);
    uploadedPath = '';
  });

  // 6. Atomic invite redemption: concurrency + replay protection
  await runCheck('Edge Function: redeem-care-invite atomic concurrent redemption & replay block', async () => {
    const inviteCode = `STG${runSuffix}A1`;
    const ins = await rest('invitations', {
      method: 'POST',
      token: famAParent.token,
      extraHeaders: { Prefer: 'return=minimal' },
      body: {
        code: inviteCode,
        care_profile_id: profileAId,
        parent_name: 'Stage Parent A',
        target_role: 'caregiver',
        created_by_uid: famAParent.userId,
        expires_at: new Date(Date.now() + 3600_000).toISOString(),
      },
    });
    assert(ins.ok, `Invite insert failed (${ins.status})`);

    const [r1, r2] = await Promise.all([
      edge('redeem-care-invite', { token: famBCG.token, body: { code: inviteCode, relationship: 'Tester 1' } }),
      edge('redeem-care-invite', { token: famBCG.token, body: { code: inviteCode, relationship: 'Tester 2' } }),
    ]);
    const okCount = [r1, r2].filter((r) => r.status === 200 && r.data?.ok === true).length;
    assert(okCount === 1, `Expected exactly 1 success in concurrent redeem, got ${okCount} (${r1.status}, ${r2.status})`);

    const replay = await edge('redeem-care-invite', {
      token: famBCG.token,
      body: { code: inviteCode, relationship: 'Replay' },
    });
    assert(replay.status === 400 || replay.status === 429, `Expected 400/429 on replay, got ${replay.status}`);
  });

  // 7. Scheduled alerts auth, method guard, and idempotency
  await runCheck('Edge Function: dispatch-care-alerts auth + method + idempotency', async () => {
    const wrongMethod = await edge('dispatch-care-alerts', { method: 'GET' });
    assert(wrongMethod.status === 405, `Expected 405 on GET, got ${wrongMethod.status}`);

    const badSecret = await edge('dispatch-care-alerts', {
      method: 'POST',
      headers: { 'x-cron-secret': 'invalid-secret' },
      body: {},
    });
    assert(badSecret.status === 401, `Expected 401 on wrong secret, got ${badSecret.status}`);

    const first = await edge('dispatch-care-alerts', {
      method: 'POST',
      headers: { 'x-cron-secret': CRON_SECRET },
      body: {},
    });
    assert(first.status === 200 && first.data?.ok === true, `First alert run failed (${first.status})`);

    const second = await edge('dispatch-care-alerts', {
      method: 'POST',
      headers: { 'x-cron-secret': CRON_SECRET },
      body: {},
    });
    assert(
      second.status === 200 && second.data?.processedNotifications === 0,
      `Expected idempotent 0 on second run, got ${JSON.stringify(second.data)}`
    );
  });

  // 8. delete-account validation (and optional disposable user deletion)
  await runCheck('Edge Function: delete-account confirm-token guard', async () => {
    const bad = await edge('delete-account', {
      method: 'POST',
      token: famAParent.token,
      body: { confirm: 'NOPE' },
    });
    assert(bad.status === 400, `Expected 400 without DELETE token, got ${bad.status}`);
  });

  if (process.env.RUN_DELETE_ACCOUNT_TEST === '1') {
    await runCheck('Edge Function: delete-account deletes disposable staging user', async () => {
      const dispEmail = `disposable+${Date.now()}@example.invalid`;
      const dispPass = `Tmp-${runSuffix}-99!`;
      const createRes = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
        method: 'POST',
        headers: serviceHeaders(true),
        body: JSON.stringify({ email: dispEmail, password: dispPass, email_confirm: true }),
      });
      const created = await createRes.json();
      assert(createRes.ok && created.id, `Disposable user create failed (${createRes.status})`);
      const sess = await signIn(dispEmail, dispPass);
      await ensureProfile(sess.userId, dispEmail, 'Disposable Test', 'parent');
      const delRes = await edge('delete-account', {
        method: 'POST',
        token: sess.token,
        body: { confirm: 'DELETE' },
      });
      assert(delRes.status === 200 && delRes.data?.ok === true, `delete-account failed (${delRes.status})`);
      return `mode=${delRes.data?.mode}`;
    });
  } else {
    record('Edge Function: delete-account disposable user deletion', 'NOT TESTED', 'Set RUN_DELETE_ACCOUNT_TEST=1 to execute');
  }

  // 9. Platform Administrator isolation & Edge Function authorization
  await runCheck('Edge Function: admin-console denies non-admin callers (403)', async () => {
    const parentAttempt = await edge('admin-console', {
      method: 'POST',
      token: famAParent.token,
      body: { action: 'overview' },
    });
    assert(parentAttempt.status === 403, `Expected 403 for parent on admin-console, got ${parentAttempt.status}`);
    const cgAttempt = await edge('admin-console', {
      method: 'POST',
      token: famBCG.token,
      body: { action: 'list_users' },
    });
    assert(cgAttempt.status === 403, `Expected 403 for caregiver on admin-console, got ${cgAttempt.status}`);
  });

  if (process.env.E2E_ADMIN_EMAIL?.trim() && process.env.E2E_ADMIN_PASSWORD?.trim()) {
    await runCheck('Platform Admin: overview/audit accessible & ZERO clinical row leakage', async () => {
      const adminUser = await signIn(process.env.E2E_ADMIN_EMAIL, process.env.E2E_ADMIN_PASSWORD);
      const ov = await edge('admin-console', {
        method: 'POST',
        token: adminUser.token,
        body: { action: 'overview' },
      });
      assert(ov.status === 200 && ov.data?.ok === true, `Admin overview failed (${ov.status})`);

      for (const table of ['care_profiles', 'medications', 'appointments', 'health_records']) {
        const col = table === 'care_profiles' ? 'id' : 'care_profile_id';
        const leaked = await rest(`${table}?${col}=eq.${profileAId}&select=id`, { token: adminUser.token });
        assert(leaked.ok && Array.isArray(leaked.data) && leaked.data.length === 0, `Platform admin leaked ${table}`);
      }
    });
  } else {
    record('Platform Admin live isolation check', 'NOT TESTED', 'Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD to execute');
  }

  // Cleanup staging care profiles created during this run
  for (const pid of createdProfileIds) {
    await rest(`care_profiles?id=eq.${pid}`, { method: 'DELETE', service: true });
  }
  if (recAId && apptAId) {
    // Cascade already removes child records when care_profiles are deleted
  }

  const failed = results.filter((r) => r.status === 'FAIL').length;
  const passed = results.filter((r) => r.status === 'PASS').length;
  const notTested = results.filter((r) => r.status === 'NOT TESTED').length;
  console.log(`\nSummary: ${passed} PASS, ${failed} FAIL, ${notTested} NOT TESTED`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('Staging runner error:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
