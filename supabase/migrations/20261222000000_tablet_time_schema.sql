-- ============================================================================
-- Tablet Time — Production Supabase PostgreSQL Schema
-- File: supabase/migrations/20261222000000_tablet_time_schema.sql
--
-- Defaults: Currency INR (₹), Locale en-IN, Timezone Asia/Kolkata, Date DD/MM/YYYY
-- All primary keys use UUID (with optional legacy_external_id for imports).
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- Shared Trigger Helpers
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = timezone('utc', now());
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_row_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Records in %.% are immutable and cannot be %d.',
    TG_TABLE_SCHEMA, TG_TABLE_NAME, lower(TG_OP);
END;
$$;

-- ----------------------------------------------------------------------------
-- 1. profiles (1:1 with auth.users; role cannot be escalated to 'admin' by users)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  legacy_external_id text UNIQUE,
  email text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254),
  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 100),
  role text NOT NULL DEFAULT 'parent' CHECK (role IN ('parent', 'caregiver', 'admin')),
  photo_storage_path text NOT NULL DEFAULT '' CHECK (char_length(photo_storage_path) <= 500),
  account_status text NOT NULL DEFAULT 'active' CHECK (account_status IN ('active', 'suspended', 'pending_deletion')),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE OR REPLACE FUNCTION public.protect_profile_role()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_is_authenticated boolean := (
    coalesce(auth.role(), '') = 'authenticated'
    OR current_user = 'authenticated'
  );
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Self-registration may only choose 'parent' or 'caregiver'; never 'admin'.
    IF v_is_authenticated AND NEW.role = 'admin' THEN
      RAISE EXCEPTION 'Users cannot grant themselves administrator privileges.';
    END IF;
    IF v_is_authenticated THEN
      NEW.account_status := 'active';
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id THEN
      RAISE EXCEPTION 'profiles.id is immutable.';
    END IF;
    IF v_is_authenticated THEN
      IF NEW.role IS DISTINCT FROM OLD.role THEN
        RAISE EXCEPTION 'profiles.role cannot be changed by authenticated users.';
      END IF;
      IF NEW.account_status IS DISTINCT FROM OLD.account_status THEN
        RAISE EXCEPTION 'profiles.account_status cannot be modified directly.';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_profiles_protect_role ON public.profiles;
CREATE TRIGGER trg_profiles_protect_role
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_role();

-- ----------------------------------------------------------------------------
-- 2. user_preferences (India defaults: INR / en-IN / Asia/Kolkata / DD/MM/YYYY)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_preferences (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  currency text NOT NULL DEFAULT 'INR' CHECK (currency ~ '^[A-Z]{3}$'),
  locale text NOT NULL DEFAULT 'en-IN' CHECK (char_length(locale) BETWEEN 2 AND 16),
  date_format text NOT NULL DEFAULT 'DD/MM/YYYY' CHECK (date_format IN ('DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD')),
  timezone text NOT NULL DEFAULT 'Asia/Kolkata' CHECK (char_length(timezone) BETWEEN 1 AND 64 AND timezone ~ '^[a-zA-Z0-9_/+\-]+$'),
  privacy_share_records_with_caregivers boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

DROP TRIGGER IF EXISTS trg_user_preferences_updated_at ON public.user_preferences;
CREATE TRIGGER trg_user_preferences_updated_at
  BEFORE UPDATE ON public.user_preferences
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. notification_preferences
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notification_preferences (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  notifications_enabled boolean NOT NULL DEFAULT false,
  reminder_minutes_before integer NOT NULL DEFAULT 15 CHECK (reminder_minutes_before BETWEEN 0 AND 120),
  notify_missed_dose boolean NOT NULL DEFAULT true,
  notify_low_stock boolean NOT NULL DEFAULT true,
  notify_appointments boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

DROP TRIGGER IF EXISTS trg_notification_preferences_updated_at ON public.notification_preferences;
CREATE TRIGGER trg_notification_preferences_updated_at
  BEFORE UPDATE ON public.notification_preferences
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. device_tokens (Web Push / mobile push tokens — strictly owner-scoped)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.device_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  token text NOT NULL CHECK (char_length(token) BETWEEN 10 AND 4096),
  platform text NOT NULL DEFAULT 'web' CHECK (platform IN ('web', 'android', 'ios')),
  endpoint_url text NOT NULL DEFAULT '' CHECK (char_length(endpoint_url) <= 2000),
  user_agent text NOT NULL DEFAULT '' CHECK (char_length(user_agent) <= 300),
  active boolean NOT NULL DEFAULT true,
  last_seen_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (user_id, token)
);

CREATE INDEX IF NOT EXISTS idx_device_tokens_user_active
  ON public.device_tokens(user_id, active);

DROP TRIGGER IF EXISTS trg_device_tokens_updated_at ON public.device_tokens;
CREATE TRIGGER trg_device_tokens_updated_at
  BEFORE UPDATE ON public.device_tokens
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 5. care_profiles
-- Authorization NEVER trusts denormalized arrays; membership is strictly live
-- via care_connections + caregiver_permissions.
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.care_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_external_id text UNIQUE,
  parent_name text NOT NULL CHECK (char_length(parent_name) BETWEEN 1 AND 100),
  age integer NOT NULL CHECK (age BETWEEN 1 AND 130),
  relation_label text NOT NULL DEFAULT 'Self' CHECK (char_length(relation_label) <= 60),
  parent_uid uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  owner_uid uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  blood_group text NOT NULL DEFAULT '' CHECK (char_length(blood_group) <= 16),
  grace_period_minutes integer NOT NULL DEFAULT 30 CHECK (grace_period_minutes BETWEEN 5 AND 240),
  timezone text NOT NULL DEFAULT 'Asia/Kolkata' CHECK (char_length(timezone) BETWEEN 1 AND 64 AND timezone ~ '^[a-zA-Z0-9_/+\-]+$'),
  default_currency text NOT NULL DEFAULT 'INR' CHECK (default_currency ~ '^[A-Z]{3}$'),
  last_invite_code text NOT NULL DEFAULT '' CHECK (char_length(last_invite_code) <= 32),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_care_profiles_parent_uid ON public.care_profiles(parent_uid);
CREATE INDEX IF NOT EXISTS idx_care_profiles_owner_uid ON public.care_profiles(owner_uid);

DROP TRIGGER IF EXISTS trg_care_profiles_updated_at ON public.care_profiles;
CREATE TRIGGER trg_care_profiles_updated_at
  BEFORE UPDATE ON public.care_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 6. care_connections (status = 'approved' | 'revoked' — immediate revocation)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.care_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  care_profile_id uuid NOT NULL REFERENCES public.care_profiles(id) ON DELETE CASCADE,
  caregiver_uid uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  relationship text NOT NULL CHECK (char_length(relationship) BETWEEN 1 AND 60),
  status text NOT NULL CHECK (status IN ('approved', 'revoked')),
  invite_code text NOT NULL DEFAULT '' CHECK (char_length(invite_code) <= 32),
  updated_by_uid uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (care_profile_id, caregiver_uid)
);

CREATE INDEX IF NOT EXISTS idx_care_connections_profile_status
  ON public.care_connections(care_profile_id, status);
CREATE INDEX IF NOT EXISTS idx_care_connections_caregiver_status
  ON public.care_connections(caregiver_uid, status);

CREATE OR REPLACE FUNCTION public.enforce_connection_revoked_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.status = 'revoked' AND (OLD.status IS DISTINCT FROM 'revoked' OR NEW.revoked_at IS NULL) THEN
    NEW.revoked_at := timezone('utc', now());
  ELSIF NEW.status = 'approved' THEN
    NEW.revoked_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_care_connections_updated_at ON public.care_connections;
CREATE TRIGGER trg_care_connections_updated_at
  BEFORE UPDATE ON public.care_connections
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_care_connections_revoked_at ON public.care_connections;
CREATE TRIGGER trg_care_connections_revoked_at
  BEFORE UPDATE ON public.care_connections
  FOR EACH ROW EXECUTE FUNCTION public.enforce_connection_revoked_at();

-- ----------------------------------------------------------------------------
-- 7. caregiver_permissions (6 explicit boolean flags; fail-closed all false)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.caregiver_permissions (
  connection_id uuid PRIMARY KEY REFERENCES public.care_connections(id) ON DELETE CASCADE,
  view_schedules boolean NOT NULL DEFAULT false,
  edit_medications boolean NOT NULL DEFAULT false,
  view_records boolean NOT NULL DEFAULT false,
  edit_records boolean NOT NULL DEFAULT false,
  view_appointments boolean NOT NULL DEFAULT false,
  manage_appointments boolean NOT NULL DEFAULT false,
  updated_by_uid uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

DROP TRIGGER IF EXISTS trg_caregiver_permissions_updated_at ON public.caregiver_permissions;
CREATE TRIGGER trg_caregiver_permissions_updated_at
  BEFORE UPDATE ON public.caregiver_permissions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 8. invitations (CSPRNG codes, mandatory expiry, single-use, attempt-limited)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9_-]{8,32}$'),
  care_profile_id uuid NOT NULL REFERENCES public.care_profiles(id) ON DELETE CASCADE,
  parent_name text NOT NULL CHECK (char_length(parent_name) BETWEEN 1 AND 100),
  target_role text NOT NULL CHECK (target_role IN ('parent', 'caregiver')),
  requested_permission text NOT NULL DEFAULT 'view' CHECK (requested_permission IN ('view', 'manage')),
  created_by_uid uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'pending_approval', 'approved', 'revoked')),
  requester_uid uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  requester_name text NOT NULL DEFAULT '' CHECK (char_length(requester_name) <= 100),
  relationship text NOT NULL DEFAULT '' CHECK (char_length(relationship) <= 60),
  used boolean NOT NULL DEFAULT false,
  used_by_uid uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 100),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_invitations_profile_status
  ON public.invitations(care_profile_id, status);
CREATE INDEX IF NOT EXISTS idx_invitations_expires_at
  ON public.invitations(expires_at);

DROP TRIGGER IF EXISTS trg_invitations_updated_at ON public.invitations;
CREATE TRIGGER trg_invitations_updated_at
  BEFORE UPDATE ON public.invitations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 9. invite_attempts (service-role-only rate limiting state)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.invite_attempts (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  window_start timestamptz NOT NULL DEFAULT timezone('utc', now()),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

-- ----------------------------------------------------------------------------
-- 10. medications (numeric quantities & optional INR cost metadata)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.medications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_external_id text UNIQUE,
  care_profile_id uuid NOT NULL REFERENCES public.care_profiles(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  dosage text NOT NULL CHECK (char_length(dosage) BETWEEN 1 AND 80),
  form text NOT NULL CHECK (form IN ('tablet', 'capsule', 'liquid', 'injection', 'drops')),
  meal_timing text NOT NULL DEFAULT 'anytime' CHECK (meal_timing IN ('before_meal', 'with_meal', 'after_meal', 'anytime')),
  instructions text NOT NULL DEFAULT '' CHECK (char_length(instructions) <= 300),
  photo_storage_path text NOT NULL DEFAULT '' CHECK (char_length(photo_storage_path) <= 1000),
  frequency text NOT NULL DEFAULT 'once_daily' CHECK (frequency IN ('once_daily', 'twice_daily', 'three_times_daily', 'custom')),
  start_date date,
  end_date date,
  stock_count numeric(10, 2) NOT NULL DEFAULT 0 CHECK (stock_count BETWEEN 0 AND 50000),
  initial_quantity numeric(10, 2) CHECK (initial_quantity IS NULL OR initial_quantity BETWEEN 0 AND 50000),
  low_stock_threshold numeric(10, 2) NOT NULL DEFAULT 5 CHECK (low_stock_threshold BETWEEN 0 AND 5000),
  estimated_cost numeric(12, 2) CHECK (estimated_cost IS NULL OR estimated_cost >= 0),
  currency text NOT NULL DEFAULT 'INR' CHECK (currency ~ '^[A-Z]{3}$'),
  last_refill_date date,
  grace_period_minutes integer NOT NULL DEFAULT 30 CHECK (grace_period_minutes BETWEEN 5 AND 240),
  refill_reminder_enabled boolean NOT NULL DEFAULT true,
  active boolean NOT NULL DEFAULT true,
  created_by_uid uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date)
);

CREATE INDEX IF NOT EXISTS idx_medications_profile_active
  ON public.medications(care_profile_id, active);

DROP TRIGGER IF EXISTS trg_medications_updated_at ON public.medications;
CREATE TRIGGER trg_medications_updated_at
  BEFORE UPDATE ON public.medications
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 11. medication_schedules (multiple daily times + optional selected weekdays)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.medication_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  medication_id uuid NOT NULL REFERENCES public.medications(id) ON DELETE CASCADE,
  care_profile_id uuid NOT NULL REFERENCES public.care_profiles(id) ON DELETE CASCADE,
  scheduled_time text NOT NULL CHECK (scheduled_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  time_slot text NOT NULL CHECK (time_slot IN ('morning', 'afternoon', 'evening', 'night')),
  -- ISO weekday numbers: 1=Mon ... 7=Sun. All 7 = daily.
  days_of_week integer[] NOT NULL DEFAULT ARRAY[1,2,3,4,5,6,7]
    CHECK (array_length(days_of_week, 1) BETWEEN 1 AND 7 AND days_of_week <@ ARRAY[1,2,3,4,5,6,7]),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (medication_id, scheduled_time)
);

CREATE INDEX IF NOT EXISTS idx_med_schedules_profile_med
  ON public.medication_schedules(care_profile_id, medication_id);

CREATE OR REPLACE FUNCTION public.validate_medication_schedule()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  v_count integer;
  v_med_profile_id uuid;
BEGIN
  SELECT care_profile_id INTO v_med_profile_id
  FROM public.medications
  WHERE id = NEW.medication_id;

  IF v_med_profile_id IS NULL THEN
    RAISE EXCEPTION 'Medication % does not exist.', NEW.medication_id;
  END IF;
  IF NEW.care_profile_id IS DISTINCT FROM v_med_profile_id THEN
    RAISE EXCEPTION 'medication_schedules.care_profile_id must match medications.care_profile_id.';
  END IF;

  IF TG_OP = 'INSERT' THEN
    SELECT count(*) INTO v_count
    FROM public.medication_schedules
    WHERE medication_id = NEW.medication_id;
    IF v_count >= 12 THEN
      RAISE EXCEPTION 'A medication may have at most 12 scheduled times.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_med_schedules_validate ON public.medication_schedules;
CREATE TRIGGER trg_med_schedules_validate
  BEFORE INSERT OR UPDATE ON public.medication_schedules
  FOR EACH ROW EXECUTE FUNCTION public.validate_medication_schedule();

-- ----------------------------------------------------------------------------
-- 12. dose_logs (immutable user-confirmed records; UNIQUE prevents duplicates)
-- Explicitly records confirmation_source = 'user_confirmed' (never claims verified ingestion).
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.dose_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_external_id text UNIQUE,
  care_profile_id uuid NOT NULL REFERENCES public.care_profiles(id) ON DELETE CASCADE,
  medication_id uuid NOT NULL REFERENCES public.medications(id) ON DELETE CASCADE,
  medication_name text NOT NULL CHECK (char_length(medication_name) BETWEEN 1 AND 120),
  dosage text NOT NULL CHECK (char_length(dosage) BETWEEN 1 AND 80),
  scheduled_date date NOT NULL,
  scheduled_time text NOT NULL CHECK (scheduled_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  status text NOT NULL DEFAULT 'taken' CHECK (status IN ('taken', 'skipped')),
  confirmation_source text NOT NULL DEFAULT 'user_confirmed' CHECK (confirmation_source = 'user_confirmed'),
  confirmed_by_uid uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  confirmed_by_role text NOT NULL CHECK (confirmed_by_role IN ('parent', 'caregiver')),
  confirmed_by_name text NOT NULL CHECK (char_length(confirmed_by_name) BETWEEN 1 AND 100),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 240),
  taken_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (medication_id, scheduled_date, scheduled_time)
);

CREATE INDEX IF NOT EXISTS idx_dose_logs_profile_date
  ON public.dose_logs(care_profile_id, scheduled_date DESC);

DROP TRIGGER IF EXISTS trg_dose_logs_immutable ON public.dose_logs;
CREATE TRIGGER trg_dose_logs_immutable
  BEFORE UPDATE OR DELETE ON public.dose_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_row_mutation();

-- ----------------------------------------------------------------------------
-- 13. refill_logs (append-only; arithmetic invariant enforced by CHECK)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.refill_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_external_id text UNIQUE,
  care_profile_id uuid NOT NULL REFERENCES public.care_profiles(id) ON DELETE CASCADE,
  medication_id uuid NOT NULL REFERENCES public.medications(id) ON DELETE CASCADE,
  medication_name text NOT NULL CHECK (char_length(medication_name) BETWEEN 1 AND 120),
  previous_stock numeric(10, 2) NOT NULL CHECK (previous_stock BETWEEN 0 AND 50000),
  added_quantity numeric(10, 2) NOT NULL CHECK (added_quantity > 0 AND added_quantity <= 50000),
  new_stock numeric(10, 2) NOT NULL CHECK (new_stock BETWEEN 0 AND 50000),
  cost numeric(12, 2) CHECK (cost IS NULL OR cost >= 0),
  currency text NOT NULL DEFAULT 'INR' CHECK (currency ~ '^[A-Z]{3}$'),
  performed_by_uid uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  performed_by_name text NOT NULL CHECK (char_length(performed_by_name) BETWEEN 1 AND 100),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 240),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  CHECK (new_stock = previous_stock + added_quantity)
);

CREATE INDEX IF NOT EXISTS idx_refill_logs_profile_created
  ON public.refill_logs(care_profile_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_refill_logs_immutable ON public.refill_logs;
CREATE TRIGGER trg_refill_logs_immutable
  BEFORE UPDATE OR DELETE ON public.refill_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_row_mutation();

-- ----------------------------------------------------------------------------
-- 14. appointments (independent view_appointments / manage_appointments flags)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_external_id text UNIQUE,
  care_profile_id uuid NOT NULL REFERENCES public.care_profiles(id) ON DELETE CASCADE,
  doctor_name text NOT NULL CHECK (char_length(doctor_name) BETWEEN 1 AND 120),
  specialty text NOT NULL CHECK (char_length(specialty) BETWEEN 1 AND 80),
  hospital_name text NOT NULL CHECK (char_length(hospital_name) BETWEEN 1 AND 140),
  hospital_address text NOT NULL DEFAULT '' CHECK (char_length(hospital_address) <= 240),
  phone text NOT NULL DEFAULT '' CHECK (char_length(phone) <= 40),
  reason text NOT NULL DEFAULT '' CHECK (char_length(reason) <= 200),
  appointment_at text NOT NULL CHECK (char_length(appointment_at) BETWEEN 10 AND 40),
  reminder_lead_minutes integer NOT NULL DEFAULT 60 CHECK (reminder_lead_minutes BETWEEN 15 AND 43200),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 400),
  attachment_storage_path text NOT NULL DEFAULT '' CHECK (char_length(attachment_storage_path) <= 1000),
  attachment_name text NOT NULL DEFAULT '' CHECK (char_length(attachment_name) <= 160),
  consultation_fee numeric(12, 2) CHECK (consultation_fee IS NULL OR consultation_fee >= 0),
  currency text NOT NULL DEFAULT 'INR' CHECK (currency ~ '^[A-Z]{3}$'),
  status text NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'completed', 'cancelled')),
  created_by_uid uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_appointments_profile_status
  ON public.appointments(care_profile_id, status);

DROP TRIGGER IF EXISTS trg_appointments_updated_at ON public.appointments;
CREATE TRIGGER trg_appointments_updated_at
  BEFORE UPDATE ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 15. health_records (private attachments stored as paths, NEVER public URLs)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.health_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  legacy_external_id text UNIQUE,
  care_profile_id uuid NOT NULL REFERENCES public.care_profiles(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (category IN (
    'allergy', 'condition', 'prescription', 'report', 'lab_report',
    'doctor_info', 'medical_history', 'document', 'emergency_contact'
  )),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 140),
  subtitle text NOT NULL DEFAULT '' CHECK (char_length(subtitle) <= 120),
  details text NOT NULL DEFAULT '' CHECK (char_length(details) <= 600),
  record_date date,
  attachment_storage_path text NOT NULL DEFAULT '' CHECK (char_length(attachment_storage_path) <= 1000),
  attachment_name text NOT NULL DEFAULT '' CHECK (char_length(attachment_name) <= 160),
  is_primary boolean NOT NULL DEFAULT false,
  created_by_uid uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_health_records_profile_category
  ON public.health_records(care_profile_id, category);

DROP TRIGGER IF EXISTS trg_health_records_updated_at ON public.health_records;
CREATE TRIGGER trg_health_records_updated_at
  BEFORE UPDATE ON public.health_records
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- 16. notifications (server-generated ONLY with idempotency_key uniqueness)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key text NOT NULL UNIQUE CHECK (char_length(idempotency_key) BETWEEN 3 AND 200),
  care_profile_id uuid NOT NULL REFERENCES public.care_profiles(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('upcoming_dose', 'missed_dose', 'low_stock', 'appointment_reminder')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 140),
  message text NOT NULL CHECK (char_length(message) BETWEEN 1 AND 400),
  related_id text NOT NULL DEFAULT '' CHECK (char_length(related_id) <= 128),
  scheduled_date date,
  scheduled_time text NOT NULL DEFAULT '' CHECK (scheduled_time = '' OR scheduled_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  status text NOT NULL DEFAULT 'unread' CHECK (status IN ('unread', 'read', 'dismissed')),
  delivery_status text NOT NULL DEFAULT 'pending' CHECK (delivery_status IN ('delivered', 'pending', 'unsupported')),
  delivery_note text NOT NULL DEFAULT '' CHECK (char_length(delivery_note) <= 200),
  created_by text NOT NULL DEFAULT 'edge_scheduler' CHECK (char_length(created_by) <= 128),
  dismissed_by_uid uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  dismissed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_notifications_profile_status
  ON public.notifications(care_profile_id, status, created_at DESC);

CREATE OR REPLACE FUNCTION public.enforce_notification_client_update()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF coalesce(auth.role(), '') = 'authenticated' OR current_user = 'authenticated' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
      OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
      OR NEW.care_profile_id IS DISTINCT FROM OLD.care_profile_id
      OR NEW.type IS DISTINCT FROM OLD.type
      OR NEW.title IS DISTINCT FROM OLD.title
      OR NEW.message IS DISTINCT FROM OLD.message
      OR NEW.related_id IS DISTINCT FROM OLD.related_id
      OR NEW.scheduled_date IS DISTINCT FROM OLD.scheduled_date
      OR NEW.scheduled_time IS DISTINCT FROM OLD.scheduled_time
      OR NEW.delivery_status IS DISTINCT FROM OLD.delivery_status
      OR NEW.delivery_note IS DISTINCT FROM OLD.delivery_note
      OR NEW.created_by IS DISTINCT FROM OLD.created_by
      OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
      RAISE EXCEPTION 'Clients cannot alter notification content or delivery metadata.';
    END IF;
    IF NEW.status = 'dismissed' THEN
      NEW.dismissed_by_uid := auth.uid();
      NEW.dismissed_at := timezone('utc', now());
    ELSIF OLD.status = 'dismissed' AND NEW.status <> 'dismissed' THEN
      RAISE EXCEPTION 'Dismissed notifications cannot be reopened.';
    END IF;
  END IF;
  NEW.updated_at := timezone('utc', now());
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notifications_client_update ON public.notifications;
CREATE TRIGGER trg_notifications_client_update
  BEFORE UPDATE ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.enforce_notification_client_update();

-- ----------------------------------------------------------------------------
-- 17. activity_logs (append-only immutable family audit feed)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.activity_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  care_profile_id uuid NOT NULL REFERENCES public.care_profiles(id) ON DELETE CASCADE,
  patient_name text NOT NULL CHECK (char_length(patient_name) BETWEEN 1 AND 100),
  type text NOT NULL CHECK (type IN (
    'dose_confirmed', 'dose_skipped', 'dose_missed', 'stock_updated',
    'medication_updated', 'appointment_updated', 'record_uploaded', 'connection_updated'
  )),
  description text NOT NULL CHECK (char_length(description) BETWEEN 1 AND 300),
  actor_uid uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_name text NOT NULL CHECK (char_length(actor_name) BETWEEN 1 AND 100),
  actor_role text NOT NULL CHECK (actor_role IN ('parent', 'caregiver')),
  related_id text NOT NULL DEFAULT '' CHECK (char_length(related_id) <= 128),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_activity_logs_profile_created
  ON public.activity_logs(care_profile_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_activity_logs_immutable ON public.activity_logs;
CREATE TRIGGER trg_activity_logs_immutable
  BEFORE UPDATE OR DELETE ON public.activity_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_row_mutation();
