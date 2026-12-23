/**
 * Locale, currency, and date formatting utilities for Tablet Time.
 * Defaults to India (INR / ₹, en-IN, Asia/Kolkata, DD/MM/YYYY) while supporting
 * user-configurable currencies, locales, and timezones.
 */

export const DEFAULT_CURRENCY = 'INR';
export const DEFAULT_LOCALE = 'en-IN';
export const DEFAULT_TIMEZONE = 'Asia/Kolkata';
export const DEFAULT_DATE_FORMAT = 'DD/MM/YYYY' as const;

export type DateFormatOption = 'DD/MM/YYYY' | 'MM/DD/YYYY' | 'YYYY-MM-DD';

export interface CurrencyOption {
  code: string;
  symbol: string;
  label: string;
}

export const SUPPORTED_CURRENCIES: CurrencyOption[] = [
  { code: 'INR', symbol: '₹', label: 'Indian Rupee (INR / ₹)' },
  { code: 'USD', symbol: '$', label: 'US Dollar (USD / $)' },
  { code: 'EUR', symbol: '€', label: 'Euro (EUR / €)' },
  { code: 'GBP', symbol: '£', label: 'British Pound (GBP / £)' },
  { code: 'AED', symbol: 'AED', label: 'UAE Dirham (AED)' },
  { code: 'SGD', symbol: 'S$', label: 'Singapore Dollar (SGD / S$)' },
  { code: 'AUD', symbol: 'A$', label: 'Australian Dollar (AUD / A$)' },
];

export function formatCurrency(
  amount: number | null | undefined,
  currency: string = DEFAULT_CURRENCY,
  locale: string = DEFAULT_LOCALE
): string {
  if (typeof amount !== 'number' || Number.isNaN(amount)) return '';
  const safeCurrency = /^[A-Z]{3}$/.test(currency) ? currency : DEFAULT_CURRENCY;
  const safeLocale = locale || DEFAULT_LOCALE;
  try {
    return new Intl.NumberFormat(safeLocale, {
      style: 'currency',
      currency: safeCurrency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    return `${safeCurrency} ${amount.toFixed(2)}`;
  }
}

export function formatDateByPreference(
  input: Date | string | null | undefined,
  dateFormat: DateFormatOption = DEFAULT_DATE_FORMAT,
  timeZone: string = DEFAULT_TIMEZONE
): string {
  if (!input) return '';
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.trim())) {
    const [yyyy, mm, dd] = input.trim().split('-');
    if (dateFormat === 'MM/DD/YYYY') return `${mm}/${dd}/${yyyy}`;
    if (dateFormat === 'YYYY-MM-DD') return `${yyyy}-${mm}-${dd}`;
    return `${dd}/${mm}/${yyyy}`;
  }
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return typeof input === 'string' ? input : '';

  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const map: Record<string, string> = {};
    for (const p of parts) map[p.type] = p.value;
    const dd = map.day ?? '01';
    const mm = map.month ?? '01';
    const yyyy = map.year ?? '1970';
    if (dateFormat === 'MM/DD/YYYY') return `${mm}/${dd}/${yyyy}`;
    if (dateFormat === 'YYYY-MM-DD') return `${yyyy}-${mm}-${dd}`;
    return `${dd}/${mm}/${yyyy}`;
  } catch {
    return date.toLocaleDateString(DEFAULT_LOCALE);
  }
}

export function formatDateTimeEnIN(
  input: Date | string | null | undefined,
  timeZone: string = DEFAULT_TIMEZONE,
  dateFormat: DateFormatOption = DEFAULT_DATE_FORMAT
): string {
  if (!input) return '';
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return typeof input === 'string' ? input : '';
  const datePart = formatDateByPreference(date, dateFormat, timeZone);
  try {
    const timePart = new Intl.DateTimeFormat(DEFAULT_LOCALE, {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(date);
    return `${datePart}, ${timePart}`;
  } catch {
    return datePart;
  }
}
