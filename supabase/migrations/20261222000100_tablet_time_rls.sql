-- ============================================================================
-- Tablet Time — Zero-Fallback Row Level Security (RLS), Private Storage & RPCs
-- File: supabase/migrations/20261222000100_tablet_time_rls.sql
-- ============================================================================

-- ----------------------------------------------------------------------------
-- SECURITY DEFINER Authorization Helpers (locked search_path, minimal grants)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_parent_of_profile(p_profile_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.care_profiles cp
    WHERE cp.id = p_profile_id
      AND cp.parent_uid = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.is_unlinked_profile_owner(p_profile_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.care_profiles cp
    WHERE cp.id = p_profile_id
      AND cp.parent_uid IS NULL
      AND cp.owner_uid = auth.uid()
  );
$$;

CREATE OR REPLACE FUNCTION public.has_approved_permission(p_profile_id uuid, p_flag text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN false
    WHEN public.is_parent_of_profile(p_profile_id) THEN true
    ELSE EXISTS (
      SELECT 1
      FROM public.care_connections cc
      INNER JOIN public.caregiver_permissions perm
        ON perm.connection_id = cc.id
      WHERE cc.care_profile_id = p_profile_id
        AND cc.caregiver_uid = auth.uid()
        AND cc.status = 'approved'
        AND CASE p_flag
          WHEN 'view_schedules' THEN perm.view_schedules
          WHEN 'edit_medications' THEN perm.edit_medications
          WHEN 'view_records' THEN perm.view_records
          WHEN 'edit_records' THEN perm.edit_records
          WHEN 'view_appointments' THEN perm.view_appointments
          WHEN 'manage_appointments' THEN perm.manage_appointments
          ELSE false
        END = true
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.can_read_care_profile(p_profile_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN auth.uid() IS NULL THEN false
    WHEN public.is_parent_of_profile(p_profile_id) THEN true
    ELSE EXISTS (
      SELECT 1
      FROM public.care_connections cc
      INNER JOIN public.caregiver_permissions perm
        ON perm.connection_id = cc.id
      WHERE cc.care_profile_id = p_profile_id
        AND cc.caregiver_uid = auth.uid()
        AND cc.status = 'approved'
    )
  END;
$$;

REVOKE ALL ON FUNCTION public.is_parent_of_profile(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_unlinked_profile_owner(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.has_approved_permission(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.can_read_care_profile(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_parent_of_profile(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_unlinked_profile_owner(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_approved_permission(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_read_care_profile(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- Enable & FORCE RLS on ALL 17 tables
-- ----------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_preferences FORCE ROW LEVEL SECURITY;
ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_preferences FORCE ROW LEVEL SECURITY;
ALTER TABLE public.device_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.device_tokens FORCE ROW LEVEL SECURITY;
ALTER TABLE public.care_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.care_profiles FORCE ROW LEVEL SECURITY;
ALTER TABLE public.care_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.care_connections FORCE ROW LEVEL SECURITY;
ALTER TABLE public.caregiver_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.caregiver_permissions FORCE ROW LEVEL SECURITY;
ALTER TABLE public.invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invitations FORCE ROW LEVEL SECURITY;
ALTER TABLE public.invite_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invite_attempts FORCE ROW LEVEL SECURITY;
ALTER TABLE public.medications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medications FORCE ROW LEVEL SECURITY;
ALTER TABLE public.medication_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medication_schedules FORCE ROW LEVEL SECURITY;
ALTER TABLE public.dose_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dose_logs FORCE ROW LEVEL SECURITY;
ALTER TABLE public.refill_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.refill_logs FORCE ROW LEVEL SECURITY;
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointments FORCE ROW LEVEL SECURITY;
ALTER TABLE public.health_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.health_records FORCE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications FORCE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.activity_logs FORCE ROW LEVEL SECURITY;

-- 1. profiles (owner-only; role escalation blocked by trigger)
CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT TO authenticated USING (id = auth.uid());
CREATE POLICY profiles_insert_own ON public.profiles
  FOR INSERT TO authenticated WITH CHECK (id = auth.uid() AND role IN ('parent', 'caregiver'));
CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE TO authenticated USING (id = auth.uid()) WITH CHECK (id = auth.uid());

-- 2. user_preferences (owner-only)
CREATE POLICY user_prefs_select_own ON public.user_preferences
  FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY user_prefs_insert_own ON public.user_preferences
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY user_prefs_update_own ON public.user_preferences
  FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY user_prefs_delete_own ON public.user_preferences
  FOR DELETE TO authenticated USING (user_id = auth.uid());

-- 3. notification_preferences (owner-only)
CREATE POLICY notif_prefs_select_own ON public.notification_preferences
  FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY notif_prefs_insert_own ON public.notification_preferences
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY notif_prefs_update_own ON public.notification_preferences
  FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY notif_prefs_delete_own ON public.notification_preferences
  FOR DELETE TO authenticated USING (user_id = auth.uid());

-- 4. device_tokens (owner-only)
CREATE POLICY device_tokens_select_own ON public.device_tokens
  FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY device_tokens_insert_own ON public.device_tokens
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY device_tokens_update_own ON public.device_tokens
  FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY device_tokens_delete_own ON public.device_tokens
  FOR DELETE TO authenticated USING (user_id = auth.uid());

-- 5. care_profiles
CREATE POLICY care_profiles_select ON public.care_profiles
  FOR SELECT TO authenticated USING (public.can_read_care_profile(id));
CREATE POLICY care_profiles_insert ON public.care_profiles
  FOR INSERT TO authenticated WITH CHECK (
    owner_uid = auth.uid() AND (parent_uid = auth.uid() OR parent_uid IS NULL)
  );
CREATE POLICY care_profiles_update ON public.care_profiles
  FOR UPDATE TO authenticated
  USING (public.is_parent_of_profile(id) OR public.is_unlinked_profile_owner(id))
  WITH CHECK (public.is_parent_of_profile(id) OR public.is_unlinked_profile_owner(id));
CREATE POLICY care_profiles_delete ON public.care_profiles
  FOR DELETE TO authenticated USING (public.is_parent_of_profile(id));

-- 6. care_connections
CREATE POLICY care_connections_select ON public.care_connections
  FOR SELECT TO authenticated USING (
    public.is_parent_of_profile(care_profile_id) OR caregiver_uid = auth.uid()
  );
CREATE POLICY care_connections_insert ON public.care_connections
  FOR INSERT TO authenticated WITH CHECK (
    updated_by_uid = auth.uid() AND (
      public.is_parent_of_profile(care_profile_id)
      OR (public.is_unlinked_profile_owner(care_profile_id) AND caregiver_uid = auth.uid() AND status = 'approved')
    )
  );
CREATE POLICY care_connections_update ON public.care_connections
  FOR UPDATE TO authenticated
  USING (public.is_parent_of_profile(care_profile_id))
  WITH CHECK (public.is_parent_of_profile(care_profile_id) AND updated_by_uid = auth.uid());
CREATE POLICY care_connections_delete ON public.care_connections
  FOR DELETE TO authenticated USING (public.is_parent_of_profile(care_profile_id));

-- 7. caregiver_permissions
CREATE POLICY caregiver_permissions_select ON public.caregiver_permissions
  FOR SELECT TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.care_connections cc
      WHERE cc.id = connection_id
        AND (public.is_parent_of_profile(cc.care_profile_id) OR cc.caregiver_uid = auth.uid())
    )
  );
CREATE POLICY caregiver_permissions_insert ON public.caregiver_permissions
  FOR INSERT TO authenticated WITH CHECK (
    updated_by_uid = auth.uid() AND EXISTS (
      SELECT 1 FROM public.care_connections cc
      WHERE cc.id = connection_id
        AND (
          public.is_parent_of_profile(cc.care_profile_id)
          OR (public.is_unlinked_profile_owner(cc.care_profile_id) AND cc.caregiver_uid = auth.uid())
        )
    )
  );
CREATE POLICY caregiver_permissions_update ON public.caregiver_permissions
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.care_connections cc
      WHERE cc.id = connection_id AND public.is_parent_of_profile(cc.care_profile_id)
    )
  )
  WITH CHECK (
    updated_by_uid = auth.uid() AND EXISTS (
      SELECT 1 FROM public.care_connections cc
      WHERE cc.id = connection_id AND public.is_parent_of_profile(cc.care_profile_id)
    )
  );
CREATE POLICY caregiver_permissions_delete ON public.caregiver_permissions
  FOR DELETE TO authenticated USING (
    EXISTS (
      SELECT 1 FROM public.care_connections cc
      WHERE cc.id = connection_id AND public.is_parent_of_profile(cc.care_profile_id)
    )
  );

-- 8. invitations (redemption strictly via redeem-care-invite Edge Function)
CREATE POLICY invitations_select ON public.invitations
  FOR SELECT TO authenticated USING (
    public.is_parent_of_profile(care_profile_id)
    OR created_by_uid = auth.uid()
    OR requester_uid = auth.uid()
  );
CREATE POLICY invitations_insert ON public.invitations
  FOR INSERT TO authenticated WITH CHECK (
    created_by_uid = auth.uid()
    AND status = 'open'
    AND used = false
    AND attempt_count = 0
    AND expires_at > timezone('utc', now())
    AND (
      (target_role = 'caregiver' AND public.is_parent_of_profile(care_profile_id))
      OR (target_role = 'parent' AND public.is_unlinked_profile_owner(care_profile_id))
    )
  );
CREATE POLICY invitations_update_parent ON public.invitations
  FOR UPDATE TO authenticated
  USING (public.is_parent_of_profile(care_profile_id))
  WITH CHECK (public.is_parent_of_profile(care_profile_id));
CREATE POLICY invitations_delete_parent ON public.invitations
  FOR DELETE TO authenticated USING (
    public.is_parent_of_profile(care_profile_id)
    OR (created_by_uid = auth.uid() AND status = 'open')
  );

-- 9. invite_attempts: service-role only (zero client policies intentionally)

-- 10. medications
CREATE POLICY medications_select ON public.medications
  FOR SELECT TO authenticated USING (public.has_approved_permission(care_profile_id, 'view_schedules'));
CREATE POLICY medications_insert ON public.medications
  FOR INSERT TO authenticated WITH CHECK (
    created_by_uid = auth.uid() AND public.has_approved_permission(care_profile_id, 'edit_medications')
  );
CREATE POLICY medications_update ON public.medications
  FOR UPDATE TO authenticated
  USING (public.has_approved_permission(care_profile_id, 'edit_medications'))
  WITH CHECK (public.has_approved_permission(care_profile_id, 'edit_medications'));
CREATE POLICY medications_delete ON public.medications
  FOR DELETE TO authenticated USING (public.has_approved_permission(care_profile_id, 'edit_medications'));

-- 11. medication_schedules
CREATE POLICY med_schedules_select ON public.medication_schedules
  FOR SELECT TO authenticated USING (public.has_approved_permission(care_profile_id, 'view_schedules'));
CREATE POLICY med_schedules_insert ON public.medication_schedules
  FOR INSERT TO authenticated WITH CHECK (public.has_approved_permission(care_profile_id, 'edit_medications'));
CREATE POLICY med_schedules_update ON public.medication_schedules
  FOR UPDATE TO authenticated
  USING (public.has_approved_permission(care_profile_id, 'edit_medications'))
  WITH CHECK (public.has_approved_permission(care_profile_id, 'edit_medications'));
CREATE POLICY med_schedules_delete ON public.medication_schedules
  FOR DELETE TO authenticated USING (public.has_approved_permission(care_profile_id, 'edit_medications'));

-- 12. dose_logs (immutable; confirmation_source = user_confirmed)
CREATE POLICY dose_logs_select ON public.dose_logs
  FOR SELECT TO authenticated USING (public.has_approved_permission(care_profile_id, 'view_schedules'));
CREATE POLICY dose_logs_insert ON public.dose_logs
  FOR INSERT TO authenticated WITH CHECK (
    confirmed_by_uid = auth.uid()
    AND confirmation_source = 'user_confirmed'
    AND (
      (confirmed_by_role = 'parent' AND public.is_parent_of_profile(care_profile_id))
      OR (confirmed_by_role = 'caregiver' AND public.has_approved_permission(care_profile_id, 'edit_medications'))
    )
  );

-- 13. refill_logs (immutable)
CREATE POLICY refill_logs_select ON public.refill_logs
  FOR SELECT TO authenticated USING (public.has_approved_permission(care_profile_id, 'view_schedules'));
CREATE POLICY refill_logs_insert ON public.refill_logs
  FOR INSERT TO authenticated WITH CHECK (
    performed_by_uid = auth.uid() AND public.has_approved_permission(care_profile_id, 'edit_medications')
  );

-- 14. appointments (view_appointments & manage_appointments enforced independently)
CREATE POLICY appointments_select ON public.appointments
  FOR SELECT TO authenticated USING (public.has_approved_permission(care_profile_id, 'view_appointments'));
CREATE POLICY appointments_insert ON public.appointments
  FOR INSERT TO authenticated WITH CHECK (
    created_by_uid = auth.uid() AND public.has_approved_permission(care_profile_id, 'manage_appointments')
  );
CREATE POLICY appointments_update ON public.appointments
  FOR UPDATE TO authenticated
  USING (public.has_approved_permission(care_profile_id, 'manage_appointments'))
  WITH CHECK (public.has_approved_permission(care_profile_id, 'manage_appointments'));
CREATE POLICY appointments_delete ON public.appointments
  FOR DELETE TO authenticated USING (public.has_approved_permission(care_profile_id, 'manage_appointments'));

-- 15. health_records
CREATE POLICY health_records_select ON public.health_records
  FOR SELECT TO authenticated USING (public.has_approved_permission(care_profile_id, 'view_records'));
CREATE POLICY health_records_insert ON public.health_records
  FOR INSERT TO authenticated WITH CHECK (
    created_by_uid = auth.uid() AND public.has_approved_permission(care_profile_id, 'edit_records')
  );
CREATE POLICY health_records_update ON public.health_records
  FOR UPDATE TO authenticated
  USING (public.has_approved_permission(care_profile_id, 'edit_records'))
  WITH CHECK (public.has_approved_permission(care_profile_id, 'edit_records'));
CREATE POLICY health_records_delete ON public.health_records
  FOR DELETE TO authenticated USING (public.has_approved_permission(care_profile_id, 'edit_records'));

-- 16. notifications (server-generated ONLY)
CREATE POLICY notifications_select ON public.notifications
  FOR SELECT TO authenticated USING (
    public.can_read_care_profile(care_profile_id)
    AND (type <> 'appointment_reminder' OR public.has_approved_permission(care_profile_id, 'view_appointments'))
    AND (type NOT IN ('upcoming_dose', 'missed_dose', 'low_stock') OR public.has_approved_permission(care_profile_id, 'view_schedules'))
  );
CREATE POLICY notifications_update_dismiss ON public.notifications
  FOR UPDATE TO authenticated
  USING (
    public.can_read_care_profile(care_profile_id)
    AND (type <> 'appointment_reminder' OR public.has_approved_permission(care_profile_id, 'view_appointments'))
    AND (type NOT IN ('upcoming_dose', 'missed_dose', 'low_stock') OR public.has_approved_permission(care_profile_id, 'view_schedules'))
  )
  WITH CHECK (
    public.can_read_care_profile(care_profile_id) AND status IN ('read', 'dismissed')
  );

-- 17. activity_logs (immutable append-only; record_uploaded gated by view_records)
CREATE POLICY activity_logs_select ON public.activity_logs
  FOR SELECT TO authenticated USING (
    public.can_read_care_profile(care_profile_id)
    AND (type <> 'record_uploaded' OR public.has_approved_permission(care_profile_id, 'view_records'))
  );
CREATE POLICY activity_logs_insert ON public.activity_logs
  FOR INSERT TO authenticated WITH CHECK (
    actor_uid = auth.uid()
    AND public.can_read_care_profile(care_profile_id)
    AND (
      (actor_role = 'parent' AND public.is_parent_of_profile(care_profile_id))
      OR (actor_role = 'caregiver' AND NOT public.is_parent_of_profile(care_profile_id))
    )
    AND (type <> 'record_uploaded' OR public.has_approved_permission(care_profile_id, 'edit_records'))
  );

-- ----------------------------------------------------------------------------
-- Atomic Transactional RPCs
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.confirm_dose_and_deduct_stock(
  p_care_profile_id uuid,
  p_medication_id uuid,
  p_scheduled_date date,
  p_scheduled_time text,
  p_status text DEFAULT 'taken',
  p_notes text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_parent boolean;
  v_med public.medications%ROWTYPE;
  v_prof public.profiles%ROWTYPE;
  v_role text;
  v_dose_id uuid;
  v_new_stock numeric(10, 2);
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;
  IF p_status NOT IN ('taken', 'skipped') THEN
    RAISE EXCEPTION 'Status must be taken or skipped.';
  END IF;

  v_is_parent := public.is_parent_of_profile(p_care_profile_id);
  IF NOT v_is_parent AND NOT public.has_approved_permission(p_care_profile_id, 'edit_medications') THEN
    RAISE EXCEPTION 'Not authorized to record doses for this care profile.';
  END IF;

  SELECT * INTO v_prof FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'User profile not found.'; END IF;

  SELECT * INTO v_med FROM public.medications
  WHERE id = p_medication_id AND care_profile_id = p_care_profile_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Medication not found.'; END IF;

  v_role := CASE WHEN v_is_parent THEN 'parent' ELSE 'caregiver' END;

  INSERT INTO public.dose_logs (
    care_profile_id, medication_id, medication_name, dosage,
    scheduled_date, scheduled_time, status, confirmation_source,
    confirmed_by_uid, confirmed_by_role, confirmed_by_name, notes
  ) VALUES (
    p_care_profile_id, p_medication_id, v_med.name, v_med.dosage,
    p_scheduled_date, p_scheduled_time, p_status, 'user_confirmed',
    v_uid, v_role, v_prof.display_name, left(coalesce(p_notes, ''), 240)
  ) RETURNING id INTO v_dose_id;

  IF p_status = 'taken' THEN
    v_new_stock := GREATEST(0, v_med.stock_count - 1);
    UPDATE public.medications SET stock_count = v_new_stock WHERE id = p_medication_id;
  ELSE
    v_new_stock := v_med.stock_count;
  END IF;

  RETURN jsonb_build_object('ok', true, 'doseLogId', v_dose_id, 'newStockCount', v_new_stock);
END;
$$;

CREATE OR REPLACE FUNCTION public.refill_medication_stock(
  p_care_profile_id uuid,
  p_medication_id uuid,
  p_added_quantity numeric,
  p_cost numeric DEFAULT NULL,
  p_currency text DEFAULT 'INR',
  p_notes text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_med public.medications%ROWTYPE;
  v_prof public.profiles%ROWTYPE;
  v_new_stock numeric(10, 2);
  v_refill_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required.'; END IF;
  IF NOT public.has_approved_permission(p_care_profile_id, 'edit_medications') THEN
    RAISE EXCEPTION 'Not authorized to refill medications for this care profile.';
  END IF;
  IF p_added_quantity IS NULL OR p_added_quantity <= 0 OR p_added_quantity > 50000 THEN
    RAISE EXCEPTION 'Added quantity must be greater than 0 and <= 50000.';
  END IF;

  SELECT * INTO v_prof FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'User profile not found.'; END IF;

  SELECT * INTO v_med FROM public.medications
  WHERE id = p_medication_id AND care_profile_id = p_care_profile_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Medication not found.'; END IF;

  v_new_stock := v_med.stock_count + p_added_quantity;
  IF v_new_stock > 50000 THEN RAISE EXCEPTION 'Stock count cannot exceed 50000.'; END IF;

  UPDATE public.medications
  SET stock_count = v_new_stock, last_refill_date = current_date
  WHERE id = p_medication_id;

  INSERT INTO public.refill_logs (
    care_profile_id, medication_id, medication_name,
    previous_stock, added_quantity, new_stock,
    cost, currency, performed_by_uid, performed_by_name, notes
  ) VALUES (
    p_care_profile_id, p_medication_id, v_med.name,
    v_med.stock_count, p_added_quantity, v_new_stock,
    p_cost, coalesce(nullif(p_currency, ''), 'INR'),
    v_uid, v_prof.display_name, left(coalesce(p_notes, ''), 240)
  ) RETURNING id INTO v_refill_id;

  RETURN jsonb_build_object(
    'ok', true, 'refillLogId', v_refill_id,
    'previousStock', v_med.stock_count, 'newStock', v_new_stock
  );
END;
$$;

-- Approve a pending caregiver invitation atomically (parent only)
CREATE OR REPLACE FUNCTION public.approve_care_invitation(
  p_invite_code text,
  p_permission text DEFAULT 'view'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_inv public.invitations%ROWTYPE;
  v_conn_id uuid;
  v_is_manage boolean := (p_permission = 'manage');
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required.'; END IF;
  IF p_permission NOT IN ('view', 'manage') THEN RAISE EXCEPTION 'Invalid permission level.'; END IF;

  SELECT * INTO v_inv FROM public.invitations WHERE code = upper(trim(p_invite_code)) FOR UPDATE;
  IF NOT FOUND OR v_inv.status <> 'pending_approval' OR v_inv.requester_uid IS NULL THEN
    RAISE EXCEPTION 'Invitation is not awaiting approval.';
  END IF;
  IF NOT public.is_parent_of_profile(v_inv.care_profile_id) THEN
    RAISE EXCEPTION 'Only the parent account can approve caregiver requests.';
  END IF;

  UPDATE public.invitations
  SET status = 'approved', requested_permission = p_permission, used = true, used_by_uid = v_inv.requester_uid
  WHERE id = v_inv.id;

  INSERT INTO public.care_connections (
    care_profile_id, caregiver_uid, name, relationship, status, invite_code, updated_by_uid
  ) VALUES (
    v_inv.care_profile_id, v_inv.requester_uid,
    coalesce(nullif(v_inv.requester_name, ''), 'Caregiver'),
    coalesce(nullif(v_inv.relationship, ''), 'Family Member'),
    'approved', v_inv.code, v_uid
  )
  ON CONFLICT (care_profile_id, caregiver_uid) DO UPDATE SET
    status = 'approved',
    name = EXCLUDED.name,
    relationship = EXCLUDED.relationship,
    invite_code = EXCLUDED.invite_code,
    updated_by_uid = v_uid
  RETURNING id INTO v_conn_id;

  INSERT INTO public.caregiver_permissions (
    connection_id, view_schedules, edit_medications, view_records,
    edit_records, view_appointments, manage_appointments, updated_by_uid
  ) VALUES (
    v_conn_id, true, v_is_manage, true, v_is_manage, true, v_is_manage, v_uid
  )
  ON CONFLICT (connection_id) DO UPDATE SET
    view_schedules = true,
    edit_medications = v_is_manage,
    view_records = true,
    edit_records = v_is_manage,
    view_appointments = true,
    manage_appointments = v_is_manage,
    updated_by_uid = v_uid;

  UPDATE public.care_profiles SET last_invite_code = v_inv.code WHERE id = v_inv.care_profile_id;

  RETURN jsonb_build_object('ok', true, 'connectionId', v_conn_id, 'caregiverUid', v_inv.requester_uid);
END;
$$;

-- Create care profile + optional bootstrap owner connection atomically
CREATE OR REPLACE FUNCTION public.create_care_profile_with_owner(
  p_parent_name text,
  p_age integer,
  p_relation_label text,
  p_blood_group text DEFAULT '',
  p_grace_period_minutes integer DEFAULT 30,
  p_timezone text DEFAULT 'Asia/Kolkata',
  p_as_parent boolean DEFAULT false,
  p_default_currency text DEFAULT 'INR'
)
RETURNS public.care_profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_prof public.profiles%ROWTYPE;
  v_cp public.care_profiles%ROWTYPE;
  v_conn_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required.'; END IF;
  SELECT * INTO v_prof FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'User profile not found.'; END IF;

  INSERT INTO public.care_profiles (
    parent_name, age, relation_label, parent_uid, owner_uid,
    blood_group, grace_period_minutes, timezone, default_currency
  ) VALUES (
    left(trim(p_parent_name), 100),
    greatest(1, least(130, p_age)),
    left(coalesce(trim(p_relation_label), 'Parent'), 60),
    CASE WHEN p_as_parent THEN v_uid ELSE NULL END,
    v_uid,
    left(coalesce(trim(p_blood_group), ''), 16),
    greatest(5, least(240, p_grace_period_minutes)),
    coalesce(nullif(trim(p_timezone), ''), 'Asia/Kolkata'),
    coalesce(nullif(upper(trim(p_default_currency)), ''), 'INR')
  ) RETURNING * INTO v_cp;

  IF NOT p_as_parent THEN
    INSERT INTO public.care_connections (
      care_profile_id, caregiver_uid, name, relationship, status, updated_by_uid
    ) VALUES (
      v_cp.id, v_uid, v_prof.display_name, 'Family Caregiver', 'approved', v_uid
    ) RETURNING id INTO v_conn_id;

    INSERT INTO public.caregiver_permissions (
      connection_id, view_schedules, edit_medications, view_records,
      edit_records, view_appointments, manage_appointments, updated_by_uid
    ) VALUES (
      v_conn_id, true, true, true, true, true, true, v_uid
    );
  END IF;

  RETURN v_cp;
END;
$$;

REVOKE ALL ON FUNCTION public.confirm_dose_and_deduct_stock(uuid, uuid, date, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.refill_medication_stock(uuid, uuid, numeric, numeric, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.approve_care_invitation(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.create_care_profile_with_owner(text, integer, text, text, integer, text, boolean, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.confirm_dose_and_deduct_stock(uuid, uuid, date, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.refill_medication_stock(uuid, uuid, numeric, numeric, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.approve_care_invitation(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_care_profile_with_owner(text, integer, text, text, integer, text, boolean, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- Private Storage Buckets (NEVER public!)
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('care-documents', 'care-documents', false, 8388608, ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  ('avatars', 'avatars', false, 8388608, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- care-documents: ZERO direct client policies (Edge Functions only).
-- avatars: strictly owner-only access under users/<uid>/avatar/<file>.
CREATE POLICY avatars_owner_select ON storage.objects
  FOR SELECT TO authenticated USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = 'users'
    AND (storage.foldername(name))[2] = auth.uid()::text
    AND (storage.foldername(name))[3] = 'avatar'
    AND storage.filename(name) ~ '^[a-zA-Z0-9._-]{1,120}$'
  );
CREATE POLICY avatars_owner_insert ON storage.objects
  FOR INSERT TO authenticated WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = 'users'
    AND (storage.foldername(name))[2] = auth.uid()::text
    AND (storage.foldername(name))[3] = 'avatar'
    AND storage.filename(name) ~ '^[a-zA-Z0-9._-]{1,120}$'
  );
CREATE POLICY avatars_owner_update ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = 'users'
    AND (storage.foldername(name))[2] = auth.uid()::text
    AND (storage.foldername(name))[3] = 'avatar'
  )
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = 'users'
    AND (storage.foldername(name))[2] = auth.uid()::text
    AND (storage.foldername(name))[3] = 'avatar'
    AND storage.filename(name) ~ '^[a-zA-Z0-9._-]{1,120}$'
  );
CREATE POLICY avatars_owner_delete ON storage.objects
  FOR DELETE TO authenticated USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = 'users'
    AND (storage.foldername(name))[2] = auth.uid()::text
    AND (storage.foldername(name))[3] = 'avatar'
  );

-- ----------------------------------------------------------------------------
-- Selective Realtime Publication
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE
      public.medications,
      public.dose_logs,
      public.notifications,
      public.activity_logs,
      public.care_connections;
  END IF;
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;
