# Environment Variables Reference — Tablet Time

## Frontend Variables (Public — Safe in Browser with RLS)
Configure in `.env.local` for local dev and in **Vercel -> Project Settings -> Environment Variables**.

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `VITE_SUPABASE_URL` | Yes | — | Supabase project URL (`https://<ref>.supabase.co`). |
| `VITE_SUPABASE_ANON_KEY` | Yes* | — | Supabase anon key (*or use `VITE_SUPABASE_PUBLISHABLE_KEY`). |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Alternative* | — | Newer Supabase publishable key naming supported automatically. |
| `VITE_SUPABASE_FUNCTIONS_URL` | No | `<VITE_SUPABASE_URL>/functions/v1` | Optional override if calling Edge Functions on a custom endpoint. |
| `VITE_WEB_PUSH_VAPID_PUBLIC_KEY` | No | — | Optional public VAPID key if enabling background Web Push. |

## Local CLI / Reference Only (Not Bundled in Browser)
| Variable | Required | Description |
| --- | --- | --- |
| `SUPABASE_PROJECT_ID` | No | Reference project ref for CLI commands. |

## Server-Side Secrets (Supabase Edge Functions ONLY)
**NEVER prefix with `VITE_`. NEVER place in `.env.local` committed to Git or Vercel client env vars.** Set via `supabase secrets set`.

| Secret | Required | Description |
| --- | --- | --- |
| `SUPABASE_URL` | Auto | Injected automatically inside Supabase Edge Functions. |
| `SUPABASE_SERVICE_ROLE_KEY` | Auto | Injected automatically inside Supabase Edge Functions. Bypasses RLS strictly inside verified server endpoints. |
| `ALLOWED_CORS_ORIGINS` | Yes (prod) | Comma-separated allowed browser origins (e.g., `https://tablet-time.vercel.app,http://localhost:3000`). |
| `CARE_ALERTS_CRON_SECRET` | Yes (prod) | Shared secret required in `x-cron-secret` header when calling `dispatch-care-alerts`. |
| `WEB_PUSH_VAPID_PRIVATE_KEY` | No | Optional private VAPID key for background Web Push delivery. |
| `WEB_PUSH_VAPID_SUBJECT` | No | Optional `mailto:` or `https://` subject for VAPID Web Push signing. |

## Staging Validation Only (Workstation / CI Runner — Never Production)
Do **not** commit values for these variables or place them in Vercel production settings.

| Variable | Purpose |
| --- | --- |
| `STAGING_PROJECT_REF` | Dedicated staging Supabase project reference ID. |
| `STAGING_SUPABASE_URL` | Dedicated staging Supabase URL (`https://<staging-ref>.supabase.co`). |
| `STAGING_ANON_KEY` | Dedicated staging publishable/anon key. |
| `STAGING_DATABASE_URL` | Dedicated staging Postgres URI (used only for `pg_dump` backups and transactional `rls_verification.sql`). |
| `STAGING_SERVICE_ROLE_KEY` | Dedicated staging service-role key (server/test runner only, never `VITE_*`). |
| `E2E_BASE_URL` | Vercel Preview URL connected to staging Supabase. |
| `E2E_PARENT_EMAIL` / `E2E_PARENT_PASSWORD` | Staging Family A parent test credentials. |
| `E2E_CAREGIVER_EMAIL` / `E2E_CAREGIVER_PASSWORD` | Staging Family A caregiver test credentials. |
| `E2E_FAMILY_B_PARENT_EMAIL` / `E2E_FAMILY_B_PARENT_PASSWORD` | Staging Family B parent test credentials (for `scripts/staging/verify-staging.mjs`). |
| `E2E_FAMILY_B_CAREGIVER_EMAIL` / `E2E_FAMILY_B_CAREGIVER_PASSWORD` | Staging Family B caregiver test credentials (for `scripts/staging/verify-staging.mjs`). |
| `E2E_ADMIN_EMAIL` / `E2E_ADMIN_PASSWORD` | Optional staging platform administrator test credentials (provisioned via `ADMIN_PROVISIONING.md`). |

