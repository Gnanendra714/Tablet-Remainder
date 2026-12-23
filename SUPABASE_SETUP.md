# Supabase Setup Guide — Tablet Time

## 1. Create a Supabase Project
1. Create a project in the [Supabase Dashboard](https://supabase.com/dashboard) (for Indian users, choose `ap-south-1` Mumbai for lowest latency).
2. Copy your **Project URL** and **Anon / Publishable Key** from **Project Settings -> API**.

## 2. Install & Link Supabase CLI
```bash
npm install -g supabase
supabase login
supabase link --project-ref <your-project-ref>
```

## 3. Apply Database Migrations
Push both migrations in order:
```bash
supabase db push
```
This executes:
- `supabase/migrations/20261222000000_tablet_time_schema.sql` — 17 tables, UUID PKs, constraints, triggers, India defaults (`INR`, `en-IN`, `Asia/Kolkata`, `DD/MM/YYYY`).
- `supabase/migrations/20261222000100_tablet_time_rls.sql` — `SECURITY DEFINER` helpers, `ENABLE` + `FORCE ROW LEVEL SECURITY` on all 17 tables, strict policies, 4 atomic RPCs, private Storage buckets (`care-documents`, `avatars`), and Realtime publication (`medications`, `dose_logs`, `notifications`, `activity_logs`, `care_connections`).

## 4. Configure Auth Settings
In **Authentication -> Providers / URL Configuration**:
- Enable **Email** (recommended: keep email confirmation enabled for production).
- Optionally enable **Google OAuth** and add your local (`http://localhost:3000`) and Vercel (`https://your-domain.vercel.app`) redirect URLs.
- Configure **Site URL** to your production Vercel URL.

## 5. Set Edge Function Secrets
Never put these in `.env.local` with a `VITE_` prefix:
```bash
supabase secrets set ALLOWED_CORS_ORIGINS="http://localhost:3000,https://your-domain.vercel.app"
supabase secrets set CARE_ALERTS_CRON_SECRET="$(openssl rand -hex 32)"
```
(`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are automatically injected by Supabase for Edge Functions.)

## 6. Deploy Edge Functions
```bash
supabase functions deploy redeem-care-invite
supabase functions deploy upload-care-document
supabase functions deploy get-care-document
supabase functions deploy delete-care-document
supabase functions deploy delete-account
supabase functions deploy dispatch-care-alerts --no-verify-jwt
```
> `dispatch-care-alerts` uses `--no-verify-jwt` because it is called by a scheduler and validates `CARE_ALERTS_CRON_SECRET` via constant-time header check (`x-cron-secret`). All other Edge Functions require a valid Supabase user JWT (`verify_jwt = true` in `supabase/config.toml`).

## 7. Schedule `dispatch-care-alerts`
Use Supabase `pg_cron` + `pg_net` (or an external cron runner) to invoke `POST https://<your-project-ref>.supabase.co/functions/v1/dispatch-care-alerts` every 5 minutes with header:
```
x-cron-secret: <CARE_ALERTS_CRON_SECRET>
```

## 8. Verify RLS in a Safe Transaction
Run `supabase/tests/rls_verification.sql` against a **local or staging** database (never production):
```bash
supabase db reset
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls_verification.sql
```
The script runs inside `BEGIN ... ROLLBACK` and leaves zero test data behind.
