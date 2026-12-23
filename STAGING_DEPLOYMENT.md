# Tablet Time — Staging Deployment & Rollback Guide

Use this runbook to deploy and verify Tablet Time on an isolated **staging** Supabase project and Vercel Preview environment before promoting anything to production.

> Never run `supabase/tests/rls_verification.sql` or E2E write tests against production data.

---

## 1. Pre-flight Checks

1. Verify you have the Supabase CLI installed (`supabase --version`) and are logged in (`supabase login`).
2. Confirm clean local build and unit tests:
   ```bash
   npm ci
   npm run lint
   npm run build
   npm test
   ```
3. Confirm you are targeting your **staging** project ref (never production):
   ```bash
   export STAGING_PROJECT_REF="<your-staging-project-ref>"
   supabase link --project-ref "$STAGING_PROJECT_REF"
   ```
4. Capture a pre-migration database backup (Dashboard → Database → Backups, or `pg_dump`):
   ```bash
   pg_dump "$STAGING_DATABASE_URL" --format=custom --file="backup-pre-deploy-$(date +%Y%m%d-%H%M%S).dump"
   ```

---

## 2. Database Migrations (Exact Order)

Apply migrations in chronological order:

1. `supabase/migrations/20261222000000_tablet_time_schema.sql` — 17 core tables, checks, triggers, and immutability guards.
2. `supabase/migrations/20261222000100_tablet_time_rls.sql` — `ENABLE` + `FORCE RLS` on all 17 core tables, 6 caregiver permission flags, private Storage buckets (`care-documents`, `avatars`), transactional RPCs, and Realtime publication.
3. `supabase/migrations/20261223000000_atomic_invite_and_alerts.sql` — `service_role`-only `public.redeem_care_invitation(...)` atomic transaction with row-locked rate limiting and replay protection.
4. `supabase/migrations/20261223000100_admin_platform.sql` — `is_platform_admin()`, immutable `admin_audit_logs`, `support_tickets`, and `notification_delivery_logs` (`ENABLE` + `FORCE RLS` on all 20 tables; admins remain isolated from family medical records).

Push to staging:

```bash
supabase db push --linked
```

Verify RLS, cross-family isolation, Storage privacy, and atomic invite replay protection (rolls back automatically):

```bash
psql "$STAGING_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_verification.sql
```

---

## 3. Edge Function Secrets & Deployment

Set required secrets in staging (never commit secret values or expose them via `VITE_*`):

```bash
supabase secrets set --project-ref "$STAGING_PROJECT_REF" \
  ALLOWED_CORS_ORIGINS="https://<your-vercel-preview-domain>,http://localhost:3000" \
  CARE_ALERTS_CRON_SECRET="$(openssl rand -hex 32)"
```

Deploy all 7 Edge Functions in order (`dispatch-care-alerts` MUST use `--no-verify-jwt` because it validates `x-cron-secret` internally):

```bash
supabase functions deploy redeem-care-invite --project-ref "$STAGING_PROJECT_REF"
supabase functions deploy upload-care-document --project-ref "$STAGING_PROJECT_REF"
supabase functions deploy get-care-document --project-ref "$STAGING_PROJECT_REF"
supabase functions deploy delete-care-document --project-ref "$STAGING_PROJECT_REF"
supabase functions deploy delete-account --project-ref "$STAGING_PROJECT_REF"
supabase functions deploy admin-console --project-ref "$STAGING_PROJECT_REF"
supabase functions deploy dispatch-care-alerts --no-verify-jwt --project-ref "$STAGING_PROJECT_REF"
```

Optional scheduled cron (every 5 minutes using Supabase `pg_cron` + `pg_net` with the same `CARE_ALERTS_CRON_SECRET` stored in Supabase Vault):

```sql
-- Run in staging SQL Editor after storing secret in Vault as 'care_alerts_cron_secret'
SELECT cron.schedule(
  'tablet-time-care-alerts',
  '*/5 * * * *',
  $$
  SELECT net.http_post(
    url := 'https://<your-staging-project-ref>.supabase.co/functions/v1/dispatch-care-alerts',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'care_alerts_cron_secret')
    ),
    body := '{}'::jsonb
  );
  $$
);
```

> **Web Push status:** `dispatch-care-alerts` evaluates schedules in each care profile's IANA timezone, respects per-user `notification_preferences`, deduplicates via `idempotency_key`, and records `delivery_status = 'pending'`. Background OS/device push delivery requires adding a Web Push VAPID provider and corresponding secrets (`VITE_WEB_PUSH_VAPID_PUBLIC_KEY` on client; `WEB_PUSH_VAPID_PRIVATE_KEY` and `WEB_PUSH_VAPID_SUBJECT` on Edge Functions).

---

## 4. Vercel Preview Deployment & Environment Variables

Configure only **public** client variables in Vercel Preview:

- `VITE_SUPABASE_URL` = `https://<your-staging-project-ref>.supabase.co`
- `VITE_SUPABASE_ANON_KEY` = `<staging-publishable-or-anon-key>`

Never add `SUPABASE_SERVICE_ROLE_KEY`, `CARE_ALERTS_CRON_SECRET`, or private keys to Vercel client env vars.

Add your Vercel Preview URL to Supabase Auth → URL Configuration:
- Site URL: `https://<your-vercel-preview-domain>`
- Redirect URLs: `https://<your-vercel-preview-domain>/**`

---

## 5. Automated Browser Verification on Staging

Install Playwright once on your workstation or CI runner:

```bash
npm install --no-save @playwright/test
npx playwright install chromium
```

Run the live two-family API, Edge Function, Storage, concurrency, and alert idempotency suite against staging:

```bash
STAGING_SUPABASE_URL="https://<your-staging-project-ref>.supabase.co" \
STAGING_ANON_KEY="<staging-publishable-or-anon-key>" \
STAGING_SERVICE_ROLE_KEY="<staging-service-role-key>" \
CARE_ALERTS_CRON_SECRET="<staging-cron-secret>" \
E2E_PARENT_EMAIL="<family-a-parent-email>" \
E2E_PARENT_PASSWORD="<family-a-parent-password>" \
E2E_CAREGIVER_EMAIL="<family-a-caregiver-email>" \
E2E_CAREGIVER_PASSWORD="<family-a-caregiver-password>" \
E2E_FAMILY_B_PARENT_EMAIL="<family-b-parent-email>" \
E2E_FAMILY_B_PARENT_PASSWORD="<family-b-parent-password>" \
E2E_FAMILY_B_CAREGIVER_EMAIL="<family-b-caregiver-email>" \
E2E_FAMILY_B_CAREGIVER_PASSWORD="<family-b-caregiver-password>" \
E2E_ADMIN_EMAIL="<staging-admin-email>" \
E2E_ADMIN_PASSWORD="<staging-admin-password>" \
RUN_DELETE_ACCOUNT_TEST=1 \
node scripts/staging/verify-staging.mjs
```

Run Playwright across mobile (`390x844`), tablet (`768x1024`), and desktop (`1280x800`):

```bash
E2E_BASE_URL="https://<your-vercel-preview-domain>" \
E2E_PARENT_EMAIL="<family-a-parent-email>" \
E2E_PARENT_PASSWORD="<family-a-parent-password>" \
E2E_CAREGIVER_EMAIL="<family-a-caregiver-email>" \
E2E_CAREGIVER_PASSWORD="<family-a-caregiver-password>" \
E2E_ADMIN_EMAIL="<staging-admin-email>" \
E2E_ADMIN_PASSWORD="<staging-admin-password>" \
npx playwright test
```

---

## 6. Rollback Plan

### A. Edge Functions Rollback

1. **Immediate cron stop** (if `dispatch-care-alerts` misbehaves):
   ```sql
   SELECT cron.unschedule('tablet-time-care-alerts');
   ```
2. **Redeploy previous known-good Git commit/tag:**
   ```bash
   git checkout <previous-good-tag>
   supabase functions deploy <function-name> --project-ref "$STAGING_PROJECT_REF"
   # Use --no-verify-jwt for dispatch-care-alerts
   ```
3. Return to your working branch after redeploying: `git checkout -`.

### B. SQL Migrations Rollback

Supabase CLI does not run automatic "down" migrations in production. Always roll back in this order:

1. **Redeploy the matching previous Edge Function version FIRST** so running functions do not call a dropped RPC.
2. For `20261223000100_admin_platform.sql` and `20261223000000_atomic_invite_and_alerts.sql`, apply compensating SQL in reverse order:
   ```bash
   psql "$STAGING_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/rollback/20261223000100_rollback.sql
   psql "$STAGING_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/rollback/20261223000000_rollback.sql
   ```
3. If an earlier schema or RLS migration causes an outage, restore from the pre-deploy backup (`pg_restore` onto staging or Supabase Point-in-Time Recovery / Dashboard backup restore) and verify table row counts before re-enabling traffic.
4. Keep rollback forward-safe: commit a new timestamped corrective migration rather than editing already-applied migration files.

### C. Rollback Verification Drill (Staging Only)

Before promoting to production, verify the rollback procedure on staging:
1. Run `SELECT cron.unschedule('tablet-time-care-alerts');` and confirm zero rows in `cron.job` for that job name.
2. Execute `psql "$STAGING_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/rollback/20261223000000_rollback.sql` and confirm `public.redeem_care_invitation` is dropped (`SELECT to_regprocedure('public.redeem_care_invitation(uuid,text,text,integer,integer,integer)');` returns `NULL`).
3. Re-apply `supabase/migrations/20261223000000_atomic_invite_and_alerts.sql` and confirm `public.redeem_care_invitation` is restored and `supabase/tests/rls_verification.sql` passes again.

### D. Frontend (Vercel) Rollback

In Vercel Dashboard → Deployments, select the previous healthy Preview/Production deployment and click **Promote / Rollback**.
