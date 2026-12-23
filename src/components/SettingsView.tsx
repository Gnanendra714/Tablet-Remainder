import { useEffect, useState } from 'react';
import {
  Bell,
  Check,
  Copy,
  KeyRound,
  LifeBuoy,
  LogOut,
  Mail,
  Shield,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  CareConnection,
  CareInvite,
  CarePermission,
  CareProfile,
  GranularPermissions,
  UserAccount,
  UserRole,
} from '../types/care';
import {
  type AuthUser,
  getNotificationDeliveryCapability,
  listOwnSupportTickets,
  sanitizeSafeUrl,
  submitSupportTicket,
  uploadCareFile,
} from '../lib/supabase';
import {
  DEFAULT_CURRENCY,
  DEFAULT_DATE_FORMAT,
  DEFAULT_TIMEZONE,
  SUPPORTED_CURRENCIES,
  type DateFormatOption,
} from '../lib/locale';
import {
  DerivedProfilePermissions,
  resolveConnectionGranularPermissions,
} from '../lib/permissions';
import {
  formatTimezoneLabel,
  getTimezoneSelectOptions,
} from '../lib/timezone';

interface SettingsViewProps {
  isSignedIn: boolean;
  authUser: AuthUser | null;
  userAccount: UserAccount | null;
  profiles: CareProfile[];
  activeProfile: CareProfile | null;
  permissions: DerivedProfilePermissions;
  connections: CareConnection[];
  createdInvites: CareInvite[];
  requestedInvites: CareInvite[];
  onSignIn: () => void;
  onUpdateSettings: (updates: {
    displayName?: string;
    photoStoragePath?: string;
    photoUrl?: string;
    reminderMinutesBefore?: number;
    notifyMissedDose?: boolean;
    notifyLowStock?: boolean;
    notifyAppointments?: boolean;
    privacyShareRecordsWithCaregivers?: boolean;
    currency?: string;
    locale?: string;
    dateFormat?: DateFormatOption;
    timezone?: string;
  }) => Promise<void>;
  onUpdateCareProfile?: (updates: {
    parentName: string;
    age: number;
    relationLabel: string;
    bloodGroup: string;
    gracePeriodMinutes: number;
    timezone?: string;
  }) => Promise<void>;
  onEnablePush: () => Promise<void>;
  onResetPassword: (email: string) => Promise<void>;
  onChangePassword: (newPassword: string) => Promise<void>;
  onChangeEmail: (newEmail: string) => Promise<void>;
  onDeleteAccount: () => Promise<void>;
  onSendVerificationEmail: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onGenerateInvite: (role: UserRole, permission: CarePermission) => Promise<string>;
  onRequestCareAccess: (
    code: string,
    relationship: string
  ) => Promise<{ ok: boolean; message: string }>;
  onApproveInvite: (invite: CareInvite, permission: CarePermission) => Promise<void>;
  onRevokeInvite: (invite: CareInvite) => Promise<void>;
  onUpdateCaregiverGranularPermissions: (
    caregiverUid: string,
    perms: GranularPermissions
  ) => Promise<void>;
  onRemoveConnection: (caregiverUid: string) => Promise<void>;
}

const PERMISSION_LABELS: { key: keyof GranularPermissions; label: string }[] = [
  { key: 'viewSchedules', label: 'View schedules' },
  { key: 'editMedications', label: 'Edit medications' },
  { key: 'viewRecords', label: 'View records' },
  { key: 'editRecords', label: 'Edit records' },
  { key: 'viewAppointments', label: 'View appointments' },
  { key: 'manageAppointments', label: 'Manage appointments' },
];

export function SettingsView({
  isSignedIn,
  authUser,
  userAccount,
  activeProfile,
  permissions,
  connections,
  createdInvites,
  requestedInvites,
  onSignIn,
  onUpdateSettings,
  onUpdateCareProfile,
  onEnablePush,
  onResetPassword,
  onChangePassword,
  onChangeEmail,
  onDeleteAccount,
  onSendVerificationEmail,
  onSignOut,
  onGenerateInvite,
  onRequestCareAccess,
  onApproveInvite,
  onRevokeInvite,
  onUpdateCaregiverGranularPermissions,
  onRemoveConnection,
}: SettingsViewProps) {
  const [displayName, setDisplayName] = useState(userAccount?.displayName || '');
  const [reminderLead, setReminderLead] = useState(userAccount?.reminderMinutesBefore ?? 15);
  const [notifyMissed, setNotifyMissed] = useState(userAccount?.notifyMissedDose ?? true);
  const [notifyLowStock, setNotifyLowStock] = useState(userAccount?.notifyLowStock ?? true);
  const [notifyAppointments, setNotifyAppointments] = useState(
    userAccount?.notifyAppointments ?? true
  );
  const [shareRecordsPrivacy, setShareRecordsPrivacy] = useState(
    userAccount?.privacyShareRecordsWithCaregivers ?? true
  );
  const [currency, setCurrency] = useState(userAccount?.currency || DEFAULT_CURRENCY);
  const [dateFormat, setDateFormat] = useState<DateFormatOption>(
    userAccount?.dateFormat || DEFAULT_DATE_FORMAT
  );
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [profileTimezone, setProfileTimezone] = useState(
    activeProfile?.timezone || userAccount?.timezone || DEFAULT_TIMEZONE
  );

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordStatus, setPasswordStatus] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  const [newEmail, setNewEmail] = useState('');
  const [emailStatus, setEmailStatus] = useState('');
  const [savingEmail, setSavingEmail] = useState(false);

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [deletingAccount, setDeletingAccount] = useState(false);

  const [invitePerm, setInvitePerm] = useState<CarePermission>('manage');
  const [latestCode, setLatestCode] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [joinRelation, setJoinRelation] = useState('Family Caregiver');
  const [joinStatus, setJoinStatus] = useState('');

  const [supportCategory, setSupportCategory] = useState<'general' | 'account' | 'notifications' | 'family_access' | 'bug'>('general');
  const [supportSubject, setSupportSubject] = useState('');
  const [supportMessage, setSupportMessage] = useState('');
  const [supportStatus, setSupportStatus] = useState('');
  const [submittingSupport, setSubmittingSupport] = useState(false);
  const [ownTickets, setOwnTickets] = useState<Array<{
    id: string;
    category: string;
    subject: string;
    status: string;
    admin_note: string;
    created_at: string;
  }>>([]);

  useEffect(() => {
    setDisplayName(userAccount?.displayName || '');
    setReminderLead(userAccount?.reminderMinutesBefore ?? 15);
    setNotifyMissed(userAccount?.notifyMissedDose ?? true);
    setNotifyLowStock(userAccount?.notifyLowStock ?? true);
    setNotifyAppointments(userAccount?.notifyAppointments ?? true);
    setShareRecordsPrivacy(userAccount?.privacyShareRecordsWithCaregivers ?? true);
    setCurrency(userAccount?.currency || DEFAULT_CURRENCY);
    setDateFormat(userAccount?.dateFormat || DEFAULT_DATE_FORMAT);
  }, [
    userAccount?.displayName,
    userAccount?.reminderMinutesBefore,
    userAccount?.notifyMissedDose,
    userAccount?.notifyLowStock,
    userAccount?.notifyAppointments,
    userAccount?.privacyShareRecordsWithCaregivers,
    userAccount?.currency,
    userAccount?.dateFormat,
  ]);

  useEffect(() => {
    setProfileTimezone(activeProfile?.timezone || userAccount?.timezone || DEFAULT_TIMEZONE);
  }, [activeProfile?.id, activeProfile?.timezone, userAccount?.timezone]);

  useEffect(() => {
    if (!authUser?.id) return;
    void listOwnSupportTickets(authUser.id).then(setOwnTickets);
  }, [authUser?.id]);

  if (!isSignedIn || !authUser || !userAccount) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-3">
        <h1 className="text-xl font-bold text-slate-900">Settings & Family Permissions</h1>
        <p className="text-sm text-slate-600 max-w-md mx-auto">
          Sign in to manage your profile photo, medication reminder preferences, privacy, and family permissions.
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

  const deliveryCapability = getNotificationDeliveryCapability(userAccount);
  const approvedConnections = connections.filter((c) => c.status === 'approved');
  const pendingApprovalInvites = createdInvites.filter(
    (inv) =>
      inv.status === 'pending_approval' &&
      (!activeProfile || inv.profileId === activeProfile.id)
  );
  const activeOpenInvites = createdInvites.filter(
    (inv) =>
      inv.status === 'open' && (!activeProfile || inv.profileId === activeProfile.id)
  );
  const avatarSrc = sanitizeSafeUrl(
    userAccount.photoUrl || (authUser.user_metadata?.avatar_url as string) || ''
  );

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError('');
    setUploadingPhoto(true);
    try {
      const uploaded = await uploadCareFile(file, 'avatars', authUser.id);
      await onUpdateSettings({
        photoStoragePath: uploaded.storagePath,
        photoUrl: uploaded.url,
      });
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Unable to upload profile photograph.'
      );
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) return;
    setSavingProfile(true);
    try {
      await onUpdateSettings({ displayName: displayName.trim() });
    } finally {
      setSavingProfile(false);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordStatus('');
    if (newPassword.length < 8) {
      setPasswordStatus('Password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordStatus('Passwords do not match.');
      return;
    }
    setSavingPassword(true);
    try {
      await onChangePassword(newPassword);
      setNewPassword('');
      setConfirmPassword('');
      setPasswordStatus('Password updated.');
    } catch (err) {
      setPasswordStatus(err instanceof Error ? err.message : 'Could not update password.');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleEmailChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailStatus('');
    if (!newEmail.trim()) return;
    setSavingEmail(true);
    try {
      await onChangeEmail(newEmail.trim());
      setNewEmail('');
      setEmailStatus('Confirmation link sent to your new email address.');
    } catch (err) {
      setEmailStatus(err instanceof Error ? err.message : 'Could not update email.');
    } finally {
      setSavingEmail(false);
    }
  };

  const handleDeleteAccountConfirm = async () => {
    setDeleteError('');
    if (deleteConfirmText.trim().toUpperCase() !== 'DELETE') {
      setDeleteError('Type DELETE to confirm permanent account deletion.');
      return;
    }
    setDeletingAccount(true);
    try {
      await onDeleteAccount();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : 'Could not delete account.');
      setDeletingAccount(false);
    }
  };

  const handleSaveNotificationPrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPrefs(true);
    try {
      await onUpdateSettings({
        reminderMinutesBefore: reminderLead,
        notifyMissedDose: notifyMissed,
        notifyLowStock,
        notifyAppointments,
        privacyShareRecordsWithCaregivers: shareRecordsPrivacy,
        currency,
        dateFormat,
        timezone: profileTimezone,
      });
      if (
        activeProfile &&
        onUpdateCareProfile &&
        (permissions.isParentOnProfile ||
          (!activeProfile.parentUid && permissions.canEditMedications)) &&
        profileTimezone !== (activeProfile.timezone || '')
      ) {
        await onUpdateCareProfile({
          parentName: activeProfile.parentName,
          age: activeProfile.age,
          relationLabel: activeProfile.relationLabel,
          bloodGroup: activeProfile.bloodGroup,
          gracePeriodMinutes: activeProfile.gracePeriodMinutes,
          timezone: profileTimezone,
        });
      }
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleGenerateInvite = async () => {
    const code = await onGenerateInvite('caregiver', invitePerm);
    if (code) setLatestCode(code);
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await onRequestCareAccess(joinCode, joinRelation);
    setJoinStatus(res.message);
    if (res.ok) setJoinCode('');
  };

  const handleSupportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authUser) return;
    setSupportStatus('');
    if (supportSubject.trim().length < 3 || supportMessage.trim().length < 10) {
      setSupportStatus('Please enter a subject (3+ chars) and details (10+ chars).');
      return;
    }
    setSubmittingSupport(true);
    try {
      await submitSupportTicket({
        userId: authUser.id,
        category: supportCategory,
        subject: supportSubject,
        message: supportMessage,
      });
      setSupportSubject('');
      setSupportMessage('');
      setSupportStatus('Support request submitted. Our team can review it without viewing private medical records.');
      const refreshed = await listOwnSupportTickets(authUser.id);
      setOwnTickets(refreshed);
    } catch (err) {
      setSupportStatus(err instanceof Error ? err.message : 'Could not submit support request.');
    } finally {
      setSubmittingSupport(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Settings & Family Permissions
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Profile photograph, reminder timing, notification delivery, privacy, and caregiver access controls.
          </p>
        </div>

        <button
          type="button"
          onClick={onSignOut}
          className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-2 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>Sign Out</span>
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left Column: Profile + Notifications & Privacy */}
        <div className="lg:col-span-5 space-y-4">
          <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
            <h2 className="text-base font-bold text-slate-900">User Profile</h2>

            <div className="flex items-center gap-4">
              {avatarSrc ? (
                <img
                  src={avatarSrc}
                  alt={userAccount.displayName}
                  className="w-16 h-16 rounded-2xl object-cover border border-slate-200 shrink-0"
                />
              ) : (
                <div className="w-16 h-16 rounded-2xl bg-blue-50 border border-blue-200 text-blue-700 font-bold text-xl flex items-center justify-center shrink-0">
                  {userAccount.displayName.slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="space-y-1.5 min-w-0">
                <p className="text-sm font-bold text-slate-900 truncate">
                  {userAccount.displayName}
                </p>
                <p className="text-xs text-slate-500 truncate">
                  {userAccount.email} · <span className="capitalize">{userAccount.role}</span>
                </p>
                <label className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingPhoto ? 'Uploading...' : 'Change Photo'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleAvatarUpload}
                    className="sr-only"
                  />
                </label>
                {uploadError && <p className="text-xs text-red-700">{uploadError}</p>}
              </div>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-3 pt-2 border-t border-slate-100">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Display Name
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="flex-1 min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm"
                  />
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="min-h-[40px] px-4 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 cursor-pointer"
                  >
                    {savingProfile ? 'Saving...' : 'Save'}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                <button
                  type="button"
                  onClick={() => onResetPassword(userAccount.email)}
                  className="inline-flex items-center gap-1.5 font-semibold text-blue-700 hover:underline cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Send password reset email</span>
                </button>
                {!authUser.email_confirmed_at && authUser.email && (
                  <button
                    type="button"
                    onClick={onSendVerificationEmail}
                    className="font-semibold text-amber-800 hover:underline cursor-pointer"
                  >
                    Verify email address
                  </button>
                )}
              </div>
            </form>

            {/* Change Password */}
            <form onSubmit={handlePasswordChange} className="space-y-2.5 pt-3 border-t border-slate-100">
              <p className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-slate-600" />
                <span>Change Password</span>
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="New password (min 8 chars)"
                  className="min-h-[38px] px-3 rounded-xl border border-slate-300 text-xs"
                />
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Confirm password"
                  className="min-h-[38px] px-3 rounded-xl border border-slate-300 text-xs"
                />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-slate-600">{passwordStatus}</span>
                <button
                  type="submit"
                  disabled={savingPassword}
                  className="min-h-[34px] px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  {savingPassword ? 'Updating...' : 'Update Password'}
                </button>
              </div>
            </form>

            {/* Update Email */}
            <form onSubmit={handleEmailChange} className="space-y-2.5 pt-3 border-t border-slate-100">
              <p className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-slate-600" />
                <span>Update Email Address</span>
              </p>
              <div className="flex gap-2">
                <input
                  type="email"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="new-email@example.com"
                  className="flex-1 min-h-[38px] px-3 rounded-xl border border-slate-300 text-xs"
                />
                <button
                  type="submit"
                  disabled={savingEmail}
                  className="min-h-[38px] px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer"
                >
                  {savingEmail ? 'Sending...' : 'Change'}
                </button>
              </div>
              {emailStatus && <p className="text-[11px] text-blue-700">{emailStatus}</p>}
            </form>

            {/* Delete Account */}
            <div className="pt-3 border-t border-slate-100 space-y-2">
              {!showDeleteConfirm ? (
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(true)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-700 hover:underline cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete account permanently</span>
                </button>
              ) : (
                <div className="rounded-xl border border-red-200 bg-red-50/70 p-3 space-y-2">
                  <p className="text-xs font-semibold text-red-900">
                    This permanently deletes your account, profile, and avatar. Type DELETE to confirm.
                  </p>
                  <input
                    type="text"
                    value={deleteConfirmText}
                    onChange={(e) => setDeleteConfirmText(e.target.value)}
                    placeholder="Type DELETE"
                    className="w-full min-h-[36px] px-3 rounded-lg border border-red-300 bg-white text-xs"
                  />
                  {deleteError && <p className="text-[11px] text-red-700">{deleteError}</p>}
                  <div className="flex items-center gap-2 justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setShowDeleteConfirm(false);
                        setDeleteConfirmText('');
                        setDeleteError('');
                      }}
                      className="min-h-[34px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={deletingAccount}
                      onClick={handleDeleteAccountConfirm}
                      className="min-h-[34px] px-3 rounded-lg bg-red-700 text-white text-xs font-semibold hover:bg-red-800 cursor-pointer"
                    >
                      {deletingAccount ? 'Deleting...' : 'Confirm Delete'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>

          <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Bell className="w-4 h-4 text-blue-700" />
                <span>Notifications & Privacy</span>
              </h2>
              <button
                type="button"
                onClick={onEnablePush}
                className="min-h-[34px] px-3 rounded-lg bg-blue-50 border border-blue-200 text-xs font-semibold text-blue-800 hover:bg-blue-100 cursor-pointer"
              >
                {userAccount.notificationsEnabled ? 'Refresh Push' : 'Enable Push'}
              </button>
            </div>

            <p className="text-xs text-slate-600 bg-slate-50 rounded-xl px-3 py-2">
              Push delivery:{' '}
              <strong className="capitalize">{deliveryCapability.deliveryStatus}</strong> ·{' '}
              {deliveryCapability.deliveryNote}
            </p>

            <form onSubmit={handleSaveNotificationPrefs} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Currency
                  </label>
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    {SUPPORTED_CURRENCIES.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Date Format
                  </label>
                  <select
                    value={dateFormat}
                    onChange={(e) => setDateFormat(e.target.value as DateFormatOption)}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    <option value="DD/MM/YYYY">DD/MM/YYYY (India)</option>
                    <option value="MM/DD/YYYY">MM/DD/YYYY (US)</option>
                    <option value="YYYY-MM-DD">YYYY-MM-DD (ISO)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Medication Reminder Lead Time
                </label>
                <select
                  value={reminderLead}
                  onChange={(e) => setReminderLead(Number(e.target.value))}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value={0}>Off (no early dose reminder)</option>
                  <option value={5}>5 minutes before scheduled dose</option>
                  <option value={10}>10 minutes before scheduled dose</option>
                  <option value={15}>15 minutes before scheduled dose</option>
                  <option value={30}>30 minutes before scheduled dose</option>
                  <option value={60}>60 minutes before scheduled dose</option>
                </select>
              </div>

              {activeProfile && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Parent Local Timezone ({formatTimezoneLabel(profileTimezone)})
                  </label>
                  <select
                    value={profileTimezone}
                    onChange={(e) => setProfileTimezone(e.target.value)}
                    disabled={
                      !(
                        permissions.isParentOnProfile ||
                        (!activeProfile.parentUid && permissions.canEditMedications)
                      )
                    }
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm bg-white disabled:bg-slate-50 disabled:text-slate-500"
                  >
                    {getTimezoneSelectOptions(activeProfile.timezone).map((tz) => (
                      <option key={tz.value} value={tz.value}>
                        {tz.label}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Medication schedules, reminders, and missed-dose grace periods follow this timezone (including DST).
                  </p>
                </div>
              )}

              <div className="space-y-2 pt-1">
                <label className="flex items-center justify-between gap-3 text-xs font-semibold text-slate-800 cursor-pointer">
                  <span>Missed-dose alerts after grace period</span>
                  <input
                    type="checkbox"
                    checked={notifyMissed}
                    onChange={(e) => setNotifyMissed(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-blue-600"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 text-xs font-semibold text-slate-800 cursor-pointer">
                  <span>Low medicine stock & refill reminders</span>
                  <input
                    type="checkbox"
                    checked={notifyLowStock}
                    onChange={(e) => setNotifyLowStock(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-blue-600"
                  />
                </label>

                <label className="flex items-center justify-between gap-3 text-xs font-semibold text-slate-800 cursor-pointer">
                  <span>Upcoming appointment reminders</span>
                  <input
                    type="checkbox"
                    checked={notifyAppointments}
                    onChange={(e) => setNotifyAppointments(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-blue-600"
                  />
                </label>

                {permissions.isParentOnProfile && (
                  <label className="flex items-center justify-between gap-3 text-xs font-semibold text-slate-800 pt-2 border-t border-slate-100 cursor-pointer">
                    <span>Privacy: Share digital health records with approved caregivers</span>
                    <input
                      type="checkbox"
                      checked={shareRecordsPrivacy}
                      onChange={(e) => setShareRecordsPrivacy(e.target.checked)}
                      className="w-4 h-4 rounded border-slate-300 text-blue-600"
                    />
                  </label>
                )}
              </div>

              <div className="flex justify-end pt-2">
                <button
                  type="submit"
                  disabled={savingPrefs}
                  className="min-h-[40px] px-4 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 cursor-pointer"
                >
                  {savingPrefs ? 'Saving...' : 'Save Preferences'}
                </button>
              </div>
            </form>
          </section>
        </div>

        {/* Right Column: Family Connection & Granular Permission Controls */}
        <div className="lg:col-span-7 space-y-4">
          {permissions.isParentOnProfile && activeProfile ? (
            <>
              <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <UserPlus className="w-4 h-4 text-blue-700" />
                    <span>Invite Family Caregiver</span>
                  </h2>
                  <div className="flex items-center gap-2">
                    <select
                      value={invitePerm}
                      onChange={(e) => setInvitePerm(e.target.value as CarePermission)}
                      className="min-h-[36px] px-2.5 rounded-xl border border-slate-300 text-xs bg-white"
                    >
                      <option value="manage">Default: View & Manage</option>
                      <option value="view">Default: View Only</option>
                    </select>
                    <button
                      type="button"
                      onClick={handleGenerateInvite}
                      className="min-h-[36px] px-3.5 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 cursor-pointer"
                    >
                      Generate Code
                    </button>
                  </div>
                </div>

                {latestCode && (
                  <div className="bg-blue-50 border border-blue-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <p className="text-sm font-mono-tabular font-bold text-blue-900">
                      {latestCode}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(latestCode);
                        setCopiedCode(true);
                        setTimeout(() => setCopiedCode(false), 2000);
                      }}
                      className="inline-flex items-center gap-1 min-h-[32px] px-2.5 rounded-lg bg-white border border-blue-200 text-xs font-semibold text-blue-800 cursor-pointer"
                    >
                      {copiedCode ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedCode ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                )}

                {activeOpenInvites.length > 0 && (
                  <p className="text-xs text-slate-500">
                    Active open codes:{' '}
                    <span className="font-mono-tabular font-semibold text-slate-700">
                      {activeOpenInvites.map((i) => i.code).join(' · ')}
                    </span>
                  </p>
                )}

                {pendingApprovalInvites.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 space-y-2">
                    <p className="text-xs font-bold text-amber-900">
                      Pending Caregiver Requests ({pendingApprovalInvites.length})
                    </p>
                    {pendingApprovalInvites.map((inv) => (
                      <div
                        key={inv.code}
                        className="flex flex-wrap items-center justify-between gap-2 bg-amber-50/70 border border-amber-200 rounded-xl p-3"
                      >
                        <div>
                          <p className="text-sm font-bold text-slate-900">
                            {inv.requesterName} ·{' '}
                            <span className="font-normal text-slate-600">{inv.relationship}</span>
                          </p>
                          <p className="text-xs text-slate-500 font-mono-tabular">Code: {inv.code}</p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onApproveInvite(inv, 'manage')}
                            className="min-h-[34px] px-3 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 cursor-pointer"
                          >
                            Approve (Manage)
                          </button>
                          <button
                            type="button"
                            onClick={() => onApproveInvite(inv, 'view')}
                            className="min-h-[34px] px-3 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            Approve (View)
                          </button>
                          <button
                            type="button"
                            onClick={() => onRevokeInvite(inv)}
                            className="min-h-[34px] px-2.5 rounded-lg border border-red-200 text-xs font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
                          >
                            Decline
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-700" />
                    <span>Caregiver Granular Permissions</span>
                  </h2>
                  <span className="text-xs text-slate-500">
                    {approvedConnections.length} connected
                  </span>
                </div>

                {approvedConnections.length === 0 ? (
                  <p className="text-sm text-slate-500 py-3">
                    No family caregivers connected yet. Generate an invite code above to connect family members.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {approvedConnections.map((conn) => {
                      const perms = resolveConnectionGranularPermissions(conn);

                      return (
                        <div
                          key={conn.uid}
                          className="border border-slate-200 rounded-xl p-3.5 space-y-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="text-sm font-bold text-slate-900">{conn.name}</p>
                              <p className="text-xs text-slate-500">
                                {conn.relationship} · Code {conn.inviteCode || 'Connected'}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => onRemoveConnection(conn.uid)}
                              className="min-h-[34px] px-3 rounded-lg border border-red-200 text-xs font-semibold text-red-700 hover:bg-red-50 cursor-pointer"
                            >
                              Remove Access
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 pt-2 border-t border-slate-100">
                            {PERMISSION_LABELS.map((item) => (
                              <label
                                key={item.key}
                                className="flex items-center justify-between gap-2 bg-slate-50 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-800 cursor-pointer"
                              >
                                <span>{item.label}</span>
                                <input
                                  type="checkbox"
                                  checked={perms[item.key]}
                                  onChange={(e) => {
                                    const next: GranularPermissions = {
                                      ...perms,
                                      [item.key]: e.target.checked,
                                    };
                                    if (item.key === 'editRecords' && e.target.checked) {
                                      next.viewRecords = true;
                                    }
                                    if (item.key === 'viewRecords' && !e.target.checked) {
                                      next.editRecords = false;
                                    }
                                    if (item.key === 'editMedications' && e.target.checked) {
                                      next.viewSchedules = true;
                                    }
                                    if (item.key === 'viewSchedules' && !e.target.checked) {
                                      next.editMedications = false;
                                    }
                                    if (item.key === 'manageAppointments' && e.target.checked) {
                                      next.viewAppointments = true;
                                    }
                                    if (item.key === 'viewAppointments' && !e.target.checked) {
                                      next.manageAppointments = false;
                                    }
                                    onUpdateCaregiverGranularPermissions(conn.uid, next);
                                  }}
                                  className="w-4 h-4 rounded border-slate-300 text-blue-600"
                                />
                              </label>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-emerald-700" />
                  <span>Claim a Caregiver-Created Profile</span>
                </h2>
                <p className="text-xs text-slate-600">
                  If a family member created your profile first and shared a Parent invite code, enter it here to link your account.
                </p>
                <form onSubmit={handleJoinSubmit} className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    required
                    value={joinCode}
                    onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                    placeholder="Parent invite code (e.g., TT-AB12CD)"
                    className="flex-1 min-w-[180px] min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm uppercase font-mono-tabular"
                  />
                  <button
                    type="submit"
                    className="min-h-[40px] px-4 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 cursor-pointer"
                  >
                    Claim Profile
                  </button>
                </form>
                {joinStatus && (
                  <p className="text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded-xl px-3 py-2">
                    {joinStatus}
                  </p>
                )}
              </section>
            </>
          ) : (
            <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Users className="w-4 h-4 text-blue-700" />
                <span>Connect to a Parent Account</span>
              </h2>
              <form onSubmit={handleJoinSubmit} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value)}
                  placeholder="Invite code (e.g., TT-AB12CD)"
                  className="min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm uppercase font-mono-tabular"
                />
                <input
                  type="text"
                  value={joinRelation}
                  onChange={(e) => setJoinRelation(e.target.value)}
                  placeholder="Relationship (e.g., Daughter)"
                  className="min-h-[40px] px-3 rounded-xl border border-slate-300 text-sm"
                />
                <button
                  type="submit"
                  className="min-h-[40px] px-4 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 cursor-pointer"
                >
                  Request Parent Access
                </button>
              </form>
              {joinStatus && (
                <p className="text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded-xl px-3 py-2">
                  {joinStatus}
                </p>
              )}

              {activeProfile && (
                <div className="pt-3 border-t border-slate-100 space-y-2">
                  <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5 text-emerald-700" />
                    <span>Your Active Permissions for {activeProfile.parentName}</span>
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                    {PERMISSION_LABELS.map((item) => {
                      const allowed = permissions.granularPermissions[item.key];
                      return (
                        <div
                          key={item.key}
                          className={`rounded-lg px-2.5 py-2 border font-medium ${
                            allowed
                              ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                              : 'bg-slate-50 border-slate-200 text-slate-500'
                          }`}
                        >
                          {item.label}: {allowed ? 'Allowed' : 'Restricted'}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {requestedInvites.length > 0 && (
                <div className="pt-3 border-t border-slate-100 space-y-1.5">
                  <p className="text-xs font-bold text-slate-700">Your Access Requests</p>
                  {requestedInvites.map((inv) => (
                    <div
                      key={inv.code}
                      className="flex items-center justify-between text-xs bg-slate-50 rounded-lg px-3 py-2"
                    >
                      <span className="font-medium text-slate-800">
                        {inv.parentName} · Code {inv.code}
                      </span>
                      <span className="capitalize font-semibold text-blue-700">
                        {inv.status.replace('_', ' ')}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Compact Contact Support Card */}
          <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <LifeBuoy className="w-4 h-4 text-blue-700" />
              <span>Contact Support</span>
            </h2>
            <p className="text-xs text-slate-600">
              Report account, alert, or family-access issues. Please do not include sensitive medical reports here.
            </p>
            <form onSubmit={handleSupportSubmit} className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  value={supportCategory}
                  onChange={(e) =>
                    setSupportCategory(
                      e.target.value as 'general' | 'account' | 'notifications' | 'family_access' | 'bug'
                    )
                  }
                  className="min-h-[38px] px-3 rounded-xl border border-slate-300 text-xs bg-white"
                >
                  <option value="general">General</option>
                  <option value="account">Account</option>
                  <option value="notifications">Reminders / Alerts</option>
                  <option value="family_access">Family Access</option>
                  <option value="bug">App Issue</option>
                </select>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={140}
                  value={supportSubject}
                  onChange={(e) => setSupportSubject(e.target.value)}
                  placeholder="Short subject"
                  className="sm:col-span-2 min-h-[38px] px-3 rounded-xl border border-slate-300 text-xs"
                />
              </div>
              <textarea
                required
                minLength={10}
                maxLength={1500}
                rows={2}
                value={supportMessage}
                onChange={(e) => setSupportMessage(e.target.value)}
                placeholder="Describe the issue..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-slate-600">{supportStatus}</span>
                <button
                  type="submit"
                  disabled={submittingSupport}
                  className="min-h-[36px] px-4 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 cursor-pointer"
                >
                  {submittingSupport ? 'Submitting...' : 'Submit Request'}
                </button>
              </div>
            </form>

            {ownTickets.length > 0 && (
              <div className="pt-2 border-t border-slate-100 space-y-1.5">
                <p className="text-xs font-bold text-slate-700">Your Recent Requests</p>
                {ownTickets.slice(0, 3).map((t) => (
                  <div
                    key={t.id}
                    className="bg-slate-50 rounded-lg px-3 py-2 text-xs space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800 truncate">{t.subject}</span>
                      <span className="capitalize font-semibold text-blue-700 whitespace-nowrap">
                        {t.status.replace('_', ' ')}
                      </span>
                    </div>
                    {t.admin_note && (
                      <p className="text-[11px] text-slate-600">Support note: {t.admin_note}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
