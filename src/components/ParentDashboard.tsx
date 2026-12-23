import { useState } from 'react';
import {
  AlertCircle,
  BellRing,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  LogIn,
  Package,
  Phone,
  Pill,
  Plus,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  ActivityLog,
  AppSection,
  Appointment,
  CareInvite,
  CarePermission,
  CareProfile,
  HealthRecord,
  Medication,
  ScheduledDoseItem,
  UserAccount,
} from '../types/care';
import {
  estimateDaysRemaining,
  formatAppointmentDateTime,
  formatTimestamp,
  formatMealTiming,
  formatTime12Hour,
  getUpcomingMedicationReminders,
  groupScheduleBySlot,
  isLowStock,
} from '../lib/schedule';
import { MedicationImage } from './MedicationImage';
import { FamilyActivityFeed } from './FamilyActivityFeed';

interface ParentDashboardProps {
  isSignedIn: boolean;
  canManageCare: boolean;
  canEditMedications: boolean;
  canViewRecords: boolean;
  userAccount: UserAccount | null;
  profile: CareProfile | null;
  connectedCaregiversCount: number;
  pendingCaregiverRequests: CareInvite[];
  todaySchedule: ScheduledDoseItem[];
  medications: Medication[];
  appointments: Appointment[];
  healthRecords: HealthRecord[];
  activityLogs: ActivityLog[];
  confirmingDoseKeys: string[];
  onSignIn: () => void;
  onOpenConnections: () => void;
  onApproveInvite: (invite: CareInvite, permission: CarePermission) => Promise<void>;
  onRevokeInvite: (invite: CareInvite) => Promise<void>;
  onConfirmTaken: (
    med: Medication,
    scheduledDate: string,
    scheduledTime: string,
    notes?: string,
    status?: 'taken' | 'skipped'
  ) => void;
  onNavigate: (section: AppSection) => void;
}

export function ParentDashboard({
  isSignedIn,
  canManageCare,
  canEditMedications,
  canViewRecords,
  userAccount,
  profile,
  connectedCaregiversCount,
  pendingCaregiverRequests,
  todaySchedule,
  medications,
  appointments,
  healthRecords,
  activityLogs,
  confirmingDoseKeys,
  onSignIn,
  onOpenConnections,
  onApproveInvite,
  onRevokeInvite,
  onConfirmTaken,
  onNavigate,
}: ParentDashboardProps) {
  const [showCompleted, setShowCompleted] = useState(false);

  const completed = todaySchedule.filter((item) => item.status === 'taken');
  const skippedCount = todaySchedule.filter((item) => item.status === 'skipped').length;
  const pendingCount = todaySchedule.filter(
    (item) => item.status === 'due_now' || item.status === 'upcoming'
  ).length;
  const missedCount = todaySchedule.filter((item) => item.status === 'missed').length;

  const groupedSlots = groupScheduleBySlot(todaySchedule);
  const upcomingReminders = getUpcomingMedicationReminders(
    todaySchedule,
    userAccount?.reminderMinutesBefore ?? 15
  );
  const lowStockMeds = medications.filter((m) => isLowStock(m));

  const nextAppointment = appointments
    .filter((a) => a.status === 'upcoming')
    .sort((a, b) => a.appointmentAt.localeCompare(b.appointmentAt))[0];

  const primaryContact =
    healthRecords.find((r) => r.category === 'emergency_contact' && r.isPrimary) ||
    healthRecords.find((r) => r.category === 'emergency_contact');

  const todayFormatted = (() => {
    try {
      return new Date().toLocaleDateString('en-IN', {
        timeZone: profile?.timezone || undefined,
        weekday: 'long',
        month: 'short',
        day: 'numeric',
      });
    } catch {
      return new Date().toLocaleDateString('en-IN', {
        weekday: 'long',
        month: 'short',
        day: 'numeric',
      });
    }
  })();

  // Clean Empty / First-Time Onboarding State when signed out or no Care Profile exists
  if (!isSignedIn || !profile) {
    return (
      <div className="space-y-5">
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-blue-700">{todayFormatted}</p>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mt-0.5">
                Welcome to Tablet Time
              </h1>
              <p className="text-sm text-slate-600 mt-1 max-w-2xl">
                {isSignedIn
                  ? 'Your account is ready. Create a care profile or enter a family invite code above to see your daily schedule.'
                  : 'Sign in or create an account to set up a family care profile, add medications, and confirm daily doses.'}
              </p>
            </div>
            <div className="flex items-center gap-4 bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 shrink-0">
              <div>
                <p className="text-xs text-slate-500">Completed</p>
                <p className="text-xl font-bold text-emerald-700 tabular-nums">0</p>
              </div>
              <div className="h-8 w-px bg-slate-200" aria-hidden="true" />
              <div>
                <p className="text-xs text-slate-500">Pending</p>
                <p className="text-xl font-bold text-slate-900 tabular-nums">0</p>
              </div>
            </div>
          </div>

          <div className="mt-4 pt-4 border-t border-slate-100 flex flex-wrap items-center gap-3">
            {!isSignedIn ? (
              <button
                type="button"
                onClick={onSignIn}
                className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>Sign In to Get Started</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onNavigate('medications')}
                className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Medicine</span>
              </button>
            )}
          </div>
        </section>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <h2 className="text-sm font-bold text-slate-900">Daily Medications</h2>
            <p className="text-sm text-slate-500 mt-1">No medicines added yet.</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <h2 className="text-sm font-bold text-slate-900">Upcoming Appointments</h2>
            <p className="text-sm text-slate-500 mt-1">No upcoming appointments</p>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-4">
            <h2 className="text-sm font-bold text-slate-900">Care Alerts</h2>
            <p className="text-sm text-slate-500 mt-1">No alerts</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Compact Parent Greeting & Live Progress Bar */}
      <section className="bg-gradient-to-r from-blue-50/80 via-white to-emerald-50/60 border border-slate-200 rounded-2xl p-4 sm:p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-blue-700">{todayFormatted}</p>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight mt-0.5">
              Hello, {profile.parentName}
            </h1>
            <p className="text-sm text-slate-600 mt-0.5">
              {todaySchedule.length === 0
                ? 'No medicines added yet for today.'
                : pendingCount > 0
                ? `${pendingCount} pending ${pendingCount === 1 ? 'dose' : 'doses'} scheduled today.`
                : missedCount > 0
                ? `${missedCount} missed ${missedCount === 1 ? 'dose' : 'doses'} reported to your caregiver.`
                : 'All scheduled doses for today are confirmed.'}
            </p>
          </div>

          <div className="flex items-center gap-4 bg-white border border-slate-200 rounded-xl px-4 py-2.5 shrink-0">
            <div>
              <p className="text-[11px] font-medium text-slate-500">Completed</p>
              <p className="text-xl font-bold text-emerald-700 tabular-nums">
                {completed.length}
              </p>
            </div>
            <div className="h-8 w-px bg-slate-200" aria-hidden="true" />
            <div>
              <p className="text-[11px] font-medium text-slate-500">Pending</p>
              <p className="text-xl font-bold text-slate-900 tabular-nums">
                {pendingCount}
              </p>
            </div>
            {skippedCount > 0 && (
              <>
                <div className="h-8 w-px bg-slate-200" aria-hidden="true" />
                <div>
                  <p className="text-[11px] font-medium text-amber-800">Skipped</p>
                  <p className="text-xl font-bold text-amber-800 tabular-nums">
                    {skippedCount}
                  </p>
                </div>
              </>
            )}
            {missedCount > 0 && (
              <>
                <div className="h-8 w-px bg-slate-200" aria-hidden="true" />
                <div>
                  <p className="text-[11px] font-medium text-red-700">Missed</p>
                  <p className="text-xl font-bold text-red-700 tabular-nums">
                    {missedCount}
                  </p>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Logged-in User Profile & Family Circle Quick Bar */}
        <div className="mt-3.5 pt-3 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-3 text-slate-600">
            {userAccount && (
              <span>
                Signed in as{' '}
                <span className="font-semibold text-slate-900">
                  {userAccount.displayName}
                </span>
              </span>
            )}
            <span className="inline-flex items-center gap-1 font-medium text-slate-700">
              <Users className="w-3.5 h-3.5 text-blue-700" />
              <span>
                {connectedCaregiversCount}{' '}
                {connectedCaregiversCount === 1
                  ? 'connected caregiver'
                  : 'connected caregivers'}
              </span>
            </span>
          </div>
          <button
            type="button"
            onClick={onOpenConnections}
            className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5 text-blue-600" />
            <span>
              Family & Invites
              {pendingCaregiverRequests.length > 0
                ? ` (${pendingCaregiverRequests.length} pending)`
                : ''}
            </span>
          </button>
        </div>
      </section>

      {/* Upcoming Medication Reminder & Medicine Stock Warning Banners */}
      {(upcomingReminders.length > 0 || lowStockMeds.length > 0) && (
        <section className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {upcomingReminders.length > 0 && (
            <div className="bg-blue-50/80 border border-blue-200 rounded-2xl p-4 space-y-2">
              <p className="text-xs font-bold text-blue-900 flex items-center gap-1.5">
                <BellRing className="w-4 h-4 text-blue-700 shrink-0" />
                <span>Upcoming Medication Reminder ({upcomingReminders.length})</span>
              </p>
              <div className="space-y-1.5">
                {upcomingReminders.slice(0, 2).map((item) => (
                  <div
                    key={item.key}
                    className="bg-white border border-blue-200 rounded-xl px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {item.medication.name} ({item.medication.dosage})
                      </p>
                      <p className="text-xs text-blue-800 font-mono-tabular">
                        Due at {formatTime12Hour(item.scheduledTime)} ·{' '}
                        {formatMealTiming(item.medication.mealTiming)}
                      </p>
                    </div>
                    {canEditMedications && (
                      <button
                        type="button"
                        onClick={() =>
                          onConfirmTaken(
                            item.medication,
                            item.scheduledDate,
                            item.scheduledTime
                          )
                        }
                        className="min-h-[38px] px-3.5 rounded-lg bg-emerald-700 text-white text-xs font-bold hover:bg-emerald-800 shrink-0 cursor-pointer"
                      >
                        TAKEN
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {lowStockMeds.length > 0 && (
            <div className="bg-amber-50/80 border border-amber-200 rounded-2xl p-4 flex flex-col justify-between gap-2">
              <div className="space-y-1">
                <p className="text-xs font-bold text-amber-900 flex items-center gap-1.5">
                  <Package className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>Medicine Stock Warnings ({lowStockMeds.length})</span>
                </p>
                <div className="space-y-1">
                  {lowStockMeds.slice(0, 3).map((med) => (
                    <p key={med.id} className="text-xs text-amber-950 font-medium">
                      {med.name}: <strong className="font-mono-tabular">{med.stockCount}</strong>{' '}
                      tablets left (~{estimateDaysRemaining(med)}d supply)
                    </p>
                  ))}
                </div>
              </div>
              <div>
                <button
                  type="button"
                  onClick={() => onNavigate('medications')}
                  className="text-xs font-bold text-blue-700 hover:underline cursor-pointer"
                >
                  Open Medications & Refills →
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Pending Family Caregiver Approval Requests */}
      {pendingCaregiverRequests.length > 0 && (
        <section className="bg-amber-50/70 border border-amber-200 rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-amber-950">
              Caregiver Access Requests Waiting for Your Approval ({pendingCaregiverRequests.length})
            </h2>
            <button
              type="button"
              onClick={onOpenConnections}
              className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
            >
              Manage All
            </button>
          </div>
          <div className="space-y-2">
            {pendingCaregiverRequests.map((inv) => (
              <div
                key={inv.code}
                className="bg-white border border-amber-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2.5"
              >
                <div>
                  <p className="text-sm font-bold text-slate-900">
                    {inv.requesterName || 'Family Member'}
                  </p>
                  <p className="text-xs text-slate-600">
                    {inv.relationship || 'Family Caregiver'} · Code {inv.code}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onApproveInvite(inv, 'view')}
                    className="min-h-[36px] px-3 py-1 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
                  >
                    Approve View Only
                  </button>
                  <button
                    type="button"
                    onClick={() => onApproveInvite(inv, 'manage')}
                    className="min-h-[36px] px-3 py-1 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 cursor-pointer"
                  >
                    Approve & Allow Manage
                  </button>
                  <button
                    type="button"
                    onClick={() => onRevokeInvite(inv)}
                    className="min-h-[36px] px-2.5 py-1 rounded-lg border border-red-200 text-xs font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
                  >
                    Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Daily Medication Schedule Grouped by Morning / Afternoon / Evening / Night */}
      <section aria-labelledby="daily-schedule-heading" className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 id="daily-schedule-heading" className="text-lg font-bold text-slate-900">
            Today&apos;s Medication Schedule
          </h2>
          {canManageCare && (
            <button
              type="button"
              onClick={() => onNavigate('medications')}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Medicine</span>
            </button>
          )}
        </div>

        {todaySchedule.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-3">
            <p className="text-base font-semibold text-slate-900">
              No medicines added yet.
            </p>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              Once medicines and daily times are added, they will appear here organized into Morning, Afternoon, Evening, and Night.
            </p>
            {canManageCare && (
              <button
                type="button"
                onClick={() => onNavigate('medications')}
                className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Medicine</span>
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {groupedSlots.map((slot) => (
              <div
                key={slot.id}
                className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3"
              >
                <div className="flex items-baseline justify-between border-b border-slate-100 pb-2">
                  <h3 className="text-base font-bold text-slate-900">{slot.label}</h3>
                  <span className="text-xs text-slate-500 font-mono-tabular">
                    {slot.range}
                  </span>
                </div>

                {slot.items.length === 0 ? (
                  <p className="text-sm text-slate-400 py-2">
                    No doses scheduled for {slot.label.toLowerCase()}.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {slot.items.map((item) => {
                      const isTaken = item.status === 'taken';
                      const isSkipped = item.status === 'skipped';
                      const isMissed = item.status === 'missed';
                      const doseKey = `${item.medication.id}_${item.scheduledDate}_${item.scheduledTime.replace(':', '')}`;
                      const isSubmitting = confirmingDoseKeys.includes(doseKey);

                      return (
                        <article
                          key={item.key}
                          className={`rounded-xl border p-3 flex items-center gap-3.5 ${
                            isTaken
                              ? 'bg-emerald-50/50 border-emerald-200'
                              : isSkipped
                              ? 'bg-amber-50/40 border-amber-200'
                              : isMissed
                              ? 'bg-red-50/50 border-red-200'
                              : 'bg-white border-slate-200'
                          }`}
                        >
                          <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl overflow-hidden bg-slate-50 border border-slate-200 shrink-0">
                            <MedicationImage
                              src={item.medication.photoUrl}
                              alt={item.medication.name}
                              className="w-full h-full"
                            />
                          </div>

                          <div className="flex-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono-tabular">
                              <span
                                className={`font-semibold ${
                                  isTaken
                                    ? 'text-emerald-800'
                                    : isSkipped
                                    ? 'text-amber-800'
                                    : isMissed
                                    ? 'text-red-700'
                                    : 'text-blue-700'
                                }`}
                              >
                                {formatTime12Hour(item.scheduledTime)}
                              </span>
                              <span className="text-slate-300" aria-hidden="true">
                                ·
                              </span>
                              <span className="text-slate-600 font-sans">
                                {formatMealTiming(item.medication.mealTiming)}
                              </span>
                            </div>

                            <h4 className="text-base sm:text-lg font-bold text-slate-900 truncate mt-0.5">
                              {item.medication.name}
                            </h4>
                            <p className="text-sm font-medium text-slate-700">
                              {item.medication.dosage}
                            </p>

                            {item.medication.instructions && !isMissed && (
                              <p className="text-xs text-slate-500 line-clamp-1 mt-0.5">
                                {item.medication.instructions}
                              </p>
                            )}

                            {isMissed && (
                              <p className="text-xs font-medium text-red-700 mt-1 flex items-center gap-1">
                                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                <span>
                                  MISSED · Check with caregiver or doctor before taking late
                                </span>
                              </p>
                            )}
                          </div>

                          <div className="shrink-0">
                            {isTaken ? (
                              <div className="text-right">
                                <span className="inline-flex items-center gap-1 text-xs sm:text-sm font-bold text-emerald-800">
                                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                                  <span>TAKEN</span>
                                </span>
                                <p className="text-[11px] text-emerald-700 font-mono-tabular mt-0.5">
                                  {formatTimestamp(
                                    item.doseLog?.takenAt,
                                    item.doseLog?.takenAtIso,
                                    profile.timezone
                                  )}
                                </p>
                              </div>
                            ) : isSkipped ? (
                              <div className="text-right">
                                <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-800 px-2.5 py-1.5 rounded-lg bg-amber-100/80">
                                  <span>SKIPPED</span>
                                </span>
                                <p className="text-[11px] text-amber-800 font-mono-tabular mt-0.5">
                                  {formatTimestamp(
                                    item.doseLog?.takenAt,
                                    item.doseLog?.takenAtIso,
                                    profile.timezone
                                  )}
                                </p>
                              </div>
                            ) : isMissed ? (
                              <span className="inline-flex items-center gap-1 text-xs font-bold text-red-700 px-2.5 py-1.5 rounded-lg bg-red-100/70">
                                <Clock className="w-3.5 h-3.5" />
                                <span>MISSED</span>
                              </span>
                            ) : canEditMedications ? (
                              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={isSubmitting}
                                  onClick={() =>
                                    onConfirmTaken(
                                      item.medication,
                                      item.scheduledDate,
                                      item.scheduledTime
                                    )
                                  }
                                  className="min-h-[44px] px-4 sm:px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 active:scale-[0.98] disabled:opacity-60 text-white text-sm font-bold tracking-wide inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                                >
                                  <Check className="w-4 h-4 stroke-[2.5]" />
                                  <span>{isSubmitting ? 'Saving...' : 'TAKEN'}</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={isSubmitting}
                                  onClick={() =>
                                    onConfirmTaken(
                                      item.medication,
                                      item.scheduledDate,
                                      item.scheduledTime,
                                      'Marked skipped by parent',
                                      'skipped'
                                    )
                                  }
                                  className="min-h-[36px] sm:min-h-[44px] px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-amber-50 hover:border-amber-300 hover:text-amber-900 disabled:opacity-60 text-xs font-semibold text-slate-600 transition-colors cursor-pointer"
                                >
                                  Skip
                                </button>
                              </div>
                            ) : (
                              <span className="text-xs font-semibold text-slate-500">
                                Scheduled
                              </span>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Collapsible Completed Doses Log */}
      {completed.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowCompleted((v) => !v)}
            className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-slate-50 cursor-pointer"
          >
            <span className="text-sm font-bold text-slate-900">
              Completed Doses Today ({completed.length})
            </span>
            <ChevronDown
              className={`w-4 h-4 text-slate-500 transition-transform ${
                showCompleted ? 'rotate-180' : ''
              }`}
            />
          </button>
          {showCompleted && (
            <div className="px-4 pb-3 divide-y divide-slate-100 border-t border-slate-100">
              {completed.map((item) => (
                <div
                  key={item.key}
                  className="py-2.5 flex items-center justify-between gap-3 text-sm"
                >
                  <div>
                    <span className="font-semibold text-slate-900">
                      {item.medication.name}
                    </span>{' '}
                    <span className="text-slate-500">· {item.medication.dosage}</span>
                  </div>
                  <span className="text-xs font-mono-tabular text-emerald-700 font-semibold">
                    Taken at{' '}
                    {formatTimestamp(
                      item.doseLog?.takenAt,
                      item.doseLog?.takenAtIso,
                      profile.timezone
                    )}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Compact Quick Care Row */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-blue-700 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5" />
              <span>Next Appointment</span>
            </p>
            {nextAppointment ? (
              <p className="text-sm font-bold text-slate-900 truncate mt-1">
                {nextAppointment.doctorName} ·{' '}
                {formatAppointmentDateTime(nextAppointment.appointmentAt, profile.timezone).dateLabel}
              </p>
            ) : (
              <p className="text-sm text-slate-500 mt-1">No upcoming appointments</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => onNavigate('appointments')}
            className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 shrink-0 cursor-pointer"
          >
            View
          </button>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
              <Pill className="w-3.5 h-3.5" />
              <span>Emergency Contact</span>
            </p>
            {primaryContact ? (
              <p className="text-sm font-bold text-slate-900 truncate mt-1">
                {primaryContact.title} · {primaryContact.details}
              </p>
            ) : (
              <p className="text-sm text-slate-500 mt-1">No emergency contacts added yet</p>
            )}
          </div>
          {primaryContact ? (
            <a
              href={`tel:${primaryContact.details.replace(/[^+\d]/g, '')}`}
              className="inline-flex items-center gap-1 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 shrink-0"
            >
              <Phone className="w-3.5 h-3.5" />
              <span>Call</span>
            </a>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate('records')}
              className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 shrink-0 cursor-pointer"
            >
              Health Card
            </button>
          )}
        </div>
      </section>

      {/* Recent Health & Family Activity */}
      <FamilyActivityFeed
        activities={activityLogs}
        canViewRecords={canViewRecords}
        title="Recent Health Activity"
        maxItems={6}
      />
    </div>
  );
}
