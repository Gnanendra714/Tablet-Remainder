import { useEffect, useState } from 'react';
import {
  AlertOctagon,
  Download,
  Droplets,
  Edit3,
  Eye,
  FileText,
  FlaskConical,
  HeartPulse,
  History,
  Lock,
  Phone,
  Plus,
  ShieldAlert,
  Stethoscope,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import {
  CareProfile,
  HealthRecord,
  HealthRecordCategory,
} from '../types/care';
import {
  downloadCareFile,
  fetchCareFileBlobUrl,
  isProtectedDocumentPath,
  sanitizeSafeUrl,
  uploadCareFile,
} from '../lib/supabase';

interface HealthRecordsVaultProps {
  isSignedIn: boolean;
  profile: CareProfile | null;
  records: HealthRecord[];
  canViewRecords: boolean;
  canEditRecords: boolean;
  onUpdateProfile: (updates: {
    parentName: string;
    age: number;
    relationLabel: string;
    bloodGroup: string;
    gracePeriodMinutes: number;
    timezone?: string;
  }) => Promise<void>;
  onSaveRecord: (
    input: Omit<HealthRecord, 'id' | 'profileId' | 'createdByUid' | 'createdAt' | 'updatedAt'>,
    existingId?: string
  ) => Promise<void>;
  onDeleteRecord: (recordId: string) => Promise<void>;
}

const CATEGORIES: { id: 'all' | HealthRecordCategory; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'allergy', label: 'Allergies' },
  { id: 'condition', label: 'Conditions' },
  { id: 'prescription', label: 'Prescriptions' },
  { id: 'doctor_info', label: 'Doctor Info' },
  { id: 'medical_history', label: 'Medical History' },
  { id: 'lab_report', label: 'Lab Reports' },
  { id: 'document', label: 'Documents' },
  { id: 'emergency_contact', label: 'Emergency Contacts' },
];

const CATEGORY_LABELS: Record<HealthRecordCategory, string> = {
  allergy: 'Drug Allergy',
  condition: 'Medical Condition',
  prescription: 'Prescription',
  report: 'Medical Report',
  lab_report: 'Laboratory Report',
  doctor_info: 'Doctor Information',
  medical_history: 'Medical History',
  document: 'Medical Document',
  emergency_contact: 'Emergency Contact',
};

export function HealthRecordsVault({
  isSignedIn,
  profile,
  records,
  canViewRecords,
  canEditRecords,
  onUpdateProfile,
  onSaveRecord,
  onDeleteRecord,
}: HealthRecordsVaultProps) {
  const [activeCat, setActiveCat] = useState<'all' | HealthRecordCategory>('all');
  const [showForm, setShowForm] = useState(false);
  const [editingRecord, setEditingRecord] = useState<HealthRecord | null>(null);
  const [previewRecord, setPreviewRecord] = useState<HealthRecord | null>(null);
  const [editingBloodGroup, setEditingBloodGroup] = useState(false);
  const [bloodGroupInput, setBloodGroupInput] = useState(profile?.bloodGroup || '');
  const [uploadingFile, setUploadingFile] = useState(false);
  const [uploadErr, setUploadErr] = useState('');
  const [previewSrc, setPreviewSrc] = useState('');
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewErr, setPreviewErr] = useState('');

  useEffect(() => {
    setBloodGroupInput(profile?.bloodGroup || '');
    setEditingBloodGroup(false);
  }, [profile?.id, profile?.bloodGroup]);

  useEffect(() => {
    let active = true;
    let objectUrlToRevoke = '';
    setPreviewErr('');

    const rawUrl = (previewRecord?.attachmentUrl || '').trim();
    const isProtected = rawUrl ? isProtectedDocumentPath(rawUrl) : false;
    const safeUrl = isProtected ? rawUrl : sanitizeSafeUrl(rawUrl);
    if (!previewRecord || !safeUrl) {
      setPreviewSrc('');
      setPreviewLoading(false);
      return;
    }

    if (isProtected) {
      setPreviewSrc('');
      setPreviewLoading(true);
      fetchCareFileBlobUrl(safeUrl)
        .then(({ objectUrl }) => {
          if (!active) {
            URL.revokeObjectURL(objectUrl);
            return;
          }
          objectUrlToRevoke = objectUrl;
          setPreviewSrc(objectUrl);
        })
        .catch((err) => {
          if (active) {
            setPreviewErr(
              err instanceof Error
                ? err.message
                : 'Unable to load this protected medical document.'
            );
          }
        })
        .finally(() => {
          if (active) setPreviewLoading(false);
        });
    } else {
      setPreviewSrc(safeUrl);
      setPreviewLoading(false);
    }

    return () => {
      active = false;
      if (objectUrlToRevoke) {
        URL.revokeObjectURL(objectUrlToRevoke);
      }
    };
  }, [previewRecord]);

  const [formState, setFormState] = useState({
    category: 'allergy' as HealthRecordCategory,
    title: '',
    subtitle: '',
    details: '',
    recordDate: new Date().toISOString().slice(0, 10),
    attachmentUrl: '',
    attachmentName: '',
    isPrimary: false,
  });

  if (!isSignedIn || !profile) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-2">
        <h1 className="text-xl font-bold text-slate-900">Health Records</h1>
        <p className="text-sm text-slate-500">No health records added yet.</p>
      </div>
    );
  }

  if (!canViewRecords) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-600 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h1 className="text-xl font-bold text-slate-900">Health Records Restricted</h1>
        <p className="text-sm text-slate-600 max-w-md mx-auto">
          Access to {profile.parentName}&apos;s medical records is currently restricted by the parent&apos;s privacy and caregiver permission settings.
        </p>
      </div>
    );
  }

  const allergies = records.filter((r) => r.category === 'allergy');
  const conditions = records.filter((r) => r.category === 'condition');
  const emergencyContacts = records.filter((r) => r.category === 'emergency_contact');

  const filteredRecords =
    activeCat === 'all'
      ? records
      : activeCat === 'lab_report'
      ? records.filter((r) => r.category === 'lab_report' || r.category === 'report')
      : records.filter((r) => r.category === activeCat);

  const handleSaveBloodGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    await onUpdateProfile({
      parentName: profile.parentName,
      age: profile.age,
      relationLabel: profile.relationLabel,
      bloodGroup: bloodGroupInput,
      gracePeriodMinutes: profile.gracePeriodMinutes,
      timezone: profile.timezone,
    });
    setEditingBloodGroup(false);
  };

  const openCreateForm = () => {
    setEditingRecord(null);
    setFormState({
      category: 'allergy',
      title: '',
      subtitle: '',
      details: '',
      recordDate: new Date().toISOString().slice(0, 10),
      attachmentUrl: '',
      attachmentName: '',
      isPrimary: false,
    });
    setUploadErr('');
    setShowForm(true);
  };

  const openEditForm = (rec: HealthRecord) => {
    setEditingRecord(rec);
    setFormState({
      category: rec.category,
      title: rec.title,
      subtitle: rec.subtitle,
      details: rec.details,
      recordDate: rec.recordDate || new Date().toISOString().slice(0, 10),
      attachmentUrl: rec.attachmentUrl || '',
      attachmentName: rec.attachmentName || '',
      isPrimary: Boolean(rec.isPrimary),
    });
    setUploadErr('');
    setShowForm(true);
  };

  const handleAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadErr('');
    setUploadingFile(true);
    try {
      const uploaded = await uploadCareFile(file, 'records', profile.id);
      setFormState((p) => ({
        ...p,
        attachmentUrl: uploaded.url,
        attachmentName: uploaded.name,
      }));
    } catch (err) {
      setUploadErr(
        err instanceof Error ? err.message : 'Unable to upload file attachment.'
      );
    } finally {
      setUploadingFile(false);
    }
  };

  const handleSubmitRecord = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formState.title.trim()) return;
    await onSaveRecord(formState, editingRecord?.id);
    setShowForm(false);
    setEditingRecord(null);
  };

  const isImageAttachment = (rec: HealthRecord) => {
    const name = (rec.attachmentName || rec.attachmentUrl || '').toLowerCase();
    return name.includes('.png') || name.includes('.jpg') || name.includes('.jpeg') || name.includes('.webp');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Digital Health Records
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Patient profile, blood group, allergies, prescriptions, lab reports, and emergency contacts for {profile.parentName} (Age {profile.age}).
          </p>
        </div>

        {canEditRecords ? (
          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Add Health Record</span>
          </button>
        ) : (
          <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 bg-slate-100 rounded-xl px-3 py-2">
            <ShieldAlert className="w-3.5 h-3.5 text-blue-700" />
            <span>View-only access · Ask parent for edit records permission</span>
          </span>
        )}
      </div>

      {/* Patient Profile & Critical Summary Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col justify-between gap-2">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <Droplets className="w-4 h-4 text-red-600" />
              <span>Blood Group</span>
            </span>
            {canEditRecords && !editingBloodGroup && (
              <button
                type="button"
                onClick={() => {
                  setBloodGroupInput(profile.bloodGroup || '');
                  setEditingBloodGroup(true);
                }}
                className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
              >
                Edit
              </button>
            )}
          </div>
          {editingBloodGroup ? (
            <form onSubmit={handleSaveBloodGroup} className="flex items-center gap-2">
              <select
                value={bloodGroupInput}
                onChange={(e) => setBloodGroupInput(e.target.value)}
                className="flex-1 min-h-[36px] px-2.5 rounded-lg border border-slate-300 text-xs bg-white"
              >
                <option value="">Not specified</option>
                {['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'].map((bg) => (
                  <option key={bg} value={bg}>
                    {bg}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="min-h-[36px] px-3 rounded-lg bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
              >
                Save
              </button>
            </form>
          ) : (
            <p className="text-2xl font-bold text-slate-900 font-mono-tabular">
              {profile.bloodGroup || 'Not specified'}
            </p>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-red-800">
            <AlertOctagon className="w-4 h-4" />
            <span>Drug Allergies ({allergies.length})</span>
          </div>
          {allergies.length === 0 ? (
            <p className="text-sm text-slate-500">No allergies recorded.</p>
          ) : (
            <p className="text-sm font-bold text-slate-900">
              {allergies.map((a) => a.title).join(' · ')}
            </p>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-700">
            <HeartPulse className="w-4 h-4" />
            <span>Medical Conditions ({conditions.length})</span>
          </div>
          {conditions.length === 0 ? (
            <p className="text-sm text-slate-500">No conditions recorded.</p>
          ) : (
            <p className="text-sm font-bold text-slate-900">
              {conditions.map((c) => c.title).join(' · ')}
            </p>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
            <Phone className="w-4 h-4" />
            <span>Emergency Contact</span>
          </div>
          {emergencyContacts[0] ? (
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-bold text-slate-900 truncate">
                  {emergencyContacts[0].title}
                </p>
                <p className="text-xs text-slate-600 truncate">
                  {emergencyContacts[0].details}
                </p>
              </div>
              <a
                href={`tel:${emergencyContacts[0].details.replace(/[^+\d]/g, '')}`}
                className="min-h-[36px] px-3 py-1 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 shrink-0 inline-flex items-center"
              >
                Call
              </a>
            </div>
          ) : (
            <p className="text-sm text-slate-500">No emergency contacts added yet.</p>
          )}
        </div>
      </section>

      {showForm && canEditRecords && (
        <form
          onSubmit={handleSubmitRecord}
          className="bg-white border border-blue-200 rounded-2xl p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-base font-bold text-slate-900">
              {editingRecord ? `Edit: ${editingRecord.title}` : 'Add Health Record'}
            </h2>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Category
              </label>
              <select
                value={formState.category}
                onChange={(e) =>
                  setFormState((p) => ({
                    ...p,
                    category: e.target.value as HealthRecordCategory,
                  }))
                }
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm bg-white"
              >
                <option value="allergy">Drug Allergy</option>
                <option value="condition">Medical Condition</option>
                <option value="prescription">Prescription</option>
                <option value="doctor_info">Doctor Information</option>
                <option value="medical_history">Medical History</option>
                <option value="lab_report">Laboratory Report</option>
                <option value="document">Medical Document</option>
                <option value="emergency_contact">Emergency Contact</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Title / Name *
              </label>
              <input
                type="text"
                required
                value={formState.title}
                onChange={(e) => setFormState((p) => ({ ...p, title: e.target.value }))}
                placeholder="Enter title, doctor, or contact name"
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Subtitle / Physician / Relation
              </label>
              <input
                type="text"
                value={formState.subtitle}
                onChange={(e) => setFormState((p) => ({ ...p, subtitle: e.target.value }))}
                placeholder="Severity, specialty, clinic, or relation"
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Date
              </label>
              <input
                type="date"
                value={formState.recordDate}
                onChange={(e) => setFormState((p) => ({ ...p, recordDate: e.target.value }))}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-4">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {formState.category === 'emergency_contact'
                  ? 'Phone Number & Notes'
                  : 'Details / Summary'}
              </label>
              <input
                type="text"
                value={formState.details}
                onChange={(e) => setFormState((p) => ({ ...p, details: e.target.value }))}
                placeholder="Reaction details, findings, clinic address, or phone number"
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-4">
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingFile ? 'Uploading...' : 'Attach PDF or Image (max 8 MB)'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    onChange={handleAttachment}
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
                      Clear
                    </button>
                  </div>
                )}
              </div>
              {uploadErr && <p className="text-xs text-red-700 mt-1">{uploadErr}</p>}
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
              disabled={uploadingFile}
              className="min-h-[38px] px-5 py-1.5 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 cursor-pointer"
            >
              {editingRecord ? 'Update Record' : 'Save Record'}
            </button>
          </div>
        </form>
      )}

      {/* Category Filter */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl w-fit">
        {CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            onClick={() => setActiveCat(cat.id)}
            className={`min-h-[36px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              activeCat === cat.id
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {!showForm && uploadErr && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5 text-xs text-red-700 flex items-center justify-between gap-2">
          <span>{uploadErr}</span>
          <button
            type="button"
            onClick={() => setUploadErr('')}
            className="font-semibold underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {filteredRecords.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center text-sm text-slate-500">
          No health records added in this category yet.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredRecords.map((rec) => {
            const Icon =
              rec.category === 'allergy'
                ? AlertOctagon
                : rec.category === 'condition'
                ? HeartPulse
                : rec.category === 'emergency_contact'
                ? Phone
                : rec.category === 'prescription'
                ? Stethoscope
                : rec.category === 'lab_report' || rec.category === 'report'
                ? FlaskConical
                : rec.category === 'doctor_info'
                ? UserCheck
                : rec.category === 'medical_history'
                ? History
                : FileText;

            return (
              <article
                key={rec.id}
                className="bg-white border border-slate-200 rounded-2xl p-4 flex items-start justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                      rec.category === 'allergy'
                        ? 'bg-red-50 text-red-700'
                        : rec.category === 'emergency_contact'
                        ? 'bg-emerald-50 text-emerald-700'
                        : 'bg-blue-50 text-blue-700'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </div>

                  <div className="space-y-1 min-w-0">
                    <div className="text-[11px] font-medium text-slate-500">
                      {CATEGORY_LABELS[rec.category] || rec.category}
                      {rec.recordDate ? ` · ${rec.recordDate}` : ''}
                    </div>
                    <h3 className="text-sm font-bold text-slate-900">{rec.title}</h3>
                    {rec.subtitle && (
                      <p className="text-xs font-medium text-slate-700">{rec.subtitle}</p>
                    )}
                    {rec.details && (
                      <p className="text-xs text-slate-600">{rec.details}</p>
                    )}
                    {(isProtectedDocumentPath(rec.attachmentUrl) ||
                      sanitizeSafeUrl(rec.attachmentUrl)) && (
                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        <button
                          type="button"
                          onClick={() => setPreviewRecord(rec)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>Preview {rec.attachmentName || 'File'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            downloadCareFile(
                              rec.attachmentUrl,
                              rec.attachmentName || 'health-record'
                            ).catch((err) =>
                              setUploadErr(
                                err instanceof Error
                                  ? err.message
                                  : 'Unable to download protected document.'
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
                </div>

                {canEditRecords && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditForm(rec)}
                      className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-slate-50 cursor-pointer"
                      aria-label={`Edit ${rec.title}`}
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteRecord(rec.id)}
                      className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 flex items-center justify-center text-red-700 hover:bg-red-50 cursor-pointer"
                      aria-label={`Delete ${rec.title}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Document Preview Modal */}
      {previewRecord && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full overflow-hidden shadow-xl">
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 truncate">
                  {previewRecord.title}
                </h3>
                <p className="text-xs text-slate-500 truncate">
                  {previewRecord.attachmentName || 'Uploaded Document'}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    downloadCareFile(
                      previewRecord.attachmentUrl,
                      previewRecord.attachmentName || 'health-record'
                    ).catch((err) =>
                      setPreviewErr(
                        err instanceof Error
                          ? err.message
                          : 'Unable to download protected document.'
                      )
                    )
                  }
                  className="inline-flex items-center gap-1 min-h-[34px] px-3 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewRecord(null)}
                  className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 flex items-center justify-center text-slate-600 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-4 bg-slate-50 max-h-[75vh] overflow-auto flex items-center justify-center">
              {!(
                isProtectedDocumentPath(previewRecord.attachmentUrl) ||
                sanitizeSafeUrl(previewRecord.attachmentUrl)
              ) ? (
                <p className="text-sm text-slate-500">Invalid attachment URL.</p>
              ) : previewLoading ? (
                <p className="text-sm text-slate-600 py-8">Loading protected document...</p>
              ) : previewErr ? (
                <p className="text-sm text-red-700 py-8 text-center max-w-md">{previewErr}</p>
              ) : !previewSrc ? (
                <p className="text-sm text-slate-500 py-8">Document preview unavailable.</p>
              ) : isImageAttachment(previewRecord) ? (
                <img
                  src={previewSrc}
                  alt={previewRecord.attachmentName || previewRecord.title}
                  className="max-h-[65vh] w-auto rounded-xl border border-slate-200"
                />
              ) : (
                <iframe
                  title={previewRecord.title}
                  src={previewSrc}
                  className="w-full h-[65vh] rounded-xl border border-slate-200 bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
