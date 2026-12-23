import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ClipboardList,
  LifeBuoy,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { callAdminConsole } from '../lib/supabase';
import type {
  AdminAuditLog,
  AdminOverview,
  AdminUserSummary,
  NotificationDeliveryLog,
  SupportTicket,
  SupportTicketStatus,
  UserAccount,
} from '../types/care';

interface AdminConsoleProps {
  userAccount: UserAccount | null;
}

type AdminTab = 'overview' | 'users' | 'tickets' | 'delivery' | 'audit';

interface RawUserRow {
  id: string;
  email: string;
  display_name: string;
  role: AdminUserSummary['role'];
  account_status: AdminUserSummary['accountStatus'];
  created_at: string;
  updated_at: string;
}

interface RawTicketRow {
  id: string;
  user_id: string;
  category: SupportTicket['category'];
  subject: string;
  message: string;
  status: SupportTicketStatus;
  admin_note: string;
  resolved_by_uid?: string | null;
  resolved_at?: string | null;
  created_at: string;
  updated_at: string;
}

interface RawDeliveryRow {
  id: string;
  notification_id: string | null;
  idempotency_key: string;
  channel: 'in_app' | 'web_push';
  status: NotificationDeliveryLog['status'];
  attempt_count: number;
  authorized_recipients: number;
  opted_in_recipients: number;
  last_error: string;
  next_retry_at: string | null;
  created_at: string;
  updated_at: string;
}

interface RawAuditRow {
  id: string;
  actor_uid: string | null;
  actor_email: string;
  action: string;
  target_type: AdminAuditLog['targetType'];
  target_id: string;
  reason: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export function AdminConsole({ userAccount }: AdminConsoleProps) {
  const isAuthorizedAdmin =
    userAccount?.accountRole === 'admin' && userAccount?.accountStatus !== 'suspended';

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [users, setUsers] = useState<AdminUserSummary[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [statusReason, setStatusReason] = useState<Record<string, string>>({});
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [ticketNotes, setTicketNotes] = useState<Record<string, string>>({});
  const [deliveryLogs, setDeliveryLogs] = useState<NotificationDeliveryLog[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);

  const loadTab = useCallback(
    async (tab: AdminTab, searchOverride?: string) => {
      if (!isAuthorizedAdmin) return;
      setLoading(true);
      setError('');
      try {
        if (tab === 'overview') {
          const res = await callAdminConsole<{ ok: boolean; overview: AdminOverview }>('overview');
          setOverview(res.overview);
        } else if (tab === 'users') {
          const res = await callAdminConsole<{ ok: boolean; users: RawUserRow[] }>('list_users', {
            search: searchOverride ?? userSearch,
          });
          setUsers(
            (res.users || []).map((u) => ({
              id: u.id,
              email: u.email,
              displayName: u.display_name,
              role: u.role,
              accountStatus: u.account_status,
              createdAt: u.created_at,
              updatedAt: u.updated_at,
            }))
          );
        } else if (tab === 'tickets') {
          const res = await callAdminConsole<{ ok: boolean; tickets: RawTicketRow[] }>(
            'list_tickets'
          );
          const mapped = (res.tickets || []).map((t) => ({
            id: t.id,
            userId: t.user_id,
            category: t.category,
            subject: t.subject,
            message: t.message,
            status: t.status,
            adminNote: t.admin_note || '',
            resolvedByUid: t.resolved_by_uid,
            resolvedAt: t.resolved_at,
            createdAt: t.created_at,
            updatedAt: t.updated_at,
          }));
          setTickets(mapped);
          setTicketNotes((prev) => {
            const next = { ...prev };
            for (const item of mapped) {
              if (next[item.id] === undefined) next[item.id] = item.adminNote;
            }
            return next;
          });
        } else if (tab === 'delivery') {
          const res = await callAdminConsole<{ ok: boolean; deliveryLogs: RawDeliveryRow[] }>(
            'list_delivery_logs'
          );
          setDeliveryLogs(
            (res.deliveryLogs || []).map((d) => ({
              id: d.id,
              notificationId: d.notification_id,
              idempotencyKey: d.idempotency_key,
              channel: d.channel,
              status: d.status,
              attemptCount: d.attempt_count,
              authorizedRecipients: d.authorized_recipients,
              optedInRecipients: d.opted_in_recipients,
              lastError: d.last_error || '',
              nextRetryAt: d.next_retry_at,
              createdAt: d.created_at,
              updatedAt: d.updated_at,
            }))
          );
        } else if (tab === 'audit') {
          const res = await callAdminConsole<{ ok: boolean; auditLogs: RawAuditRow[] }>(
            'list_audit_logs'
          );
          setAuditLogs(
            (res.auditLogs || []).map((a) => ({
              id: a.id,
              actorUid: a.actor_uid,
              actorEmail: a.actor_email,
              action: a.action,
              targetType: a.target_type,
              targetId: a.target_id,
              reason: a.reason,
              metadata: a.metadata || {},
              createdAt: a.created_at,
            }))
          );
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load administrator data.');
      } finally {
        setLoading(false);
      }
    },
    [isAuthorizedAdmin, userSearch]
  );

  useEffect(() => {
    void loadTab(activeTab);
  }, [activeTab, loadTab]);

  if (!isAuthorizedAdmin) {
    return (
      <div className="bg-white border border-red-200 rounded-2xl p-6 text-center space-y-2">
        <ShieldAlert className="w-8 h-8 text-red-700 mx-auto" />
        <h1 className="text-lg font-bold text-slate-900">Administrator Access Required</h1>
        <p className="text-sm text-slate-600 max-w-md mx-auto">
          This area is restricted to authorized platform administrators. Family accounts cannot view or modify platform administration controls.
        </p>
      </div>
    );
  }

  const handleToggleAccountStatus = async (user: AdminUserSummary) => {
    const reason = (statusReason[user.id] || '').trim();
    if (reason.length < 4) {
      setError('Enter a brief reason (4+ characters) before changing account status.');
      return;
    }
    const nextStatus = user.accountStatus === 'suspended' ? 'active' : 'suspended';
    setError('');
    setNotice('');
    try {
      await callAdminConsole('set_account_status', {
        targetUserId: user.id,
        status: nextStatus,
        reason,
      });
      setNotice(`Account updated to ${nextStatus} and logged in the audit trail.`);
      setStatusReason((prev) => ({ ...prev, [user.id]: '' }));
      await loadTab('users');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update account status.');
    }
  };

  const handleUpdateTicket = async (ticket: SupportTicket, nextStatus: SupportTicketStatus) => {
    setError('');
    setNotice('');
    try {
      await callAdminConsole('update_ticket', {
        ticketId: ticket.id,
        status: nextStatus,
        adminNote: (ticketNotes[ticket.id] || '').trim(),
      });
      setNotice(`Support ticket marked ${nextStatus.replace('_', ' ')} and logged.`);
      await loadTab('tickets');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update support ticket.');
    }
  };

  const tabs: { id: AdminTab; label: string; icon: typeof Activity }[] = [
    { id: 'overview', label: 'Overview', icon: Activity },
    { id: 'users', label: 'Users', icon: Users },
    { id: 'tickets', label: 'Support Issues', icon: LifeBuoy },
    { id: 'delivery', label: 'Alert Delivery', icon: AlertTriangle },
    { id: 'audit', label: 'Audit Log', icon: ClipboardList },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-blue-700 shrink-0" />
            <span>Platform Administration</span>
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Account status, support requests, operational health, and immutable action logs.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadTab(activeTab)}
          disabled={loading}
          className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Least-privilege privacy notice */}
      <div className="bg-blue-50 border border-blue-200 rounded-2xl px-4 py-3 text-xs text-blue-950">
        <strong>Medical privacy boundary:</strong> Platform administrators can manage accounts, support issues, and alert delivery metadata only. Private family health records, prescriptions, medications, appointments, and documents remain isolated by database access rules.
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-blue-600 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-900">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs font-medium text-emerald-900">
          {notice}
        </div>
      )}

      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { label: 'Total Accounts', value: overview?.totalUsers ?? '—', sub: `${overview?.parents ?? 0} parents · ${overview?.caregivers ?? 0} caregivers · ${overview?.admins ?? 0} admins` },
            { label: 'Suspended Accounts', value: overview?.suspendedUsers ?? '—', sub: `${overview?.activeCareProfiles ?? 0} active care profiles` },
            { label: 'Open Support Issues', value: overview?.openSupportTickets ?? '—', sub: `${overview?.inProgressSupportTickets ?? 0} in progress` },
            {
              label: 'Delivery Issues',
              value: (overview?.failedDeliveries ?? 0) + (overview?.retryingDeliveries ?? 0),
              sub: `${overview?.skippedPushDeliveries ?? 0} push unconfigured · Push ${overview?.webPushConfigured ? 'configured' : 'not configured'}`,
            },
          ].map((card) => (
            <div
              key={card.label}
              className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1"
            >
              <p className="text-xs font-semibold text-slate-500">{card.label}</p>
              <p className="text-2xl font-bold text-slate-900 font-mono-tabular">{card.value}</p>
              <p className="text-[11px] text-slate-500">{card.sub}</p>
            </div>
          ))}
        </div>
      )}

      {activeTab === 'users' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Search by name, email, or role..."
              className="flex-1 min-w-[200px] min-h-[38px] px-3 rounded-xl border border-slate-300 text-xs"
            />
            <button
              type="button"
              onClick={() => void loadTab('users', userSearch)}
              className="min-h-[38px] px-4 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 cursor-pointer"
            >
              Search
            </button>
          </div>

          <div className="space-y-2.5">
            {users.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">No matching accounts found.</p>
            ) : (
              users.map((u) => {
                const isSelf = u.id === userAccount?.uid;
                const isOtherAdmin = u.role === 'admin' && !isSelf;
                return (
                  <div
                    key={u.id}
                    className="border border-slate-200 rounded-xl p-3 flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {u.displayName}{' '}
                        <span className="text-xs font-medium text-slate-500 capitalize">
                          ({u.role})
                        </span>
                      </p>
                      <p className="text-xs text-slate-600 truncate">
                        {u.email} · Status:{' '}
                        <span
                          className={`font-semibold capitalize ${
                            u.accountStatus === 'suspended' ? 'text-red-700' : 'text-emerald-700'
                          }`}
                        >
                          {u.accountStatus.replace('_', ' ')}
                        </span>
                      </p>
                    </div>

                    {!isSelf && !isOtherAdmin && (
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={statusReason[u.id] || ''}
                          onChange={(e) =>
                            setStatusReason((prev) => ({ ...prev, [u.id]: e.target.value }))
                          }
                          placeholder="Audit reason (required)"
                          className="min-w-[180px] min-h-[34px] px-2.5 rounded-lg border border-slate-300 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => void handleToggleAccountStatus(u)}
                          className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                            u.accountStatus === 'suspended'
                              ? 'bg-emerald-700 text-white hover:bg-emerald-800'
                              : 'border border-red-200 bg-red-50 text-red-800 hover:bg-red-100'
                          }`}
                        >
                          {u.accountStatus === 'suspended' ? 'Reactivate' : 'Suspend'}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {activeTab === 'tickets' && (
        <div className="space-y-3">
          {tickets.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center text-xs text-slate-500">
              No support requests submitted yet.
            </div>
          ) : (
            tickets.map((t) => (
              <div key={t.id} className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900">{t.subject}</p>
                    <p className="text-[11px] text-slate-500 capitalize">
                      Category: {t.category.replace('_', ' ')} · Status:{' '}
                      <strong className="text-blue-800">{t.status.replace('_', ' ')}</strong> ·{' '}
                      {new Date(t.createdAt).toLocaleString()}
                    </p>
                  </div>
                </div>
                <p className="text-xs text-slate-700 whitespace-pre-wrap">{t.message}</p>
                <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-slate-100">
                  <input
                    type="text"
                    value={ticketNotes[t.id] ?? ''}
                    onChange={(e) =>
                      setTicketNotes((prev) => ({ ...prev, [t.id]: e.target.value }))
                    }
                    placeholder="Admin resolution note..."
                    className="flex-1 min-h-[36px] px-3 rounded-lg border border-slate-300 text-xs"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleUpdateTicket(t, 'in_progress')}
                      className="min-h-[36px] px-3 rounded-lg border border-blue-200 bg-blue-50 text-xs font-semibold text-blue-800 cursor-pointer"
                    >
                      In Progress
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleUpdateTicket(t, 'resolved')}
                      className="min-h-[36px] px-3 rounded-lg bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      Resolve
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleUpdateTicket(t, 'closed')}
                      className="min-h-[36px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      Close
                    </button>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {activeTab === 'delivery' && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          {deliveryLogs.length === 0 ? (
            <p className="text-xs text-slate-500 p-6 text-center">
              No scheduled alert delivery attempts recorded yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3.5 py-2.5 font-semibold">Channel</th>
                    <th className="px-3.5 py-2.5 font-semibold">Status</th>
                    <th className="px-3.5 py-2.5 font-semibold">Attempts</th>
                    <th className="px-3.5 py-2.5 font-semibold">Recipients</th>
                    <th className="px-3.5 py-2.5 font-semibold">Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {deliveryLogs.map((d) => (
                    <tr key={d.id}>
                      <td className="px-3.5 py-2.5 font-medium text-slate-900 whitespace-nowrap">
                        {d.channel}
                      </td>
                      <td className="px-3.5 py-2.5 whitespace-nowrap">
                        <span
                          className={`font-semibold ${
                            d.status === 'sent'
                              ? 'text-emerald-700'
                              : d.status === 'failed'
                              ? 'text-red-700'
                              : 'text-amber-800'
                          }`}
                        >
                          {d.status.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 font-mono-tabular">{d.attemptCount}</td>
                      <td className="px-3.5 py-2.5 font-mono-tabular whitespace-nowrap">
                        {d.optedInRecipients}/{d.authorizedRecipients}
                      </td>
                      <td className="px-3.5 py-2.5 text-slate-600 max-w-xs truncate">
                        {d.lastError || d.idempotencyKey}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {activeTab === 'audit' && (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          {auditLogs.length === 0 ? (
            <p className="text-xs text-slate-500 p-6 text-center">
              No administrator actions logged yet.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3.5 py-2.5 font-semibold">Time</th>
                    <th className="px-3.5 py-2.5 font-semibold">Admin</th>
                    <th className="px-3.5 py-2.5 font-semibold">Action</th>
                    <th className="px-3.5 py-2.5 font-semibold">Target</th>
                    <th className="px-3.5 py-2.5 font-semibold">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLogs.map((a) => (
                    <tr key={a.id}>
                      <td className="px-3.5 py-2.5 text-slate-500 whitespace-nowrap">
                        {new Date(a.createdAt).toLocaleString()}
                      </td>
                      <td className="px-3.5 py-2.5 text-slate-800 whitespace-nowrap">
                        {a.actorEmail || 'system'}
                      </td>
                      <td className="px-3.5 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                        {a.action}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono-tabular text-slate-600 whitespace-nowrap">
                        {a.targetType}:{a.targetId.slice(0, 8)}
                      </td>
                      <td className="px-3.5 py-2.5 text-slate-600 max-w-xs truncate">
                        {a.reason}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
