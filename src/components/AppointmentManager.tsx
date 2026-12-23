import { useState } from 'react';
import {
  BellRing,
  Calendar,
  Download,
  Edit3,
  ExternalLink,
  FileText,
  MapPin,
  Phone,
  Plus,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Appointment, AppointmentStatus, CareProfile } from '../types/care';
import { DEFAULT_CURRENCY, formatCurrency } from '../lib/locale';
import {
  formatAppointmentDateTime,
  formatReminderLead,
  isAppointmentReminderDue,
} from '../lib/schedule';
import {
  downloadCareFile,
  fetchCareFileBlobUrl,
  isProtectedDocumentPath,
  sanitizeSafeUrl,
  uploadCareFile,
} from '../lib/supabase';

interface AppointmentManagerProps {
  isSignedIn: boolean;
  profile: CareProfile | null;
  appointments: Appointment[];
  canViewAppointments: boolean;
  canManageAppointments: boolean;
  onSaveAppointment: (
    input: Omit<Appointment, 'id' | 'profileId' | 'createdByUid' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<void>;
  onDeleteAppointment: (apptId: string) => Promise<void>;
}

const DEFAULT_APPT = {
  doctorName: '',
  specialty: '',
  hospitalName: '',
  hospitalAddress: '',
  phone: '',
  reason: '',
  appointmentAt: new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 16),
  reminderLeadMinutes: 1440,
  notes: '',
  attachmentUrl: '',
  attachmentName: '',
  consultationFee: '',
  status: 'upcoming' as AppointmentStatus,
};

type ApptFilter = 'all' | 'upcoming' | 'completed' | 'cancelled';

export function AppointmentManager({
  isSignedIn,
  profile,
  appointments,
  canViewAppointments,
  canManageAppointments,
  onSaveAppointment,
  onDeleteAppointment,
}: AppointmentManagerProps) {
  const [statusFilter, setStatusFilter] = useState<ApptFilter>('all');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Appointment | null>(null);
  const [formState, setFormState] = useState(DEFAULT_APPT);
  const [saving, setSaving] = useState(false);
  const [uploadingDoc, setUploadingDoc] = useState(false);
  const [uploadError, setUploadError] = useState('');

  const openCreate = () => {
    setEditing(null);
    setFormState(DEFAULT_APPT);
    setUploadError('');
    setShowForm(true);
  };

  const openEdit = (appt: Appointment) => {
    setEditing(appt);
    setFormState({
      doctorName: appt.doctorName,
      specialty: appt.specialty,
      hospitalName: appt.hospitalName,
      hospitalAddress: appt.hospitalAddress,
      phone: appt.phone,
      reason: appt.reason || '',
      appointmentAt: appt.appointmentAt.slice(0, 16),
      reminderLeadMinutes: appt.reminderLeadMinutes,
      notes: appt.notes,
      attachmentUrl: appt.attachmentUrl || '',
      attachmentName: appt.attachmentName || '',
      consultationFee:
        typeof appt.consultationFee === 'number' && !Number.isNaN(appt.consultationFee)
          ? String(appt.consultationFee)
          : '',
      status: appt.status,
    });
    setUploadError('');
    setShowForm(true);
  };

  const handleAttachmentUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !profile) return;
    setUploadError('');
    setUploadingDoc(true);
    try {
      const uploaded = await uploadCareFile(file, 'appointments', profile.id);
      setFormState((p) => ({
        ...p,
        attachmentUrl: uploaded.url,
        attachmentName: uploaded.name,
      }));
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Unable to upload appointment document.'
      );
    } finally {
      setUploadingDoc(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState.doctorName.trim() || !formState.hospitalName.trim()) return;
    setSaving(true);
    try {
      const parsedFee =
        formState.consultationFee.trim() === '' ? null : Number(formState.consultationFee);
      const safeFee =
        parsedFee !== null && Number.isFinite(parsedFee) && parsedFee >= 0 ? parsedFee : null;
      await onSaveAppointment(
        {
          ...formState,
          consultationFee: safeFee,
          currency: editing?.currency || profile?.defaultCurrency || DEFAULT_CURRENCY,
        },
        editing?.id
      );
      setShowForm(false);
      setEditing(null);
    } finally {
      setSaving(false);
    }
  };

  const filtered = appointments.filter((a) =>
    statusFilter === 'all' ? true : a.status === statusFilter
  );
  const sorted = [...filtered].sort((a, b) =>
    statusFilter === 'completed' || statusFilter === 'cancelled'
      ? b.appointmentAt.localeCompare(a.appointmentAt)
      : a.appointmentAt.localeCompare(b.appointmentAt)
  );

  if (!isSignedIn || !profile) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-2">
        <h1 className="text-xl font-bold text-slate-900">Doctor Appointments</h1>
        <p className="text-sm text-slate-500">No upcoming appointments</p>
      </div>
    );
  }

  if (!canViewAppointments) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-2">
        <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-5 h-5" />
        </div>
        <h1 className="text-xl font-bold text-slate-900">Doctor Appointments</h1>
        <p className="text-sm text-slate-600 max-w-md mx-auto">
          Appointment access is restricted by parent privacy settings. Ask {profile.parentName} to enable View appointments for your account.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Doctor Appointments
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Clinic schedules, visit reasons, documents, and advance reminders for {profile.parentName}.
          </p>
        </div>

        {canManageAppointments ? (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Appointment</span>
          </button>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 bg-slate-100 rounded-xl px-3 py-2">
            <ShieldAlert className="w-3.5 h-3.5 text-blue-700" />
            <span>View-only access · Ask parent for appointment permission</span>
          </span>
        )}
      </div>

      {/* Status Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl w-fit">
        {(
          [
            { id: 'all', label: `All (${appointments.length})` },
            {
              id: 'upcoming',
              label: `Upcoming (${appointments.filter((a) => a.status === 'upcoming').length})`,
            },
            {
              id: 'completed',
              label: `Completed (${appointments.filter((a) => a.status === 'completed').length})`,
            },
            {
              id: 'cancelled',
              label: `Cancelled (${appointments.filter((a) => a.status === 'cancelled').length})`,
            },
          ] as { id: ApptFilter; label: string }[]
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setStatusFilter(tab.id)}
            className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              statusFilter === tab.id
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {showForm && canManageAppointments && (
        <form
          onSubmit={handleSubmit}
          className="bg-white border border-blue-200 rounded-2xl p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-base font-bold text-slate-900">
              {editing ? 'Edit Appointment' : 'Schedule Appointment'}
            </h2>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Doctor Name *
              </label>
              <input
                type="text"
                required
                value={formState.doctorName}
                onChange={(e) => setFormState((p) => ({ ...p, doctorName: e.target.value }))}
                placeholder="Enter doctor name"
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Specialty *
              </label>
              <input
                type="text"
                required
                value={formState.specialty}
                onChange={(e) => setFormState((p) => ({ ...p, specialty: e.target.value }))}
                placeholder="e.g., Cardiology"
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Hospital / Clinic *
              </label>
              <input
                type="text"
                required
                value={formState.hospitalName}
                onChange={(e) => setFormState((p) => ({ ...p, hospitalName: e.target.value }))}
                placeholder="Enter clinic or hospital"
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Date & Time *
              </label>
              <input
                type="datetime-local"
                required
                value={formState.appointmentAt}
                onChange={(e) => setFormState((p) => ({ ...p, appointmentAt: e.target.value }))}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Appointment Reason
              </label>
              <input
                type="text"
                value={formState.reason}
                onChange={(e) => setFormState((p) => ({ ...p, reason: e.target.value }))}
                placeholder="e.g., Quarterly blood pressure follow-up"
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Advance Reminder
              </label>
              <select
                value={formState.reminderLeadMinutes}
                onChange={(e) =>
                  setFormState((p) => ({
                    ...p,
                    reminderLeadMinutes: Number(e.target.value),
                  }))
                }
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm bg-white"
              >
                <option value={120}>2 hours before</option>
                <option value={1440}>1 day before</option>
                <option value={2880}>2 days before</option>
                <option value={10080}>1 week before</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Doctor Contact / Phone
              </label>
              <input
                type="tel"
                value={formState.phone}
                onChange={(e) => setFormState((p) => ({ ...p, phone: e.target.value }))}
                placeholder="Optional phone number"
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Hospital Address
              </label>
              <input
                type="text"
                value={formState.hospitalAddress}
                onChange={(e) => setFormState((p) => ({ ...p, hospitalAddress: e.target.value }))}
                placeholder="Street, Suite, City"
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Consultation Fee ({profile.defaultCurrency || DEFAULT_CURRENCY}, Optional)
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={formState.consultationFee}
                onChange={(e) =>
                  setFormState((p) => ({ ...p, consultationFee: e.target.value }))
                }
                placeholder="e.g., 800.00"
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm font-mono-tabular"
              />
            </div>

            {editing && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Status
                </label>
                <select
                  value={formState.status}
                  onChange={(e) =>
                    setFormState((p) => ({
                      ...p,
                      status: e.target.value as AppointmentStatus,
                    }))
                  }
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="upcoming">Upcoming</option>
                  <option value="completed">Completed</option>
                  <option value="cancelled">Cancelled</option>
                </select>
              </div>
            )}

            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Notes & Instructions
              </label>
              <input
                type="text"
                value={formState.notes}
                onChange={(e) => setFormState((p) => ({ ...p, notes: e.target.value }))}
                placeholder="Fasting instructions, records or reports to bring..."
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Appointment Document (Referral, Slip, or Summary)
              </label>
              <div className="flex flex-wrap items-center gap-2.5">
                <label className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingDoc ? 'Uploading...' : 'Upload Document (JPG, PNG, PDF)'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    onChange={handleAttachmentUpload}
                    className="sr-only"
                  />
                </label>
                {formState.attachmentName && (
                  <div className="flex items-center gap-2 text-xs text-emerald-700 font-medium">
                    <span>Attached: {formState.attachmentName}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setFormState((p) => ({ ...p, attachmentUrl: '', attachmentName: '' }))
                      }
                      className="text-slate-500 hover:text-red-600 cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                )}
              </div>
              {uploadError && <p className="text-xs text-red-700 mt-1">{uploadError}</p>}
            </div>
          </div>

          <div className="flex justify-end gap-2.5 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="min-h-[38px] px-4 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || uploadingDoc}
              className="min-h-[38px] px-5 py-1.5 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save Appointment'}
            </button>
          </div>
        </form>
      )}

      {!showForm && uploadError && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5 text-xs text-red-700 flex items-center justify-between gap-2">
          <span>{uploadError}</span>
          <button
            type="button"
            onClick={() => setUploadError('')}
            className="font-semibold underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {sorted.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center text-sm text-slate-500">
          {statusFilter === 'all'
            ? 'No appointments scheduled yet.'
            : `No ${statusFilter} appointments.`}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {sorted.map((appt) => {
            const fmt = formatAppointmentDateTime(appt.appointmentAt, profile?.timezone);
            const reminderDue = isAppointmentReminderDue(appt, new Date(), profile?.timezone);
            return (
              <article
                key={appt.id}
                className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-blue-700 flex flex-wrap items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 shrink-0" />
                        <span className="tabular-nums">
                          {fmt.dateLabel} · {fmt.timeLabel}
                        </span>
                        {fmt.relativeLabel && <span>· {fmt.relativeLabel}</span>}
                      </p>
                      <h3 className="text-base font-bold text-slate-900 mt-0.5">
                        {appt.doctorName}
                      </h3>
                      <p className="text-xs font-medium text-slate-600">
                        {appt.specialty} · {appt.hospitalName}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <span
                        className={`text-xs font-semibold capitalize ${
                          appt.status === 'completed'
                            ? 'text-emerald-700'
                            : appt.status === 'cancelled'
                            ? 'text-slate-400'
                            : 'text-blue-700'
                        }`}
                      >
                        {appt.status}
                      </span>
                      {reminderDue && (
                        <p className="text-[11px] font-semibold text-amber-800 mt-0.5">
                          Reminder due
                        </p>
                      )}
                    </div>
                  </div>

                  {appt.reason && (
                    <p className="text-xs font-medium text-slate-800">
                      Reason: {appt.reason}
                    </p>
                  )}

                  <div className="space-y-1 text-xs text-slate-600 pt-2 border-t border-slate-100">
                    {appt.hospitalAddress && (
                      <p className="flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{appt.hospitalAddress}</span>
                      </p>
                    )}
                    {appt.phone && (
                      <p className="flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <a
                          href={`tel:${appt.phone.replace(/[^+\d]/g, '')}`}
                          className="text-blue-700 font-medium hover:underline"
                        >
                          {appt.phone}
                        </a>
                      </p>
                    )}
                    <p className="flex items-center gap-1.5">
                      <BellRing className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                      <span>
                        Reminder: {formatReminderLead(appt.reminderLeadMinutes)}
                        {typeof appt.consultationFee === 'number' && appt.consultationFee >= 0
                          ? ` · Fee: ${formatCurrency(
                              appt.consultationFee,
                              appt.currency || profile.defaultCurrency || DEFAULT_CURRENCY
                            )}`
                          : ''}
                      </span>
                    </p>
                  </div>

                  {appt.notes && (
                    <p className="text-xs text-slate-700 bg-slate-50 rounded-xl p-2.5">
                      {appt.notes}
                    </p>
                  )}

                  {appt.attachmentUrl &&
                    (isProtectedDocumentPath(appt.attachmentUrl) ||
                      sanitizeSafeUrl(appt.attachmentUrl)) && (
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      <button
                        type="button"
                        onClick={async () => {
                          const raw = (appt.attachmentUrl || '').trim();
                          const isProtected = isProtectedDocumentPath(raw);
                          const targetUrl = isProtected ? raw : sanitizeSafeUrl(raw);
                          if (!targetUrl) return;
                          if (!isProtected) {
                            window.open(targetUrl, '_blank', 'noopener,noreferrer');
                            return;
                          }
                          try {
                            const { objectUrl } = await fetchCareFileBlobUrl(targetUrl);
                            const link = document.createElement('a');
                            link.href = objectUrl;
                            link.target = '_blank';
                            link.rel = 'noopener noreferrer';
                            document.body.appendChild(link);
                            link.click();
                            link.remove();
                            window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
                          } catch (err) {
                            setUploadError(
                              err instanceof Error
                                ? err.message
                                : 'Unable to open protected appointment document.'
                            );
                          }
                        }}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>{appt.attachmentName || 'View Document'}</span>
                        <ExternalLink className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          downloadCareFile(
                            appt.attachmentUrl!,
                            appt.attachmentName || 'appointment-document'
                          ).catch((err) =>
                            setUploadError(
                              err instanceof Error
                                ? err.message
                                : 'Unable to download document.'
                            )
                          )
                        }
                        className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download</span>
                      </button>
                    </div>
                  )}
                </div>

                {canManageAppointments && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    {appt.status === 'upcoming' ? (
                      <button
                        type="button"
                        onClick={() =>
                          onSaveAppointment(
                            {
                              doctorName: appt.doctorName,
                              specialty: appt.specialty,
                              hospitalName: appt.hospitalName,
                              hospitalAddress: appt.hospitalAddress,
                              phone: appt.phone,
                              reason: appt.reason || '',
                              appointmentAt: appt.appointmentAt,
                              reminderLeadMinutes: appt.reminderLeadMinutes,
                              notes: appt.notes,
                              attachmentUrl: appt.attachmentUrl || '',
                              attachmentName: appt.attachmentName || '',
                              consultationFee: appt.consultationFee ?? null,
                              currency: appt.currency || profile.defaultCurrency || DEFAULT_CURRENCY,
                              status: 'completed',
                            },
                            appt.id
                          )
                        }
                        className="min-h-[34px] px-3 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-xs font-semibold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                      >
                        Mark Completed
                      </button>
                    ) : (
                      <span />
                    )}

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEdit(appt)}
                        className="inline-flex items-center gap-1 min-h-[34px] px-3 py-1 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteAppointment(appt.id)}
                        className="inline-flex items-center gap-1 min-h-[34px] px-3 py-1 rounded-lg border border-slate-200 text-xs font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Delete</span>
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
