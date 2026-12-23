import { useState } from 'react';
import {
  AlertTriangle,
  BellOff,
  CheckCircle2,
  Clock,
  Copy,
  FileHeart,
  Lock,
  LogIn,
  Package,
  Plus,
  RefreshCw,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  ActivityLog,
  AppSection,
  Appointment,
  CareInvite,
  CareNotification,
  CarePermission,
  CareProfile,
  HealthRecord,
  Medication,
  ScheduledDoseItem,
  UserAccount,
  UserRole,
} from '../types/care';
import {
  estimateDaysRemaining,
  formatAppointmentDateTime,
  formatTimestamp,
  formatTime12Hour,
  getNextEstimatedRefillDate,
  isLowStock,
} from '../lib/schedule';
import { DerivedProfilePermissions } from '../lib/permissions';
import { detectLocalTimezone, getTimezoneSelectOptions } from '../lib/timezone';
import { FamilyActivityFeed } from './FamilyActivityFeed';

interface CaregiverDashboardProps {
  isSignedIn: boolean;
  userAccount: UserAccount | null;
  canManageCare: boolean;
  permissions: DerivedProfilePermissions;
  profiles: CareProfile[];
  activeProfile: CareProfile | null;
  pendingRequestedInvites: CareInvite[];
  onSelectProfile: (id: string) => void;
  todaySchedule: ScheduledDoseItem[];
  medications: Medication[];
  appointments: Appointment[];
  healthRecords: HealthRecord[];
  notifications: CareNotification[];
  activityLogs: ActivityLog[];
  allActivityLogs: ActivityLog[];
  onSignIn: () => void;
  onOpenConnections: () => void;
  onGenerateInvite: (role: UserRole, permission?: CarePermission) => Promise<string>;
  onCreateProfile: (input: {
    parentName: string;
    age: number;
    relationLabel: string;
    bloodGroup: string;
    gracePeriodMinutes: number;
    timezone?: string;
  }) => Promise<void>;
  onConfirmDoseTaken: (
    med: Medication,
    date: string,
    time: string,
    notes?: string,
    status?: 'taken' | 'skipped'
  ) => void;
  onRefillStock: (med: Medication, addQty: number, notes?: string, cost?: number | null) => void;
  onDismissNotification: (n: CareNotification) => void;
  onNavigate: (section: AppSection) => void;
}

export function CaregiverDashboard({
  isSignedIn,
  userAccount,
  canManageCare,
  permissions,
  profiles,
  activeProfile,
  pendingRequestedInvites,
  onSelectProfile,
  todaySchedule,
  medications,
  appointments,
  healthRecords,
  notifications,
  activityLogs,
  allActivityLogs,
  onSignIn,
  onOpenConnections,
  onGenerateInvite,
  onCreateProfile,
  onConfirmDoseTaken,
  onRefillStock,
  onDismissNotification,
  onNavigate,
}: CaregiverDashboardProps) {
  const [showAddParent, setShowAddParent] = useState(false);
  const [newParentName, setNewParentName] = useState('');
  const [newParentAge, setNewParentAge] = useState('');
  const [newParentRelation, setNewParentRelation] = useState('Mother');
  const [newBloodGroup, setNewBloodGroup] = useState('');
  const [newGrace, setNewGrace] = useState('30');
  const [newTimezone, setNewTimezone] = useState(() => detectLocalTimezone());
  const [generatedCode, setGeneratedCode] = useState<{ code: string; role: UserRole } | null>(null);
  const [copiedCode, setCopiedCode] = useState(false);

  const takenCount = todaySchedule.filter((s) => s.status === 'taken').length;
  const skippedCount = todaySchedule.filter((s) => s.status === 'skipped').length;
  const totalCount = todaySchedule.length;
  const adherencePct = totalCount > 0 ? Math.round((takenCount / totalCount) * 100) : 100;
  const pendingCount = todaySchedule.filter(
    (s) => s.status === 'due_now' || s.status === 'upcoming'
  ).length;
  const missedList = todaySchedule.filter((s) => s.status === 'missed');
  const lowStockMeds = medications.filter((m) => isLowStock(m));
  const upcomingAppts = appointments
    .filter((a) => a.status === 'upcoming')
    .sort((a, b) => a.appointmentAt.localeCompare(b.appointmentAt));
  const activeAlerts = notifications.filter((n) => n.status !== 'dismissed');

  const allergies = healthRecords.filter((r) => r.category === 'allergy');
  const emergencyContact =
    healthRecords.find((r) => r.category === 'emergency_contact' && r.isPrimary) ||
    healthRecords.find((r) => r.category === 'emergency_contact');

  const handleCreateParentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newParentName.trim()) return;
    await onCreateProfile({
      parentName: newParentName,
      age: Number(newParentAge) || 70,
      relationLabel: newParentRelation || 'Parent',
      bloodGroup: newBloodGroup || '',
      gracePeriodMinutes: Number(newGrace) || 30,
      timezone: newTimezone,
    });
    setNewParentName('');
    setNewParentAge('');
    setNewBloodGroup('');
    setShowAddParent(false);
  };

  const handleInvite = async (role: UserRole) => {
    const code = await onGenerateInvite(role);
    if (code) {
      setGeneratedCode({ code, role });
      setCopiedCode(false);
    }
  };

  const handleCopyInvite = () => {
    if (!generatedCode) return;
    navigator.clipboard?.writeText(generatedCode.code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  return (
    <div className="space-y-5">
      {/* Compact Header & Connected Parents Bar */}
      <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              Caregiver Overview
            </h1>
            <p className="text-sm text-slate-600 mt-0.5">
              {isSignedIn && userAccount ? (
                <>
                  Signed in as{' '}
                  <span className="font-semibold text-slate-900">
                    {userAccount.displayName}
                  </span>
                  {activeProfile
                    ? ` · Viewing ${activeProfile.parentName} (${
                        permissions.isEditorCaregiverOnProfile
                          ? 'Care Manager'
                          : 'View Only'
                      })`
                    : ' · Connect with a parent using an invite code or create a profile.'}
                </>
              ) : (
                'Monitor real-time dose confirmations, missed-dose alerts, stock levels, and clinic visits.'
              )}
            </p>
          </div>
          {isSignedIn ? (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onOpenConnections}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-800 text-sm font-semibold hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Users className="w-4 h-4 text-blue-600" />
                <span>Connect Parent</span>
              </button>
              <button
                type="button"
                onClick={() => setShowAddParent((prev) => !prev)}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Parent Profile</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>Sign In</span>
            </button>
          )}
        </div>

        {profiles.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
            <div className="flex flex-wrap items-center gap-2">
              {profiles.map((p) => {
                const selected = p.id === activeProfile?.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onSelectProfile(p.id)}
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-xl border text-xs sm:text-sm font-semibold transition-colors flex items-center gap-1.5 cursor-pointer ${
                      selected
                        ? 'bg-blue-50 border-blue-600 text-blue-800'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Users className="w-3.5 h-3.5 shrink-0" />
                    <span>{p.parentName}</span>
                    <span className="text-xs font-normal text-slate-500">
                      · {p.relationLabel}
                    </span>
                  </button>
                );
              })}
            </div>

            {activeProfile && canManageCare && (
              <div className="flex flex-wrap items-center gap-2">
                {activeProfile.parentUid === '' && (
                  <button
                    type="button"
                    onClick={() => handleInvite('parent')}
                    className="inline-flex items-center gap-1 min-h-[36px] px-3 py-1 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Invite Parent</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleInvite('caregiver')}
                  className="inline-flex items-center gap-1 min-h-[36px] px-3 py-1 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Invite Co-Caregiver</span>
                </button>
              </div>
            )}
          </div>
        )}

        {generatedCode && (
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs sm:text-sm text-blue-950">
              One-time <span className="font-semibold">{generatedCode.role}</span> invite code:{' '}
              <span className="font-mono-tabular font-bold px-2 py-0.5 bg-white rounded border border-blue-200">
                {generatedCode.code}
              </span>
            </div>
            <button
              type="button"
              onClick={handleCopyInvite}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{copiedCode ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        )}

        {showAddParent && isSignedIn && (
          <form
            onSubmit={handleCreateParentSubmit}
            className="bg-slate-50 border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3"
          >
            <div className="lg:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Parent Full Name
              </label>
              <input
                type="text"
                required
                value={newParentName}
                onChange={(e) => setNewParentName(e.target.value)}
                placeholder="Enter parent name"
                className="w-full min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Relationship
              </label>
              <input
                type="text"
                value={newParentRelation}
                onChange={(e) => setNewParentRelation(e.target.value)}
                placeholder="Mother / Father"
                className="w-full min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Age
              </label>
              <input
                type="number"
                min={1}
                max={120}
                value={newParentAge}
                onChange={(e) => setNewParentAge(e.target.value)}
                placeholder="70"
                className="w-full min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Grace (min)
              </label>
              <input
                type="number"
                min={5}
                max={240}
                value={newGrace}
                onChange={(e) => setNewGrace(e.target.value)}
                className="w-full min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Timezone
              </label>
              <select
                value={newTimezone}
                onChange={(e) => setNewTimezone(e.target.value)}
                className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-300 bg-white text-xs"
              >
                {getTimezoneSelectOptions(newTimezone).map((tz) => (
                  <option key={tz.value} value={tz.value}>
                    {tz.value}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end gap-2">
              <button
                type="submit"
                className="flex-1 min-h-[38px] px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 cursor-pointer"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setShowAddParent(false)}
                className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-700 cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Compact 4-Column KPI Strip with Adherence % */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Medication Adherence</p>
          <p className="text-2xl font-bold text-emerald-700 tabular-nums mt-0.5">
            {totalCount > 0 ? `${adherencePct}%` : '—'}
          </p>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {takenCount}/{totalCount} taken · {pendingCount} pending
            {skippedCount > 0 ? ` · ${skippedCount} skipped` : ''}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Missed Doses</p>
          <p
            className={`text-2xl font-bold tabular-nums mt-0.5 ${
              missedList.length > 0 ? 'text-red-700' : 'text-slate-900'
            }`}
          >
            {missedList.length}
          </p>
          <p className="text-xs text-slate-500 mt-0.5">
            {activeProfile
              ? `Grace ${activeProfile.gracePeriodMinutes} min`
              : 'No active profile'}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Low Stock</p>
          <p
            className={`text-2xl font-bold tabular-nums mt-0.5 ${
              lowStockMeds.length > 0 ? 'text-amber-700' : 'text-slate-900'
            }`}
          >
            {lowStockMeds.length}
          </p>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {medications.length} medicines tracked
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <p className="text-xs font-medium text-slate-500">Appointments</p>
          <p className="text-2xl font-bold text-blue-700 tabular-nums mt-0.5">
            {permissions.canViewAppointments ? upcomingAppts.length : '—'}
          </p>
          <p className="text-xs text-slate-500 mt-0.5 truncate">
            {!permissions.canViewAppointments
              ? 'Restricted'
              : upcomingAppts[0]
              ? formatAppointmentDateTime(upcomingAppts[0].appointmentAt, activeProfile?.timezone).dateLabel
              : 'No upcoming appointments'}
          </p>
        </div>
      </section>

      {pendingRequestedInvites.length > 0 && (
        <section className="bg-amber-50/70 border border-amber-200 rounded-2xl p-3.5 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
          <span>
            Pending approval from parent:{' '}
            <span className="font-semibold">
              {pendingRequestedInvites.map((inv) => inv.parentName).join(', ')}
            </span>
          </span>
          <button
            type="button"
            onClick={onOpenConnections}
            className="font-semibold text-blue-700 hover:underline cursor-pointer"
          >
            View Requests
          </button>
        </section>
      )}

      {!activeProfile ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-3">
          <h2 className="text-lg font-bold text-slate-900">
            {isSignedIn ? 'Connect With a Parent or Create a Profile' : 'Sign In to Manage Medications'}
          </h2>
          <p className="text-sm text-slate-600 max-w-md mx-auto">
            {isSignedIn
              ? 'Enter a parent invitation code via Connect Parent or add a care profile above to start monitoring medications and missed-dose alerts.'
              : 'Every new Tablet Time account starts clean. Sign in to connect with parents and manage real medications.'}
          </p>
          {isSignedIn ? (
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={onOpenConnections}
                className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 bg-white text-slate-800 text-sm font-semibold hover:bg-slate-50 cursor-pointer"
              >
                <Users className="w-4 h-4 text-blue-600" />
                <span>Enter Invite Code</span>
              </button>
              <button
                type="button"
                onClick={() => setShowAddParent(true)}
                className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Parent Profile</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={onSignIn}
              className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>Sign In / Register</span>
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Alerts Strip */}
          <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                Alerts ({activeAlerts.length})
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('notifications')}
                className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
              >
                Alert History
              </button>
            </div>

            {activeAlerts.length === 0 ? (
              <p className="text-sm text-slate-500">No alerts</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {activeAlerts.slice(0, 4).map((alert) => {
                  const isMissed = alert.type === 'missed_dose';
                  return (
                    <div
                      key={alert.id}
                      className={`rounded-xl border p-3.5 flex items-start justify-between gap-3 ${
                        isMissed
                          ? 'bg-red-50/70 border-red-200'
                          : 'bg-amber-50/70 border-amber-200'
                      }`}
                    >
                      <div className="space-y-0.5 min-w-0">
                        <p
                          className={`text-xs font-bold flex items-center gap-1.5 ${
                            isMissed ? 'text-red-800' : 'text-amber-800'
                          }`}
                        >
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{alert.title}</span>
                        </p>
                        <p className="text-xs text-slate-700">{alert.message}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDismissNotification(alert)}
                        className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 shrink-0 cursor-pointer"
                      >
                        <BellOff className="w-3 h-3" />
                        <span>Dismiss</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Compact Status Table & Stock Levels */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <section className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-base font-bold text-slate-900">
                  Today&apos;s Medication Status
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('medications')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Manage Medicines</span>
                </button>
              </div>

              {!permissions.canViewSchedules ? (
                <p className="text-sm text-slate-500 py-4 flex items-center gap-2">
                  <Lock className="w-4 h-4" />
                  <span>Schedule viewing is restricted by the parent.</span>
                </p>
              ) : todaySchedule.length === 0 ? (
                <div className="py-5 text-center space-y-2">
                  <p className="text-sm text-slate-500">No medicines added yet.</p>
                  {permissions.canEditMedications && (
                    <button
                      type="button"
                      onClick={() => onNavigate('medications')}
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-1.5 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Medicine</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                        <th className="py-2 pr-3">Time</th>
                        <th className="py-2 pr-3">Medicine</th>
                        <th className="py-2 pr-3">Slot</th>
                        <th className="py-2 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {todaySchedule.map((item) => (
                        <tr key={item.key} className="hover:bg-slate-50/70">
                          <td className="py-2.5 pr-3 font-mono-tabular font-semibold text-slate-800 whitespace-nowrap">
                            {formatTime12Hour(item.scheduledTime)}
                          </td>
                          <td className="py-2.5 pr-3">
                            <p className="font-semibold text-slate-900">
                              {item.medication.name}
                            </p>
                            <p className="text-xs text-slate-500">{item.medication.dosage}</p>
                          </td>
                          <td className="py-2.5 pr-3 text-xs text-slate-600 capitalize whitespace-nowrap">
                            {item.timeSlot}
                          </td>
                          <td className="py-2.5 text-right whitespace-nowrap">
                            {item.status === 'taken' ? (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>
                                  Taken{' '}
                                  {formatTimestamp(
                                    item.doseLog?.takenAt,
                                    item.doseLog?.takenAtIso,
                                    activeProfile.timezone
                                  )}
                                </span>
                              </span>
                            ) : item.status === 'skipped' ? (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800">
                                <span>
                                  Skipped{' '}
                                  {formatTimestamp(
                                    item.doseLog?.takenAt,
                                    item.doseLog?.takenAtIso,
                                    activeProfile.timezone
                                  )}
                                </span>
                              </span>
                            ) : item.status === 'missed' ? (
                              <span className="inline-flex items-center gap-1 text-xs font-bold text-red-700">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                <span>MISSED ({item.minutesPastDue}m late)</span>
                              </span>
                            ) : permissions.canEditMedications ? (
                              <div className="inline-flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    onConfirmDoseTaken(
                                      item.medication,
                                      item.scheduledDate,
                                      item.scheduledTime,
                                      'Confirmed by caregiver'
                                    )
                                  }
                                  className="inline-flex items-center gap-1 min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-emerald-50 hover:text-emerald-800 hover:border-emerald-300 cursor-pointer"
                                >
                                  <Clock className="w-3 h-3" />
                                  <span>{item.status === 'due_now' ? 'Due · Mark Taken' : 'Pending'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onConfirmDoseTaken(
                                      item.medication,
                                      item.scheduledDate,
                                      item.scheduledTime,
                                      'Marked skipped by caregiver',
                                      'skipped'
                                    )
                                  }
                                  className="min-h-[32px] px-2 py-1 rounded-lg border border-slate-200 text-xs font-semibold text-slate-500 hover:bg-amber-50 hover:text-amber-900 hover:border-amber-300 cursor-pointer"
                                >
                                  Skip
                                </button>
                              </div>
                            ) : (
                              <span className="text-xs text-slate-500">Scheduled</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Stock Levels & Refill Warnings */}
            <section className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900">
                  Medicine Stock & Refills
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('medications')}
                  className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                >
                  Refill Log
                </button>
              </div>
              {medications.length === 0 ? (
                <p className="text-sm text-slate-500 py-4">No medicines added yet.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {medications.map((med) => {
                    const low = isLowStock(med);
                    const days = estimateDaysRemaining(med);
                    const nextRefill = getNextEstimatedRefillDate(
                      med,
                      new Date(),
                      activeProfile?.timezone
                    );
                    return (
                      <div
                        key={med.id}
                        className="py-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">
                            {med.name}
                          </p>
                          <p
                            className={`text-xs tabular-nums ${
                              low ? 'text-amber-800 font-semibold' : 'text-slate-500'
                            }`}
                          >
                            <Package className="w-3 h-3 inline mr-1 -mt-0.5" />
                            {med.stockCount} left · ~{days}d supply
                            {nextRefill ? ` · Refill ${nextRefill}` : ''}
                          </p>
                        </div>
                        {permissions.canEditMedications && (
                          <button
                            type="button"
                            onClick={() => onRefillStock(med, 30, 'Quick +30 caregiver refill')}
                            className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 shrink-0 cursor-pointer"
                          >
                            <RefreshCw className="w-3 h-3 text-blue-600" />
                            <span>+30</span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Upcoming Appointments & Authorized Health Records Summary */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900">
                  Upcoming Appointments
                </h2>
                {permissions.canViewAppointments && (
                  <button
                    type="button"
                    onClick={() => onNavigate('appointments')}
                    className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    {permissions.canManageAppointments ? 'Manage' : 'View'}
                  </button>
                )}
              </div>
              {!permissions.canViewAppointments ? (
                <p className="text-xs text-slate-500 flex items-center gap-1.5 py-2">
                  <Lock className="w-3.5 h-3.5" />
                  <span>Appointments access is restricted by parent privacy settings.</span>
                </p>
              ) : upcomingAppts.length === 0 ? (
                <p className="text-sm text-slate-500">No upcoming appointments</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {upcomingAppts.slice(0, 3).map((appt) => {
                    const fmt = formatAppointmentDateTime(appt.appointmentAt, activeProfile.timezone);
                    return (
                      <div key={appt.id} className="py-2 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">
                            {appt.doctorName} · {appt.specialty}
                          </p>
                          <p className="text-xs text-slate-500 truncate">{appt.hospitalName}</p>
                        </div>
                        <span className="text-xs font-semibold text-blue-700 tabular-nums shrink-0">
                          {fmt.dateLabel}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-1.5">
                  <FileHeart className="w-4 h-4 text-emerald-700" />
                  <span>Authorized Health Records</span>
                </h2>
                {permissions.canViewRecords && (
                  <button
                    type="button"
                    onClick={() => onNavigate('records')}
                    className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                  >
                    Open Vault
                  </button>
                )}
              </div>

              {!permissions.canViewRecords ? (
                <p className="text-xs text-slate-500 flex items-center gap-1.5 py-2">
                  <Lock className="w-3.5 h-3.5" />
                  <span>Health records access is restricted by parent privacy settings.</span>
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                  <div className="bg-slate-50 rounded-xl p-2.5">
                    <p className="text-slate-500 font-medium">Blood Group</p>
                    <p className="text-sm font-bold text-slate-900 font-mono-tabular mt-0.5">
                      {activeProfile.bloodGroup || 'Not set'}
                    </p>
                  </div>
                  <div className="bg-slate-50 rounded-xl p-2.5">
                    <p className="text-slate-500 font-medium">Allergies</p>
                    <p className="text-sm font-bold text-slate-900 truncate mt-0.5">
                      {allergies.length > 0
                        ? allergies.map((a) => a.title).join(', ')
                        : 'None listed'}
                    </p>
                  </div>
                  <div className="bg-slate-50 rounded-xl p-2.5">
                    <p className="text-slate-500 font-medium">Emergency</p>
                    <p className="text-sm font-bold text-slate-900 truncate mt-0.5">
                      {emergencyContact ? emergencyContact.title : 'Not set'}
                    </p>
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* Shared Family Activity Feed */}
          <FamilyActivityFeed
            activities={activityLogs}
            allActivities={allActivityLogs}
            canViewRecords={permissions.canViewRecords}
            showScopeToggle={profiles.length > 1}
            title="Shared Family Activity"
            maxItems={8}
          />
        </>
      )}
    </div>
  );
}
