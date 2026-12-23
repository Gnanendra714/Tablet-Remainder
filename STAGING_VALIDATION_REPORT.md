# Tablet Time — Staging Validation Report & Test Plan

**Status:** **NOT READY FOR PRODUCTION** (awaiting dedicated staging Supabase project deployment and live execution)  
**Date:** 2026-12-23  
**Authoritative guide:** `STAGING_DEPLOYMENT.md`  
**Default locale / currency / timezone:** `en-IN` · `INR (₹)` · `Asia/Kolkata`

---

## 1. Environment Check & Blockers

Local checks executed in this workspace:

- **Available locally:** `node v22.24.0`, `npm 10.9.9`, `npx`, `curl`, `openssl`.
- **Missing locally (required on staging workstation/CI):** `supabase` CLI, `psql`, `deno`, `docker`, `jq`, `@playwright/test` + Chromium binaries.
- **Dedicated staging credentials:** All `STAGING_*`, `E2E_*`, `CARE_ALERTS_CRON_SECRET`, and `WEB_PUSH_VAPID_*` environment variables are currently **unset**.
- **Production safety:** `.env.local` holds only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (redacted). No production credentials were used for staging, and **production has not been modified**.

---

## 2. Project Inspection Summary

- **SQL Migration Order:**
  1. `supabase/migrations/20261222000000_tablet_time_schema.sql` (17 tables, checks, triggers, immutability guards, `INR` / `en-IN` / `Asia/Kolkata` defaults)
  2. `supabase/migrations/20261222000100_tablet_time_rls.sql` (`ENABLE` + `FORCE RLS` on all 17 tables, 6 caregiver permission flags, private Storage buckets `care-documents` & `avatars`, transactional RPCs, Realtime publication)
  3. `supabase/migrations/20261223000000_atomic_invite_and_alerts.sql` (`service_role`-only `public.redeem_care_invitation(...)` with atomic row-locked rate limiting & replay protection)
- **Rollback Script:** `supabase/rollback/20261223000000_rollback.sql` (always redeploy matching previous Edge Function BEFORE dropping the RPC).
- **Six Edge Functions (`supabase/config.toml` verified):**
  1. `redeem-care-invite` (`verify_jwt = true`)
  2. `upload-care-document` (`verify_jwt = true`)
  3. `get-care-document` (`verify_jwt = true`)
  4. `delete-care-document` (`verify_jwt = true`)
  5. `delete-account` (`verify_jwt = true`)
  6. `dispatch-care-alerts` (`verify_jwt = false`, enforced via `x-cron-secret` timing-safe comparison)
- **Shared helper:** `supabase/functions/_shared/auth.ts`
- **Frontend secret boundary:** Verified zero `service_role`, `CARE_ALERTS_CRON_SECRET`, `WEB_PUSH_VAPID_PRIVATE_KEY`, or `ALLOWED_CORS_ORIGINS` values in `src/`, `public/`, `index.html`, or `vite.config.ts`.
- **Environment variable consistency fixed in this phase:** Aligned `VITE_WEB_PUSH_VAPID_PUBLIC_KEY`, `WEB_PUSH_VAPID_PRIVATE_KEY`, and `WEB_PUSH_VAPID_SUBJECT` across `.env.example`, `ENVIRONMENT_VARIABLES.md`, and `STAGING_DEPLOYMENT.md`.
- **Playwright selector fixes applied in this phase:** Updated `tests/e2e/tablet-time.spec.ts` to scope `AuthModal` submit clicks (`dialog.locator('button[type="submit"]')`), target `input[type="email"]` / `input[type="password"]` (since labels lack `htmlFor`), close via the accessible close button, and click visible nav buttons across mobile/tablet/desktop viewports.

---

## 3. Staging Validation Matrix (12 Requirements)

| # | Requirement | Status | Evidence / Next Action |
| --- | --- | --- | --- |
| 1 | Inspect final project (migration order, rollback, 6 Edge Functions) | **PASS** | Verified 3 migrations, 1 rollback SQL, 6 Edge Functions + `_shared/auth.ts`, `supabase/config.toml` JWT settings, and zero server secrets in frontend code. |
| 2 | Exact copy-paste deployment commands for dedicated staging project | **PASS** | Ready in `STAGING_DEPLOYMENT.md` (using `STAGING_PROJECT_REF` placeholder). |
| 3 | Verify all required env vars & secrets documented without values | **PASS** | Aligned across `.env.example`, `ENVIRONMENT_VARIABLES.md`, and `STAGING_DEPLOYMENT.md`. |
| 4 | Two-family staging test plan (Family A & unrelated Family B) | **PASS** | Implemented in both `supabase/tests/rls_verification.sql` and `scripts/staging/verify-staging.mjs`. |
| 5 | Execute cross-family DB isolation, Storage isolation, caregiver perms, invite replay & concurrent redemption on staging | **NOT TESTED** | Requires dedicated staging Supabase project + `STAGING_*` & `E2E_*` env vars. Run `psql ... -f supabase/tests/rls_verification.sql` and `node scripts/staging/verify-staging.mjs`. |
| 6 | Execute all 6 Edge Functions against deployed staging | **NOT TESTED** | Requires deploying functions to staging (`supabase functions deploy ...`) and running `scripts/staging/verify-staging.mjs`. |
| 7 | Execute live medication CRUD, weekday schedules, dose confirm, skipped doses, missed-dose alerts, refill tracking, appointments, health records, notifications & account deletion on staging | **NOT TESTED** | Automated in `scripts/staging/verify-staging.mjs` (`RUN_DELETE_ACCOUNT_TEST=1`); awaiting staging credentials. Local unit tests (19/19) **PASS**. |
| 8 | Configure & test scheduled alerts (`pg_cron`) and background Web Push with real staging credentials | **NOT TESTED** | Requires staging `CARE_ALERTS_CRON_SECRET`, Vault + `pg_cron` setup, and VAPID provider integration/keys (`dispatch-care-alerts` currently records `delivery_status = 'pending'`). |
| 9 | Run `tests/e2e/tablet-time.spec.ts` across mobile, tablet & desktop | **NOT TESTED** | Selectors fixed & verified against `AuthModal.tsx` / `TopBar.tsx`; requires `@playwright/test` + Chromium + `E2E_BASE_URL` pointing to staging Vercel Preview. |
| 10 | Document every failure, fix, and rerun affected tests | **PASS** (local) / **NOT TESTED** (staging) | Caught and fixed VAPID env naming mismatch and Playwright strict-mode/label selector bugs locally; remote staging failures pending execution. |
| 11 | Final staging report with `PASS`, `FAIL`, `NOT TESTED` | **PASS** | This document (`STAGING_VALIDATION_REPORT.md`). |
| 12 | Verify rollback instructions work & production untouched | **NOT TESTED** (live drill) / **PASS** (prod untouched) | Production was not modified or deployed to. Run Section 6C Rollback Verification Drill in `STAGING_DEPLOYMENT.md` on staging. |

---

## 4. Exact Staging Execution Checklist (Run on Workstation / CI)

1. Create a **new dedicated staging Supabase project** (never use production).
2. Run backup + migrations + transactional RLS test (`STAGING_DEPLOYMENT.md` Sections 1–2).
3. Set staging secrets (`ALLOWED_CORS_ORIGINS`, `CARE_ALERTS_CRON_SECRET`, and optional VAPID keys) and deploy all 6 Edge Functions (`STAGING_DEPLOYMENT.md` Section 3).
4. Deploy a Vercel Preview connected to staging Supabase (`VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` only).
5. Create 4 staging Auth accounts (Family A parent + caregiver, Family B parent + caregiver) and run `node scripts/staging/verify-staging.mjs` with `RUN_DELETE_ACCOUNT_TEST=1`.
6. Install Playwright (`npm install --no-save @playwright/test && npx playwright install chromium`) and run `npx playwright test` against `E2E_BASE_URL`.
7. Execute the `STAGING_DEPLOYMENT.md` Section 6C rollback drill on staging, re-apply the atomic invite migration, and re-run `supabase/tests/rls_verification.sql`.
8. Record every result in Section 3 above. **Do not promote to production until items 5, 6, 7, 8, 9, and 12 show `PASS`.**
