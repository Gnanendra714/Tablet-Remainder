# Migration Guide — Moving Existing Data to Supabase

This codebase is **100% Firebase-free**. If you already have historical Tablet Time records exported from a previous backend, import them safely into the new UUID-based Supabase PostgreSQL schema using the guidelines below.

## Key Mapping Principles
1. **Preserve Legacy IDs**: Tables `profiles`, `care_profiles`, `medications`, `dose_logs`, `refill_logs`, `appointments`, and `health_records` include a unique `legacy_external_id` column so imports are idempotent and traceable.
2. **Recreate Auth Accounts Safely**: Password hashes from another provider cannot always be imported directly. Create users via Supabase Auth Admin API (or invite users to register and link their verified email) and map `legacy_uid -> auth.users.id`. Users can then use **Forgot Password** to set a fresh password.
3. **Preserve User Timezones**: When migrating existing care profiles, copy each profile's saved IANA timezone verbatim. Only new accounts without a saved timezone default to `Asia/Kolkata`.
4. **India Currency Defaults**: Existing monetary values default to `currency = 'INR'` unless explicitly recorded otherwise.
5. **Convert Document References**: Upload private medication photos, appointment attachments, and health record files into the private `care-documents` bucket under `careProfiles/<care_profile_uuid>/<folder>/<file>` using a server-side script with the service-role key, and store only the storage path in PostgreSQL (`photo_storage_path` / `attachment_storage_path`). Never create public download URLs for medical documents.
6. **Import Order**:
   1. `auth.users` -> `profiles` -> `user_preferences` -> `notification_preferences`
   2. `care_profiles`
   3. `care_connections` -> `caregiver_permissions` (never skip explicit 6-flag booleans)
   4. `medications` -> `medication_schedules`
   5. `dose_logs` (`confirmation_source = 'user_confirmed'`) & `refill_logs`
   6. `appointments` & `health_records`
   7. `notifications` & `activity_logs`

## Safety Checklist
- Run imports against a **staging** Supabase project first.
- Keep all backup dumps and exported medical JSON files outside Git (`.gitignore` excludes `exports/`, `backups/`, `*.dump`, `*.sql.gz`, `*.zip`).
- Verify row counts and run `supabase/tests/rls_verification.sql` inside a rolled-back transaction before switching production traffic.
- Never embed `SUPABASE_SERVICE_ROLE_KEY` in frontend code or commit it to version control.
