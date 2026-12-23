import { useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  Calendar,
  Check,
  Clock,
  Package,
  ShieldCheck,
} from 'lucide-react';
import { CareNotification, CareProfile, UserAccount } from '../types/care';
import { formatDateTime } from '../lib/schedule';
import { getNotificationDeliveryCapability } from '../lib/supabase';

interface NotificationsCenterProps {
  isSignedIn: boolean;
  profile: CareProfile | null;
  userAccount: UserAccount | null;
  notifications: CareNotification[];
  notificationsEnabled: boolean;
  onEnablePush: () => Promise<void>;
  onUpdateStatus: (n: CareNotification, status: 'read' | 'dismissed') => Promise<void>;
}

type FilterTab =
  | 'all'
  | 'missed_dose'
  | 'low_stock'
  | 'appointment_reminder'
  | 'unread'
  | 'dismissed';

export function NotificationsCenter({
  isSignedIn,
  profile,
  userAccount,
  notifications,
  notificationsEnabled,
  onEnablePush,
  onUpdateStatus,
}: NotificationsCenterProps) {
  const [filter, setFilter] = useState<FilterTab>('all');

  const deliveryCapability = getNotificationDeliveryCapability(userAccount);

  const filtered = notifications.filter((n) => {
    if (filter === 'all') return true;
    if (filter === 'unread') return n.status === 'unread';
    if (filter === 'dismissed') return n.status === 'dismissed';
    return n.type === filter;
  });

  if (!isSignedIn || !profile) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-2">
        <h1 className="text-xl font-bold text-slate-900">Alerts & Notifications</h1>
        <p className="text-sm text-slate-500">No alerts</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Family Notifications
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Scheduled reminders, missed-dose alerts past {profile.gracePeriodMinutes}-min grace period, low-stock warnings, and appointment reminders.
          </p>
        </div>

        <button
          type="button"
          onClick={onEnablePush}
          className={`inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            notificationsEnabled
              ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
              : 'bg-blue-600 text-white hover:bg-blue-700'
          }`}
        >
          <Bell className="w-4 h-4" />
          <span>{notificationsEnabled ? 'Push Alerts Enabled' : 'Enable Push Alerts'}</span>
        </button>
      </div>

      {/* Delivery Status Banner when push delivery is pending or unsupported */}
      {deliveryCapability.deliveryStatus !== 'delivered' && (
        <div className="bg-amber-50/70 border border-amber-200 rounded-xl px-4 py-2.5 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong className="font-semibold">
              Delivery status ({deliveryCapability.deliveryStatus}):
            </strong>{' '}
            {deliveryCapability.deliveryNote}
          </span>
        </div>
      )}

      {/* Collapsible Safety Note */}
      <details className="bg-blue-50/70 border border-blue-200 rounded-xl px-4 py-2.5 text-xs text-slate-800">
        <summary className="font-semibold text-slate-900 cursor-pointer flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0" />
          <span>Safety Rule: Dismissing an alert never confirms a medication dose</span>
        </summary>
        <p className="mt-1.5 pl-6 text-slate-700">
          Acknowledging or dismissing an alert updates caregiver notification history only. Doses remain unconfirmed until explicitly marked TAKEN. Automated alerts are generated server-side by scheduled Supabase Edge Functions.
        </p>
      </details>

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl w-fit">
        {(
          [
            { id: 'all', label: 'All' },
            { id: 'missed_dose', label: 'Missed doses' },
            { id: 'low_stock', label: 'Medicine refills' },
            { id: 'appointment_reminder', label: 'Appointments' },
            { id: 'unread', label: 'Unread' },
            { id: 'dismissed', label: 'Dismissed' },
          ] as { id: FilterTab; label: string }[]
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              filter === tab.id
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center text-sm text-slate-500">
          No alerts
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100">
          {filtered.map((item) => {
            const isMissed = item.type === 'missed_dose';
            const isLow = item.type === 'low_stock';
            const isUpcoming = item.type === 'upcoming_dose';
            const isDismissed = item.status === 'dismissed';
            const delivery = item.deliveryStatus || deliveryCapability.deliveryStatus;

            return (
              <div
                key={item.id}
                className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  isDismissed ? 'opacity-70 bg-slate-50/40' : ''
                }`}
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      isMissed
                        ? 'bg-red-50 text-red-700'
                        : isLow
                        ? 'bg-amber-50 text-amber-700'
                        : isUpcoming
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-blue-50 text-blue-700'
                    }`}
                  >
                    {isMissed ? (
                      <AlertTriangle className="w-4 h-4" />
                    ) : isLow ? (
                      <Package className="w-4 h-4" />
                    ) : isUpcoming ? (
                      <Clock className="w-4 h-4" />
                    ) : (
                      <Calendar className="w-4 h-4" />
                    )}
                  </div>

                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                      <span
                        className={`font-semibold ${
                          isMissed
                            ? 'text-red-700'
                            : isLow
                            ? 'text-amber-800'
                            : isUpcoming
                            ? 'text-emerald-700'
                            : 'text-blue-700'
                        }`}
                      >
                        {isMissed
                          ? 'Missed Dose'
                          : isLow
                          ? 'Medicine Refill'
                          : isUpcoming
                          ? 'Dose Reminder'
                          : 'Appointment'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">
                        {item.scheduledDate}
                        {item.scheduledTime ? ` ${item.scheduledTime}` : ''}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{item.status}</span>
                      <span aria-hidden="true">·</span>
                      <span
                        className={`capitalize font-medium ${
                          delivery === 'delivered'
                            ? 'text-emerald-700'
                            : delivery === 'pending'
                            ? 'text-amber-700'
                            : 'text-slate-500'
                        }`}
                      >
                        Push: {delivery}
                      </span>
                    </div>

                    <h3 className="text-sm font-bold text-slate-900">{item.title}</h3>
                    <p className="text-xs text-slate-600">{item.message}</p>
                    {item.deliveryNote && delivery !== 'delivered' && (
                      <p className="text-[11px] text-amber-800">{item.deliveryNote}</p>
                    )}
                    {(item.createdAt || item.createdAtIso) && (
                      <p className="text-[11px] text-slate-400">
                        {formatDateTime(item.createdAt, item.createdAtIso, profile.timezone)}
                      </p>
                    )}
                    {isDismissed && item.dismissedAt ? (
                      <p className="text-[11px] text-slate-400">
                        Dismissed {formatDateTime(item.dismissedAt, undefined, profile.timezone)}
                      </p>
                    ) : null}
                  </div>
                </div>

                {!isDismissed && (
                  <div className="flex items-center gap-2 shrink-0">
                    {item.status === 'unread' && (
                      <button
                        type="button"
                        onClick={() => onUpdateStatus(item, 'read')}
                        className="inline-flex items-center gap-1 min-h-[38px] px-3 py-1 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Read</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onUpdateStatus(item, 'dismissed')}
                      className="inline-flex items-center gap-1 min-h-[38px] px-3 py-1 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <BellOff className="w-3.5 h-3.5" />
                      <span>Dismiss</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
