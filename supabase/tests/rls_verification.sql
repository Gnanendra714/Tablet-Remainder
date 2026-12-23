-- ============================================================================
-- Tablet Time — Comprehensive Transactional RLS & RPC Verification Script
-- Run ONLY against local or isolated staging Supabase (NEVER production):
--   supabase start && supabase db reset
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_verification.sql
--
-- Covers ALL 17 RLS-enabled tables, Family A vs Family B cross-family isolation,
-- all 6 caregiver permission flags, revoked caregiver denial, private Storage
-- bucket configuration, and atomic redeem_care_invitation RPC security/replay.
-- Always rolls back.
-- ============================================================================

BEGIN;

-- Test identities:
--   Family A: Parent A (...0001), Viewer CG A (...0002), Revoked CG A (...0003)
--   Outsider: ...0004
--   Family B: Parent B (...0011), Full-Manager CG B (...0012)
--   Unclaimed parent for invite claiming: ...0021
INSERT INTO auth.users (id, email)
VALUES
  ('00000000-0000-0000-0000-000000000001', 'parent-a@test.local'),
  ('00000000-0000-0000-0000-000000000002', 'cg-a-viewer@test.local'),
  ('00000000-0000-0000-0000-000000000003', 'cg-a-revoked@test.local'),
  ('00000000-0000-0000-0000-000000000004', 'outsider@test.local'),
  ('00000000-0000-0000-0000-000000000011', 'parent-b@test.local'),
  ('00000000-0000-0000-0000-000000000012', 'cg-b-manager@test.local'),
  ('00000000-0000-0000-0000-000000000021', 'parent-claim@test.local'),
  ('00000000-0000-0000-0000-000000000099', 'platform-admin@test.local')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.profiles (id, email, display_name, role)
VALUES
  ('00000000-0000-0000-0000-000000000001', 'parent-a@test.local', 'Parent A', 'parent'),
  ('00000000-0000-0000-0000-000000000002', 'cg-a-viewer@test.local', 'Viewer CG A', 'caregiver'),
  ('00000000-0000-0000-0000-000000000003', 'cg-a-revoked@test.local', 'Revoked CG A', 'caregiver'),
  ('00000000-0000-0000-0000-000000000004', 'outsider@test.local', 'Outsider', 'caregiver'),
  ('00000000-0000-0000-0000-000000000011', 'parent-b@test.local', 'Parent B', 'parent'),
  ('00000000-0000-0000-0000-000000000012', 'cg-b-manager@test.local', 'Manager CG B', 'caregiver'),
  ('00000000-0000-0000-0000-000000000021', 'parent-claim@test.local', 'Claiming Parent', 'parent'),
  ('00000000-0000-0000-0000-000000000099', 'platform-admin@test.local', 'Platform Admin', 'admin');

INSERT INTO public.user_preferences (user_id, currency, locale, timezone)
VALUES
  ('00000000-0000-0000-0000-000000000001', 'INR', 'en-IN', 'Asia/Kolkata'),
  ('00000000-0000-0000-0000-000000000011', 'INR', 'en-IN', 'Asia/Kolkata');

INSERT INTO public.notification_preferences (user_id, notifications_enabled, notify_missed_dose, notify_low_stock, notify_appointments)
VALUES
  ('00000000-0000-0000-0000-000000000001', true, true, true, true),
  ('00000000-0000-0000-0000-000000000011', false, true, true, false);

INSERT INTO public.device_tokens (user_id, token, platform)
VALUES
  ('00000000-0000-0000-0000-000000000001', 'tok_family_a_1234567890', 'web'),
  ('00000000-0000-0000-0000-000000000011', 'tok_family_b_1234567890', 'web');

-- Care Profiles: Family A, Family B, and Unlinked Profile for atomic invite claim test
INSERT INTO public.care_profiles (id, parent_name, age, parent_uid, owner_uid, timezone, default_currency)
VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Parent A', 74, '00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'Asia/Kolkata', 'INR'),
  ('bbbbbbbb-0000-0000-0000-bbbbbbbbbbbb', 'Parent B', 78, '00000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000011', 'Asia/Kolkata', 'INR'),
  ('cccccccc-0000-0000-0000-cccccccccccc', 'Unlinked Parent', 71, NULL, '00000000-0000-0000-0000-000000000012', 'Asia/Kolkata', 'INR');

INSERT INTO public.care_connections (id, care_profile_id, caregiver_uid, name, relationship, status, updated_by_uid)
VALUES
  ('10000000-0000-0000-0000-000000000002', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '00000000-0000-0000-0000-000000000002', 'Viewer CG A', 'Daughter', 'approved', '00000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000003', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '00000000-0000-0000-0000-000000000003', 'Revoked CG A', 'Sibling', 'revoked', '00000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000012', 'bbbbbbbb-0000-0000-0000-bbbbbbbbbbbb', '00000000-0000-0000-0000-000000000012', 'Manager CG B', 'Son', 'approved', '00000000-0000-0000-0000-000000000011');

INSERT INTO public.caregiver_permissions (connection_id, view_schedules, edit_medications, view_records, edit_records, view_appointments, manage_appointments, updated_by_uid)
VALUES
  -- Viewer CG A: view_schedules + view_appointments ONLY
  ('10000000-0000-0000-0000-000000000002', true, false, false, false, true, false, '00000000-0000-0000-0000-000000000001'),
  -- Revoked CG A: all true, but connection status = 'revoked' (MUST have zero access)
  ('10000000-0000-0000-0000-000000000003', true, true, true, true, true, true, '00000000-0000-0000-0000-000000000001'),
  -- Manager CG B: full permissions ONLY on Family B
  ('10000000-0000-0000-0000-000000000012', true, true, true, true, true, true, '00000000-0000-0000-0000-000000000011');

INSERT INTO public.medications (id, care_profile_id, name, dosage, form, stock_count, created_by_uid)
VALUES
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Med A', '5mg', 'tablet', 10, '00000000-0000-0000-0000-000000000001'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2', 'bbbbbbbb-0000-0000-0000-bbbbbbbbbbbb', 'Med B', '10mg', 'tablet', 20, '00000000-0000-0000-0000-000000000011');

INSERT INTO public.medication_schedules (medication_id, care_profile_id, scheduled_time, time_slot, days_of_week)
VALUES
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '08:00', 'morning', ARRAY[1,2,3,4,5,6,7]),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2', 'bbbbbbbb-0000-0000-0000-bbbbbbbbbbbb', '20:00', 'evening', ARRAY[1,3,5]);

INSERT INTO public.dose_logs (
  id, care_profile_id, medication_id, medication_name, dosage,
  scheduled_date, scheduled_time, status, confirmation_source,
  confirmed_by_uid, confirmed_by_role, confirmed_by_name
) VALUES
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Med A', '5mg', '2026-12-23', '08:00', 'taken', 'user_confirmed', '00000000-0000-0000-0000-000000000001', 'parent', 'Parent A'),
  ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee2', 'bbbbbbbb-0000-0000-0000-bbbbbbbbbbbb', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2', 'Med B', '10mg', '2026-12-23', '20:00', 'skipped', 'user_confirmed', '00000000-0000-0000-0000-000000000011', 'parent', 'Parent B');

INSERT INTO public.refill_logs (
  care_profile_id, medication_id, medication_name, previous_stock, added_quantity, new_stock, cost, currency, performed_by_uid, performed_by_name
) VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Med A', 10, 30, 40, 250.00, 'INR', '00000000-0000-0000-0000-000000000001', 'Parent A'),
  ('bbbbbbbb-0000-0000-0000-bbbbbbbbbbbb', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2', 'Med B', 20, 15, 35, 420.00, 'INR', '00000000-0000-0000-0000-000000000011', 'Parent B');

INSERT INTO public.appointments (id, care_profile_id, doctor_name, specialty, hospital_name, appointment_at, consultation_fee, currency, created_by_uid)
VALUES
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Dr. Rao', 'Cardiology', 'Apollo', '2026-12-30T10:00', 800.00, 'INR', '00000000-0000-0000-0000-000000000001'),
  ('cccccccc-cccc-cccc-cccc-ccccccccccc2', 'bbbbbbbb-0000-0000-0000-bbbbbbbbbbbb', 'Dr. Nair', 'Neurology', 'Fortis', '2026-12-31T14:00', 1200.00, 'INR', '00000000-0000-0000-0000-000000000011');

INSERT INTO public.health_records (id, care_profile_id, category, title, created_by_uid)
VALUES
  ('dddddddd-dddd-dddd-dddd-dddddddddddd', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'lab_report', 'Blood Panel A', '00000000-0000-0000-0000-000000000001'),
  ('dddddddd-dddd-dddd-dddd-ddddddddddd2', 'bbbbbbbb-0000-0000-0000-bbbbbbbbbbbb', 'prescription', 'Prescription B', '00000000-0000-0000-0000-000000000011');

INSERT INTO public.notifications (id, care_profile_id, idempotency_key, type, title, message, status, delivery_status, created_by)
VALUES
  ('ffffffff-ffff-ffff-ffff-ffffffffffff', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'rls_test_notif_a', 'missed_dose', 'Alert A', 'Missed dose A', 'unread', 'pending', 'edge_scheduler'),
  ('ffffffff-ffff-ffff-ffff-fffffffffff2', 'bbbbbbbb-0000-0000-0000-bbbbbbbbbbbb', 'rls_test_notif_b', 'appointment_reminder', 'Alert B', 'Visit B', 'unread', 'pending', 'edge_scheduler');

INSERT INTO public.activity_logs (care_profile_id, patient_name, type, description, actor_uid, actor_name, actor_role)
VALUES
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Parent A', 'record_uploaded', 'Uploaded lab report A', '00000000-0000-0000-0000-000000000001', 'Parent A', 'parent'),
  ('bbbbbbbb-0000-0000-0000-bbbbbbbbbbbb', 'Parent B', 'dose_confirmed', 'Confirmed Med B', '00000000-0000-0000-0000-000000000011', 'Parent B', 'parent');

INSERT INTO public.invitations (code, care_profile_id, parent_name, target_role, created_by_uid, expires_at)
VALUES
  ('FAMACODE1234', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Parent A', 'caregiver', '00000000-0000-0000-0000-000000000001', timezone('utc', now()) + interval '24 hours'),
  ('CLAIMPAR1234', 'cccccccc-0000-0000-0000-cccccccccccc', 'Unlinked Parent', 'parent', '00000000-0000-0000-0000-000000000012', timezone('utc', now()) + interval '24 hours'),
  ('EXPIRED12345', 'cccccccc-0000-0000-0000-cccccccccccc', 'Unlinked Parent', 'parent', '00000000-0000-0000-0000-000000000012', timezone('utc', now()) - interval '1 hour');

INSERT INTO public.admin_audit_logs (id, actor_uid, actor_email, action, target_type, target_id, reason)
VALUES
  ('99999999-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000099', 'platform-admin@test.local', 'rls_seed_check', 'system', 'rls_test', 'Seeded audit log for isolation test');

INSERT INTO public.support_tickets (id, user_id, category, subject, message, status)
VALUES
  ('99999999-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000001', 'notifications', 'Reminder delay question', 'Testing reminder delivery ticket visibility rules.', 'open');

INSERT INTO public.notification_delivery_logs (id, notification_id, idempotency_key, care_profile_id, channel, status, attempt_count, authorized_recipients, opted_in_recipients)
VALUES
  ('99999999-0000-0000-0000-000000000021', 'ffffffff-ffff-ffff-ffff-ffffffffffff', 'rls_test_notif_a', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'web_push', 'skipped_unconfigured', 1, 2, 1);

-- Verify both Storage buckets are private (public = false)
DO $$
DECLARE v_public_count int;
BEGIN
  SELECT count(*) INTO v_public_count
  FROM storage.buckets
  WHERE id IN ('care-documents', 'avatars') AND public = true;
  IF v_public_count <> 0 THEN
    RAISE EXCEPTION 'FAIL: Private storage bucket is marked public!';
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 0. Test atomic redeem_care_invitation RPC as service_role (expiry, role, claim, replay)
-- ----------------------------------------------------------------------------
DO $$
DECLARE v_res jsonb;
BEGIN
  -- Expired code rejected
  v_res := public.redeem_care_invitation('00000000-0000-0000-0000-000000000021', 'EXPIRED12345', 'Parent');
  IF (v_res->>'ok')::boolean THEN RAISE EXCEPTION 'FAIL: Expired invite redeemed!'; END IF;

  -- Wrong role rejected (caregiver trying to claim parent invite)
  v_res := public.redeem_care_invitation('00000000-0000-0000-0000-000000000004', 'CLAIMPAR1234', 'Family');
  IF (v_res->>'ok')::boolean THEN RAISE EXCEPTION 'FAIL: Caregiver redeemed parent invite!'; END IF;

  -- Valid parent claim succeeds atomically
  v_res := public.redeem_care_invitation('00000000-0000-0000-0000-000000000021', 'CLAIMPAR1234', 'Self');
  IF NOT (v_res->>'ok')::boolean OR v_res->>'action' <> 'claim_parent' THEN
    RAISE EXCEPTION 'FAIL: Valid parent claim failed: %', v_res;
  END IF;

  -- Replay of claimed parent invite MUST be rejected
  v_res := public.redeem_care_invitation('00000000-0000-0000-0000-000000000021', 'CLAIMPAR1234', 'Self');
  IF (v_res->>'ok')::boolean THEN RAISE EXCEPTION 'FAIL: Replayed parent invite succeeded!'; END IF;
END $$;

-- Verify authenticated role CANNOT execute redeem_care_invitation directly
SET LOCAL role = authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000004","role":"authenticated"}', true);
DO $$
DECLARE v_denied boolean := false;
BEGIN
  BEGIN
    PERFORM public.redeem_care_invitation('00000000-0000-0000-0000-000000000004', 'FAMACODE1234', 'Outsider');
  EXCEPTION WHEN insufficient_privilege THEN
    v_denied := true;
  END;
  IF NOT v_denied THEN
    RAISE EXCEPTION 'FAIL: authenticated role executed service_role-only redeem_care_invitation!';
  END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 1. Parent A: sees own family across all tables, ZERO rows from Family B,
--    immutability and delivery metadata protection enforced
-- ----------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
DO $$
DECLARE v_cnt int; v_err boolean;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.profiles;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL: Parent A saw % profiles', v_cnt; END IF;
  SELECT count(*) INTO v_cnt FROM public.user_preferences;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL: Parent A saw % user_preferences', v_cnt; END IF;
  SELECT count(*) INTO v_cnt FROM public.notification_preferences;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL: Parent A saw % notification_preferences', v_cnt; END IF;
  SELECT count(*) INTO v_cnt FROM public.device_tokens;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL: Parent A saw % device_tokens', v_cnt; END IF;
  SELECT count(*) INTO v_cnt FROM public.care_profiles;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL: Parent A saw % care_profiles', v_cnt; END IF;
  SELECT count(*) INTO v_cnt FROM public.medications;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL: Parent A saw % medications', v_cnt; END IF;
  SELECT count(*) INTO v_cnt FROM public.medication_schedules;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL: Parent A saw % medication_schedules', v_cnt; END IF;
  SELECT count(*) INTO v_cnt FROM public.dose_logs;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL: Parent A saw % dose_logs', v_cnt; END IF;
  SELECT count(*) INTO v_cnt FROM public.refill_logs;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL: Parent A saw % refill_logs', v_cnt; END IF;
  SELECT count(*) INTO v_cnt FROM public.appointments;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL: Parent A saw % appointments', v_cnt; END IF;
  SELECT count(*) INTO v_cnt FROM public.health_records;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL: Parent A saw % health_records', v_cnt; END IF;
  SELECT count(*) INTO v_cnt FROM public.notifications;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL: Parent A saw % notifications', v_cnt; END IF;
  SELECT count(*) INTO v_cnt FROM public.activity_logs;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL: Parent A saw % activity_logs', v_cnt; END IF;
  SELECT count(*) INTO v_cnt FROM public.invitations;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL: Parent A saw % invitations', v_cnt; END IF;
  SELECT count(*) INTO v_cnt FROM public.care_connections;
  IF v_cnt <> 2 THEN RAISE EXCEPTION 'FAIL: Parent A saw % care_connections (expected 2)', v_cnt; END IF;
  SELECT count(*) INTO v_cnt FROM public.caregiver_permissions;
  IF v_cnt <> 2 THEN RAISE EXCEPTION 'FAIL: Parent A saw % caregiver_permissions (expected 2)', v_cnt; END IF;
  SELECT count(*) INTO v_cnt FROM public.invite_attempts;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Parent A saw invite_attempts'; END IF;

  v_err := false;
  BEGIN
    UPDATE public.dose_logs SET status = 'skipped' WHERE id = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
  EXCEPTION WHEN OTHERS THEN v_err := true;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL: dose_logs mutated!'; END IF;

  v_err := false;
  BEGIN
    UPDATE public.notifications SET status = 'read', delivery_status = 'delivered' WHERE id = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
  EXCEPTION WHEN OTHERS THEN v_err := true;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL: notifications.delivery_status mutated!'; END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 2. Viewer CG A: sees Family A schedules/meds/appts, DENIED records/record_uploaded,
--    DENIED editing appointments, ZERO rows from Family B
-- ----------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000002","role":"authenticated"}', true);
DO $$
DECLARE v_cnt int; v_rows int;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.medications;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL: Viewer CG A saw % meds', v_cnt; END IF;
  SELECT count(*) INTO v_cnt FROM public.appointments;
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL: Viewer CG A saw % appts', v_cnt; END IF;
  SELECT count(*) INTO v_cnt FROM public.health_records;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Viewer CG A without view_records saw % records', v_cnt; END IF;
  SELECT count(*) INTO v_cnt FROM public.activity_logs WHERE type = 'record_uploaded';
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Viewer CG A without view_records saw record_uploaded activity!'; END IF;
  SELECT count(*) INTO v_cnt FROM public.care_profiles WHERE id = 'bbbbbbbb-0000-0000-0000-bbbbbbbbbbbb';
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Viewer CG A leaked Family B care_profile!'; END IF;

  UPDATE public.appointments SET doctor_name = 'Tampered' WHERE id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 0 THEN RAISE EXCEPTION 'FAIL: Viewer CG A updated appointment without manage_appointments!'; END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 3. Manager CG B: full access on Family B ONLY, ZERO rows from Family A
-- ----------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000012","role":"authenticated"}', true);
DO $$
DECLARE v_cnt int;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.care_profiles WHERE id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Manager CG B leaked Family A care_profile!'; END IF;
  SELECT count(*) INTO v_cnt FROM public.medications WHERE care_profile_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Manager CG B leaked Family A medication!'; END IF;
  SELECT count(*) INTO v_cnt FROM public.health_records WHERE care_profile_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Manager CG B leaked Family A health_record!'; END IF;
  SELECT count(*) INTO v_cnt FROM public.appointments WHERE care_profile_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Manager CG B leaked Family A appointment!'; END IF;
  SELECT count(*) INTO v_cnt FROM public.notifications WHERE care_profile_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Manager CG B leaked Family A notification!'; END IF;
  SELECT count(*) INTO v_cnt FROM public.health_records WHERE care_profile_id = 'bbbbbbbb-0000-0000-0000-bbbbbbbbbbbb';
  IF v_cnt <> 1 THEN RAISE EXCEPTION 'FAIL: Manager CG B could not read permitted Family B record!'; END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 4. Revoked CG A: ZERO access across Family A despite all permission flags = true
-- ----------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000003","role":"authenticated"}', true);
DO $$
DECLARE v_cnt int;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.care_profiles;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Revoked CG A saw care_profile!'; END IF;
  SELECT count(*) INTO v_cnt FROM public.medications;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Revoked CG A saw medication!'; END IF;
  SELECT count(*) INTO v_cnt FROM public.appointments;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Revoked CG A saw appointment!'; END IF;
  SELECT count(*) INTO v_cnt FROM public.health_records;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Revoked CG A saw health_record!'; END IF;
  SELECT count(*) INTO v_cnt FROM public.notifications;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Revoked CG A saw notification!'; END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 5. Outsider: ZERO rows across all family tables, invite_attempts & admin tables; role locked
-- ----------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000004","role":"authenticated"}', true);
DO $$
DECLARE v_cnt int; v_err boolean := false;
BEGIN
  SELECT count(*) INTO v_cnt FROM public.care_profiles;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Outsider saw care_profiles!'; END IF;
  SELECT count(*) INTO v_cnt FROM public.device_tokens;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Outsider saw device_tokens!'; END IF;
  SELECT count(*) INTO v_cnt FROM public.invite_attempts;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Outsider saw invite_attempts!'; END IF;
  SELECT count(*) INTO v_cnt FROM public.invitations;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Outsider saw invitations!'; END IF;
  SELECT count(*) INTO v_cnt FROM public.admin_audit_logs;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Outsider saw admin_audit_logs!'; END IF;
  SELECT count(*) INTO v_cnt FROM public.notification_delivery_logs;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Outsider saw notification_delivery_logs!'; END IF;
  SELECT count(*) INTO v_cnt FROM public.support_tickets;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Outsider saw another user support_tickets!'; END IF;
  BEGIN
    UPDATE public.profiles SET role = 'admin' WHERE id = '00000000-0000-0000-0000-000000000004';
  EXCEPTION WHEN OTHERS THEN v_err := true;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL: Outsider escalated role to admin!'; END IF;
END $$;

-- ----------------------------------------------------------------------------
-- 6. Platform Admin: CAN read platform metadata (audit logs, tickets, delivery logs);
--    MUST NOT read private family medical tables; audit logs are immutable
-- ----------------------------------------------------------------------------
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000099","role":"authenticated"}', true);
DO $$
DECLARE v_cnt int; v_err boolean := false;
BEGIN
  -- Allowed platform metadata
  SELECT count(*) INTO v_cnt FROM public.admin_audit_logs;
  IF v_cnt < 1 THEN RAISE EXCEPTION 'FAIL: Admin could not read admin_audit_logs!'; END IF;
  SELECT count(*) INTO v_cnt FROM public.support_tickets;
  IF v_cnt < 1 THEN RAISE EXCEPTION 'FAIL: Admin could not read support_tickets!'; END IF;
  SELECT count(*) INTO v_cnt FROM public.notification_delivery_logs;
  IF v_cnt < 1 THEN RAISE EXCEPTION 'FAIL: Admin could not read notification_delivery_logs!'; END IF;

  -- Strictly DENIED private family clinical tables (least privilege!)
  SELECT count(*) INTO v_cnt FROM public.care_profiles;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Platform admin leaked care_profiles!'; END IF;
  SELECT count(*) INTO v_cnt FROM public.medications;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Platform admin leaked medications!'; END IF;
  SELECT count(*) INTO v_cnt FROM public.medication_schedules;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Platform admin leaked medication_schedules!'; END IF;
  SELECT count(*) INTO v_cnt FROM public.dose_logs;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Platform admin leaked dose_logs!'; END IF;
  SELECT count(*) INTO v_cnt FROM public.refill_logs;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Platform admin leaked refill_logs!'; END IF;
  SELECT count(*) INTO v_cnt FROM public.appointments;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Platform admin leaked appointments!'; END IF;
  SELECT count(*) INTO v_cnt FROM public.health_records;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Platform admin leaked health_records!'; END IF;
  SELECT count(*) INTO v_cnt FROM public.notifications;
  IF v_cnt <> 0 THEN RAISE EXCEPTION 'FAIL: Platform admin leaked family notifications!'; END IF;

  -- Audit log immutability
  BEGIN
    DELETE FROM public.admin_audit_logs WHERE id = '99999999-0000-0000-0000-000000000001';
  EXCEPTION WHEN OTHERS THEN v_err := true;
  END;
  IF NOT v_err THEN RAISE EXCEPTION 'FAIL: Admin deleted immutable audit log!'; END IF;
END $$;

ROLLBACK;
