# Tablet Time — Platform Administrator Provisioning & Recovery Guide

Platform administrator privileges (`profiles.role = 'admin'`) are **never** self-assignable via the web app, registration forms, or client APIs. All role assignments and emergency recoveries are performed exclusively by a database owner / Supabase Dashboard SQL Editor operator.

> **Least-privilege boundary:** Platform administrators can manage account status (`active` / `suspended`), support tickets, aggregate operational counts, notification delivery failures, and immutable audit logs. They **cannot** read private family medical records, medications, dose logs, appointments, or private Storage documents unless they separately belong to that family.

---

## 1. Initial Administrator Provisioning

1. Have the designated operator register normally through Tablet Time (with a strong unique password and verified email address).
2. Enable **Multi-Factor Authentication (MFA / TOTP)** on their Supabase Auth account and their Supabase Dashboard account.
3. In the **Supabase Dashboard → SQL Editor** (runs as database owner, never from the browser), promote that verified user:

```sql
-- Replace with the verified operator's email address
UPDATE public.profiles
SET role = 'admin', account_status = 'active'
WHERE lower(email) = lower('operator@your-domain.example')
  AND EXISTS (
    SELECT 1 FROM auth.users u
    WHERE u.id = public.profiles.id
      AND u.email_confirmed_at IS NOT NULL
  );

-- Record the manual bootstrap action in the immutable audit log
INSERT INTO public.admin_audit_logs (actor_uid, actor_email, action, target_type, target_id, reason, metadata)
SELECT id, email, 'admin_provisioned_sql', 'user', id::text,
       'Initial operator promotion via SQL Editor',
       jsonb_build_object('source', 'supabase_sql_editor')
FROM public.profiles
WHERE lower(email) = lower('operator@your-domain.example');
```

4. Confirm the user signs out and back in; the **Admin** button appears in the workspace toolbar exclusively for active `role = 'admin'` accounts.

---

## 2. Revoking or Rotating a Compromised Administrator

If an administrator account is compromised or leaves the team, run this immediately in **Supabase Dashboard → SQL Editor**:

```sql
BEGIN;

UPDATE public.profiles
SET role = 'caregiver', account_status = 'suspended'
WHERE lower(email) = lower('compromised-admin@your-domain.example');

INSERT INTO public.admin_audit_logs (actor_uid, actor_email, action, target_type, target_id, reason, metadata)
SELECT NULL, 'sql_operator', 'admin_revoked_sql', 'user', id::text,
       'Emergency admin revocation via SQL Editor',
       jsonb_build_object('revoked_email', email)
FROM public.profiles
WHERE lower(email) = lower('compromised-admin@your-domain.example');

COMMIT;
```

Then immediately **ban/delete** the user in **Supabase Dashboard → Authentication → Users** (or via Admin Auth API) to invalidate refresh tokens and block logins.

---

## 3. Emergency Recovery (Locked Out of All Admin Accounts)

1. Access **Supabase Dashboard → SQL Editor** using your organization's SSO/MFA-protected owner account.
2. Promote a backup verified account using Section 1 SQL above.
3. Verify the recovery event appears in `public.admin_audit_logs`.
4. Never hardcode administrator passwords, service-role keys, or recovery tokens in source code, `.env.local`, or deployment artifacts.

---

## 4. Audit Verification

Review recent administrator actions at any time:

```sql
SELECT created_at, actor_email, action, target_type, target_id, reason
FROM public.admin_audit_logs
ORDER BY created_at DESC
LIMIT 50;
```

`public.admin_audit_logs` is enforced immutable via database trigger (`prevent_row_mutation()`); `UPDATE` and `DELETE` operations are rejected even for authenticated administrators.
