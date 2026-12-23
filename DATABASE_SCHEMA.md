# Database Schema — Tablet Time (Supabase PostgreSQL)

Migration source: `supabase/migrations/20261222000000_tablet_time_schema.sql`  
Security source: `supabase/migrations/20261222000100_tablet_time_rls.sql`

All 17 tables use **UUID primary keys** (with optional `legacy_external_id` on importable entities), strict `CHECK` constraints, `updated_at` triggers, and **`ENABLE` + `FORCE ROW LEVEL SECURITY`**.

## Tables Overview
| # | Table | Purpose | Notes |
| --- | --- | --- | --- |
| 1 | `profiles` | 1:1 user account record (`auth.users.id`) | Role-escalation trigger blocks self-assigning `'admin'` |
| 2 | `user_preferences` | Currency, locale, date format, timezone, record sharing | Defaults: `INR`, `en-IN`, `DD/MM/YYYY`, `Asia/Kolkata` |
| 3 | `notification_preferences` | Lead minutes & alert toggles | Owner-only RLS |
| 4 | `device_tokens` | Web Push / mobile tokens | Owner-only RLS |
| 5 | `care_profiles` | Parent care profile | Timezone (`Asia/Kolkata` default), grace period, `default_currency` |
| 6 | `care_connections` | Parent–caregiver link (`approved` / `revoked`) | Sets `revoked_at` automatically; immediate revocation |
| 7 | `caregiver_permissions` | 6 explicit boolean flags per connection | Fail-closed defaults (`false`) |
| 8 | `invitations` | CSPRNG invite codes with expiry & single use | Redeemed strictly via `redeem-care-invite` Edge Function |
| 9 | `invite_attempts` | Rate-limiting state | Zero client policies (service-role only) |
| 10 | `medications` | Medication details, stock (`numeric(10,2)`), optional INR cost | Protected `photo_storage_path` |
| 11 | `medication_schedules` | Daily times + ISO `days_of_week` (`1=Mon..7=Sun`) | Trigger enforces profile match & max 12 slots/med |
| 12 | `dose_logs` | Immutable user-confirmed dose history | `UNIQUE(medication_id, scheduled_date, scheduled_time)`, `confirmation_source='user_confirmed'`, `'taken'`/`'skipped'` |
| 13 | `refill_logs` | Immutable refill audit trail | `CHECK (new_stock = previous_stock + added_quantity)`, optional `cost` & `currency` |
| 14 | `appointments` | Doctor visits, reminders, optional fee (`numeric(12,2)`) | Protected `attachment_storage_path` |
| 15 | `health_records` | Allergies, conditions, prescriptions, lab reports | Protected `attachment_storage_path` |
| 16 | `notifications` | Server-generated alerts with `idempotency_key` | Client can only set `read`/`dismissed`; metadata immutable via trigger |
| 17 | `activity_logs` | Immutable append-only family audit feed | `record_uploaded` gated by `view_records` |

## Transactional RPC Functions
- `create_care_profile_with_owner(...)` — Creates a care profile and, for caregiver-created unlinked profiles, atomically creates the owner connection and full permissions.
- `approve_care_invitation(p_invite_code, p_permission)` — Parent-only atomic approval updating `invitations`, `care_connections`, `caregiver_permissions`, and `care_profiles.last_invite_code`.
- `confirm_dose_and_deduct_stock(...)` — Locks the medication row `FOR UPDATE`, inserts the unique `dose_logs` row (`taken` or `skipped`, `user_confirmed`), and decrements stock only for `taken`.
- `refill_medication_stock(...)` — Locks the medication row `FOR UPDATE`, adds quantity safely up to 50,000, updates `last_refill_date`, and writes an append-only `refill_logs` entry.

## Private Storage Buckets
- `care-documents` (`public = false`, 8 MB limit, JPG/PNG/WebP/PDF) — Zero direct client policies; accessed exclusively via `upload-care-document`, `get-care-document`, and `delete-care-document` Edge Functions.
- `avatars` (`public = false`, 8 MB limit, JPG/PNG/WebP) — Strictly owner-scoped under `users/<uid>/avatar/<file>`.

## Selective Realtime Publication
Subscribed tables: `medications`, `dose_logs`, `notifications`, `activity_logs`, `care_connections`.
