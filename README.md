# Tablet Time

Family medication management, adherence confirmation, refill tracking, appointment reminders, and private health records — built with **React + TypeScript + Vite** and **Supabase** (PostgreSQL + Row Level Security + Auth + private Storage + Edge Functions + selective Realtime), ready for **Vercel** deployment.

## Key Features
- **Parent & Caregiver Dashboards**: Role-aware views for daily schedules, adherence status, refills, and family activity.
- **Medication Management**: Multi-time schedules, weekday selection (`days_of_week`), meal timing, stock tracking, refill history, optional INR cost metadata, and protected photo uploads.
- **Atomic Dose Confirmation**: Transactional PostgreSQL RPC (`confirm_dose_and_deduct_stock`) prevents duplicate confirmations and deducts stock safely. Explicitly records `confirmation_source = 'user_confirmed'`.
- **Smart Alerts & Notifications**: Server-side Edge Function (`dispatch-care-alerts`) evaluates medication reminders, missed doses (using each parent's IANA timezone & DST rules), low stock, and appointment reminders with `idempotency_key` deduplication.
- **Family Connections & Zero-Fallback Permissions**: CSPRNG invitation codes (`redeem-care-invite` Edge Function with anti-enumeration & rate limiting), parent approval, immediate revocation, and 6 explicit boolean permissions (`view_schedules`, `edit_medications`, `view_records`, `edit_records`, `view_appointments`, `manage_appointments`).
- **Private Medical Vault**: Appointments and health records stored with private Supabase Storage paths (`care-documents` bucket, `public = false`), streamed exclusively through authenticated Edge Functions.
- **Account Management & India Defaults**: Default currency **INR (`₹`)**, locale **`en-IN`**, date format **`DD/MM/YYYY`**, and default timezone **`Asia/Kolkata`** (all configurable in Settings while preserving saved user timezones). Includes password change, email change with verification, and self-service permanent account deletion.

## Quick Start
1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`.
3. Provision Supabase schema, RLS, Storage, and Edge Functions — see [`SUPABASE_SETUP.md`](./SUPABASE_SETUP.md).
4. Start the local dev server:
   ```bash
   npm run dev
   ```
5. Run checks and unit tests:
   ```bash
   npm run lint
   npm test
   npm run build
   ```

## Documentation Index
- [`SETUP.md`](./SETUP.md) — Local VS Code setup and troubleshooting.
- [`SUPABASE_SETUP.md`](./SUPABASE_SETUP.md) — Database migrations, Storage buckets, Edge Functions, and cron scheduling.
- [`DATABASE_SCHEMA.md`](./DATABASE_SCHEMA.md) — All 17 PostgreSQL tables, triggers, RPCs, and indexes.
- [`SECURITY.md`](./SECURITY.md) — RLS authorization model, Edge Function defenses, and audit invariants.
- [`MIGRATION_GUIDE.md`](./MIGRATION_GUIDE.md) — Importing existing user records cleanly into Supabase UUID schema.
- [`VERCEL_DEPLOYMENT.md`](./VERCEL_DEPLOYMENT.md) — Deploying the SPA on Vercel.
- [`TESTING.md`](./TESTING.md) — Automated unit tests and manual RLS/Edge Function verification.
- [`ENVIRONMENT_VARIABLES.md`](./ENVIRONMENT_VARIABLES.md) — Complete client and server environment variable reference.

## Stack & Firebase Removal
This project is **100% Firebase-free**. No Firebase SDK, Firestore rules, Storage rules, Cloud Functions, or `firebase-messaging-sw.js` remain. If Supabase environment variables are missing, the app renders a clear setup screen (`SupabaseConfigRequired`) instead of falling back to mock data.
