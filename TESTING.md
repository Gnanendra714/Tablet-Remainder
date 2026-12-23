# Testing & Verification Guide — Tablet Time

## 1. Automated Unit Tests (Run Locally)
```bash
npm test
```
Executes Node's built-in test runner via `tsx`:
- `src/lib/schedule.test.ts` — Slot grouping, start/end dates, `daysOfWeek` ISO weekday filtering, `skipped` vs `taken` dose logs, duplicate-ID prevention, refill date calculation, reminder windows, `Asia/Kolkata` & `America/Los_Angeles` timezone evaluation, and `America/New_York` DST spring-forward/fall-back checks.
- `src/lib/permissions.test.ts` — Parent owner access, editor vs view-only caregivers, missing connection denial, incomplete permission-map denial, immediate revocation even with stale IDs, independent `viewAppointments`/`manageAppointments` flags, and outsider denial.
- `src/lib/locale.test.ts` — `INR` (`₹`) formatting with `en-IN` lakh/crore grouping, `DD/MM/YYYY` / `MM/DD/YYYY` / `YYYY-MM-DD`, and `Asia/Kolkata` fallback.

## 2. Type Check & Production Build
```bash
npm run lint   # tsc --noEmit
npm run build  # vite build -> dist/
```

## 3. Database RLS Verification (Requires Local Docker + Supabase CLI)
Run against a **local or staging** database (never production):
```bash
supabase start
supabase db reset
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_verification.sql
```
Validates inside `BEGIN ... ROLLBACK`:
- Parent full access to own profile.
- Approved viewer vs editor boundaries.
- Revoked caregiver denied immediately.
- Unrelated authenticated user denied.
- Self-assigning `role = 'admin'` blocked by trigger.
- Notification content/delivery metadata immutable by clients.
- `dose_logs`, `refill_logs`, `activity_logs` immutability triggers.

## 4. Manual End-to-End Scenarios (Staging Project)
- Register parent & caregiver accounts; verify email confirmation flow.
- Generate invite code -> redeem via `redeem-care-invite` -> approve via `approve_care_invitation`.
- Test rate limiting on repeated invalid invite codes (429 after window threshold).
- Add medication with photo -> confirm `careProfiles/...` path stored and photo streams only for authorized family members.
- Click `TAKEN` twice rapidly -> confirm only 1 `dose_logs` row created and stock deducted once.
- Toggle `view_records` off -> verify caregiver loses access to `health_records` and private document download immediately.
- Revoke caregiver -> verify all queries and Edge Function document downloads fail immediately.
- Invoke `dispatch-care-alerts` with `x-cron-secret` -> verify reminders/missed doses created with `idempotency_key` deduplication.
- Change password, request email change, update currency (`INR`) / date format (`DD/MM/YYYY`), and test permanent account deletion on a disposable test account.

## What Was NOT Live-Tested in This Workspace
Docker and the `supabase` CLI are not installed in this build container, and no live Supabase project credentials were supplied. Therefore, live PostgreSQL RLS execution (`rls_verification.sql`), Edge Function HTTP deployments, real-device background Web Push delivery, and live Vercel hosting are marked **`NOT TESTED`** / **`IMPLEMENTED BUT REQUIRES CREDENTIALS`** and should be executed in your staging project using the commands above.
