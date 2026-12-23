# Security Architecture — Tablet Time

## Core Security Model
1. **Zero-Fallback Authorization**: Caregiver access requires an authenticated JWT, an existing `care_connections` row with `status = 'approved'`, AND the matching explicit boolean flag in `caregiver_permissions` (`view_schedules`, `edit_medications`, `view_records`, `edit_records`, `view_appointments`, `manage_appointments`).
2. **Immediate Revocation**: Changing `care_connections.status` to `'revoked'` immediately terminates RLS and Edge Function access on the very next request — no stale array caching is trusted.
3. **Forced RLS Everywhere**: All 17 tables have both `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY`.
4. **Hardened `SECURITY DEFINER` Helpers**: `is_parent_of_profile`, `is_unlinked_profile_owner`, `has_approved_permission`, and `can_read_care_profile` lock `SET search_path = public, pg_temp`, revoke `EXECUTE` from `PUBLIC`, and grant only to `authenticated`.
5. **Privilege Escalation Prevention**: Database trigger `protect_profile_role()` blocks authenticated users from inserting `role = 'admin'`, changing their own `role`, or altering `account_status`.
6. **Immutable Audit & Clinical Logs**: `dose_logs`, `refill_logs`, and `activity_logs` have `BEFORE UPDATE OR DELETE` triggers blocking mutation. `dose_logs` strictly records `confirmation_source = 'user_confirmed'`.
7. **Notification Integrity**: Clients cannot create notifications or modify delivery metadata (`enforce_notification_client_update()` trigger); only `read` and `dismissed` transitions are permitted. Dismissing an alert never confirms a dose.
8. **Private Medical Documents**: `care-documents` is `public = false` with zero direct client policies. Uploads, downloads, and deletions flow through authenticated Edge Functions verifying live membership and exact permission flags before touching Storage.
9. **Hardened Invitation Redemption**: `redeem-care-invite` validates syntax before counting attempts, enforces rate limits via service-role-only `invite_attempts`, returns generic anti-enumeration errors, and reads requester name authoritatively from `profiles.display_name`.
10. **Self-Service Account Deletion**: `delete-account` requires explicit `{ "confirm": "DELETE" }` with a verified user JWT, cleans up the user's avatar folder, and calls Auth Admin `deleteUser` (cascading personal records).
11. **Browser Hardening**: `vercel.json` sets `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, and restrictive `Permissions-Policy`. No service-role keys are ever prefixed with `VITE_` or exposed to client bundles.

## Honest Security Verification Status
- **Static & Unit Verified**: TypeScript compilation, Vite production build, unit tests (`permissions.test.ts`, `schedule.test.ts`, `locale.test.ts`), and SQL structural checks.
- **Requires Live Supabase Environment (`NOT TESTED` in this workspace)**: Executing `supabase/tests/rls_verification.sql` and live HTTP authorization tests against Edge Functions require Docker/Supabase CLI or a staging Supabase project. Run these before going live.
