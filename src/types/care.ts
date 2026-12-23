import type { DateFormatOption } from '../lib/locale';

export type UserRole = 'parent' | 'caregiver';
export type AccountRole = 'parent' | 'caregiver' | 'admin';

export type MedicationForm = 'tablet' | 'capsule' | 'liquid' | 'injection' | 'drops';
export type MedicationFrequency = 'once_daily' | 'twice_daily' | 'three_times_daily' | 'custom';
export type MealTiming = 'before_meal' | 'with_meal' | 'after_meal' | 'anytime';
export type AppointmentStatus = 'upcoming' | 'completed' | 'cancelled';

export type HealthRecordCategory =
  | 'allergy'
  | 'condition'
  | 'prescription'
  | 'report'
  | 'lab_report'
  | 'doctor_info'
  | 'medical_history'
  | 'document'
  | 'emergency_contact';

export type NotificationType =
  | 'upcoming_dose'
  | 'missed_dose'
  | 'low_stock'
  | 'appointment_reminder';

export type NotificationStatus = 'unread' | 'read' | 'dismissed';
export type NotificationDeliveryStatus = 'delivered' | 'pending' | 'unsupported';

export type ActivityType =
  | 'dose_confirmed'
  | 'dose_skipped'
  | 'dose_missed'
  | 'stock_updated'
  | 'medication_updated'
  | 'appointment_updated'
  | 'record_uploaded'
  | 'connection_updated';

export type TimeSlotId = 'morning' | 'afternoon' | 'evening' | 'night';

export type AppSection =
  | 'dashboard'
  | 'medications'
  | 'notifications'
  | 'appointments'
  | 'records'
  | 'settings'
  | 'admin';

export const BLUEPRINT_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  DATE_PATTERN: /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/,
  TIME_PATTERN: /^[0-9]{2}:[0-9]{2}$/,
  ID_MAX: 128,
  EMAIL_MAX: 254,
  NAME_MAX: 100,
  RELATION_MAX: 60,
  BLOOD_GROUP_MAX: 16,
  MED_NAME_MAX: 120,
  DOSAGE_MAX: 80,
  INSTRUCTIONS_MAX: 300,
  URL_MAX: 1000,
  NOTES_MAX: 400,
  REASON_MAX: 200,
  RECORD_TITLE_MAX: 140,
  RECORD_SUBTITLE_MAX: 120,
  RECORD_DETAILS_MAX: 600,
  NOTIFICATION_TITLE_MAX: 140,
  NOTIFICATION_MSG_MAX: 400,
  DELIVERY_NOTE_MAX: 200,
  ACTIVITY_DESC_MAX: 300,
  CAREGIVER_MAX: 10,
  TIMES_MAX: 12,
  TIMEZONE_MAX: 64,
} as const;

export function sanitizeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, BLUEPRINT_LIMITS.ID_MAX);
  return cleaned.length > 0 ? cleaned : `id_${Date.now()}`;
}

export function clampStr(val: string, max: number): string {
  return val.trim().slice(0, max);
}

export interface UserAccount {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  accountRole?: AccountRole;
  accountStatus?: 'active' | 'suspended' | 'pending_deletion';
  photoUrl?: string;
  photoStoragePath?: string;
  pushToken?: string;
  notificationsEnabled: boolean;
  reminderMinutesBefore?: number;
  notifyMissedDose?: boolean;
  notifyLowStock?: boolean;
  notifyAppointments?: boolean;
  privacyShareRecordsWithCaregivers?: boolean;
  currency?: string;
  locale?: string;
  dateFormat?: DateFormatOption;
  timezone?: string;
  createdAt?: string;
  updatedAt?: string;
}

export type CarePermission = 'view' | 'manage';
export type InviteStatus = 'open' | 'pending_approval' | 'approved' | 'revoked';
export type ConnectionStatus = 'approved' | 'revoked';

export interface GranularPermissions {
  viewSchedules: boolean;
  editMedications: boolean;
  viewRecords: boolean;
  editRecords: boolean;
  viewAppointments: boolean;
  manageAppointments: boolean;
}

export interface CareInvite {
  id?: string;
  code: string;
  profileId: string;
  parentName: string;
  targetRole: UserRole;
  requestedPermission: CarePermission;
  createdByUid: string;
  status: InviteStatus;
  requesterUid: string;
  requesterName: string;
  relationship: string;
  used: boolean;
  usedByUid: string;
  attemptCount?: number;
  expiresAt?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface CareConnection {
  id?: string;
  uid: string;
  profileId: string;
  name: string;
  relationship: string;
  permission: CarePermission;
  permissions?: GranularPermissions;
  status: ConnectionStatus;
  inviteCode: string;
  updatedByUid: string;
  revokedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface CareProfile {
  id: string;
  parentName: string;
  age: number;
  relationLabel: string;
  parentUid: string;
  ownerUid: string;
  caregiverIds: string[];
  editorCaregiverIds?: string[];
  bloodGroup: string;
  gracePeriodMinutes: number;
  timezone?: string;
  defaultCurrency?: string;
  lastInviteCode: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface Medication {
  id: string;
  profileId: string;
  name: string;
  dosage: string;
  form: MedicationForm;
  mealTiming: MealTiming;
  instructions: string;
  photoUrl: string;
  frequency?: MedicationFrequency;
  times: string[];
  /** ISO weekday numbers (1=Mon ... 7=Sun). Defaults to all 7 days when omitted. */
  daysOfWeek?: number[];
  startDate?: string;
  endDate?: string;
  stockCount: number;
  initialQuantity?: number;
  lowStockThreshold: number;
  estimatedCost?: number | null;
  currency?: string;
  lastRefillDate?: string;
  gracePeriodMinutes: number;
  refillReminderEnabled: boolean;
  active: boolean;
  createdByUid: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface RefillLog {
  id: string;
  profileId: string;
  medicationId: string;
  medicationName: string;
  previousStock: number;
  addedQuantity: number;
  newStock: number;
  cost?: number | null;
  currency?: string;
  performedByUid: string;
  performedByName: string;
  notes: string;
  createdAt?: string;
  createdAtIso?: string;
}

export interface DoseLog {
  id: string;
  profileId: string;
  medicationId: string;
  medicationName: string;
  dosage: string;
  scheduledDate: string;
  scheduledTime: string;
  status: 'taken' | 'skipped';
  confirmationSource?: 'user_confirmed';
  confirmedByUid: string;
  confirmedByRole: UserRole;
  confirmedByName: string;
  notes: string;
  takenAt?: string;
  createdAt?: string;
  takenAtIso?: string;
}

export interface Appointment {
  id: string;
  profileId: string;
  doctorName: string;
  specialty: string;
  hospitalName: string;
  hospitalAddress: string;
  phone: string;
  reason?: string;
  appointmentAt: string;
  reminderLeadMinutes: number;
  notes: string;
  attachmentUrl?: string;
  attachmentName?: string;
  consultationFee?: number | null;
  currency?: string;
  status: AppointmentStatus;
  createdByUid: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface HealthRecord {
  id: string;
  profileId: string;
  category: HealthRecordCategory;
  title: string;
  subtitle: string;
  details: string;
  recordDate: string;
  attachmentUrl: string;
  attachmentName: string;
  isPrimary: boolean;
  createdByUid: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface CareNotification {
  id: string;
  profileId: string;
  type: NotificationType;
  title: string;
  message: string;
  relatedId: string;
  scheduledDate: string;
  scheduledTime: string;
  status: NotificationStatus;
  deliveryStatus?: NotificationDeliveryStatus;
  deliveryNote?: string;
  createdByUid: string;
  dismissedByUid: string;
  dismissedAt: string | null;
  createdAt?: string;
  updatedAt?: string;
  createdAtIso?: string;
}

export interface ActivityLog {
  id: string;
  profileId: string;
  patientName: string;
  type: ActivityType;
  description: string;
  actorUid: string;
  actorName: string;
  actorRole: UserRole;
  relatedId: string;
  createdAt?: string;
  createdAtIso?: string;
}

export type ScheduledDoseStatus = 'taken' | 'skipped' | 'due_now' | 'upcoming' | 'missed';

export interface ScheduledDoseItem {
  key: string;
  medication: Medication;
  scheduledDate: string;
  scheduledTime: string;
  timeSlot: TimeSlotId;
  status: ScheduledDoseStatus;
  minutesPastDue: number;
  gracePeriodMinutes: number;
  doseLog?: DoseLog;
}

export type SupportTicketCategory = 'general' | 'account' | 'notifications' | 'family_access' | 'bug';
export type SupportTicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

export interface SupportTicket {
  id: string;
  userId: string;
  category: SupportTicketCategory;
  subject: string;
  message: string;
  status: SupportTicketStatus;
  adminNote: string;
  resolvedByUid?: string | null;
  resolvedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminOverview {
  totalUsers: number;
  parents: number;
  caregivers: number;
  admins: number;
  suspendedUsers: number;
  activeCareProfiles: number;
  openSupportTickets: number;
  inProgressSupportTickets: number;
  failedDeliveries: number;
  retryingDeliveries: number;
  skippedPushDeliveries: number;
  webPushConfigured: boolean;
}

export interface AdminUserSummary {
  id: string;
  email: string;
  displayName: string;
  role: AccountRole;
  accountStatus: 'active' | 'suspended' | 'pending_deletion';
  createdAt: string;
  updatedAt: string;
}

export interface NotificationDeliveryLog {
  id: string;
  notificationId: string | null;
  idempotencyKey: string;
  channel: 'in_app' | 'web_push';
  status: 'queued' | 'sent' | 'retrying' | 'failed' | 'skipped_unconfigured';
  attemptCount: number;
  authorizedRecipients: number;
  optedInRecipients: number;
  lastError: string;
  nextRetryAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminAuditLog {
  id: string;
  actorUid: string | null;
  actorEmail: string;
  action: string;
  targetType: 'user' | 'support_ticket' | 'notification_delivery' | 'system';
  targetId: string;
  reason: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

