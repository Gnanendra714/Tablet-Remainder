-- ============================================================================
-- Tablet Time — Atomic Invitation Redemption & Rate Limiting RPC
-- File: supabase/migrations/20261223000000_atomic_invite_and_alerts.sql
--
-- Moves invitation rate-limiting, validation, replay protection, and parent
-- care-profile claiming into a single transactional PostgreSQL function
-- callable ONLY by service_role (via the redeem-care-invite Edge Function).
-- ============================================================================

CREATE OR REPLACE FUNCTION public.redeem_care_invitation(
  p_user_id uuid,
  p_code text,
  p_relationship text DEFAULT 'Family Caregiver',
  p_rate_limit_max integer DEFAULT 5,
  p_window_seconds integer DEFAULT 900,
  p_max_code_attempts integer DEFAULT 10
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_now timestamptz := timezone('utc', now());
  v_code text := upper(trim(coalesce(p_code, '')));
  v_rel text := coalesce(nullif(left(trim(coalesce(p_relationship, '')), 60), ''), 'Family Caregiver');
  v_generic_error text := 'Invalid or expired invitation code.';
  v_window_start timestamptz;
  v_attempts integer;
  v_within_window boolean;
  v_retry_after integer;
  v_caller record;
  v_inv public.invitations%ROWTYPE;
  v_cp record;
  v_updated_id uuid;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'httpStatus', 401, 'error', 'Authentication required.');
  END IF;

  -- Validate code syntax before incrementing rate-limit counters.
  IF v_code !~ '^[A-Z0-9_-]{8,32}$' THEN
    RETURN jsonb_build_object('ok', false, 'httpStatus', 400, 'error', v_generic_error);
  END IF;

  -- 1. Atomic per-user rate limit check & increment under row lock.
  INSERT INTO public.invite_attempts (user_id, window_start, attempts, updated_at)
  VALUES (p_user_id, v_now, 0, v_now)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT window_start, attempts
  INTO v_window_start, v_attempts
  FROM public.invite_attempts
  WHERE user_id = p_user_id
  FOR UPDATE;

  v_within_window := (v_now - v_window_start) < make_interval(secs => greatest(1, p_window_seconds));

  IF v_within_window AND v_attempts >= greatest(1, p_rate_limit_max) THEN
    v_retry_after := greatest(
      1,
      ceil(extract(epoch FROM (v_window_start + make_interval(secs => greatest(1, p_window_seconds)) - v_now)))::integer
    );
    RETURN jsonb_build_object(
      'ok', false,
      'httpStatus', 429,
      'retryAfterSeconds', v_retry_after,
      'error', 'Too many invitation attempts. Please wait and try again later.'
    );
  END IF;

  UPDATE public.invite_attempts
  SET
    window_start = CASE WHEN v_within_window THEN v_window_start ELSE v_now END,
    attempts = CASE WHEN v_within_window THEN v_attempts + 1 ELSE 1 END,
    updated_at = v_now
  WHERE user_id = p_user_id;

  -- 2. Authoritative caller profile lookup (never trust client-supplied role/name).
  SELECT role, display_name
  INTO v_caller
  FROM public.profiles
  WHERE id = p_user_id;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'httpStatus', 403,
      'error', 'Please finish setting up your account before redeeming an invite.'
    );
  END IF;

  -- 3. Lock the invitation row to eliminate replay / TOCTOU race conditions.
  SELECT *
  INTO v_inv
  FROM public.invitations
  WHERE code = v_code
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'httpStatus', 400, 'error', v_generic_error);
  END IF;

  IF v_inv.used = true
    OR v_inv.status <> 'open'
    OR v_inv.created_by_uid = p_user_id
    OR v_inv.expires_at IS NULL
    OR v_inv.expires_at <= v_now
    OR coalesce(v_inv.attempt_count, 0) >= greatest(1, p_max_code_attempts)
  THEN
    UPDATE public.invitations
    SET attempt_count = least(100, coalesce(attempt_count, 0) + 1)
    WHERE id = v_inv.id;
    RETURN jsonb_build_object('ok', false, 'httpStatus', 400, 'error', v_generic_error);
  END IF;

  -- 4a. Parent invitation: claim unlinked care_profile AND consume invite atomically.
  IF v_inv.target_role = 'parent' THEN
    IF v_caller.role <> 'parent' THEN
      UPDATE public.invitations
      SET attempt_count = least(100, coalesce(attempt_count, 0) + 1)
      WHERE id = v_inv.id;
      RETURN jsonb_build_object('ok', false, 'httpStatus', 400, 'error', v_generic_error);
    END IF;

    SELECT id, parent_name, parent_uid
    INTO v_cp
    FROM public.care_profiles
    WHERE id = v_inv.care_profile_id
    FOR UPDATE;

    IF NOT FOUND OR v_cp.parent_uid IS NOT NULL THEN
      UPDATE public.invitations
      SET attempt_count = least(100, coalesce(attempt_count, 0) + 1)
      WHERE id = v_inv.id;
      RETURN jsonb_build_object('ok', false, 'httpStatus', 400, 'error', v_generic_error);
    END IF;

    UPDATE public.care_profiles
    SET parent_uid = p_user_id, last_invite_code = v_code
    WHERE id = v_cp.id AND parent_uid IS NULL
    RETURNING id INTO v_updated_id;

    IF v_updated_id IS NULL THEN
      UPDATE public.invitations
      SET attempt_count = least(100, coalesce(attempt_count, 0) + 1)
      WHERE id = v_inv.id;
      RETURN jsonb_build_object('ok', false, 'httpStatus', 400, 'error', v_generic_error);
    END IF;

    UPDATE public.invitations
    SET
      status = 'approved',
      used = true,
      used_by_uid = p_user_id,
      attempt_count = least(100, coalesce(attempt_count, 0) + 1)
    WHERE id = v_inv.id
      AND status = 'open'
      AND used = false;

    RETURN jsonb_build_object(
      'ok', true,
      'httpStatus', 200,
      'status', 'approved',
      'action', 'claim_parent',
      'profileId', v_cp.id,
      'parentName', v_cp.parent_name,
      'message', 'Connected to your Care Circle as Parent.'
    );
  END IF;

  -- 4b. Caregiver invitation: submit pending approval atomically.
  IF v_inv.target_role = 'caregiver' THEN
    IF v_caller.role <> 'caregiver' THEN
      UPDATE public.invitations
      SET attempt_count = least(100, coalesce(attempt_count, 0) + 1)
      WHERE id = v_inv.id;
      RETURN jsonb_build_object('ok', false, 'httpStatus', 400, 'error', v_generic_error);
    END IF;

    UPDATE public.invitations
    SET
      status = 'pending_approval',
      requester_uid = p_user_id,
      requester_name = v_caller.display_name,
      relationship = v_rel,
      attempt_count = least(100, coalesce(attempt_count, 0) + 1)
    WHERE id = v_inv.id
      AND status = 'open'
      AND used = false
      AND expires_at > v_now
    RETURNING id INTO v_updated_id;

    IF v_updated_id IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'httpStatus', 400, 'error', v_generic_error);
    END IF;

    RETURN jsonb_build_object(
      'ok', true,
      'httpStatus', 200,
      'status', 'pending_approval',
      'action', 'request_caregiver',
      'message', 'Access request submitted. Waiting for parent approval.'
    );
  END IF;

  RETURN jsonb_build_object('ok', false, 'httpStatus', 400, 'error', v_generic_error);
END;
$$;

REVOKE ALL ON FUNCTION public.redeem_care_invitation(uuid, text, text, integer, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.redeem_care_invitation(uuid, text, text, integer, integer, integer) TO service_role;
