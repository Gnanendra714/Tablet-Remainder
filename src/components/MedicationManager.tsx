import { useState } from 'react';
import {
  CalendarRange,
  CheckCircle2,
  Clock,
  Edit3,
  History,
  Lock,
  Package,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  CareProfile,
  MealTiming,
  Medication,
  MedicationForm,
  MedicationFrequency,
  RefillLog,
  ScheduledDoseItem,
} from '../types/care';
import {
  estimateDaysRemaining,
  formatDateTime,
  formatFrequency,
  formatMealTiming,
  formatTime12Hour,
  getNextEstimatedRefillDate,
  getNextScheduledTime,
  getTodayDateString,
  groupScheduleBySlot,
  isLowStock,
} from '../lib/schedule';
import { DEFAULT_CURRENCY, formatCurrency } from '../lib/locale';
import { uploadCareFile } from '../lib/supabase';
import { MedicationImage } from './MedicationImage';

const WEEKDAY_CHIPS: Array<{ iso: number; label: string }> = [
  { iso: 1, label: 'Mon' },
  { iso: 2, label: 'Tue' },
  { iso: 3, label: 'Wed' },
  { iso: 4, label: 'Thu' },
  { iso: 5, label: 'Fri' },
  { iso: 6, label: 'Sat' },
  { iso: 7, label: 'Sun' },
];

interface MedicationManagerProps {
  isSignedIn: boolean;
  profile: CareProfile | null;
  medications: Medication[];
  refillLogs: RefillLog[];
  todaySchedule: ScheduledDoseItem[];
  canViewSchedules: boolean;
  canEditMedications: boolean;
  onSignIn: () => void;
  onSaveMedication: (
    input: Omit<Medication, 'id' | 'profileId' | 'createdByUid' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<void>;
  onRefillStock: (
    med: Medication,
    addQty: number,
    notes?: string,
    cost?: number | null
  ) => Promise<void>;
  onDeleteMedication: (medId: string, medName: string) => Promise<void>;
  onNavigateDashboard: () => void;
}

function getDefaultTimesForFrequency(freq: MedicationFrequency): string[] {
  switch (freq) {
    case 'once_daily':
      return ['08:00'];
    case 'twice_daily':
      return ['08:00', '20:00'];
    case 'three_times_daily':
      return ['08:00', '14:00', '20:00'];
    default:
      return ['08:00'];
  }
}

export function MedicationManager({
  isSignedIn,
  profile,
  medications,
  refillLogs,
  todaySchedule,
  canViewSchedules,
  canEditMedications,
  onSignIn,
  onSaveMedication,
  onRefillStock,
  onDeleteMedication,
  onNavigateDashboard,
}: MedicationManagerProps) {
  const [activeTab, setActiveTab] = useState<'list' | 'schedule' | 'refills'>('list');
  const [editingMed, setEditingMed] = useState<Medication | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [refillTargetMed, setRefillTargetMed] = useState<Medication | null>(null);
  const [refillQtyInput, setRefillQtyInput] = useState(30);
  const [refillCostInput, setRefillCostInput] = useState('');
  const [refillNoteInput, setRefillNoteInput] = useState('');

  const [formState, setFormState] = useState({
    name: '',
    dosage: '',
    form: 'tablet' as MedicationForm,
    mealTiming: 'after_meal' as MealTiming,
    instructions: '',
    photoUrl: '',
    frequency: 'once_daily' as MedicationFrequency,
    times: ['08:00'],
    daysOfWeek: [1, 2, 3, 4, 5, 6, 7] as number[],
    startDate: getTodayDateString(),
    endDate: '',
    stockCount: 30,
    initialQuantity: 30,
    lowStockThreshold: 7,
    estimatedCost: '',
    lastRefillDate: getTodayDateString(),
    gracePeriodMinutes: 30,
    refillReminderEnabled: true,
    active: true,
  });

  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [newTimeInput, setNewTimeInput] = useState('21:00');
  const [saving, setSaving] = useState(false);

  const openCreateForm = () => {
    setEditingMed(null);
    setFormState({
      name: '',
      dosage: '',
      form: 'tablet',
      mealTiming: 'after_meal',
      instructions: '',
      photoUrl: '',
      frequency: 'once_daily',
      times: ['08:00'],
      daysOfWeek: [1, 2, 3, 4, 5, 6, 7],
      startDate: getTodayDateString(),
      endDate: '',
      stockCount: 30,
      initialQuantity: 30,
      lowStockThreshold: 7,
      estimatedCost: '',
      lastRefillDate: getTodayDateString(),
      gracePeriodMinutes: profile?.gracePeriodMinutes || 30,
      refillReminderEnabled: true,
      active: true,
    });
    setUploadError('');
    setShowForm(true);
  };

  const openEditForm = (med: Medication) => {
    setEditingMed(med);
    const inferredFreq: MedicationFrequency =
      med.frequency ||
      (med.times.length === 1
        ? 'once_daily'
        : med.times.length === 2
        ? 'twice_daily'
        : med.times.length === 3
        ? 'three_times_daily'
        : 'custom');

    setFormState({
      name: med.name,
      dosage: med.dosage,
      form: med.form,
      mealTiming: med.mealTiming,
      instructions: med.instructions,
      photoUrl: med.photoUrl,
      frequency: inferredFreq,
      times: [...med.times],
      daysOfWeek:
        Array.isArray(med.daysOfWeek) && med.daysOfWeek.length > 0
          ? [...med.daysOfWeek]
          : [1, 2, 3, 4, 5, 6, 7],
      startDate: med.startDate || getTodayDateString(),
      endDate: med.endDate || '',
      stockCount: med.stockCount,
      initialQuantity: med.initialQuantity ?? med.stockCount,
      lowStockThreshold: med.lowStockThreshold,
      estimatedCost:
        typeof med.estimatedCost === 'number' && !Number.isNaN(med.estimatedCost)
          ? String(med.estimatedCost)
          : '',
      lastRefillDate: med.lastRefillDate || med.startDate || getTodayDateString(),
      gracePeriodMinutes: med.gracePeriodMinutes,
      refillReminderEnabled: med.refillReminderEnabled,
      active: med.active,
    });
    setUploadError('');
    setShowForm(true);
  };

  const handleFrequencyChange = (nextFreq: MedicationFrequency) => {
    setFormState((prev) => ({
      ...prev,
      frequency: nextFreq,
      times:
        nextFreq === 'custom'
          ? prev.times
          : getDefaultTimesForFrequency(nextFreq),
    }));
  };

  const handleTimeChange = (idx: number, val: string) => {
    if (!val) return;
    setFormState((prev) => {
      const copy = [...prev.times];
      copy[idx] = val;
      return { ...prev, times: copy };
    });
  };

  const addCustomTime = () => {
    if (!newTimeInput || formState.times.includes(newTimeInput) || formState.times.length >= 6) {
      return;
    }
    setFormState((prev) => ({
      ...prev,
      frequency: 'custom',
      times: [...prev.times, newTimeInput].sort(),
    }));
  };

  const removeCustomTime = (timeToRemove: string) => {
    if (formState.times.length <= 1) return;
    setFormState((prev) => ({
      ...prev,
      frequency: 'custom',
      times: prev.times.filter((t) => t !== timeToRemove),
    }));
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !profile) return;
    setUploadError('');
    setUploadingPhoto(true);
    try {
      const uploaded = await uploadCareFile(file, 'medications', profile.id);
      setFormState((prev) => ({ ...prev, photoUrl: uploaded.url }));
    } catch (err) {
      setUploadError(
        err instanceof Error
          ? err.message
          : 'Failed to upload medicine photograph to private Supabase Storage.'
      );
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState.name.trim() || !formState.dosage.trim() || formState.times.length === 0) return;
    setSaving(true);
    try {
      const uniqueSortedTimes = Array.from(new Set(formState.times)).sort();
      const uniqueSortedDays = Array.from(new Set(formState.daysOfWeek)).sort((a, b) => a - b);
      const parsedCost = formState.estimatedCost.trim() === '' ? null : Number(formState.estimatedCost);
      const safeEstimatedCost =
        parsedCost !== null && Number.isFinite(parsedCost) && parsedCost >= 0 ? parsedCost : null;
      await onSaveMedication(
        {
          ...formState,
          daysOfWeek: uniqueSortedDays.length > 0 ? uniqueSortedDays : [1, 2, 3, 4, 5, 6, 7],
          estimatedCost: safeEstimatedCost,
          currency: editingMed?.currency || profile?.defaultCurrency || DEFAULT_CURRENCY,
          initialQuantity: editingMed
            ? formState.initialQuantity
            : formState.stockCount,
          times: uniqueSortedTimes,
        },
        editingMed?.id
      );
      setShowForm(false);
      setEditingMed(null);
    } finally {
      setSaving(false);
    }
  };

  const toggleWeekday = (iso: number) => {
    setFormState((prev) => {
      const exists = prev.daysOfWeek.includes(iso);
      if (exists && prev.daysOfWeek.length <= 1) return prev;
      return {
        ...prev,
        daysOfWeek: exists
          ? prev.daysOfWeek.filter((d) => d !== iso)
          : [...prev.daysOfWeek, iso].sort((a, b) => a - b),
      };
    });
  };

  const handleRefillSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refillTargetMed || refillQtyInput <= 0) return;
    const parsedRefillCost =
      refillCostInput.trim() === '' ? null : Number(refillCostInput);
    const safeRefillCost =
      parsedRefillCost !== null && Number.isFinite(parsedRefillCost) && parsedRefillCost >= 0
        ? parsedRefillCost
        : null;
    await onRefillStock(refillTargetMed, refillQtyInput, refillNoteInput, safeRefillCost);
    setRefillTargetMed(null);
    setRefillNoteInput('');
    setRefillCostInput('');
    setRefillQtyInput(30);
  };

  const groupedSchedule = groupScheduleBySlot(todaySchedule);

  if (!isSignedIn) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-3">
        <h1 className="text-xl font-bold text-slate-900">Medications & Schedules</h1>
        <p className="text-sm text-slate-600 max-w-md mx-auto">
          No medicines added yet. Sign in to add medications, upload photographs, and configure schedules.
        </p>
        <button
          type="button"
          onClick={onSignIn}
          className="inline-flex items-center gap-2 min-h-[42px] px-5 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 cursor-pointer"
        >
          Sign In to Continue
        </button>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-3">
        <h1 className="text-xl font-bold text-slate-900">Medications & Schedules</h1>
        <p className="text-sm text-slate-600 max-w-md mx-auto">
          Create or join a Care Profile on the Dashboard before adding medicines.
        </p>
        <button
          type="button"
          onClick={onNavigateDashboard}
          className="inline-flex items-center gap-2 min-h-[42px] px-5 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 cursor-pointer"
        >
          Go to Dashboard
        </button>
      </div>
    );
  }

  if (!canViewSchedules) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-600 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h1 className="text-xl font-bold text-slate-900">Medication Schedules Restricted</h1>
        <p className="text-sm text-slate-600 max-w-md mx-auto">
          The parent has disabled schedule viewing for your connection. Ask the parent to grant &quot;View schedules&quot; permission in Settings.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Compact Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Medication & Refill Management
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Prescriptions, daily schedules, tablet stock, and refill history for {profile.parentName}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center p-0.5 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab('list')}
              className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'list'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Medicines ({medications.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('schedule')}
              className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'schedule'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Schedule ({todaySchedule.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('refills')}
              className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                activeTab === 'refills'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Refill History ({refillLogs.length})
            </button>
          </div>

          {canEditMedications ? (
            <button
              type="button"
              onClick={openCreateForm}
              className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Add Medicine</span>
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 bg-slate-100 rounded-xl px-3 py-2">
              <ShieldAlert className="w-3.5 h-3.5 text-blue-700" />
              <span>View-only · Ask parent for edit medications permission</span>
            </span>
          )}
        </div>
      </div>

      {/* Add / Edit Medicine Form */}
      {showForm && canEditMedications && (
        <form
          onSubmit={handleSubmit}
          className="bg-white border border-blue-200 rounded-2xl p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              {editingMed ? `Edit ${editingMed.name}` : 'Add Medicine'}
            </h2>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 hover:bg-slate-50 cursor-pointer"
              aria-label="Close form"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-3 space-y-2.5">
              <label className="block text-xs font-semibold text-slate-700">
                Medicine Photograph
              </label>
              <div className="aspect-[4/3] max-h-40 rounded-xl overflow-hidden border border-slate-200 bg-slate-50">
                <MedicationImage
                  src={formState.photoUrl}
                  alt={formState.name || 'Medicine photo'}
                  className="w-full h-full"
                />
              </div>

              <div className="flex items-center gap-2">
                <label className="flex-1 flex items-center justify-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingPhoto ? 'Uploading...' : 'Upload Photo'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handlePhotoUpload}
                    className="sr-only"
                  />
                </label>
                {formState.photoUrl && (
                  <button
                    type="button"
                    onClick={() => setFormState((p) => ({ ...p, photoUrl: '' }))}
                    className="min-h-[38px] px-2.5 rounded-xl border border-slate-200 text-xs text-slate-600 hover:bg-slate-50 cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
              {uploadError && <p className="text-xs text-red-700">{uploadError}</p>}
            </div>

            <div className="lg:col-span-9 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Medicine Name *
                </label>
                <input
                  type="text"
                  required
                  value={formState.name}
                  onChange={(e) => setFormState((p) => ({ ...p, name: e.target.value }))}
                  placeholder="Enter medicine name"
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Dosage *
                </label>
                <input
                  type="text"
                  required
                  value={formState.dosage}
                  onChange={(e) => setFormState((p) => ({ ...p, dosage: e.target.value }))}
                  placeholder="e.g., 5 mg · 1 tablet"
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Form & Meal Timing
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={formState.form}
                    onChange={(e) =>
                      setFormState((p) => ({ ...p, form: e.target.value as MedicationForm }))
                    }
                    className="min-h-[40px] px-2.5 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    <option value="tablet">Tablet</option>
                    <option value="capsule">Capsule</option>
                    <option value="liquid">Liquid</option>
                    <option value="injection">Injection</option>
                    <option value="drops">Drops</option>
                  </select>
                  <select
                    value={formState.mealTiming}
                    onChange={(e) =>
                      setFormState((p) => ({ ...p, mealTiming: e.target.value as MealTiming }))
                    }
                    className="min-h-[40px] px-2.5 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    <option value="before_meal">Before meal</option>
                    <option value="with_meal">With meal</option>
                    <option value="after_meal">After meal</option>
                    <option value="anytime">Anytime</option>
                  </select>
                </div>
              </div>

              <div className="sm:col-span-2 lg:col-span-3">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Instructions
                </label>
                <input
                  type="text"
                  value={formState.instructions}
                  onChange={(e) => setFormState((p) => ({ ...p, instructions: e.target.value }))}
                  placeholder="e.g., Take with a full glass of water"
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Frequency
                </label>
                <select
                  value={formState.frequency}
                  onChange={(e) => handleFrequencyChange(e.target.value as MedicationFrequency)}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="once_daily">Once daily</option>
                  <option value="twice_daily">Twice daily</option>
                  <option value="three_times_daily">Three times daily</option>
                  <option value="custom">Custom times</option>
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Scheduled Medication Times
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {formState.times.map((t, index) => (
                    <div key={`${t}-${index}`} className="inline-flex items-center gap-1">
                      <input
                        type="time"
                        value={t}
                        onChange={(e) => handleTimeChange(index, e.target.value)}
                        className="min-h-[38px] px-2.5 rounded-lg border border-slate-300 text-xs font-mono-tabular bg-white"
                      />
                      {formState.times.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeCustomTime(t)}
                          className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                          aria-label={`Remove time ${t}`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                  {formState.times.length < 6 && (
                    <div className="inline-flex items-center gap-1">
                      <input
                        type="time"
                        value={newTimeInput}
                        onChange={(e) => setNewTimeInput(e.target.value)}
                        className="min-h-[38px] px-2 rounded-lg border border-slate-200 text-xs bg-slate-50"
                      />
                      <button
                        type="button"
                        onClick={addCustomTime}
                        className="min-h-[38px] px-2.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        + Time
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Start Date
                </label>
                <input
                  type="date"
                  required
                  value={formState.startDate}
                  onChange={(e) => setFormState((p) => ({ ...p, startDate: e.target.value }))}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  End Date (Optional)
                </label>
                <input
                  type="date"
                  value={formState.endDate}
                  onChange={(e) => setFormState((p) => ({ ...p, endDate: e.target.value }))}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Grace Period (Minutes)
                </label>
                <input
                  type="number"
                  min={5}
                  max={240}
                  value={formState.gracePeriodMinutes}
                  onChange={(e) =>
                    setFormState((p) => ({
                      ...p,
                      gracePeriodMinutes: Number(e.target.value) || 30,
                    }))
                  }
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Current Tablet Quantity
                </label>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  value={formState.stockCount}
                  onChange={(e) =>
                    setFormState((p) => ({ ...p, stockCount: Number(e.target.value) || 0 }))
                  }
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div className="sm:col-span-2 lg:col-span-3">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Days of Week
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                  {WEEKDAY_CHIPS.map((day) => {
                    const active = formState.daysOfWeek.includes(day.iso);
                    return (
                      <button
                        key={day.iso}
                        type="button"
                        onClick={() => toggleWeekday(day.iso)}
                        aria-pressed={active}
                        className={`min-h-[34px] px-3 rounded-lg border text-xs font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'bg-blue-50 border-blue-600 text-blue-800'
                            : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'
                        }`}
                      >
                        {day.label}
                      </button>
                    );
                  })}
                  <span className="text-[11px] text-slate-500 ml-1">
                    {formState.daysOfWeek.length === 7 ? 'Every day' : `${formState.daysOfWeek.length} days/week`}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Refill Threshold
                </label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  value={formState.lowStockThreshold}
                  onChange={(e) =>
                    setFormState((p) => ({
                      ...p,
                      lowStockThreshold: Number(e.target.value) || 0,
                    }))
                  }
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Estimated Cost ({profile.defaultCurrency || DEFAULT_CURRENCY}, Optional)
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={formState.estimatedCost}
                  onChange={(e) =>
                    setFormState((p) => ({ ...p, estimatedCost: e.target.value }))
                  }
                  placeholder="e.g., 250.00"
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm font-mono-tabular"
                />
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-4">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formState.active}
                    onChange={(e) => setFormState((p) => ({ ...p, active: e.target.checked }))}
                    className="w-4 h-4 rounded border-slate-300 text-blue-600"
                  />
                  <span>Active prescription</span>
                </label>
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formState.refillReminderEnabled}
                    onChange={(e) =>
                      setFormState((p) => ({
                        ...p,
                        refillReminderEnabled: e.target.checked,
                      }))
                    }
                    className="w-4 h-4 rounded border-slate-300 text-blue-600"
                  />
                  <span>Refill alerts</span>
                </label>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="min-h-[40px] px-4 py-1.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || uploadingPhoto}
              className="min-h-[40px] px-5 py-1.5 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Saving...' : editingMed ? 'Save Changes' : 'Save Medicine'}
            </button>
          </div>
        </form>
      )}

      {/* Custom Refill Modal */}
      {refillTargetMed && canEditMedications && (
        <form
          onSubmit={handleRefillSubmit}
          className="bg-white border border-emerald-200 rounded-2xl p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              Refill Stock · {refillTargetMed.name}
            </h3>
            <button
              type="button"
              onClick={() => setRefillTargetMed(null)}
              className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Quantity to Add
              </label>
              <input
                type="number"
                min={1}
                max={2000}
                required
                value={refillQtyInput}
                onChange={(e) => setRefillQtyInput(Number(e.target.value) || 0)}
                className="w-full min-h-[38px] px-3 rounded-xl border border-slate-300 text-sm font-mono-tabular"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Cost ({refillTargetMed.currency || profile.defaultCurrency || DEFAULT_CURRENCY}, Optional)
              </label>
              <input
                type="number"
                min={0}
                step="0.01"
                value={refillCostInput}
                onChange={(e) => setRefillCostInput(e.target.value)}
                placeholder="e.g., 250.00"
                className="w-full min-h-[38px] px-3 rounded-xl border border-slate-300 text-sm font-mono-tabular"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Pharmacy / Refill Note (Optional)
              </label>
              <input
                type="text"
                value={refillNoteInput}
                onChange={(e) => setRefillNoteInput(e.target.value)}
                placeholder="e.g., 30-day prescription refill"
                className="w-full min-h-[38px] px-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>
          </div>
          <div className="flex items-center justify-between text-xs text-slate-600">
            <span>
              Current: {refillTargetMed.stockCount} → New total:{' '}
              <strong className="text-emerald-700">
                {Math.min(5000, refillTargetMed.stockCount + Math.max(0, refillQtyInput))}
              </strong>
            </span>
            <button
              type="submit"
              className="min-h-[36px] px-4 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 cursor-pointer"
            >
              Confirm Refill
            </button>
          </div>
        </form>
      )}

      {/* TAB 1: Compact Medication List */}
      {activeTab === 'list' ? (
        medications.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
            <p className="text-base font-bold text-slate-900">No medicines added yet.</p>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              Add a medication with dosage, schedule times, tablet count, and an optional photograph to start tracking.
            </p>
            {canEditMedications && (
              <button
                type="button"
                onClick={openCreateForm}
                className="inline-flex items-center gap-1.5 min-h-[42px] px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Add Medicine</span>
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {medications.map((med) => {
              const low = isLowStock(med);
              const daysLeft = estimateDaysRemaining(med);
              const nextRefillDate = getNextEstimatedRefillDate(med, new Date(), profile.timezone);
              const nextDose = getNextScheduledTime(med, new Date(), profile.timezone);
              const confirmingDelete = confirmDeleteId === med.id;

              return (
                <article
                  key={med.id}
                  className={`bg-white border rounded-2xl p-4 flex flex-col justify-between gap-3 ${
                    med.active ? 'border-slate-200' : 'border-slate-200 opacity-75'
                  }`}
                >
                  <div className="flex items-start gap-3.5">
                    <div className="w-20 h-20 rounded-xl overflow-hidden bg-slate-50 border border-slate-200 shrink-0">
                      <MedicationImage
                        src={med.photoUrl}
                        alt={med.name}
                        className="w-full h-full"
                      />
                    </div>

                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-base font-bold text-slate-900 truncate">
                          {med.name}
                        </h3>
                        <span
                          className={`text-xs font-semibold shrink-0 ${
                            med.active ? 'text-emerald-700' : 'text-slate-500'
                          }`}
                        >
                          {med.active ? 'Active' : 'Inactive'}
                        </span>
                      </div>

                      <p className="text-sm font-semibold text-blue-800">{med.dosage}</p>
                      <p className="text-xs text-slate-600">
                        {formatFrequency(med.frequency, med.times.length)} ·{' '}
                        {formatMealTiming(med.mealTiming)}
                        {Array.isArray(med.daysOfWeek) &&
                        med.daysOfWeek.length > 0 &&
                        med.daysOfWeek.length < 7
                          ? ` · ${med.daysOfWeek
                              .map((d) => WEEKDAY_CHIPS.find((w) => w.iso === d)?.label || '')
                              .filter(Boolean)
                              .join(', ')}`
                          : ''}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-1 text-xs text-slate-600 pt-2.5 border-t border-slate-100">
                    <p className="flex items-center gap-1.5 font-mono-tabular">
                      <Clock className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      <span className="truncate">
                        {nextDose ? `Next: ${nextDose}` : 'Paused / schedule ended'}
                      </span>
                    </p>
                    <p
                      className={`flex items-center gap-1.5 tabular-nums ${
                        low ? 'text-amber-800 font-semibold' : 'text-slate-600'
                      }`}
                    >
                      <Package className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {med.stockCount}
                        {typeof med.initialQuantity === 'number'
                          ? ` / ${med.initialQuantity}`
                          : ''}{' '}
                        tablets (~{daysLeft}d left)
                        {low ? ` · Low stock (≤${med.lowStockThreshold})` : ''}
                      </span>
                    </p>
                    <p className="flex items-center gap-1.5 font-mono-tabular text-slate-500">
                      <CalendarRange className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {med.lastRefillDate ? `Refilled ${med.lastRefillDate}` : med.startDate || 'Active'}
                        {nextRefillDate ? ` · Est. refill ${nextRefillDate}` : ''}
                        {typeof med.estimatedCost === 'number' && med.estimatedCost >= 0
                          ? ` · Est. ${formatCurrency(
                              med.estimatedCost,
                              med.currency || profile.defaultCurrency || DEFAULT_CURRENCY
                            )}`
                          : ''}
                      </span>
                    </p>
                  </div>

                  {canEditMedications && (
                    <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => {
                          setRefillTargetMed(med);
                          setRefillQtyInput(30);
                          setRefillCostInput(
                            typeof med.estimatedCost === 'number' ? String(med.estimatedCost) : ''
                          );
                          setRefillNoteInput('');
                        }}
                        className="inline-flex items-center gap-1 min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3 text-blue-600" />
                        <span>Refill Stock</span>
                      </button>

                      {confirmingDelete ? (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={async () => {
                              await onDeleteMedication(med.id, med.name);
                              setConfirmDeleteId(null);
                            }}
                            className="min-h-[36px] px-2.5 py-1 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 cursor-pointer"
                          >
                            Confirm Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[36px] px-2 py-1 rounded-lg border border-slate-200 text-xs text-slate-600 cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditForm(med)}
                            className="inline-flex items-center gap-1 min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(med.id)}
                            className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-200 flex items-center justify-center text-red-700 hover:bg-red-50 cursor-pointer"
                            aria-label={`Delete ${med.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )
      ) : activeTab === 'schedule' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {groupedSchedule.map((slot) => (
            <section
              key={slot.id}
              className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3"
            >
              <div className="flex items-baseline justify-between border-b border-slate-100 pb-2">
                <h2 className="text-base font-bold text-slate-900">{slot.label}</h2>
                <span className="text-xs text-slate-500 font-mono-tabular">
                  {slot.range}
                </span>
              </div>

              {slot.items.length === 0 ? (
                <p className="text-sm text-slate-400 py-2">
                  No medicines scheduled for {slot.label.toLowerCase()}.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {slot.items.map((item) => (
                    <div
                      key={item.key}
                      className="flex items-center gap-3 p-2.5 rounded-xl border border-slate-100 bg-slate-50/50"
                    >
                      <div className="w-12 h-12 rounded-lg overflow-hidden bg-white border border-slate-200 shrink-0">
                        <MedicationImage
                          src={item.medication.photoUrl}
                          alt={item.medication.name}
                          className="w-full h-full"
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-mono-tabular font-semibold text-blue-700">
                          {formatTime12Hour(item.scheduledTime)} ·{' '}
                          {formatMealTiming(item.medication.mealTiming)}
                        </p>
                        <p className="text-sm font-bold text-slate-900 truncate">
                          {item.medication.name}
                        </p>
                        <p className="text-xs text-slate-600">{item.medication.dosage}</p>
                      </div>
                      <span
                        className={`text-xs font-semibold shrink-0 ${
                          item.status === 'taken'
                            ? 'text-emerald-700'
                            : item.status === 'skipped'
                            ? 'text-amber-800'
                            : item.status === 'missed'
                            ? 'text-red-700'
                            : 'text-blue-700'
                        }`}
                      >
                        {item.status === 'taken' ? (
                          <span className="inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Taken
                          </span>
                        ) : item.status === 'skipped' ? (
                          'Skipped'
                        ) : item.status === 'missed' ? (
                          'MISSED'
                        ) : item.status === 'due_now' ? (
                          'Due Now'
                        ) : (
                          'Scheduled'
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          ))}
        </div>
      ) : (
        /* TAB 3: Refill History */
        <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <History className="w-4 h-4 text-blue-700" />
              <span>Medication Refill History</span>
            </h2>
            <span className="text-xs text-slate-500 font-mono-tabular">
              {refillLogs.length} refill{refillLogs.length === 1 ? '' : 's'}
            </span>
          </div>

          {refillLogs.length === 0 ? (
            <p className="text-sm text-slate-500 py-4 text-center">
              No refills recorded yet. Use &quot;Refill Stock&quot; on any medication card to log a refill.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {refillLogs.map((log) => (
                <div
                  key={log.id}
                  className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div>
                    <p className="text-sm font-bold text-slate-900">
                      {log.medicationName}{' '}
                      <span className="text-emerald-700 font-mono-tabular">
                        +{log.addedQuantity} units
                      </span>
                    </p>
                    <p className="text-xs text-slate-600 font-mono-tabular">
                      Stock: {log.previousStock} → {log.newStock} · By {log.performedByName}
                      {typeof log.cost === 'number' && log.cost >= 0
                        ? ` · Cost ${formatCurrency(
                            log.cost,
                            log.currency || profile.defaultCurrency || DEFAULT_CURRENCY
                          )}`
                        : ''}
                    </p>
                    {log.notes && (
                      <p className="text-xs text-slate-500 mt-0.5">{log.notes}</p>
                    )}
                  </div>
                  <span className="text-xs text-slate-500 font-mono-tabular shrink-0">
                    {formatDateTime(log.createdAt, log.createdAtIso, profile.timezone)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
