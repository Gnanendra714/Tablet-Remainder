// Supabase Edge Function: admin-console
// Least-privilege Platform Administration API.
// Enforces live Bearer JWT + active `profiles.role = 'admin'` on EVERY request.
// NEVER exposes private family medical records, medications, appointments, or documents.
// Every mutating action writes an immutable entry to `public.admin_audit_logs`.

import {
  buildCorsHeaders,
  createServiceClient,
  jsonResponse,
  verifyAuthenticatedUser,
} from '../_shared/auth.ts';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALLOWED_TICKET_STATUSES = new Set(['open', 'in_progress', 'resolved', 'closed']);
const ALLOWED_ACCOUNT_STATUSES = new Set(['active', 'suspended']);

function clampText(raw: unknown, max: number): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, max);
}

async function writeAuditLog(
  admin: ReturnType<typeof createServiceClient>,
  entry: {
    actorUid: string;
    actorEmail: string;
    action: string;
    targetType: 'user' | 'support_ticket' | 'notification_delivery' | 'system';
    targetId: string;
    reason?: string;
    metadata?: Record<string, unknown>;
  }
) {
  const { error } = await admin.from('admin_audit_logs').insert({
    actor_uid: entry.actorUid,
    actor_email: entry.actorEmail.slice(0, 254),
    action: entry.action.slice(0, 80),
    target_type: entry.targetType,
    target_id: entry.targetId.slice(0, 128),
    reason: (entry.reason ?? '').slice(0, 400),
    metadata: entry.metadata ?? {},
  });
  if (error) {
    console.error('Failed to write admin_audit_logs:', error.message);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: buildCorsHeaders(req) });
  }
  if (req.method !== 'POST') {
    return jsonResponse(req, { error: 'Method not allowed.' }, 405);
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return jsonResponse(req, { error: 'Invalid JSON request body.' }, 400);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonResponse(req, { error: 'Invalid JSON request body.' }, 400);
  }

  try {
    const admin = createServiceClient();
    const user = await verifyAuthenticatedUser(req, admin);
    if (!user) {
      return jsonResponse(req, { error: 'Authentication required.' }, 401);
    }

    const { data: callerProfile, error: profErr } = await admin
      .from('profiles')
      .select('id, email, role, account_status')
      .eq('id', user.id)
      .maybeSingle();

    if (
      profErr ||
      !callerProfile ||
      callerProfile.role !== 'admin' ||
      callerProfile.account_status !== 'active'
    ) {
      return jsonResponse(req, { error: 'Administrator access required.' }, 403);
    }

    const actorEmail = callerProfile.email || user.email || '';
    const action = clampText(body.action, 48);

    if (action === 'overview') {
      const [
        totalUsersRes,
        parentUsersRes,
        caregiverUsersRes,
        adminUsersRes,
        suspendedUsersRes,
        careProfilesRes,
        openTicketsRes,
        inProgressTicketsRes,
        failedDeliveriesRes,
        retryingDeliveriesRes,
        skippedPushRes,
      ] = await Promise.all([
        admin.from('profiles').select('id', { count: 'exact', head: true }),
        admin.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'parent'),
        admin.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'caregiver'),
        admin.from('profiles').select('id', { count: 'exact', head: true }).eq('role', 'admin'),
        admin.from('profiles').select('id', { count: 'exact', head: true }).eq('account_status', 'suspended'),
        admin.from('care_profiles').select('id', { count: 'exact', head: true }),
        admin.from('support_tickets').select('id', { count: 'exact', head: true }).eq('status', 'open'),
        admin.from('support_tickets').select('id', { count: 'exact', head: true }).eq('status', 'in_progress'),
        admin.from('notification_delivery_logs').select('id', { count: 'exact', head: true }).eq('status', 'failed'),
        admin.from('notification_delivery_logs').select('id', { count: 'exact', head: true }).eq('status', 'retrying'),
        admin.from('notification_delivery_logs').select('id', { count: 'exact', head: true }).eq('status', 'skipped_unconfigured'),
      ]);

      return jsonResponse(req, {
        ok: true,
        overview: {
          totalUsers: totalUsersRes.count ?? 0,
          parents: parentUsersRes.count ?? 0,
          caregivers: caregiverUsersRes.count ?? 0,
          admins: adminUsersRes.count ?? 0,
          suspendedUsers: suspendedUsersRes.count ?? 0,
          activeCareProfiles: careProfilesRes.count ?? 0,
          openSupportTickets: openTicketsRes.count ?? 0,
          inProgressSupportTickets: inProgressTicketsRes.count ?? 0,
          failedDeliveries: failedDeliveriesRes.count ?? 0,
          retryingDeliveries: retryingDeliveriesRes.count ?? 0,
          skippedPushDeliveries: skippedPushRes.count ?? 0,
          webPushConfigured: Boolean(
            Deno.env.get('WEB_PUSH_VAPID_PRIVATE_KEY')?.trim() &&
              Deno.env.get('WEB_PUSH_VAPID_SUBJECT')?.trim()
          ),
        },
      });
    }

    if (action === 'list_users') {
      const search = clampText(body.search, 80).toLowerCase();
      const { data, error } = await admin
        .from('profiles')
        .select('id, email, display_name, role, account_status, created_at, updated_at')
        .order('created_at', { ascending: false })
        .limit(100);

      if (error) {
        return jsonResponse(req, { error: 'Could not load user directory.' }, 500);
      }

      const filtered = (data ?? []).filter((u) => {
        if (!search) return true;
        return (
          String(u.email ?? '').toLowerCase().includes(search) ||
          String(u.display_name ?? '').toLowerCase().includes(search) ||
          String(u.role ?? '').toLowerCase().includes(search)
        );
      });

      return jsonResponse(req, { ok: true, users: filtered });
    }

    if (action === 'set_account_status') {
      const targetUserId = clampText(body.targetUserId, 64);
      const nextStatus = clampText(body.status, 24);
      const reason = clampText(body.reason, 400);

      if (!UUID_RE.test(targetUserId)) {
        return jsonResponse(req, { error: 'Valid target user ID is required.' }, 400);
      }
      if (!ALLOWED_ACCOUNT_STATUSES.has(nextStatus)) {
        return jsonResponse(req, { error: 'Status must be active or suspended.' }, 400);
      }
      if (targetUserId === user.id) {
        return jsonResponse(req, { error: 'Administrators cannot suspend their own account.' }, 400);
      }
      if (reason.length < 4) {
        return jsonResponse(req, { error: 'A brief reason (4+ characters) is required for audit logging.' }, 400);
      }

      const { data: target, error: targetErr } = await admin
        .from('profiles')
        .select('id, email, role, account_status')
        .eq('id', targetUserId)
        .maybeSingle();

      if (targetErr || !target) {
        return jsonResponse(req, { error: 'Target user not found.' }, 404);
      }
      if (target.role === 'admin' && nextStatus === 'suspended') {
        return jsonResponse(
          req,
          { error: 'Use server-side SQL/CLI recovery to suspend another administrator account.' },
          403
        );
      }

      const { error: updErr } = await admin
        .from('profiles')
        .update({ account_status: nextStatus })
        .eq('id', targetUserId);

      if (updErr) {
        return jsonResponse(req, { error: 'Could not update account status.' }, 500);
      }

      // Ban/unban in Supabase Auth to immediately block refresh tokens & new logins.
      const banDuration = nextStatus === 'suspended' ? '876000h' : 'none';
      const { error: authErr } = await admin.auth.admin.updateUserById(targetUserId, {
        ban_duration: banDuration,
      });
      if (authErr) {
        console.error('Auth ban/unban warning:', authErr.message);
      }

      await writeAuditLog(admin, {
        actorUid: user.id,
        actorEmail,
        action: nextStatus === 'suspended' ? 'account_suspended' : 'account_reactivated',
        targetType: 'user',
        targetId: targetUserId,
        reason,
        metadata: {
          previousStatus: target.account_status,
          nextStatus,
          authBanUpdated: !authErr,
        },
      });

      return jsonResponse(req, {
        ok: true,
        targetUserId,
        status: nextStatus,
        authBanUpdated: !authErr,
      });
    }

    if (action === 'list_tickets') {
      const { data, error } = await admin
        .from('support_tickets')
        .select('id, user_id, category, subject, message, status, admin_note, resolved_by_uid, resolved_at, created_at, updated_at')
        .order('created_at', { ascending: false })
        .limit(100);

      if (error) {
        return jsonResponse(req, { error: 'Could not load support tickets.' }, 500);
      }

      return jsonResponse(req, { ok: true, tickets: data ?? [] });
    }

    if (action === 'update_ticket') {
      const ticketId = clampText(body.ticketId, 64);
      const nextStatus = clampText(body.status, 24);
      const adminNote = clampText(body.adminNote, 800);

      if (!UUID_RE.test(ticketId)) {
        return jsonResponse(req, { error: 'Valid ticket ID is required.' }, 400);
      }
      if (!ALLOWED_TICKET_STATUSES.has(nextStatus)) {
        return jsonResponse(req, { error: 'Invalid ticket status.' }, 400);
      }

      const isClosing = nextStatus === 'resolved' || nextStatus === 'closed';
      const { data: existing, error: exErr } = await admin
        .from('support_tickets')
        .select('id, status')
        .eq('id', ticketId)
        .maybeSingle();

      if (exErr || !existing) {
        return jsonResponse(req, { error: 'Support ticket not found.' }, 404);
      }

      const { data: updated, error: updErr } = await admin
        .from('support_tickets')
        .update({
          status: nextStatus,
          admin_note: adminNote,
          resolved_by_uid: isClosing ? user.id : null,
          resolved_at: isClosing ? new Date().toISOString() : null,
        })
        .eq('id', ticketId)
        .select('id, status, admin_note, resolved_at, updated_at')
        .single();

      if (updErr) {
        return jsonResponse(req, { error: 'Could not update support ticket.' }, 500);
      }

      await writeAuditLog(admin, {
        actorUid: user.id,
        actorEmail,
        action: 'support_ticket_updated',
        targetType: 'support_ticket',
        targetId: ticketId,
        reason: adminNote.slice(0, 200) || `Status changed to ${nextStatus}`,
        metadata: { previousStatus: existing.status, nextStatus },
      });

      return jsonResponse(req, { ok: true, ticket: updated });
    }

    if (action === 'list_delivery_logs') {
      const { data, error } = await admin
        .from('notification_delivery_logs')
        .select('id, notification_id, idempotency_key, channel, status, attempt_count, authorized_recipients, opted_in_recipients, last_error, next_retry_at, created_at, updated_at')
        .order('updated_at', { ascending: false })
        .limit(100);

      if (error) {
        return jsonResponse(req, { error: 'Could not load notification delivery logs.' }, 500);
      }

      return jsonResponse(req, { ok: true, deliveryLogs: data ?? [] });
    }

    if (action === 'list_audit_logs') {
      const { data, error } = await admin
        .from('admin_audit_logs')
        .select('id, actor_uid, actor_email, action, target_type, target_id, reason, metadata, created_at')
        .order('created_at', { ascending: false })
        .limit(150);

      if (error) {
        return jsonResponse(req, { error: 'Could not load audit logs.' }, 500);
      }

      return jsonResponse(req, { ok: true, auditLogs: data ?? [] });
    }

    return jsonResponse(req, { error: 'Unknown administrator action.' }, 400);
  } catch (err) {
    console.error('admin-console error:', err);
    return jsonResponse(req, { error: 'Administrator request failed.' }, 500);
  }
});
