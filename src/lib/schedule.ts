import {
  Appointment,
  CareProfile,
  DoseLog,
  MealTiming,
  Medication,
  MedicationFrequency,
  ScheduledDoseItem,
  ScheduledDoseStatus,
  TimeSlotId,
} from '../types/care';

import {
  getZonedDateParts,
  parseAppointmentTimestampMs,
  zonedDateTimeToUtcMs,
} from './timezone.ts';
import { DEFAULT_DATE_FORMAT, DEFAULT_LOCALE, DEFAULT_TIMEZONE, formatDateTimeEnIN } from './locale.ts';

export const TIME_SLOTS: { id: TimeSlotId; label: string; range: string }[] = [
  { id: 'morning', label: 'Morning', range: '5:00 AM – 11:59 AM' },
  { id: 'afternoon', label: 'Afternoon', range: '12:00 PM – 4:59 PM' },
  { id: 'evening', label: 'Evening', range: '5:00 PM – 8:59 PM' },
  { id: 'night', label: 'Night', range: '9:00 PM – 4:59 AM' },
];

export function getTodayDateString(date = new Date(), timeZone?: string | null): string {
  if (timeZone) {
    return getZonedDateParts(date, timeZone).dateStr;
  }
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getIsoWeekday(dateStr: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return 1;
  const d = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  const day = d.getUTCDay(); // 0=Sun..6=Sat
  return day === 0 ? 7 : day; // 1=Mon..7=Sun
}

export function getTimeSlot(hhmm: string): TimeSlotId {
  const [hStr] = hhmm.split(':');
  const hour = Number(hStr);
  if (Number.isNaN(hour)) return 'morning';
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 21) return 'evening';
  return 'night';
}

export function formatTime12Hour(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(':');
  const hour = Number(hStr);
  const minute = Number(mStr);
  if (Number.isNaN(hour) || Number.isNaN(minute)) return hhmm;
  const period = hour >= 12 ? 'PM' : 'AM';
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${String(h12).padStart(2, '0')}:${String(minute).padStart(2, '0')} ${period}`;
}

export function formatMealTiming(timing: MealTiming): string {
  switch (timing) {
    case 'before_meal':
      return 'Before meal';
    case 'with_meal':
      return 'With meal';
    case 'after_meal':
      return 'After meal';
    default:
      return 'Anytime';
  }
}

export function formatFrequency(freq?: MedicationFrequency, timesCount = 1): string {
  switch (freq) {
    case 'once_daily':
      return 'Once daily';
    case 'twice_daily':
      return 'Twice daily';
    case 'three_times_daily':
      return 'Three times daily';
    case 'custom':
      return `Custom (${timesCount}x daily)`;
    default:
      if (timesCount === 1) return 'Once daily';
      if (timesCount === 2) return 'Twice daily';
      if (timesCount === 3) return 'Three times daily';
      return `${timesCount} times daily`;
  }
}

export function formatReminderLead(minutes: number): string {
  if (minutes >= 10080) {
    const weeks = Math.round(minutes / 10080);
    return `${weeks} week${weeks > 1 ? 's' : ''} before`;
  }
  if (minutes >= 1440) {
    const days = Math.round(minutes / 1440);
    return `${days} day${days > 1 ? 's' : ''} before`;
  }
  if (minutes >= 60) {
    const hours = Math.round(minutes / 60);
    return `${hours} hour${hours > 1 ? 's' : ''} before`;
  }
  return `${minutes} minutes before`;
}

export function makeDoseLogId(medicationId: string, scheduledDate: string, scheduledTime: string): string {
  return `${medicationId}_${scheduledDate}_${scheduledTime.replace(':', '')}`;
}

function parseTimestampInput(value: unknown, fallbackIso?: string): Date | null {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    const parsed = new Date(value);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  if (fallbackIso) {
    const parsed = new Date(fallbackIso);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return null;
}

export function formatTimestamp(value: unknown, fallbackIso?: string, timeZone?: string | null): string {
  const date = parseTimestampInput(value, fallbackIso);
  if (!date) return 'Confirmed';
  try {
    return date.toLocaleTimeString(DEFAULT_LOCALE, {
      timeZone: timeZone || undefined,
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return date.toLocaleTimeString(DEFAULT_LOCALE, { hour: '2-digit', minute: '2-digit' });
  }
}

export function formatDateTime(
  value: unknown,
  fallbackIso?: string,
  timeZone: string = DEFAULT_TIMEZONE
): string {
  const date = parseTimestampInput(value, fallbackIso);
  if (!date) return 'Just now';
  return formatDateTimeEnIN(date, timeZone, DEFAULT_DATE_FORMAT);
}

export function formatAppointmentDateTime(
  iso: string,
  timeZone?: string | null
): {
  dateLabel: string;
  timeLabel: string;
  relativeLabel: string;
} {
  const tz = timeZone || undefined;
  const dateMs = parseAppointmentTimestampMs(iso, timeZone);
  const date = dateMs !== null ? new Date(dateMs) : new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return { dateLabel: iso, timeLabel: '', relativeLabel: '' };
  }
  let dateLabel: string;
  let timeLabel: string;
  try {
    dateLabel = date.toLocaleDateString(DEFAULT_LOCALE, {
      timeZone: tz,
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    timeLabel = date.toLocaleTimeString(DEFAULT_LOCALE, {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    dateLabel = date.toLocaleDateString(DEFAULT_LOCALE);
    timeLabel = date.toLocaleTimeString(DEFAULT_LOCALE, { hour: '2-digit', minute: '2-digit' });
  }

  const now = new Date();
  const diffMs = date.getTime() - now.getTime();
  const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  let relativeLabel = '';
  if (diffDays === 0) relativeLabel = 'Today';
  else if (diffDays === 1) relativeLabel = 'Tomorrow';
  else if (diffDays > 1) relativeLabel = `In ${diffDays} days`;
  else relativeLabel = 'Past';

  return { dateLabel, timeLabel, relativeLabel };
}

export function isMedicationScheduledForDate(med: Medication, dateStr: string): boolean {
  if (!med.active) return false;
  if (med.startDate && dateStr < med.startDate) return false;
  if (med.endDate && dateStr > med.endDate) return false;
  if (Array.isArray(med.daysOfWeek) && med.daysOfWeek.length > 0 && med.daysOfWeek.length < 7) {
    const weekday = getIsoWeekday(dateStr);
    if (!med.daysOfWeek.includes(weekday)) return false;
  }
  return true;
}

export function getNextScheduledTime(
  med: Medication,
  now = new Date(),
  timeZone?: string | null
): string | null {
  if (!med.active || med.times.length === 0) return null;
  const parts = timeZone ? getZonedDateParts(now, timeZone) : null;
  const today = parts ? parts.dateStr : getTodayDateString(now);
  if (med.endDate && today > med.endDate) return null;

  const sortedTimes = [...med.times].sort();
  if (med.startDate && today < med.startDate) {
    return `${formatTime12Hour(sortedTimes[0])} (starts ${med.startDate})`;
  }

  const scheduledToday = isMedicationScheduledForDate(med, today);
  if (scheduledToday) {
    const nowHHMM = parts
      ? parts.timeStr
      : `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const upcomingToday = sortedTimes.find((t) => t >= nowHHMM);
    if (upcomingToday) {
      return `${formatTime12Hour(upcomingToday)} today`;
    }
  }
  return `${formatTime12Hour(sortedTimes[0])} tomorrow`;
}

/**
 * Builds today's chronological dose schedule for a care profile.
 * Never treats a dismissed notification as a confirmed dose.
 */
export function buildTodaySchedule(
  medications: Medication[],
  doseLogs: DoseLog[],
  profile: CareProfile | null,
  now = new Date()
): ScheduledDoseItem[] {
  const tz = profile?.timezone || DEFAULT_TIMEZONE;
  const parts = getZonedDateParts(now, tz);
  const today = parts.dateStr;
  const nowMinutes = parts.minutesOfDay;

  const logMap = new Map<string, DoseLog>();
  for (const log of doseLogs) {
    if (log.scheduledDate === today && (log.status === 'taken' || log.status === 'skipped')) {
      logMap.set(`${log.medicationId}_${log.scheduledTime}`, log);
    }
  }

  const items: ScheduledDoseItem[] = [];
  for (const med of medications) {
    if (!isMedicationScheduledForDate(med, today)) continue;
    const grace = med.gracePeriodMinutes || profile?.gracePeriodMinutes || 30;

    for (const time of med.times) {
      const [hStr, mStr] = time.split(':');
      const schedMinutes = Number(hStr) * 60 + Number(mStr);
      if (Number.isNaN(schedMinutes)) continue;

      const key = `${med.id}_${time}`;
      const log = logMap.get(key);
      // Use real UTC delta in the profile's IANA timezone so DST transitions are exact.
      const scheduledUtcMs = zonedDateTimeToUtcMs(today, time, tz);
      const minutesPastDue =
        scheduledUtcMs !== null
          ? Math.floor((now.getTime() - scheduledUtcMs) / 60000)
          : nowMinutes - schedMinutes;

      let status: ScheduledDoseStatus = 'upcoming';
      if (log) {
        status = log.status === 'skipped' ? 'skipped' : 'taken';
      } else if (minutesPastDue > grace) {
        status = 'missed';
      } else if (minutesPastDue >= -30) {
        status = 'due_now';
      } else {
        status = 'upcoming';
      }

      items.push({
        key: `${med.id}_${today}_${time}`,
        medication: med,
        scheduledDate: today,
        scheduledTime: time,
        timeSlot: getTimeSlot(time),
        status,
        minutesPastDue,
        gracePeriodMinutes: grace,
        doseLog: log,
      });
    }
  }

  return items.sort((a, b) => a.scheduledTime.localeCompare(b.scheduledTime));
}

export function groupScheduleBySlot(items: ScheduledDoseItem[]) {
  return TIME_SLOTS.map((slot) => ({
    ...slot,
    items: items.filter((item) => item.timeSlot === slot.id),
  }));
}

export function estimateDaysRemaining(med: Medication): number {
  const dosesPerDay = Math.max(1, med.times.length);
  return Math.floor(med.stockCount / dosesPerDay);
}

export function getNextEstimatedRefillDate(
  med: Medication,
  now = new Date(),
  timeZone?: string | null
): string | null {
  if (!med.active) return null;
  const days = estimateDaysRemaining(med);
  const target = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
  return getTodayDateString(target, timeZone);
}

export function isLowStock(med: Medication): boolean {
  return med.active && med.stockCount <= med.lowStockThreshold;
}

export function isAppointmentReminderDue(
  appt: Appointment,
  now = new Date(),
  timeZone?: string | null
): boolean {
  if (appt.status !== 'upcoming') return false;
  const apptTime = parseAppointmentTimestampMs(appt.appointmentAt, timeZone);
  if (apptTime === null) return false;
  const diffMinutes = (apptTime - now.getTime()) / (1000 * 60);
  return diffMinutes > 0 && diffMinutes <= appt.reminderLeadMinutes;
}

export function getUpcomingMedicationReminders(
  schedule: ScheduledDoseItem[],
  leadMinutes = 15
): ScheduledDoseItem[] {
  const clampedLead = Math.max(0, Math.min(120, leadMinutes));
  return schedule.filter((item) => {
    if (item.status === 'taken' || item.status === 'skipped' || item.status === 'missed') {
      return false;
    }
    return item.minutesPastDue >= -clampedLead && item.minutesPastDue <= 5;
  });
}

export function getDueAppointmentReminders(
  appointments: Appointment[],
  now = new Date(),
  timeZone?: string | null
): Appointment[] {
  return appointments.filter((appt) => isAppointmentReminderDue(appt, now, timeZone));
}
