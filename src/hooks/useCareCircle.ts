import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  type AuthUser,
  createAvatarSignedUrl,
  deleteAccountViaBackend,
  deleteCareFile,
  formatAuthError,
  isProtectedDocumentPath,
  isSupabaseConfigured,
  loginWithEmail,
  redeemInviteViaBackend,
  registerWebPush,
  registerWithEmail,
  resendVerificationEmail,
  resetPasswordEmail,
  sanitizeSafeUrl,
  signInWithGoogle,
  signOutAccount,
  supabase,
  updateAccountEmail,
  updateAccountPassword,
  updateAuthDisplayName,
} from '../lib/supabase';
import {
  DEFAULT_CURRENCY,
  DEFAULT_DATE_FORMAT,
  DEFAULT_LOCALE,
  DEFAULT_TIMEZONE,
  type DateFormatOption,
} from '../lib/locale';
import { isValidIanaTimezone } from '../lib/timezone';
import {
  type AccountRole,
  type ActivityLog,
  type ActivityType,
  type Appointment,
  BLUEPRINT_LIMITS,
  type CareConnection,
  type CareInvite,
  type CareNotification,
  type CarePermission,
  type CareProfile,
  clampStr,
  type DoseLog,
  type GranularPermissions,
  type HealthRecord,
  type Medication,
  type RefillLog,
  type UserAccount,
  type UserRole,
} from '../types/care';
import {
  buildTodaySchedule,
  getTimeSlot,
  getTodayDateString,
  makeDoseLogId,
} from '../lib/schedule';
import {
  defaultGranularPermissionsFor,
  deriveConnectionFlags,
  deriveProfilePermissions,
  EMPTY_PERMISSIONS,
  resolveConnectionGranularPermissions,
} from '../lib/permissions';

function sanitizeMediaRef(raw: string | undefined): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (isProtectedDocumentPath(trimmed) && !trimmed.includes('..')) {
    return clampStr(trimmed, BLUEPRINT_LIMITS.URL_MAX);
  }
  return clampStr(sanitizeSafeUrl(trimmed), BLUEPRINT_LIMITS.URL_MAX);
}

function getErrorMessage(error: unknown, fallback = 'Operation failed. Please try again.'): string {
  if (error instanceof Error && error.message) return error.message;
  if (error && typeof error === 'object' && 'message' in error) {
    const msg = String((error as { message?: unknown }).message || '').trim();
    if (msg) return msg;
  }
  return fallback;
}

interface DbProfileRow {
  id: string;
  email: string;
  display_name: string;
  role: AccountRole;
  photo_storage_path: string;
  account_status: 'active' | 'suspended' | 'pending_deletion';
  created_at: string;
  updated_at: string;
}

interface DbUserPrefsRow {
  user_id: string;
  currency: string;
  locale: string;
  date_format: DateFormatOption;
  timezone: string;
  privacy_share_records_with_caregivers: boolean;
}

interface DbNotifPrefsRow {
  user_id: string;
  notifications_enabled: boolean;
  reminder_minutes_before: number;
  notify_missed_dose: boolean;
  notify_low_stock: boolean;
  notify_appointments: boolean;
}

interface DbCareProfileRow {
  id: string;
  parent_name: string;
  age: number;
  relation_label: string;
  parent_uid: string | null;
  owner_uid: string;
  blood_group: string;
  grace_period_minutes: number;
  timezone: string;
  default_currency: string;
  last_invite_code: string;
  created_at: string;
  updated_at: string;
}

interface DbPermissionRow {
  connection_id: string;
  view_schedules: boolean;
  edit_medications: boolean;
  view_records: boolean;
  edit_records: boolean;
  view_appointments: boolean;
  manage_appointments: boolean;
}

interface DbConnectionRow {
  id: string;
  care_profile_id: string;
  caregiver_uid: string;
  name: string;
  relationship: string;
  status: 'approved' | 'revoked';
  invite_code: string;
  updated_by_uid: string;
  revoked_at: string | null;
  created_at: string;
  updated_at: string;
  caregiver_permissions?: DbPermissionRow | DbPermissionRow[] | null;
}

interface DbInviteRow {
  id: string;
  code: string;
  care_profile_id: string;
  parent_name: string;
  target_role: UserRole;
  requested_permission: CarePermission;
  created_by_uid: string;
  status: CareInvite['status'];
  requester_uid: string | null;
  requester_name: string;
  relationship: string;
  used: boolean;
  used_by_uid: string | null;
  attempt_count: number;
  expires_at: string;
  created_at: string;
  updated_at: string;
}

interface DbScheduleRow {
  id: string;
  medication_id: string;
  care_profile_id: string;
  scheduled_time: string;
  time_slot: string;
  days_of_week: number[];
}

interface DbMedicationRow {
  id: string;
  care_profile_id: string;
  name: string;
  dosage: string;
  form: Medication['form'];
  meal_timing: Medication['mealTiming'];
  instructions: string;
  photo_storage_path: string;
  frequency: Medication['frequency'];
  start_date: string | null;
  end_date: string | null;
  stock_count: number | string;
  initial_quantity: number | string | null;
  low_stock_threshold: number | string;
  estimated_cost: number | string | null;
  currency: string;
  last_refill_date: string | null;
  grace_period_minutes: number;
  refill_reminder_enabled: boolean;
  active: boolean;
  created_by_uid: string;
  created_at: string;
  updated_at: string;
  medication_schedules?: DbScheduleRow[] | null;
}

interface DbDoseLogRow {
  id: string;
  care_profile_id: string;
  medication_id: string;
  medication_name: string;
  dosage: string;
  scheduled_date: string;
  scheduled_time: string;
  status: 'taken' | 'skipped';
  confirmation_source: 'user_confirmed';
  confirmed_by_uid: string;
  confirmed_by_role: UserRole;
  confirmed_by_name: string;
  notes: string;
  taken_at: string;
  created_at: string;
}

interface DbRefillLogRow {
  id: string;
  care_profile_id: string;
  medication_id: string;
  medication_name: string;
  previous_stock: number | string;
  added_quantity: number | string;
  new_stock: number | string;
  cost: number | string | null;
  currency: string;
  performed_by_uid: string;
  performed_by_name: string;
  notes: string;
  created_at: string;
}

interface DbAppointmentRow {
  id: string;
  care_profile_id: string;
  doctor_name: string;
  specialty: string;
  hospital_name: string;
  hospital_address: string;
  phone: string;
  reason: string;
  appointment_at: string;
  reminder_lead_minutes: number;
  notes: string;
  attachment_storage_path: string;
  attachment_name: string;
  consultation_fee: number | string | null;
  currency: string;
  status: Appointment['status'];
  created_by_uid: string;
  created_at: string;
  updated_at: string;
}

interface DbHealthRecordRow {
  id: string;
  care_profile_id: string;
  category: HealthRecord['category'];
  title: string;
  subtitle: string;
  details: string;
  record_date: string | null;
  attachment_storage_path: string;
  attachment_name: string;
  is_primary: boolean;
  created_by_uid: string;
  created_at: string;
  updated_at: string;
}

interface DbNotificationRow {
  id: string;
  care_profile_id: string;
  type: CareNotification['type'];
  title: string;
  message: string;
  related_id: string;
  scheduled_date: string | null;
  scheduled_time: string;
  status: CareNotification['status'];
  delivery_status: CareNotification['deliveryStatus'];
  delivery_note: string;
  created_by: string;
  dismissed_by_uid: string | null;
  dismissed_at: string | null;
  created_at: string;
  updated_at: string;
}

interface DbActivityLogRow {
  id: string;
  care_profile_id: string;
  patient_name: string;
  type: ActivityType;
  description: string;
  actor_uid: string | null;
  actor_name: string;
  actor_role: UserRole;
  related_id: string;
  created_at: string;
}

function mapConnection(row: DbConnectionRow): CareConnection {
  const rawPerm = Array.isArray(row.caregiver_permissions)
    ? row.caregiver_permissions[0]
    : row.caregiver_permissions;

  const permissions: GranularPermissions = rawPerm
    ? {
        viewSchedules: Boolean(rawPerm.view_schedules),
        editMedications: Boolean(rawPerm.edit_medications),
        viewRecords: Boolean(rawPerm.view_records),
        editRecords: Boolean(rawPerm.edit_records),
        viewAppointments: Boolean(rawPerm.view_appointments),
        manageAppointments: Boolean(rawPerm.manage_appointments),
      }
    : { ...EMPTY_PERMISSIONS };

  const { permission } = deriveConnectionFlags(permissions);

  return {
    id: row.id,
    uid: row.caregiver_uid,
    profileId: row.care_profile_id,
    name: row.name,
    relationship: row.relationship,
    permission,
    permissions,
    status: row.status,
    inviteCode: row.invite_code || '',
    updatedByUid: row.updated_by_uid,
    revokedAt: row.revoked_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapCareProfile(
  row: DbCareProfileRow,
  approvedCaregiverIds: string[] = [],
  editorCaregiverIds: string[] = []
): CareProfile {
  return {
    id: row.id,
    parentName: row.parent_name,
    age: row.age,
    relationLabel: row.relation_label,
    parentUid: row.parent_uid || '',
    ownerUid: row.owner_uid,
    caregiverIds: approvedCaregiverIds,
    editorCaregiverIds,
    bloodGroup: row.blood_group || '',
    gracePeriodMinutes: row.grace_period_minutes,
    timezone: row.timezone || DEFAULT_TIMEZONE,
    defaultCurrency: row.default_currency || DEFAULT_CURRENCY,
    lastInviteCode: row.last_invite_code || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapInvite(row: DbInviteRow): CareInvite {
  return {
    id: row.id,
    code: row.code,
    profileId: row.care_profile_id,
    parentName: row.parent_name,
    targetRole: row.target_role,
    requestedPermission: row.requested_permission,
    createdByUid: row.created_by_uid,
    status: row.status,
    requesterUid: row.requester_uid || '',
    requesterName: row.requester_name || '',
    relationship: row.relationship || '',
    used: Boolean(row.used),
    usedByUid: row.used_by_uid || '',
    attemptCount: row.attempt_count,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapMedication(row: DbMedicationRow): Medication {
  const schedules = Array.isArray(row.medication_schedules) ? row.medication_schedules : [];
  const sortedSchedules = [...schedules].sort((a, b) =>
    a.scheduled_time.localeCompare(b.scheduled_time)
  );
  const firstDays = sortedSchedules[0]?.days_of_week;

  return {
    id: row.id,
    profileId: row.care_profile_id,
    name: row.name,
    dosage: row.dosage,
    form: row.form,
    mealTiming: row.meal_timing,
    instructions: row.instructions || '',
    photoUrl: row.photo_storage_path || '',
    frequency: row.frequency,
    times: sortedSchedules.map((s) => s.scheduled_time),
    daysOfWeek: Array.isArray(firstDays) && firstDays.length > 0 ? firstDays : [1, 2, 3, 4, 5, 6, 7],
    startDate: row.start_date || '',
    endDate: row.end_date || '',
    stockCount: Number(row.stock_count ?? 0),
    initialQuantity: row.initial_quantity !== null ? Number(row.initial_quantity) : undefined,
    lowStockThreshold: Number(row.low_stock_threshold ?? 5),
    estimatedCost: row.estimated_cost !== null ? Number(row.estimated_cost) : null,
    currency: row.currency || DEFAULT_CURRENCY,
    lastRefillDate: row.last_refill_date || '',
    gracePeriodMinutes: row.grace_period_minutes,
    refillReminderEnabled: Boolean(row.refill_reminder_enabled),
    active: Boolean(row.active),
    createdByUid: row.created_by_uid,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapDoseLog(row: DbDoseLogRow): DoseLog {
  return {
    id: row.id,
    profileId: row.care_profile_id,
    medicationId: row.medication_id,
    medicationName: row.medication_name,
    dosage: row.dosage,
    scheduledDate: row.scheduled_date,
    scheduledTime: row.scheduled_time,
    status: row.status,
    confirmationSource: row.confirmation_source || 'user_confirmed',
    confirmedByUid: row.confirmed_by_uid,
    confirmedByRole: row.confirmed_by_role,
    confirmedByName: row.confirmed_by_name,
    notes: row.notes || '',
    takenAt: row.taken_at,
    takenAtIso: row.taken_at,
    createdAt: row.created_at,
  };
}

function mapRefillLog(row: DbRefillLogRow): RefillLog {
  return {
    id: row.id,
    profileId: row.care_profile_id,
    medicationId: row.medication_id,
    medicationName: row.medication_name,
    previousStock: Number(row.previous_stock),
    addedQuantity: Number(row.added_quantity),
    newStock: Number(row.new_stock),
    cost: row.cost !== null ? Number(row.cost) : null,
    currency: row.currency || DEFAULT_CURRENCY,
    performedByUid: row.performed_by_uid,
    performedByName: row.performed_by_name,
    notes: row.notes || '',
    createdAt: row.created_at,
    createdAtIso: row.created_at,
  };
}

function mapAppointment(row: DbAppointmentRow): Appointment {
  return {
    id: row.id,
    profileId: row.care_profile_id,
    doctorName: row.doctor_name,
    specialty: row.specialty,
    hospitalName: row.hospital_name,
    hospitalAddress: row.hospital_address || '',
    phone: row.phone || '',
    reason: row.reason || '',
    appointmentAt: row.appointment_at,
    reminderLeadMinutes: row.reminder_lead_minutes,
    notes: row.notes || '',
    attachmentUrl: row.attachment_storage_path || '',
    attachmentName: row.attachment_name || '',
    consultationFee: row.consultation_fee !== null ? Number(row.consultation_fee) : null,
    currency: row.currency || DEFAULT_CURRENCY,
    status: row.status,
    createdByUid: row.created_by_uid,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapHealthRecord(row: DbHealthRecordRow): HealthRecord {
  return {
    id: row.id,
    profileId: row.care_profile_id,
    category: row.category,
    title: row.title,
    subtitle: row.subtitle || '',
    details: row.details || '',
    recordDate: row.record_date || '',
    attachmentUrl: row.attachment_storage_path || '',
    attachmentName: row.attachment_name || '',
    isPrimary: Boolean(row.is_primary),
    createdByUid: row.created_by_uid,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapNotification(row: DbNotificationRow): CareNotification {
  return {
    id: row.id,
    profileId: row.care_profile_id,
    type: row.type,
    title: row.title,
    message: row.message,
    relatedId: row.related_id || '',
    scheduledDate: row.scheduled_date || '',
    scheduledTime: row.scheduled_time || '',
    status: row.status,
    deliveryStatus: row.delivery_status || 'pending',
    deliveryNote: row.delivery_note || '',
    createdByUid: row.created_by || 'edge_scheduler',
    dismissedByUid: row.dismissed_by_uid || '',
    dismissedAt: row.dismissed_at,
    createdAt: row.created_at,
    createdAtIso: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapActivityLog(row: DbActivityLogRow): ActivityLog {
  return {
    id: row.id,
    profileId: row.care_profile_id,
    patientName: row.patient_name,
    type: row.type,
    description: row.description,
    actorUid: row.actor_uid || '',
    actorName: row.actor_name,
    actorRole: row.actor_role,
    relatedId: row.related_id || '',
    createdAt: row.created_at,
    createdAtIso: row.created_at,
  };
}

export function useCareCircle() {
  const [authReady, setAuthReady] = useState(!isSupabaseConfigured);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [userAccount, setUserAccount] = useState<UserAccount | null>(null);
  const [needsRoleOnboarding, setNeedsRoleOnboarding] = useState(false);

  const [previewRoleView, setPreviewRoleView] = useState<UserRole>('caregiver');

  const [profiles, setProfiles] = useState<CareProfile[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string>('');
  const [medications, setMedications] = useState<Medication[]>([]);
  const [doseLogs, setDoseLogs] = useState<DoseLog[]>([]);
  const [refillLogs, setRefillLogs] = useState<RefillLog[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [healthRecords, setHealthRecords] = useState<HealthRecord[]>([]);
  const [notifications, setNotifications] = useState<CareNotification[]>([]);
  const [connections, setConnections] = useState<CareConnection[]>([]);
  const [connectionsReadyProfileId, setConnectionsReadyProfileId] = useState<string>('');
  const [activityLogs, setActivityLogs] = useState<ActivityLog[]>([]);
  const [allActivityLogs, setAllActivityLogs] = useState<ActivityLog[]>([]);
  const [createdInvites, setCreatedInvites] = useState<CareInvite[]>([]);
  const [requestedInvites, setRequestedInvites] = useState<CareInvite[]>([]);
  const [liveLoading, setLiveLoading] = useState(false);
  const [confirmingDoseKeys, setConfirmingDoseKeys] = useState<string[]>([]);
  const [statusBanner, setStatusBanner] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  const [nowTick, setNowTick] = useState<Date>(() => new Date());
  const confirmingRef = useRef<Set<string>>(new Set());
  const registeringRef = useRef(false);

  useEffect(() => {
    const timer = window.setInterval(() => setNowTick(new Date()), 60000);
    return () => window.clearInterval(timer);
  }, []);

  const showToast = useCallback((type: 'success' | 'error' | 'info', text: string) => {
    setStatusBanner({ type, text });
    window.setTimeout(() => {
      setStatusBanner((prev) => (prev?.text === text ? null : prev));
    }, 5500);
  }, []);

  const clearSignedOutState = useCallback(() => {
    setUserAccount(null);
    setNeedsRoleOnboarding(false);
    setProfiles([]);
    setActiveProfileId('');
    setMedications([]);
    setDoseLogs([]);
    setRefillLogs([]);
    setAppointments([]);
    setHealthRecords([]);
    setNotifications([]);
    setConnections([]);
    setConnectionsReadyProfileId('');
    setActivityLogs([]);
    setAllActivityLogs([]);
    setCreatedInvites([]);
    setRequestedInvites([]);
    setPreviewRoleView('parent');
  }, []);

  const loadUserAccount = useCallback(async (user: AuthUser): Promise<UserAccount | null> => {
    if (!supabase) return null;
    const { data: profileRow, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();

    if (error) {
      showToast('error', `Could not load user profile: ${error.message}`);
      return null;
    }
    if (!profileRow) return null;

    const p = profileRow as DbProfileRow;
    const [prefsRes, notifRes, tokenRes] = await Promise.all([
      supabase.from('user_preferences').select('*').eq('user_id', user.id).maybeSingle(),
      supabase.from('notification_preferences').select('*').eq('user_id', user.id).maybeSingle(),
      supabase
        .from('device_tokens')
        .select('token')
        .eq('user_id', user.id)
        .eq('active', true)
        .order('last_seen_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    const prefs = prefsRes.data as DbUserPrefsRow | null;
    const notif = notifRes.data as DbNotifPrefsRow | null;
    const signedAvatarUrl = p.photo_storage_path
      ? await createAvatarSignedUrl(p.photo_storage_path)
      : '';
    const uiRole: UserRole = p.role === 'caregiver' ? 'caregiver' : 'parent';

    return {
      uid: p.id,
      email: p.email || user.email || '',
      displayName: p.display_name || (user.user_metadata?.display_name as string) || 'Family Member',
      role: uiRole,
      accountRole: p.role,
      accountStatus: p.account_status,
      photoUrl: signedAvatarUrl,
      photoStoragePath: p.photo_storage_path || '',
      pushToken: (tokenRes.data as { token?: string } | null)?.token || '',
      notificationsEnabled: Boolean(notif?.notifications_enabled),
      reminderMinutesBefore: notif?.reminder_minutes_before ?? 15,
      notifyMissedDose: notif?.notify_missed_dose ?? true,
      notifyLowStock: notif?.notify_low_stock ?? true,
      notifyAppointments: notif?.notify_appointments ?? true,
      privacyShareRecordsWithCaregivers: prefs?.privacy_share_records_with_caregivers ?? true,
      currency: prefs?.currency || DEFAULT_CURRENCY,
      locale: prefs?.locale || DEFAULT_LOCALE,
      dateFormat: prefs?.date_format || DEFAULT_DATE_FORMAT,
      timezone: prefs?.timezone || DEFAULT_TIMEZONE,
      createdAt: p.created_at,
      updatedAt: p.updated_at,
    };
  }, [showToast]);

  // Auth state listener
  useEffect(() => {
    if (!supabase) {
      setAuthReady(true);
      return;
    }

    let active = true;
    const handleSessionUser = async (user: AuthUser | null) => {
      if (!active) return;
      setAuthUser(user);
      if (!user) {
        clearSignedOutState();
        setAuthReady(true);
        return;
      }
      if (registeringRef.current) {
        setAuthReady(true);
        return;
      }
      try {
        const account = await loadUserAccount(user);
        if (!active) return;
        if (account) {
          setUserAccount(account);
          setPreviewRoleView(account.role);
          setNeedsRoleOnboarding(false);
        } else {
          setUserAccount(null);
          setNeedsRoleOnboarding(true);
        }
      } finally {
        if (active) setAuthReady(true);
      }
    };

    supabase.auth.getSession().then(({ data }) => {
      void handleSessionUser(data.session?.user ?? null);
    });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      void handleSessionUser(session?.user ?? null);
    });

    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, [clearSignedOutState, loadUserAccount]);

  const loadLiveProfiles = useCallback(
    async (uid: string) => {
      if (!supabase) return;
      setLiveLoading(true);
      try {
        const { data: cpRows, error: cpErr } = await supabase
          .from('care_profiles')
          .select('*')
          .order('created_at', { ascending: true });

        if (cpErr) throw cpErr;

        const rows = (cpRows || []) as DbCareProfileRow[];
        if (rows.length === 0) {
          setProfiles([]);
          setActiveProfileId('');
          return;
        }

        const profileIds = rows.map((r) => r.id);
        const { data: connRows } = await supabase
          .from('care_connections')
          .select('*, caregiver_permissions(*)')
          .in('care_profile_id', profileIds);

        const mappedConns = ((connRows || []) as DbConnectionRow[]).map(mapConnection);
        const list = rows.map((row) => {
          const profileConns = mappedConns.filter(
            (c) => c.profileId === row.id && c.status === 'approved'
          );
          const caregiverIds = profileConns.map((c) => c.uid);
          const editorCaregiverIds = profileConns
            .filter((c) => deriveConnectionFlags(resolveConnectionGranularPermissions(c)).isEditor)
            .map((c) => c.uid);
          return mapCareProfile(row, caregiverIds, editorCaregiverIds);
        });

        setProfiles(list);
        setActiveProfileId((prev) => {
          if (prev && list.some((p) => p.id === prev)) return prev;
          return list[0]?.id || '';
        });

        // Keep unused param referenced intentionally for call-site clarity
        void uid;
      } catch (err) {
        showToast('error', `Could not load care profiles: ${getErrorMessage(err)}`);
      } finally {
        setLiveLoading(false);
      }
    },
    [showToast]
  );

  const loadInvites = useCallback(async (uid: string) => {
    if (!supabase) return;
    const [createdRes, requestedRes] = await Promise.all([
      supabase
        .from('invitations')
        .select('*')
        .eq('created_by_uid', uid)
        .order('created_at', { ascending: false })
        .limit(30),
      supabase
        .from('invitations')
        .select('*')
        .eq('requester_uid', uid)
        .order('created_at', { ascending: false })
        .limit(20),
    ]);

    if (!createdRes.error) {
      setCreatedInvites(((createdRes.data || []) as DbInviteRow[]).map(mapInvite));
    }
    if (!requestedRes.error) {
      setRequestedInvites(((requestedRes.data || []) as DbInviteRow[]).map(mapInvite));
    }
  }, []);

  useEffect(() => {
    if (!authReady || !authUser || !userAccount) return;
    void loadLiveProfiles(authUser.id);
    void loadInvites(authUser.id);
  }, [authReady, authUser, userAccount, loadLiveProfiles, loadInvites]);

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) || profiles[0] || null,
    [profiles, activeProfileId]
  );

  const loadConnectionsForProfile = useCallback(async (pid: string) => {
    if (!supabase || !pid) {
      setConnections([]);
      setConnectionsReadyProfileId('');
      return;
    }
    const { data, error } = await supabase
      .from('care_connections')
      .select('*, caregiver_permissions(*)')
      .eq('care_profile_id', pid)
      .order('created_at', { ascending: true });

    if (error) {
      setConnections([]);
      setConnectionsReadyProfileId(pid);
      return;
    }
    const mapped = ((data || []) as DbConnectionRow[]).map(mapConnection);
    setConnections(mapped);
    setConnectionsReadyProfileId(pid);
  }, []);

  useEffect(() => {
    if (!authReady || !authUser || !userAccount || !activeProfile?.id) {
      setConnections([]);
      setConnectionsReadyProfileId('');
      return;
    }
    void loadConnectionsForProfile(activeProfile.id);
  }, [authReady, authUser, userAccount, activeProfile?.id, loadConnectionsForProfile]);

  const userConnectionOnActiveProfile = useMemo(
    () => connections.find((c) => c.uid === authUser?.id) || null,
    [connections, authUser?.id]
  );

  const permissions = useMemo(
    () =>
      deriveProfilePermissions(
        activeProfile,
        authUser?.id,
        userAccount?.role,
        userConnectionOnActiveProfile
      ),
    [activeProfile, authUser?.id, userAccount?.role, userConnectionOnActiveProfile]
  );

  const connectionsLoadedForActive =
    Boolean(activeProfile?.id) &&
    (activeProfile?.parentUid === authUser?.id ||
      connectionsReadyProfileId === activeProfile?.id);

  // Scoped loaders for active profile resources
  const loadMedicationsAndLogs = useCallback(async (pid: string) => {
    if (!supabase || !pid) return;
    const [medRes, doseRes, refillRes] = await Promise.all([
      supabase
        .from('medications')
        .select('*, medication_schedules(*)')
        .eq('care_profile_id', pid)
        .order('created_at', { ascending: true }),
      supabase
        .from('dose_logs')
        .select('*')
        .eq('care_profile_id', pid)
        .order('taken_at', { ascending: false })
        .limit(120),
      supabase
        .from('refill_logs')
        .select('*')
        .eq('care_profile_id', pid)
        .order('created_at', { ascending: false })
        .limit(50),
    ]);

    if (!medRes.error) {
      setMedications(((medRes.data || []) as DbMedicationRow[]).map(mapMedication));
    } else {
      setMedications([]);
    }
    if (!doseRes.error) {
      setDoseLogs(((doseRes.data || []) as DbDoseLogRow[]).map(mapDoseLog));
    } else {
      setDoseLogs([]);
    }
    if (!refillRes.error) {
      setRefillLogs(((refillRes.data || []) as DbRefillLogRow[]).map(mapRefillLog));
    } else {
      setRefillLogs([]);
    }
  }, []);

  const loadAppointments = useCallback(async (pid: string) => {
    if (!supabase || !pid) return;
    const { data, error } = await supabase
      .from('appointments')
      .select('*')
      .eq('care_profile_id', pid)
      .order('appointment_at', { ascending: true })
      .limit(80);
    if (!error) setAppointments(((data || []) as DbAppointmentRow[]).map(mapAppointment));
    else setAppointments([]);
  }, []);

  const loadHealthRecords = useCallback(async (pid: string) => {
    if (!supabase || !pid) return;
    const { data, error } = await supabase
      .from('health_records')
      .select('*')
      .eq('care_profile_id', pid)
      .order('created_at', { ascending: false })
      .limit(80);
    if (!error) setHealthRecords(((data || []) as DbHealthRecordRow[]).map(mapHealthRecord));
    else setHealthRecords([]);
  }, []);

  const loadNotifications = useCallback(async (pid: string) => {
    if (!supabase || !pid) return;
    const { data, error } = await supabase
      .from('notifications')
      .select('*')
      .eq('care_profile_id', pid)
      .order('created_at', { ascending: false })
      .limit(80);
    if (!error) setNotifications(((data || []) as DbNotificationRow[]).map(mapNotification));
    else setNotifications([]);
  }, []);

  const loadActivityLogs = useCallback(async (pid: string) => {
    if (!supabase || !pid) return;
    const { data, error } = await supabase
      .from('activity_logs')
      .select('*')
      .eq('care_profile_id', pid)
      .order('created_at', { ascending: false })
      .limit(60);
    if (!error) setActivityLogs(((data || []) as DbActivityLogRow[]).map(mapActivityLog));
    else setActivityLogs([]);
  }, []);

  const loadAllActivityLogs = useCallback(async (profileList: CareProfile[]) => {
    if (!supabase || profileList.length === 0) {
      setAllActivityLogs([]);
      return;
    }
    const { data, error } = await supabase
      .from('activity_logs')
      .select('*')
      .in(
        'care_profile_id',
        profileList.slice(0, 15).map((p) => p.id)
      )
      .order('created_at', { ascending: false })
      .limit(60);
    if (!error) setAllActivityLogs(((data || []) as DbActivityLogRow[]).map(mapActivityLog));
  }, []);

  // Load permission-gated resources whenever active profile or permissions change
  useEffect(() => {
    if (!authReady || !authUser || !userAccount || !activeProfile?.id || !connectionsLoadedForActive) {
      setMedications([]);
      setDoseLogs([]);
      setRefillLogs([]);
      setAppointments([]);
      setHealthRecords([]);
      setNotifications([]);
      setActivityLogs([]);
      return;
    }

    const pid = activeProfile.id;
    if (permissions.canViewSchedules) {
      void loadMedicationsAndLogs(pid);
    } else {
      setMedications([]);
      setDoseLogs([]);
      setRefillLogs([]);
    }

    if (permissions.canViewAppointments) {
      void loadAppointments(pid);
    } else {
      setAppointments([]);
    }

    if (permissions.canViewRecords) {
      void loadHealthRecords(pid);
    } else {
      setHealthRecords([]);
    }

    if (permissions.isParentOnProfile || permissions.isCaregiverOnProfile) {
      void loadNotifications(pid);
      void loadActivityLogs(pid);
    } else {
      setNotifications([]);
      setActivityLogs([]);
    }
  }, [
    authReady,
    authUser,
    userAccount,
    activeProfile?.id,
    connectionsLoadedForActive,
    permissions.canViewSchedules,
    permissions.canViewAppointments,
    permissions.canViewRecords,
    permissions.isParentOnProfile,
    permissions.isCaregiverOnProfile,
    loadMedicationsAndLogs,
    loadAppointments,
    loadHealthRecords,
    loadNotifications,
    loadActivityLogs,
  ]);

  useEffect(() => {
    if (!authReady || !authUser || !userAccount || profiles.length === 0) {
      setAllActivityLogs([]);
      return;
    }
    void loadAllActivityLogs(profiles);
  }, [authReady, authUser, userAccount, profiles, activityLogs, loadAllActivityLogs]);

  // Selective Supabase Realtime subscriptions (matches migration publication)
  useEffect(() => {
    if (!supabase || !authReady || !authUser || !activeProfile?.id) return;
    const pid = activeProfile.id;

    const channel = supabase
      .channel(`care-profile-${pid}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'medications', filter: `care_profile_id=eq.${pid}` },
        () => void loadMedicationsAndLogs(pid)
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'dose_logs', filter: `care_profile_id=eq.${pid}` },
        () => void loadMedicationsAndLogs(pid)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications', filter: `care_profile_id=eq.${pid}` },
        () => void loadNotifications(pid)
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'activity_logs', filter: `care_profile_id=eq.${pid}` },
        () => void loadActivityLogs(pid)
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'care_connections', filter: `care_profile_id=eq.${pid}` },
        () => {
          void loadConnectionsForProfile(pid);
          void loadLiveProfiles(authUser.id);
        }
      )
      .subscribe();

    return () => {
      void supabase?.removeChannel(channel);
    };
  }, [
    authReady,
    authUser,
    activeProfile?.id,
    loadMedicationsAndLogs,
    loadNotifications,
    loadActivityLogs,
    loadConnectionsForProfile,
    loadLiveProfiles,
  ]);

  const accountProfileRole = permissions.accountProfileRole;
  const canManageCare = Boolean(authUser && userAccount && permissions.canManageCare);

  const effectiveRole: UserRole = useMemo(() => {
    if (!authUser || !userAccount) return previewRoleView;
    if (accountProfileRole === 'parent') return 'parent';
    return previewRoleView;
  }, [authUser, userAccount, accountProfileRole, previewRoleView]);

  const todaySchedule = useMemo(
    () => buildTodaySchedule(medications, doseLogs, activeProfile, nowTick),
    [medications, doseLogs, activeProfile, nowTick]
  );

  // Append-only Activity Log helper
  const recordActivity = useCallback(
    async (
      type: ActivityType,
      description: string,
      relatedId = '',
      targetProfile?: CareProfile
    ) => {
      const prof = targetProfile || activeProfile;
      if (!supabase || !prof || !authUser || !userAccount) return;
      const actorRole: UserRole = prof.parentUid === authUser.id ? 'parent' : 'caregiver';
      const { error } = await supabase.from('activity_logs').insert({
        care_profile_id: prof.id,
        patient_name: clampStr(prof.parentName || 'Parent', BLUEPRINT_LIMITS.NAME_MAX),
        type,
        description: clampStr(description, BLUEPRINT_LIMITS.ACTIVITY_DESC_MAX),
        actor_uid: authUser.id,
        actor_name: clampStr(userAccount.displayName || 'Family Member', BLUEPRINT_LIMITS.NAME_MAX),
        actor_role: actorRole,
        related_id: clampStr(relatedId, BLUEPRINT_LIMITS.ID_MAX),
      });
      if (!error && prof.id === activeProfile?.id) {
        void loadActivityLogs(prof.id);
      }
    },
    [activeProfile, authUser, userAccount, loadActivityLogs]
  );

  const ensurePersonalParentProfile = useCallback(
    async (uid: string, parentName: string, timezone = DEFAULT_TIMEZONE, currency = DEFAULT_CURRENCY) => {
      if (!supabase) return '';
      const { data: existing } = await supabase
        .from('care_profiles')
        .select('id')
        .eq('parent_uid', uid)
        .limit(1)
        .maybeSingle();

      if (existing && (existing as { id: string }).id) {
        return (existing as { id: string }).id;
      }

      const { data, error } = await supabase.rpc('create_care_profile_with_owner', {
        p_parent_name: clampStr(parentName || 'Parent', BLUEPRINT_LIMITS.NAME_MAX),
        p_age: 70,
        p_relation_label: 'Self',
        p_blood_group: '',
        p_grace_period_minutes: 30,
        p_timezone: isValidIanaTimezone(timezone) ? timezone : DEFAULT_TIMEZONE,
        p_as_parent: true,
        p_default_currency: currency || DEFAULT_CURRENCY,
      });
      if (error) throw error;
      return (data as DbCareProfileRow).id;
    },
    []
  );

  // Invite & connection actions
  const generateInviteCode = useCallback(
    async (targetRole: UserRole, requestedPermission: CarePermission = 'view'): Promise<string> => {
      if (!supabase || !activeProfile || !authUser) return '';
      const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      const bytes = new Uint8Array(8);
      crypto.getRandomValues(bytes);
      const suffix = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
      const code = `TT-${suffix}`;
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

      const { error } = await supabase.from('invitations').insert({
        code,
        care_profile_id: activeProfile.id,
        parent_name: clampStr(activeProfile.parentName, BLUEPRINT_LIMITS.NAME_MAX),
        target_role: targetRole,
        requested_permission: requestedPermission,
        created_by_uid: authUser.id,
        status: 'open',
        expires_at: expiresAt,
      });

      if (error) {
        showToast('error', `Could not create invite code: ${error.message}`);
        return '';
      }
      await loadInvites(authUser.id);
      showToast('success', `Invitation code ${code} created (valid for 7 days).`);
      return code;
    },
    [activeProfile, authUser, loadInvites, showToast]
  );

  const requestCareAccess = useCallback(
    async (
      rawCode: string,
      relationship = 'Family Caregiver'
    ): Promise<{ ok: boolean; message: string }> => {
      if (!authUser) {
        const msg = 'Please sign in first to enter an invitation code.';
        showToast('error', msg);
        return { ok: false, message: msg };
      }

      const code = rawCode.trim().toUpperCase();
      if (!/^[A-Z0-9_-]{8,32}$/.test(code)) {
        const msg = 'Please enter a valid invitation code (8–32 characters).';
        showToast('error', msg);
        return { ok: false, message: msg };
      }

      try {
        const result = await redeemInviteViaBackend(
          code,
          clampStr(relationship || 'Family Caregiver', BLUEPRINT_LIMITS.RELATION_MAX)
        );
        if (!result.ok) {
          showToast('error', result.message);
          return { ok: false, message: result.message };
        }
        await loadInvites(authUser.id);
        if (result.status === 'approved' && result.profileId) {
          await loadLiveProfiles(authUser.id);
          setActiveProfileId(result.profileId);
        }
        showToast('success', result.message);
        return { ok: true, message: result.message };
      } catch (err) {
        const msg = getErrorMessage(
          err,
          'Unable to redeem invite code. Ensure Supabase Edge Functions are deployed.'
        );
        showToast('error', msg);
        return { ok: false, message: msg };
      }
    },
    [authUser, loadInvites, loadLiveProfiles, showToast]
  );

  const approveCareInvite = useCallback(
    async (invite: CareInvite, permission: CarePermission) => {
      if (!supabase || !authUser) return;
      if (invite.status !== 'pending_approval' || !invite.requesterUid) {
        showToast('error', 'This invitation does not have a pending caregiver request.');
        return;
      }

      const { error } = await supabase.rpc('approve_care_invitation', {
        p_invite_code: invite.code,
        p_permission: permission,
      });

      if (error) {
        showToast('error', `Could not approve invite: ${error.message}`);
        return;
      }

      const targetProfile = profiles.find((p) => p.id === invite.profileId);
      await recordActivity(
        'connection_updated',
        `Connected ${invite.requesterName || 'caregiver'} (${invite.relationship || 'Family'}) as ${
          permission === 'manage' ? 'Care Manager' : 'View Only'
        }`,
        invite.requesterUid,
        targetProfile
      );
      await Promise.all([
        loadInvites(authUser.id),
        loadLiveProfiles(authUser.id),
        activeProfile?.id ? loadConnectionsForProfile(activeProfile.id) : Promise.resolve(),
      ]);
      showToast(
        'success',
        `Approved ${invite.requesterName || 'caregiver'} (${
          permission === 'manage' ? 'View & Manage' : 'View Only'
        }).`
      );
    },
    [authUser, profiles, activeProfile?.id, loadInvites, loadLiveProfiles, loadConnectionsForProfile, recordActivity, showToast]
  );

  const revokeOrDeclineInvite = useCallback(
    async (invite: CareInvite) => {
      if (!supabase || !authUser) return;
      const { error } = await supabase
        .from('invitations')
        .update({ status: 'revoked' })
        .eq('code', invite.code);
      if (error) {
        showToast('error', `Could not revoke invite: ${error.message}`);
        return;
      }
      await loadInvites(authUser.id);
      showToast('info', `Invitation ${invite.code} revoked.`);
    },
    [authUser, loadInvites, showToast]
  );

  const updateCaregiverGranularPermissions = useCallback(
    async (caregiverUid: string, nextPerms: GranularPermissions) => {
      if (!supabase || !activeProfile || !authUser) return;
      if (activeProfile.parentUid !== authUser.id) {
        showToast('error', 'Only the parent account can change caregiver permissions.');
        return;
      }

      const existingConn = connections.find((c) => c.uid === caregiverUid);
      if (!existingConn?.id) {
        showToast('error', 'Caregiver connection record not found.');
        return;
      }

      const { error } = await supabase
        .from('caregiver_permissions')
        .update({
          view_schedules: Boolean(nextPerms.viewSchedules),
          edit_medications: Boolean(nextPerms.editMedications),
          view_records: Boolean(nextPerms.viewRecords),
          edit_records: Boolean(nextPerms.editRecords),
          view_appointments: Boolean(nextPerms.viewAppointments),
          manage_appointments: Boolean(nextPerms.manageAppointments),
          updated_by_uid: authUser.id,
        })
        .eq('connection_id', existingConn.id);

      if (error) {
        showToast('error', `Could not update permissions: ${error.message}`);
        return;
      }

      await recordActivity(
        'connection_updated',
        `Updated permissions for ${existingConn.name || 'caregiver'}`,
        caregiverUid
      );
      await Promise.all([
        loadConnectionsForProfile(activeProfile.id),
        loadLiveProfiles(authUser.id),
      ]);
      showToast('success', `Updated permissions for ${existingConn.name || 'caregiver'}.`);
    },
    [activeProfile, authUser, connections, loadConnectionsForProfile, loadLiveProfiles, recordActivity, showToast]
  );

  const updateCaregiverPermission = useCallback(
    async (caregiverUid: string, nextPermission: CarePermission) => {
      await updateCaregiverGranularPermissions(
        caregiverUid,
        defaultGranularPermissionsFor(nextPermission)
      );
    },
    [updateCaregiverGranularPermissions]
  );

  const removeFamilyConnection = useCallback(
    async (caregiverUid: string) => {
      if (!supabase || !activeProfile || !authUser) return;
      if (activeProfile.parentUid !== authUser.id) {
        showToast('error', 'Only the parent account can remove caregiver access.');
        return;
      }

      const existingConn = connections.find((c) => c.uid === caregiverUid);
      const { error } = await supabase
        .from('care_connections')
        .update({ status: 'revoked', updated_by_uid: authUser.id })
        .eq('care_profile_id', activeProfile.id)
        .eq('caregiver_uid', caregiverUid);

      if (error) {
        showToast('error', `Could not remove caregiver: ${error.message}`);
        return;
      }

      await recordActivity(
        'connection_updated',
        `Removed ${existingConn?.name || 'caregiver'} from care circle`,
        caregiverUid
      );
      await Promise.all([
        loadConnectionsForProfile(activeProfile.id),
        loadLiveProfiles(authUser.id),
      ]);
      showToast('info', `Removed ${existingConn?.name || 'caregiver'} from your care circle.`);
    },
    [activeProfile, authUser, connections, loadConnectionsForProfile, loadLiveProfiles, recordActivity, showToast]
  );

  // Account bootstrap helper
  const initializeUserRecords = useCallback(
    async (user: AuthUser, displayName: string, role: UserRole) => {
      if (!supabase) throw new Error('Supabase is not configured.');
      const cleanName = clampStr(displayName || 'Family Member', BLUEPRINT_LIMITS.NAME_MAX);
      const email = clampStr(user.email || '', BLUEPRINT_LIMITS.EMAIL_MAX);

      const { error: profErr } = await supabase.from('profiles').upsert(
        {
          id: user.id,
          email,
          display_name: cleanName,
          role,
        },
        { onConflict: 'id' }
      );
      if (profErr) throw profErr;

      await Promise.all([
        supabase.from('user_preferences').upsert(
          {
            user_id: user.id,
            currency: DEFAULT_CURRENCY,
            locale: DEFAULT_LOCALE,
            date_format: DEFAULT_DATE_FORMAT,
            timezone: DEFAULT_TIMEZONE,
            privacy_share_records_with_caregivers: true,
          },
          { onConflict: 'user_id' }
        ),
        supabase.from('notification_preferences').upsert(
          {
            user_id: user.id,
            notifications_enabled: false,
            reminder_minutes_before: 15,
            notify_missed_dose: true,
            notify_low_stock: true,
            notify_appointments: true,
          },
          { onConflict: 'user_id' }
        ),
      ]);
    },
    []
  );

  // Authentication Actions
  const signInWithGoogleAccount = useCallback(async () => {
    try {
      await signInWithGoogle();
    } catch (err) {
      throw new Error(formatAuthError(err));
    }
  }, []);

  const registerWithEmailAccount = useCallback(
    async (input: {
      email: string;
      password: string;
      displayName: string;
      role: UserRole;
      inviteCode?: string;
      relationship?: string;
    }) => {
      const cleanName = clampStr(input.displayName || 'Family Member', BLUEPRINT_LIMITS.NAME_MAX);
      registeringRef.current = true;
      try {
        const data = await registerWithEmail(input.email, input.password, cleanName);
        if (!data.user) {
          throw new Error('Registration did not return a user account.');
        }

        if (!data.session) {
          // Email confirmation required by Supabase Auth settings.
          showToast(
            'info',
            `Check your email (${input.email.trim()}) to verify your account, then sign in.`
          );
          return;
        }

        await initializeUserRecords(data.user, cleanName, input.role);
        const loaded = await loadUserAccount(data.user);
        setAuthUser(data.user);
        setUserAccount(loaded);
        setPreviewRoleView(input.role);
        setNeedsRoleOnboarding(false);

        let inviteFailedMsg = '';
        if (input.inviteCode?.trim()) {
          const res = await redeemInviteViaBackend(
            input.inviteCode.trim().toUpperCase(),
            clampStr(input.relationship || 'Family Caregiver', BLUEPRINT_LIMITS.RELATION_MAX)
          );
          if (!res.ok) inviteFailedMsg = res.message;
          else if (res.status === 'approved' && res.profileId) {
            await loadLiveProfiles(data.user.id);
            setActiveProfileId(res.profileId);
          }
          await loadInvites(data.user.id);
        } else if (input.role === 'parent') {
          const pid = await ensurePersonalParentProfile(data.user.id, cleanName);
          await loadLiveProfiles(data.user.id);
          setActiveProfileId(pid);
        }

        if (inviteFailedMsg) {
          showToast(
            'info',
            `Account created for ${cleanName}, but the invite code could not be claimed: ${inviteFailedMsg}`
          );
        } else {
          showToast('success', `Welcome, ${cleanName}. Your ${input.role} account is ready.`);
        }
      } catch (err) {
        throw new Error(formatAuthError(err));
      } finally {
        registeringRef.current = false;
      }
    },
    [
      initializeUserRecords,
      loadUserAccount,
      loadLiveProfiles,
      loadInvites,
      ensurePersonalParentProfile,
      showToast,
    ]
  );

  const loginWithEmailAccount = useCallback(async (email: string, password: string) => {
    try {
      await loginWithEmail(email, password);
    } catch (err) {
      throw new Error(formatAuthError(err));
    }
  }, []);

  const sendPasswordReset = useCallback(
    async (email: string) => {
      try {
        await resetPasswordEmail(email);
        showToast('success', `Password reset link sent to ${email.trim()}.`);
      } catch (err) {
        throw new Error(formatAuthError(err));
      }
    },
    [showToast]
  );

  const changeAccountPassword = useCallback(
    async (newPassword: string) => {
      try {
        await updateAccountPassword(newPassword);
        showToast('success', 'Password updated successfully.');
      } catch (err) {
        throw new Error(formatAuthError(err));
      }
    },
    [showToast]
  );

  const changeAccountEmail = useCallback(
    async (newEmail: string) => {
      try {
        await updateAccountEmail(newEmail);
        showToast(
          'info',
          `Verification link sent to ${newEmail.trim()}. Confirm it to complete the email change.`
        );
      } catch (err) {
        throw new Error(formatAuthError(err));
      }
    },
    [showToast]
  );

  const deleteUserAccount = useCallback(async () => {
    const result = await deleteAccountViaBackend();
    if (!result.ok) {
      throw new Error(result.message);
    }
    await signOutAccount();
    clearSignedOutState();
    setAuthUser(null);
    showToast('info', 'Your Tablet Time account has been permanently deleted.');
  }, [clearSignedOutState, showToast]);

  const handleSignOut = useCallback(async () => {
    await signOutAccount();
    clearSignedOutState();
    setAuthUser(null);
    showToast('info', 'Signed out cleanly.');
  }, [clearSignedOutState, showToast]);

  const sendVerificationEmailToUser = useCallback(async () => {
    if (!authUser?.email) return;
    try {
      await resendVerificationEmail(authUser.email);
      showToast('success', `Verification email sent to ${authUser.email}.`);
    } catch (err) {
      showToast('error', formatAuthError(err));
    }
  }, [authUser?.email, showToast]);

  const updateUserProfile = useCallback(
    async (displayName: string) => {
      if (!supabase || !authUser || !userAccount) return;
      const cleanName = clampStr(displayName, BLUEPRINT_LIMITS.NAME_MAX);
      if (!cleanName) return;
      const { error } = await supabase
        .from('profiles')
        .update({ display_name: cleanName })
        .eq('id', authUser.id);
      if (error) {
        showToast('error', `Could not update profile: ${error.message}`);
        return;
      }
      await updateAuthDisplayName(cleanName);
      setUserAccount({ ...userAccount, displayName: cleanName });
      showToast('success', 'Profile updated.');
    },
    [authUser, userAccount, showToast]
  );

  const updateUserSettings = useCallback(
    async (updates: {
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
    }) => {
      if (!supabase || !authUser || !userAccount) return;

      const nextAccount: UserAccount = { ...userAccount };
      const profileUpdate: Record<string, unknown> = {};
      const prefsUpdate: Record<string, unknown> = {};
      const notifUpdate: Record<string, unknown> = {};

      if (typeof updates.displayName === 'string' && updates.displayName.trim()) {
        const cleanName = clampStr(updates.displayName, BLUEPRINT_LIMITS.NAME_MAX);
        profileUpdate.display_name = cleanName;
        nextAccount.displayName = cleanName;
      }
      if (typeof updates.photoStoragePath === 'string') {
        profileUpdate.photo_storage_path = updates.photoStoragePath;
        nextAccount.photoStoragePath = updates.photoStoragePath;
        if (updates.photoUrl) nextAccount.photoUrl = updates.photoUrl;
      }
      if (typeof updates.reminderMinutesBefore === 'number') {
        const mins = Math.max(0, Math.min(120, Math.round(updates.reminderMinutesBefore)));
        notifUpdate.reminder_minutes_before = mins;
        nextAccount.reminderMinutesBefore = mins;
      }
      if (typeof updates.notifyMissedDose === 'boolean') {
        notifUpdate.notify_missed_dose = updates.notifyMissedDose;
        nextAccount.notifyMissedDose = updates.notifyMissedDose;
      }
      if (typeof updates.notifyLowStock === 'boolean') {
        notifUpdate.notify_low_stock = updates.notifyLowStock;
        nextAccount.notifyLowStock = updates.notifyLowStock;
      }
      if (typeof updates.notifyAppointments === 'boolean') {
        notifUpdate.notify_appointments = updates.notifyAppointments;
        nextAccount.notifyAppointments = updates.notifyAppointments;
      }
      if (typeof updates.privacyShareRecordsWithCaregivers === 'boolean') {
        prefsUpdate.privacy_share_records_with_caregivers =
          updates.privacyShareRecordsWithCaregivers;
        nextAccount.privacyShareRecordsWithCaregivers =
          updates.privacyShareRecordsWithCaregivers;
      }
      if (typeof updates.currency === 'string' && /^[A-Z]{3}$/.test(updates.currency)) {
        prefsUpdate.currency = updates.currency;
        nextAccount.currency = updates.currency;
      }
      if (typeof updates.locale === 'string' && updates.locale.trim()) {
        prefsUpdate.locale = updates.locale.trim();
        nextAccount.locale = updates.locale.trim();
      }
      if (
        updates.dateFormat === 'DD/MM/YYYY' ||
        updates.dateFormat === 'MM/DD/YYYY' ||
        updates.dateFormat === 'YYYY-MM-DD'
      ) {
        prefsUpdate.date_format = updates.dateFormat;
        nextAccount.dateFormat = updates.dateFormat;
      }
      if (typeof updates.timezone === 'string' && isValidIanaTimezone(updates.timezone)) {
        prefsUpdate.timezone = updates.timezone;
        nextAccount.timezone = updates.timezone;
      }

      try {
        if (Object.keys(profileUpdate).length > 0) {
          const { error } = await supabase
            .from('profiles')
            .update(profileUpdate)
            .eq('id', authUser.id);
          if (error) throw error;
          if (typeof profileUpdate.display_name === 'string') {
            await updateAuthDisplayName(profileUpdate.display_name);
          }
        }
        if (Object.keys(prefsUpdate).length > 0) {
          const { error } = await supabase
            .from('user_preferences')
            .upsert({ user_id: authUser.id, ...prefsUpdate }, { onConflict: 'user_id' });
          if (error) throw error;
        }
        if (Object.keys(notifUpdate).length > 0) {
          const { error } = await supabase
            .from('notification_preferences')
            .upsert({ user_id: authUser.id, ...notifUpdate }, { onConflict: 'user_id' });
          if (error) throw error;
        }

        // Keep approved caregiver permissions aligned if parent toggles global record sharing
        if (
          typeof updates.privacyShareRecordsWithCaregivers === 'boolean' &&
          activeProfile &&
          activeProfile.parentUid === authUser.id
        ) {
          const share = updates.privacyShareRecordsWithCaregivers;
          const approved = connections.filter((c) => c.status === 'approved' && c.id);
          await Promise.all(
            approved.map((conn) =>
              supabase!
                .from('caregiver_permissions')
                .update({
                  view_records: share,
                  edit_records: share ? Boolean(conn.permissions?.editRecords) : false,
                  updated_by_uid: authUser.id,
                })
                .eq('connection_id', conn.id!)
            )
          );
          await loadConnectionsForProfile(activeProfile.id);
        }

        setUserAccount(nextAccount);
        showToast('success', 'Settings saved.');
      } catch (err) {
        showToast('error', `Could not save settings: ${getErrorMessage(err)}`);
      }
    },
    [authUser, userAccount, activeProfile, connections, loadConnectionsForProfile, showToast]
  );

  const completeOnboarding = useCallback(
    async (role: UserRole, displayName: string, inviteCode?: string) => {
      if (!authUser) return;
      const cleanName = clampStr(
        displayName || (authUser.user_metadata?.display_name as string) || 'Family Member',
        BLUEPRINT_LIMITS.NAME_MAX
      );
      try {
        await initializeUserRecords(authUser, cleanName, role);
        const loaded = await loadUserAccount(authUser);
        setUserAccount(loaded);
        setPreviewRoleView(role);
        setNeedsRoleOnboarding(false);

        if (inviteCode?.trim()) {
          const res = await requestCareAccess(inviteCode.trim().toUpperCase(), 'Family Caregiver');
          if (!res.ok) {
            showToast('info', `Profile created, but invite code failed: ${res.message}`);
          }
        } else if (role === 'parent') {
          const pid = await ensurePersonalParentProfile(authUser.id, cleanName);
          await loadLiveProfiles(authUser.id);
          setActiveProfileId(pid);
        }
        showToast('success', `Welcome to Tablet Time, ${cleanName}.`);
      } catch (err) {
        showToast('error', `Could not complete setup: ${getErrorMessage(err)}`);
      }
    },
    [authUser, initializeUserRecords, loadUserAccount, requestCareAccess, ensurePersonalParentProfile, loadLiveProfiles, showToast]
  );

  const createCareProfile = useCallback(
    async (input: {
      parentName: string;
      age: number;
      relationLabel: string;
      bloodGroup: string;
      gracePeriodMinutes: number;
      timezone?: string;
    }) => {
      if (!supabase || !authUser || !userAccount) {
        showToast('error', 'Please sign in to create a care profile.');
        return;
      }
      const asParent = userAccount.role === 'parent';
      const tz = isValidIanaTimezone(input.timezone)
        ? input.timezone
        : userAccount.timezone || DEFAULT_TIMEZONE;

      const { data, error } = await supabase.rpc('create_care_profile_with_owner', {
        p_parent_name: clampStr(input.parentName || 'Parent', BLUEPRINT_LIMITS.NAME_MAX),
        p_age: Math.max(1, Math.min(130, Math.round(input.age || 70))),
        p_relation_label: clampStr(input.relationLabel || 'Parent', BLUEPRINT_LIMITS.RELATION_MAX),
        p_blood_group: clampStr(input.bloodGroup || '', BLUEPRINT_LIMITS.BLOOD_GROUP_MAX),
        p_grace_period_minutes: Math.max(5, Math.min(240, Math.round(input.gracePeriodMinutes || 30))),
        p_timezone: tz,
        p_as_parent: asParent,
        p_default_currency: userAccount.currency || DEFAULT_CURRENCY,
      });

      if (error) {
        showToast('error', `Could not create care profile: ${error.message}`);
        return;
      }

      const created = data as DbCareProfileRow;
      await loadLiveProfiles(authUser.id);
      setActiveProfileId(created.id);
      showToast('success', `Created care profile for ${created.parent_name}.`);
    },
    [authUser, userAccount, loadLiveProfiles, showToast]
  );

  const updateCareProfileSettings = useCallback(
    async (updates: {
      parentName: string;
      age: number;
      relationLabel: string;
      bloodGroup: string;
      gracePeriodMinutes: number;
      timezone?: string;
      defaultCurrency?: string;
    }) => {
      if (!supabase || !activeProfile || !authUser) return;
      const nextTimezone = isValidIanaTimezone(updates.timezone)
        ? updates.timezone
        : isValidIanaTimezone(activeProfile.timezone)
        ? activeProfile.timezone
        : DEFAULT_TIMEZONE;

      const { error } = await supabase
        .from('care_profiles')
        .update({
          parent_name: clampStr(updates.parentName, BLUEPRINT_LIMITS.NAME_MAX),
          age: Math.max(1, Math.min(130, Math.round(updates.age))),
          relation_label: clampStr(updates.relationLabel, BLUEPRINT_LIMITS.RELATION_MAX),
          blood_group: clampStr(updates.bloodGroup, BLUEPRINT_LIMITS.BLOOD_GROUP_MAX),
          grace_period_minutes: Math.max(5, Math.min(240, Math.round(updates.gracePeriodMinutes))),
          timezone: nextTimezone,
          default_currency:
            updates.defaultCurrency && /^[A-Z]{3}$/.test(updates.defaultCurrency)
              ? updates.defaultCurrency
              : activeProfile.defaultCurrency || DEFAULT_CURRENCY,
        })
        .eq('id', activeProfile.id);

      if (error) {
        showToast('error', `Could not update care profile: ${error.message}`);
        return;
      }
      await loadLiveProfiles(authUser.id);
      showToast('success', 'Care profile updated.');
    },
    [activeProfile, authUser, loadLiveProfiles, showToast]
  );

  // Atomic Dose Confirmation (supports 'taken' and 'skipped')
  const confirmDoseTaken = useCallback(
    async (
      med: Medication,
      scheduledDate: string,
      scheduledTime: string,
      notes = '',
      status: 'taken' | 'skipped' = 'taken'
    ) => {
      if (!supabase || !activeProfile || !authUser || !userAccount) return;
      if (!permissions.canEditMedications) {
        showToast('error', 'You have view-only schedule access and cannot confirm doses.');
        return;
      }
      const doseKey = makeDoseLogId(med.id, scheduledDate, scheduledTime);
      if (confirmingRef.current.has(doseKey)) return;
      if (
        doseLogs.some(
          (l) =>
            l.medicationId === med.id &&
            l.scheduledDate === scheduledDate &&
            l.scheduledTime === scheduledTime
        )
      ) {
        showToast('info', `${med.name} at ${scheduledTime} is already logged.`);
        return;
      }

      confirmingRef.current.add(doseKey);
      setConfirmingDoseKeys((prev) => [...prev, doseKey]);

      try {
        const { error } = await supabase.rpc('confirm_dose_and_deduct_stock', {
          p_care_profile_id: activeProfile.id,
          p_medication_id: med.id,
          p_scheduled_date: scheduledDate,
          p_scheduled_time: scheduledTime,
          p_status: status,
          p_notes: clampStr(notes, 240),
        });

        if (error) {
          if (error.message.toLowerCase().includes('duplicate') || error.code === '23505') {
            showToast('info', `${med.name} at ${scheduledTime} was already logged.`);
            return;
          }
          throw error;
        }

        await recordActivity(
          status === 'skipped' ? 'dose_skipped' : 'dose_confirmed',
          status === 'skipped'
            ? `Marked ${med.name} (${med.dosage}) at ${scheduledTime} as skipped`
            : `Confirmed ${med.name} (${med.dosage}) scheduled for ${scheduledTime}`,
          med.id
        );
        await loadMedicationsAndLogs(activeProfile.id);
        showToast(
          'success',
          status === 'skipped'
            ? `Marked ${med.name} as skipped.`
            : `Confirmed ${med.name} (${med.dosage}) as TAKEN.`
        );
      } catch (err) {
        showToast('error', `Could not log ${med.name}: ${getErrorMessage(err)}`);
      } finally {
        confirmingRef.current.delete(doseKey);
        setConfirmingDoseKeys((prev) => prev.filter((k) => k !== doseKey));
      }
    },
    [
      activeProfile,
      authUser,
      userAccount,
      permissions.canEditMedications,
      doseLogs,
      recordActivity,
      loadMedicationsAndLogs,
      showToast,
    ]
  );

  // Medication CRUD + medication_schedules sync
  const saveMedication = useCallback(
    async (
      medInput: Omit<Medication, 'id' | 'profileId' | 'createdByUid' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ) => {
      if (!supabase || !activeProfile || !authUser) return;
      if (!permissions.canEditMedications) {
        showToast('error', 'You do not have permission to edit medications.');
        return;
      }

      const today = getTodayDateString(new Date(), activeProfile.timezone);
      const stockNum = Math.max(0, Math.min(50000, Number(medInput.stockCount || 0)));
      const initNum =
        typeof medInput.initialQuantity === 'number'
          ? Math.max(0, Math.min(50000, Number(medInput.initialQuantity)))
          : stockNum;
      const currency =
        medInput.currency && /^[A-Z]{3}$/.test(medInput.currency)
          ? medInput.currency
          : userAccount?.currency || DEFAULT_CURRENCY;

      const rowPayload = {
        care_profile_id: activeProfile.id,
        name: clampStr(medInput.name, BLUEPRINT_LIMITS.MED_NAME_MAX),
        dosage: clampStr(medInput.dosage, BLUEPRINT_LIMITS.DOSAGE_MAX),
        form: medInput.form,
        meal_timing: medInput.mealTiming,
        instructions: clampStr(medInput.instructions, BLUEPRINT_LIMITS.INSTRUCTIONS_MAX),
        photo_storage_path: sanitizeMediaRef(medInput.photoUrl),
        frequency: medInput.frequency || 'once_daily',
        start_date: medInput.startDate?.trim() || today,
        end_date: medInput.endDate?.trim() || null,
        stock_count: stockNum,
        initial_quantity: initNum,
        low_stock_threshold: Math.max(0, Math.min(5000, Number(medInput.lowStockThreshold ?? 5))),
        estimated_cost:
          typeof medInput.estimatedCost === 'number' && !Number.isNaN(medInput.estimatedCost)
            ? Math.max(0, medInput.estimatedCost)
            : null,
        currency,
        last_refill_date: medInput.lastRefillDate?.trim() || today,
        grace_period_minutes: Math.max(5, Math.min(240, Math.round(medInput.gracePeriodMinutes || 30))),
        refill_reminder_enabled: Boolean(medInput.refillReminderEnabled),
        active: Boolean(medInput.active),
      };

      try {
        let medId = existingId || '';
        if (existingId) {
          const { error } = await supabase
            .from('medications')
            .update(rowPayload)
            .eq('id', existingId)
            .eq('care_profile_id', activeProfile.id);
          if (error) throw error;
        } else {
          const { data, error } = await supabase
            .from('medications')
            .insert({ ...rowPayload, created_by_uid: authUser.id })
            .select('id')
            .single();
          if (error) throw error;
          medId = (data as { id: string }).id;
        }

        // Replace schedules atomically in sequence for this medication
        await supabase.from('medication_schedules').delete().eq('medication_id', medId);
        const days =
          Array.isArray(medInput.daysOfWeek) && medInput.daysOfWeek.length > 0
            ? medInput.daysOfWeek.filter((d) => d >= 1 && d <= 7)
            : [1, 2, 3, 4, 5, 6, 7];
        const uniqueTimes = Array.from(
          new Set(medInput.times.map((t) => t.trim()).filter((t) => /^\d{2}:\d{2}$/.test(t)))
        ).slice(0, BLUEPRINT_LIMITS.TIMES_MAX);

        if (uniqueTimes.length > 0) {
          const { error: schedErr } = await supabase.from('medication_schedules').insert(
            uniqueTimes.map((t) => ({
              medication_id: medId,
              care_profile_id: activeProfile.id,
              scheduled_time: t,
              time_slot: getTimeSlot(t),
              days_of_week: days.length > 0 ? days : [1, 2, 3, 4, 5, 6, 7],
            }))
          );
          if (schedErr) throw schedErr;
        }

        await recordActivity(
          'medication_updated',
          existingId
            ? `Updated medication ${rowPayload.name} (${rowPayload.dosage})`
            : `Added medication ${rowPayload.name} (${rowPayload.dosage})`,
          medId
        );
        await loadMedicationsAndLogs(activeProfile.id);
        showToast('success', existingId ? `Updated ${rowPayload.name}.` : `Added ${rowPayload.name}.`);
      } catch (err) {
        showToast('error', `Could not save medication: ${getErrorMessage(err)}`);
      }
    },
    [
      activeProfile,
      authUser,
      userAccount?.currency,
      permissions.canEditMedications,
      recordActivity,
      loadMedicationsAndLogs,
      showToast,
    ]
  );

  const refillMedicationStock = useCallback(
    async (
      med: Medication,
      addedQuantity: number,
      notes = '',
      cost?: number | null
    ) => {
      if (!supabase || !activeProfile || !authUser || addedQuantity <= 0) return;
      if (!permissions.canEditMedications) {
        showToast('error', 'You do not have permission to update medicine stock.');
        return;
      }

      try {
        const { data, error } = await supabase.rpc('refill_medication_stock', {
          p_care_profile_id: activeProfile.id,
          p_medication_id: med.id,
          p_added_quantity: addedQuantity,
          p_cost: typeof cost === 'number' && !Number.isNaN(cost) ? Math.max(0, cost) : null,
          p_currency: med.currency || userAccount?.currency || DEFAULT_CURRENCY,
          p_notes: clampStr(notes, 240),
        });
        if (error) throw error;
        const result = data as { newStock?: number };
        const nextStock = Number(result?.newStock ?? med.stockCount + addedQuantity);
        await recordActivity(
          'stock_updated',
          `Refilled ${med.name} (+${addedQuantity} units, now ${nextStock} total)`,
          med.id
        );
        await loadMedicationsAndLogs(activeProfile.id);
        showToast('success', `Refilled ${med.name} to ${nextStock} units.`);
      } catch (err) {
        showToast('error', `Could not refill ${med.name}: ${getErrorMessage(err)}`);
      }
    },
    [activeProfile, authUser, userAccount?.currency, permissions.canEditMedications, recordActivity, loadMedicationsAndLogs, showToast]
  );

  const deleteMedication = useCallback(
    async (medId: string, medName: string) => {
      if (!supabase || !activeProfile) return;
      if (!permissions.canEditMedications) {
        showToast('error', 'You do not have permission to delete medications.');
        return;
      }
      const targetMed = medications.find((m) => m.id === medId);
      const { error } = await supabase
        .from('medications')
        .delete()
        .eq('id', medId)
        .eq('care_profile_id', activeProfile.id);
      if (error) {
        showToast('error', `Could not delete medication: ${error.message}`);
        return;
      }
      if (targetMed?.photoUrl && isProtectedDocumentPath(targetMed.photoUrl)) {
        void deleteCareFile(targetMed.photoUrl).catch(() => {});
      }
      await recordActivity('medication_updated', `Removed medication ${medName}`, medId);
      await loadMedicationsAndLogs(activeProfile.id);
      showToast('info', `Deleted ${medName}.`);
    },
    [activeProfile, medications, permissions.canEditMedications, recordActivity, loadMedicationsAndLogs, showToast]
  );

  // Appointment CRUD
  const saveAppointment = useCallback(
    async (
      apptInput: Omit<Appointment, 'id' | 'profileId' | 'createdByUid' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ) => {
      if (!supabase || !activeProfile || !authUser) return;
      if (!permissions.canManageAppointments) {
        showToast('error', 'You do not have permission to manage appointments.');
        return;
      }

      const rowPayload = {
        care_profile_id: activeProfile.id,
        doctor_name: clampStr(apptInput.doctorName, 120),
        specialty: clampStr(apptInput.specialty, 80),
        hospital_name: clampStr(apptInput.hospitalName, 140),
        hospital_address: clampStr(apptInput.hospitalAddress, 240),
        phone: clampStr(apptInput.phone, 40),
        reason: clampStr(apptInput.reason || '', BLUEPRINT_LIMITS.REASON_MAX),
        appointment_at: clampStr(apptInput.appointmentAt, 40),
        reminder_lead_minutes: Math.max(15, Math.min(43200, Math.round(apptInput.reminderLeadMinutes))),
        notes: clampStr(apptInput.notes, BLUEPRINT_LIMITS.NOTES_MAX),
        attachment_storage_path: sanitizeMediaRef(apptInput.attachmentUrl),
        attachment_name: clampStr(apptInput.attachmentName || '', 160),
        consultation_fee:
          typeof apptInput.consultationFee === 'number' && !Number.isNaN(apptInput.consultationFee)
            ? Math.max(0, apptInput.consultationFee)
            : null,
        currency:
          apptInput.currency && /^[A-Z]{3}$/.test(apptInput.currency)
            ? apptInput.currency
            : userAccount?.currency || DEFAULT_CURRENCY,
        status: apptInput.status,
      };

      try {
        let apptId = existingId || '';
        if (existingId) {
          const { error } = await supabase
            .from('appointments')
            .update(rowPayload)
            .eq('id', existingId)
            .eq('care_profile_id', activeProfile.id);
          if (error) throw error;
        } else {
          const { data, error } = await supabase
            .from('appointments')
            .insert({ ...rowPayload, created_by_uid: authUser.id })
            .select('id')
            .single();
          if (error) throw error;
          apptId = (data as { id: string }).id;
        }
        await recordActivity(
          'appointment_updated',
          existingId
            ? `Updated appointment with ${rowPayload.doctor_name} (${rowPayload.status})`
            : `Scheduled appointment with ${rowPayload.doctor_name} at ${rowPayload.hospital_name}`,
          apptId
        );
        await loadAppointments(activeProfile.id);
        showToast('success', existingId ? 'Appointment updated.' : 'Appointment scheduled.');
      } catch (err) {
        showToast('error', `Could not save appointment: ${getErrorMessage(err)}`);
      }
    },
    [activeProfile, authUser, userAccount?.currency, permissions.canManageAppointments, recordActivity, loadAppointments, showToast]
  );

  const deleteAppointment = useCallback(
    async (apptId: string) => {
      if (!supabase || !activeProfile) return;
      if (!permissions.canManageAppointments) {
        showToast('error', 'You do not have permission to delete appointments.');
        return;
      }
      const targetAppt = appointments.find((a) => a.id === apptId);
      const { error } = await supabase
        .from('appointments')
        .delete()
        .eq('id', apptId)
        .eq('care_profile_id', activeProfile.id);
      if (error) {
        showToast('error', `Could not delete appointment: ${error.message}`);
        return;
      }
      if (targetAppt?.attachmentUrl && isProtectedDocumentPath(targetAppt.attachmentUrl)) {
        void deleteCareFile(targetAppt.attachmentUrl).catch(() => {});
      }
      await recordActivity('appointment_updated', 'Deleted a doctor appointment', apptId);
      await loadAppointments(activeProfile.id);
      showToast('info', 'Appointment removed.');
    },
    [activeProfile, appointments, permissions.canManageAppointments, recordActivity, loadAppointments, showToast]
  );

  // Health Record CRUD
  const saveHealthRecord = useCallback(
    async (
      recInput: Omit<HealthRecord, 'id' | 'profileId' | 'createdByUid' | 'createdAt' | 'updatedAt'>,
      existingId?: string
    ) => {
      if (!supabase || !activeProfile || !authUser) return;
      if (!permissions.canEditRecords) {
        showToast('error', 'You do not have permission to edit health records.');
        return;
      }

      const rowPayload = {
        care_profile_id: activeProfile.id,
        category: recInput.category,
        title: clampStr(recInput.title, BLUEPRINT_LIMITS.RECORD_TITLE_MAX),
        subtitle: clampStr(recInput.subtitle, BLUEPRINT_LIMITS.RECORD_SUBTITLE_MAX),
        details: clampStr(recInput.details, BLUEPRINT_LIMITS.RECORD_DETAILS_MAX),
        record_date: recInput.recordDate?.trim() || null,
        attachment_storage_path: sanitizeMediaRef(recInput.attachmentUrl),
        attachment_name: clampStr(recInput.attachmentName, 160),
        is_primary: Boolean(recInput.isPrimary),
      };

      try {
        let recId = existingId || '';
        if (existingId) {
          const { error } = await supabase
            .from('health_records')
            .update(rowPayload)
            .eq('id', existingId)
            .eq('care_profile_id', activeProfile.id);
          if (error) throw error;
        } else {
          const { data, error } = await supabase
            .from('health_records')
            .insert({ ...rowPayload, created_by_uid: authUser.id })
            .select('id')
            .single();
          if (error) throw error;
          recId = (data as { id: string }).id;
        }
        await recordActivity(
          'record_uploaded',
          existingId
            ? `Updated health record: ${rowPayload.title}`
            : `Added health record: ${rowPayload.title}`,
          recId
        );
        await loadHealthRecords(activeProfile.id);
        showToast('success', existingId ? 'Health record updated.' : 'Health record saved.');
      } catch (err) {
        showToast('error', `Could not save health record: ${getErrorMessage(err)}`);
      }
    },
    [activeProfile, authUser, permissions.canEditRecords, recordActivity, loadHealthRecords, showToast]
  );

  const deleteHealthRecord = useCallback(
    async (recId: string) => {
      if (!supabase || !activeProfile) return;
      if (!permissions.canEditRecords) {
        showToast('error', 'You do not have permission to delete health records.');
        return;
      }
      const targetRecord = healthRecords.find((r) => r.id === recId);
      const { error } = await supabase
        .from('health_records')
        .delete()
        .eq('id', recId)
        .eq('care_profile_id', activeProfile.id);
      if (error) {
        showToast('error', `Could not delete health record: ${error.message}`);
        return;
      }
      if (targetRecord?.attachmentUrl && isProtectedDocumentPath(targetRecord.attachmentUrl)) {
        void deleteCareFile(targetRecord.attachmentUrl).catch(() => {});
      }
      await recordActivity('record_uploaded', 'Removed a health record entry', recId);
      await loadHealthRecords(activeProfile.id);
      showToast('info', 'Health record deleted.');
    },
    [activeProfile, healthRecords, permissions.canEditRecords, recordActivity, loadHealthRecords, showToast]
  );

  const dismissNotification = useCallback(
    async (notification: CareNotification, nextStatus: 'read' | 'dismissed' = 'dismissed') => {
      if (!supabase || !activeProfile || !authUser) return;
      const { error } = await supabase
        .from('notifications')
        .update({ status: nextStatus })
        .eq('id', notification.id)
        .eq('care_profile_id', activeProfile.id);
      if (error) {
        showToast('error', `Could not update notification: ${error.message}`);
        return;
      }
      await loadNotifications(activeProfile.id);
      if (nextStatus === 'dismissed') {
        showToast(
          'info',
          'Alert dismissed. The dose remains unconfirmed until explicitly marked TAKEN.'
        );
      }
    },
    [activeProfile, authUser, loadNotifications, showToast]
  );

  const enablePushNotifications = useCallback(async () => {
    const result = await registerWebPush();
    if (result.permission !== 'granted') {
      showToast('error', 'Browser notification permission was not granted.');
      return;
    }

    if (supabase && authUser && userAccount) {
      await Promise.all([
        supabase
          .from('notification_preferences')
          .upsert(
            { user_id: authUser.id, notifications_enabled: true },
            { onConflict: 'user_id' }
          ),
        supabase.from('device_tokens').upsert(
          {
            user_id: authUser.id,
            token: result.token,
            platform: 'web',
            user_agent: navigator.userAgent.slice(0, 280),
            active: true,
            last_seen_at: new Date().toISOString(),
          },
          { onConflict: 'user_id,token' }
        ),
      ]);
      setUserAccount({
        ...userAccount,
        pushToken: result.token,
        notificationsEnabled: true,
      });
    }
    showToast('success', 'Browser notifications enabled.');
  }, [authUser, userAccount, showToast]);

  return {
    authReady,
    authUser,
    userAccount,
    needsRoleOnboarding,
    previewRoleView,
    setPreviewRoleView,
    accountProfileRole,
    effectiveRole,
    canManageCare,
    permissions,
    profiles,
    activeProfile,
    setActiveProfileId,
    medications,
    doseLogs,
    refillLogs,
    todaySchedule,
    appointments,
    healthRecords,
    notifications,
    connections,
    activityLogs,
    allActivityLogs,
    createdInvites,
    requestedInvites,
    liveLoading,
    confirmingDoseKeys,
    statusBanner,
    setStatusBanner,
    signInWithGoogleAccount,
    registerWithEmailAccount,
    loginWithEmailAccount,
    sendPasswordReset,
    changeAccountPassword,
    changeAccountEmail,
    deleteUserAccount,
    handleSignOut,
    updateUserProfile,
    updateUserSettings,
    sendVerificationEmailToUser,
    completeOnboarding,
    createCareProfile,
    updateCareProfileSettings,
    generateInviteCode,
    requestCareAccess,
    approveCareInvite,
    revokeOrDeclineInvite,
    updateCaregiverPermission,
    updateCaregiverGranularPermissions,
    removeFamilyConnection,
    confirmDoseTaken,
    saveMedication,
    refillMedicationStock,
    deleteMedication,
    saveAppointment,
    deleteAppointment,
    saveHealthRecord,
    deleteHealthRecord,
    dismissNotification,
    enablePushNotifications,
  };
}
