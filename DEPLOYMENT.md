# Tablet Time — Development & Deployment Guide

> **Safety Warning:** Do NOT deploy to production until you have run staging tests against both RLS policies and live Edge Function HTTP endpoints.

---

## 1. Local Frontend Development (Current Firebase Backend)

```bash
npm install
cp .env.example .env.local
npm run dev
```

Runs at `http://localhost:3000`.

---

## 2. Local Supabase Development (Target Backend)

Prerequisites: **Docker Desktop** (or Colima/Podman) and **Supabase CLI** (`npm i -D supabase` or `brew install supabase/tap/supabase`).

```bash
# 1. Start local Supabase stack (Postgres, Auth, Storage, Studio, Edge Runtime)
supabase start

# 2. Apply schema + RLS + Storage + RPC migrations
supabase db reset

# 3. Run transactional SQL RLS verification (rolls back cleanly)
psql "$(supabase status --output json | jq -r '.DB_URL')" \
  -v ON_ERROR_STOP=1 \
  -f supabase/tests/rls_verification.sql

# 4. Serve Edge Functions locally with local env vars
supabase functions serve --env-file ./supabase/.env.local
```

Local URLs printed by `supabase start`:
- API URL (`VITE_SUPABASE_URL`): `http://127.0.0.1:54321`
- Studio UI: `http://127.0.0.1:54323`
- Inbucket (local auth emails): `http://127.0.0.1:54324`

---

## 3. Supabase Staging / Production Deployment Commands

1. **Link your target Supabase project:**
   ```bash
   supabase login
   supabase link --project-ref <YOUR_SUPABASE_PROJECT_ID>
   ```
2. **Push PostgreSQL migrations (schema + RLS + private Storage buckets):**
   ```bash
   supabase db push
   ```
3. **Configure Edge Function server-side secrets (NEVER put these in `.env.local` with `VITE_` prefix):**
   ```bash
   supabase secrets set ALLOWED_CORS_ORIGINS="https://your-production-domain.example.com"
   supabase secrets set CARE_ALERTS_CRON_SECRET="$(openssl rand -hex 32)"
   ```
   *(Supabase automatically injects `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` into deployed Edge Functions.)*
4. **Deploy all 5 Edge Functions:**
   ```bash
   supabase functions deploy redeem-care-invite
   supabase functions deploy upload-care-document
   supabase functions deploy get-care-document
   supabase functions deploy delete-care-document
   supabase functions deploy dispatch-care-alerts --no-verify-jwt
   ```
5. **Schedule `dispatch-care-alerts` every 5 minutes** using Supabase Cron (`pg_cron` + `pg_net`) or an external scheduler sending header `x-cron-secret: <CARE_ALERTS_CRON_SECRET>`.
6. **Configure Supabase Auth settings** in Dashboard -> Authentication:
   - Set **Site URL** and **Redirect URLs** to your exact frontend domain.
   - Enable email confirmations and secure password policy.
   - Configure SMTP provider for reliable password-reset emails (required during Firebase migration if resetting passwords).
   - If using Google Sign-In, configure Google OAuth Client ID/Secret in Supabase Auth Providers.

---

## 4. Known Deployment Blockers & Untested Paths

Before cutting over production traffic to Supabase:
- [ ] **Frontend adapter not yet built:** Replace/abstract `src/lib/firebase.ts` and `src/hooks/useCareCircle.ts` with a Supabase client adapter (`@supabase/supabase-js` is not yet installed in the root `package.json`).
- [ ] **Live Supabase CLI not executed in export environment:** SQL migrations, `rls_verification.sql`, and Deno Edge Functions must be executed and verified locally via `supabase start && supabase db reset` and live HTTP tests.
- [ ] **External push notification transport:** `dispatch-care-alerts` resolves strictly authorized recipients and inserts `notifications` rows; connect Web Push / FCM / OneSignal / Expo push inside the marked hook to deliver off-app push alerts.
- [ ] **Migration upsert runner & staging rehearsal:** Complete the upsert batch runner in `scripts/migration/migrate-firebase-to-supabase.ts` and rehearse on a staging project with a real backup copy.
- [ ] **Existing Firebase backend blockers (if keeping Firebase live temporarily):** Missing `firebase.json` in repo root, `storage.rules:21-22` avatar listing fix, `firestore.rules:644` 6-time med caregiver expression limit, `redeemCareInvite` `status` field, `dispatchFamilyPush` permission filtering, and `ALLOWED_CORS_ORIGINS`.
