-- ============================================================================
-- Tablet Time — Platform Administrator, Support Tickets, Audit Logs & Alert
-- Delivery Logging Migration
-- File: supabase/migrations/20261223000100_admin_platform.sql
--
-- Security Design (Least Privilege):
--   - Platform administrators (`profiles.role = 'admin'` AND
--     `profiles.account_status = 'active'`) can manage ONLY platform-level
--     metadata: user account statuses, support issues, aggregate operations,
--     notification delivery failures, and immutable admin audit logs.
--   - Administrators are intentionally NOT granted RLS access to private
--     family clinical tables (`care_profiles`, `medications`,
--     `medication_schedules`, `dose_logs`, `refill_logs`, `appointments`,
--     `health_records`, or private Storage objects in `care-documents`).
--   - `profiles.role` remains non-self-assignable via `protect_profile_role()`.
--   - All admin mutations flow through the `admin-console` Edge Function
--     using `service_role` and write immutable `admin_audit_logs` records.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Helper: public.is_platform_admin()
-- Returns true ONLY when the authenticated caller has an active admin profile.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.role = 'admin'
      AND p.account_status = 'active'
  );
$$;

REVOKE ALL ON FUNCTION public.is_platform_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 18. admin_audit_logs (immutable ledger of all platform administrator actions)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_uid uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_email text NOT NULL DEFAULT '' CHECK (char_length(actor_email) <= 254),
  action text NOT NULL CHECK (char_length(action) BETWEEN 2 AND 80),
  target_type text NOT NULL CHECK (target_type IN ('user', 'support_ticket', 'notification_delivery', 'system')),
  target_id text NOT NULL DEFAULT '' CHECK (char_length(target_id) <= 128),
  reason text NOT NULL DEFAULT '' CHECK (char_length(reason) <= 400),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created
  ON public.admin_audit_logs(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_actor
  ON public.admin_audit_logs(actor_uid, created_at DESC);

DROP TRIGGER IF EXISTS trg_admin_audit_logs_immutable ON public.admin_audit_logs;
CREATE TRIGGER trg_admin_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.admin_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_row_mutation();

-- ----------------------------------------------------------------------------
-- 19. support_tickets (user-submitted operational/support requests; no clinical docs)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category text NOT NULL DEFAULT 'general' CHECK (category IN ('general', 'account', 'notifications', 'family_access', 'bug')),
  subject text NOT NULL CHECK (char_length(subject) BETWEEN 3 AND 140),
  message text NOT NULL CHECK (char_length(message) BETWEEN 10 AND 1500),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
  admin_note text NOT NULL DEFAULT '' CHECK (char_length(admin_note) <= 800),
  resolved_by_uid uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_support_tickets_user
  ON public.support_tickets(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_support_tickets_status
  ON public.support_tickets(status, created_at DESC);

DROP TRIGGER IF EXISTS trg_support_tickets_updated_at ON public.support_tickets;
CREATE TRIGGER trg_support_tickets_updated_at
  BEFORE UPDATE ON public.support_tickets
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.protect_support_ticket_fields()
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
    IF v_is_authenticated THEN
      NEW.status := 'open';
      NEW.admin_note := '';
      NEW.resolved_by_uid := NULL;
      NEW.resolved_at := NULL;
    END IF;
  ELSIF TG_OP = 'UPDATE' THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'support_tickets.user_id is immutable.';
    END IF;
    IF v_is_authenticated AND NOT public.is_platform_admin() THEN
      RAISE EXCEPTION 'Only platform administrators can update support ticket workflow fields.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_support_tickets_protect_fields ON public.support_tickets;
CREATE TRIGGER trg_support_tickets_protect_fields
  BEFORE INSERT OR UPDATE ON public.support_tickets
  FOR EACH ROW EXECUTE FUNCTION public.protect_support_ticket_fields();

-- ----------------------------------------------------------------------------
-- 20. notification_delivery_logs (honest delivery & retry telemetry; no medical text)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notification_delivery_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id uuid REFERENCES public.notifications(id) ON DELETE SET NULL,
  idempotency_key text NOT NULL CHECK (char_length(idempotency_key) BETWEEN 3 AND 160),
  care_profile_id uuid REFERENCES public.care_profiles(id) ON DELETE SET NULL,
  channel text NOT NULL CHECK (channel IN ('in_app', 'web_push')),
  status text NOT NULL CHECK (status IN ('queued', 'sent', 'retrying', 'failed', 'skipped_unconfigured')),
  attempt_count integer NOT NULL DEFAULT 1 CHECK (attempt_count >= 1 AND attempt_count <= 20),
  authorized_recipients integer NOT NULL DEFAULT 0 CHECK (authorized_recipients >= 0),
  opted_in_recipients integer NOT NULL DEFAULT 0 CHECK (opted_in_recipients >= 0),
  last_error text NOT NULL DEFAULT '' CHECK (char_length(last_error) <= 400),
  next_retry_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (idempotency_key, channel)
);

CREATE INDEX IF NOT EXISTS idx_notif_delivery_logs_status
  ON public.notification_delivery_logs(status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notif_delivery_logs_retry
  ON public.notification_delivery_logs(next_retry_at)
  WHERE status = 'retrying';

DROP TRIGGER IF EXISTS trg_notif_delivery_logs_updated_at ON public.notification_delivery_logs;
CREATE TRIGGER trg_notif_delivery_logs_updated_at
  BEFORE UPDATE ON public.notification_delivery_logs
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ----------------------------------------------------------------------------
-- Row Level Security (ENABLE + FORCE RLS on all 3 new tables)
-- ----------------------------------------------------------------------------
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs FORCE ROW LEVEL SECURITY;

ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_tickets FORCE ROW LEVEL SECURITY;

ALTER TABLE public.notification_delivery_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_delivery_logs FORCE ROW LEVEL SECURITY;

-- admin_audit_logs: active admins can READ only. Writes strictly via service_role.
DROP POLICY IF EXISTS admin_audit_logs_admin_select ON public.admin_audit_logs;
CREATE POLICY admin_audit_logs_admin_select
  ON public.admin_audit_logs
  FOR SELECT
  TO authenticated
  USING (public.is_platform_admin());

-- support_tickets: owners can create & view own tickets; active admins can view & update status/note.
DROP POLICY IF EXISTS support_tickets_owner_insert ON public.support_tickets;
CREATE POLICY support_tickets_owner_insert
  ON public.support_tickets
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND status = 'open'
    AND admin_note = ''
  );

DROP POLICY IF EXISTS support_tickets_owner_or_admin_select ON public.support_tickets;
CREATE POLICY support_tickets_owner_or_admin_select
  ON public.support_tickets
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_platform_admin());

DROP POLICY IF EXISTS support_tickets_admin_update ON public.support_tickets;
CREATE POLICY support_tickets_admin_update
  ON public.support_tickets
  FOR UPDATE
  TO authenticated
  USING (public.is_platform_admin())
  WITH CHECK (public.is_platform_admin());

-- notification_delivery_logs: active admins can READ delivery metadata only. Writes strictly via service_role.
DROP POLICY IF EXISTS notif_delivery_logs_admin_select ON public.notification_delivery_logs;
CREATE POLICY notif_delivery_logs_admin_select
  ON public.notification_delivery_logs
  FOR SELECT
  TO authenticated
  USING (public.is_platform_admin());

-- Explicit privilege hygiene for anon/authenticated
REVOKE ALL ON TABLE public.admin_audit_logs FROM anon, authenticated;
GRANT SELECT ON TABLE public.admin_audit_logs TO authenticated;
GRANT ALL ON TABLE public.admin_audit_logs TO service_role;

REVOKE ALL ON TABLE public.support_tickets FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.support_tickets TO authenticated;
GRANT ALL ON TABLE public.support_tickets TO service_role;

REVOKE ALL ON TABLE public.notification_delivery_logs FROM anon, authenticated;
GRANT SELECT ON TABLE public.notification_delivery_logs TO authenticated;
GRANT ALL ON TABLE public.notification_delivery_logs TO service_role;
