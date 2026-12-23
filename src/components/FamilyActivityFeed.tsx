import { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  FileHeart,
  Package,
  Pill,
  Users,
} from 'lucide-react';
import { ActivityLog, ActivityType } from '../types/care';
import { formatDateTime } from '../lib/schedule';

interface FamilyActivityFeedProps {
  activities: ActivityLog[];
  allActivities?: ActivityLog[];
  canViewRecords: boolean;
  showScopeToggle?: boolean;
  title?: string;
  maxItems?: number;
}

type ActivityFilter = 'all' | ActivityType;

export function FamilyActivityFeed({
  activities,
  allActivities,
  canViewRecords,
  showScopeToggle = false,
  title = 'Family Activity Feed',
  maxItems = 8,
}: FamilyActivityFeedProps) {
  const [scope, setScope] = useState<'selected' | 'all_parents'>('selected');
  const [typeFilter, setTypeFilter] = useState<ActivityFilter>('all');

  const sourceList =
    scope === 'all_parents' && allActivities ? allActivities : activities;

  const visibleList = sourceList
    .filter((item) => {
      if (scope === 'selected' && !canViewRecords && item.type === 'record_uploaded') {
        return false;
      }
      if (typeFilter !== 'all' && item.type !== typeFilter) return false;
      return true;
    })
    .slice(0, maxItems);

  const renderIcon = (type: ActivityType) => {
    switch (type) {
      case 'dose_confirmed':
        return <CheckCircle2 className="w-4 h-4 text-emerald-700" />;
      case 'dose_skipped':
        return <Pill className="w-4 h-4 text-slate-500" />;
      case 'dose_missed':
        return <AlertTriangle className="w-4 h-4 text-red-700" />;
      case 'stock_updated':
        return <Package className="w-4 h-4 text-amber-700" />;
      case 'medication_updated':
        return <Pill className="w-4 h-4 text-blue-700" />;
      case 'appointment_updated':
        return <Calendar className="w-4 h-4 text-blue-700" />;
      case 'record_uploaded':
        return <FileHeart className="w-4 h-4 text-emerald-700" />;
      case 'connection_updated':
        return <Users className="w-4 h-4 text-slate-700" />;
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
          <Activity className="w-4 h-4 text-blue-700" />
          <span>{title}</span>
        </h2>

        <div className="flex flex-wrap items-center gap-2">
          {showScopeToggle && allActivities && (
            <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-lg">
              <button
                type="button"
                onClick={() => setScope('selected')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                  scope === 'selected'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                Selected Parent
              </button>
              <button
                type="button"
                onClick={() => setScope('all_parents')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                  scope === 'all_parents'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600'
                }`}
              >
                All Parents
              </button>
            </div>
          )}

          <select
            aria-label="Filter activity type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as ActivityFilter)}
            className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700"
          >
            <option value="all">All events</option>
            <option value="dose_confirmed">Doses confirmed</option>
            <option value="dose_skipped">Doses skipped</option>
            <option value="dose_missed">Missed doses</option>
            <option value="stock_updated">Stock & refills</option>
            <option value="appointment_updated">Appointments</option>
            {canViewRecords && <option value="record_uploaded">Health records</option>}
            <option value="connection_updated">Family access</option>
          </select>
        </div>
      </div>

      {visibleList.length === 0 ? (
        <p className="text-sm text-slate-500 py-2">
          No family activity recorded yet. Dose confirmations, stock refills, appointments, and record updates will appear here.
        </p>
      ) : (
        <div className="divide-y divide-slate-100">
          {visibleList.map((item) => (
            <div
              key={item.id}
              className="py-2.5 flex items-start justify-between gap-3"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="w-7 h-7 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-center shrink-0 mt-0.5">
                  {renderIcon(item.type)}
                </div>
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-medium text-slate-900">
                    {item.description}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    <span className="font-semibold text-slate-700">{item.patientName}</span>
                    {' · '}
                    <span>
                      By {item.actorName} ({item.actorRole})
                    </span>
                  </p>
                </div>
              </div>
              <span className="text-[11px] text-slate-500 font-mono-tabular whitespace-nowrap shrink-0">
                {formatDateTime(item.createdAt, item.createdAtIso)}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
