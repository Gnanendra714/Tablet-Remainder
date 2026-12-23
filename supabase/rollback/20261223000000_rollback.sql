-- ============================================================================
-- Tablet Time — Rollback SQL for 20261223000000_atomic_invite_and_alerts.sql
-- Use ONLY on staging or if rolling back the atomic invite migration.
-- Always redeploy the matching previous redeem-care-invite Edge Function version
-- BEFORE dropping this RPC so live requests do not return HTTP 500.
-- ============================================================================

DROP FUNCTION IF EXISTS public.redeem_care_invitation(uuid, text, text, integer, integer, integer);
