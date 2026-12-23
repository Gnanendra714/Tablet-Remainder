-- ============================================================================
-- Tablet Time — Rollback SQL for 20261223000100_admin_platform.sql
-- Run ONLY after redeploying previous Edge Functions (removing admin-console
-- and reverting dispatch-care-alerts delivery logging).
-- ============================================================================

BEGIN;

DROP POLICY IF EXISTS notif_delivery_logs_admin_select ON public.notification_delivery_logs;
DROP POLICY IF EXISTS support_tickets_admin_update ON public.support_tickets;
DROP POLICY IF EXISTS support_tickets_owner_or_admin_select ON public.support_tickets;
DROP POLICY IF EXISTS support_tickets_owner_insert ON public.support_tickets;
DROP POLICY IF EXISTS admin_audit_logs_admin_select ON public.admin_audit_logs;

DROP TABLE IF EXISTS public.notification_delivery_logs;
DROP TABLE IF EXISTS public.support_tickets;
DROP TABLE IF EXISTS public.admin_audit_logs;

DROP FUNCTION IF EXISTS public.protect_support_ticket_fields();
DROP FUNCTION IF EXISTS public.is_platform_admin();

COMMIT;
