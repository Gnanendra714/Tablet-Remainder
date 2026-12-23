export interface TimezoneOption {
  value: string;
  label: string;
}

export const COMMON_TIMEZONES: TimezoneOption[] = [
  { value: 'Asia/Kolkata', label: 'India Standard Time — Kolkata (IST)' },
  { value: 'UTC', label: 'UTC (Coordinated Universal Time)' },
  { value: 'Asia/Dubai', label: 'Gulf Standard Time — Dubai (GST)' },
  { value: 'Asia/Singapore', label: 'Singapore Time (SGT)' },
  { value: 'Asia/Tokyo', label: 'Japan Standard Time — Tokyo (JST)' },
  { value: 'Asia/Shanghai', label: 'China Standard Time — Shanghai (CST)' },
  { value: 'Europe/London', label: 'UK Time — London (GMT/BST)' },
  { value: 'Europe/Paris', label: 'Central Europe — Paris (CET/CEST)' },
  { value: 'Europe/Berlin', label: 'Central Europe — Berlin (CET/CEST)' },
  { value: 'America/New_York', label: 'Eastern Time — New York (ET)' },
  { value: 'America/Chicago', label: 'Central Time — Chicago (CT)' },
  { value: 'America/Denver', label: 'Mountain Time — Denver (MT)' },
  { value: 'America/Los_Angeles', label: 'Pacific Time — Los Angeles (PT)' },
  { value: 'America/Toronto', label: 'Eastern Time — Toronto' },
  { value: 'America/Sao_Paulo', label: 'Brasilia Time — São Paulo' },
  { value: 'Australia/Sydney', label: 'Australian Eastern — Sydney (AEST/AEDT)' },
  { value: 'Pacific/Auckland', label: 'New Zealand Time — Auckland (NZST/NZDT)' },
];

export interface ZonedDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  dateStr: string; // YYYY-MM-DD
  timeStr: string; // HH:mm
  minutesOfDay: number;
}

export function isValidIanaTimezone(tz: string | undefined | null): tz is string {
  if (!tz || typeof tz !== 'string') return false;
  const trimmed = tz.trim();
  if (!trimmed || trimmed.length > 64) return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}

export function detectLocalTimezone(): string {
  try {
    const resolved = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (isValidIanaTimezone(resolved)) return resolved;
  } catch {
    // Fallback below
  }
  return 'Asia/Kolkata';
}

export function normalizeTimezone(tz?: string | null): string {
  if (isValidIanaTimezone(tz)) return tz.trim();
  return 'Asia/Kolkata';
}

export function getZonedDateParts(date: Date, timeZone?: string | null): ZonedDateParts {
  const safeTz = normalizeTimezone(timeZone);
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const parts = formatter.formatToParts(date);
  const map: Record<string, number> = {};
  for (const part of parts) {
    if (
      part.type === 'year' ||
      part.type === 'month' ||
      part.type === 'day' ||
      part.type === 'hour' ||
      part.type === 'minute' ||
      part.type === 'second'
    ) {
      map[part.type] = Number(part.value);
    }
  }

  const year = map.year ?? date.getUTCFullYear();
  const month = map.month ?? date.getUTCMonth() + 1;
  const day = map.day ?? date.getUTCDate();
  const hour = (map.hour ?? 0) === 24 ? 0 : (map.hour ?? 0);
  const minute = map.minute ?? 0;
  const second = map.second ?? 0;

  const dateStr = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const timeStr = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    dateStr,
    timeStr,
    minutesOfDay: hour * 60 + minute,
  };
}

/**
 * Converts a wall-clock date/time in an IANA timezone to UTC epoch milliseconds.
 * Handles DST transitions by running a two-pass offset refinement against Intl.DateTimeFormat.
 * For non-existent spring-forward times, resolves forward to the post-transition offset.
 */
export function zonedDateTimeToUtcMs(
  dateStr: string,
  timeStr: string,
  timeZone?: string | null
): number | null {
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  const timeMatch = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(timeStr.trim());
  if (!dateMatch || !timeMatch) return null;

  const year = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const day = Number(dateMatch[3]);
  const hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  const second = Number(timeMatch[3] ?? '0');

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return null;
  }

  const targetAsUtc = Date.UTC(year, month - 1, day, hour, minute, second);
  const safeTz = normalizeTimezone(timeZone);

  const offsetAt = (epochMs: number): number => {
    const p = getZonedDateParts(new Date(epochMs), safeTz);
    const zonedAsUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    return zonedAsUtc - epochMs;
  };

  let guess = targetAsUtc - offsetAt(targetAsUtc);
  const refined = targetAsUtc - offsetAt(guess);
  if (refined !== guess) {
    guess = refined;
    const finalPass = targetAsUtc - offsetAt(guess);
    if (finalPass !== guess) {
      // During DST gap (spring-forward), keep the later valid UTC instant after the gap.
      guess = Math.max(refined, finalPass);
    }
  }
  return guess;
}

/**
 * Parses an appointment timestamp string (`YYYY-MM-DDTHH:mm` local to the parent's timezone,
 * or full ISO string with explicit offset/`Z`) into UTC epoch milliseconds.
 */
export function parseAppointmentTimestampMs(
  appointmentAt: string,
  timeZone?: string | null
): number | null {
  const trimmed = appointmentAt.trim();
  if (!trimmed) return null;
  // Explicit UTC or numeric offset -> parse directly
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(trimmed)) {
    const ms = new Date(trimmed).getTime();
    return Number.isNaN(ms) ? null : ms;
  }
  // Naive local datetime (e.g., from <input type="datetime-local">) -> interpret in parent's timezone
  const localMatch = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}(?::\d{2})?)/.exec(trimmed);
  if (localMatch) {
    return zonedDateTimeToUtcMs(localMatch[1], localMatch[2], timeZone);
  }
  const fallback = new Date(trimmed).getTime();
  return Number.isNaN(fallback) ? null : fallback;
}

export function formatTimezoneLabel(timeZone?: string | null): string {
  const safeTz = normalizeTimezone(timeZone);
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: safeTz,
      timeZoneName: 'shortOffset',
    }).formatToParts(new Date());
    const offset = parts.find((p) => p.type === 'timeZoneName')?.value;
    return offset ? `${safeTz} (${offset})` : safeTz;
  } catch {
    return safeTz;
  }
}

export function getTimezoneSelectOptions(currentTz?: string | null): TimezoneOption[] {
  const safeCurrent = currentTz && isValidIanaTimezone(currentTz) ? currentTz.trim() : '';
  if (!safeCurrent || COMMON_TIMEZONES.some((o) => o.value === safeCurrent)) {
    return COMMON_TIMEZONES;
  }
  return [{ value: safeCurrent, label: `${safeCurrent} (Current)` }, ...COMMON_TIMEZONES];
}
