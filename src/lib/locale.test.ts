import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CURRENCY,
  DEFAULT_DATE_FORMAT,
  DEFAULT_LOCALE,
  DEFAULT_TIMEZONE,
  formatCurrency,
  formatDateByPreference,
  formatDateTimeEnIN,
} from './locale.ts';
import { detectLocalTimezone, normalizeTimezone } from './timezone.ts';

describe('India Locale, INR Currency, Date Format & Timezone Defaults', () => {
  it('defaults to INR, en-IN, Asia/Kolkata, and DD/MM/YYYY', () => {
    assert.equal(DEFAULT_CURRENCY, 'INR');
    assert.equal(DEFAULT_LOCALE, 'en-IN');
    assert.equal(DEFAULT_TIMEZONE, 'Asia/Kolkata');
    assert.equal(DEFAULT_DATE_FORMAT, 'DD/MM/YYYY');
    assert.equal(normalizeTimezone(undefined), 'Asia/Kolkata');
    assert.equal(normalizeTimezone('Invalid/Zone'), 'Asia/Kolkata');
    assert.ok(detectLocalTimezone().length > 0);
  });

  it('formats amounts in Indian Rupees (INR / ₹) with Indian digit grouping', () => {
    const formatted = formatCurrency(1250.5);
    assert.ok(formatted.includes('₹'), `Expected ₹ symbol in ${formatted}`);
    assert.ok(formatted.includes('1,250.50'), `Expected 1,250.50 in ${formatted}`);

    const lakh = formatCurrency(150000);
    assert.ok(lakh.includes('1,50,000.00'), `Expected en-IN lakh grouping in ${lakh}`);

    const usd = formatCurrency(42, 'USD', 'en-US');
    assert.ok(usd.includes('$42.00'), `Expected $42.00 in ${usd}`);
  });

  it('formats dates cleanly as DD/MM/YYYY, MM/DD/YYYY, and YYYY-MM-DD', () => {
    assert.equal(formatDateByPreference('2026-12-22', 'DD/MM/YYYY'), '22/12/2026');
    assert.equal(formatDateByPreference('2026-12-22', 'MM/DD/YYYY'), '12/22/2026');
    assert.equal(formatDateByPreference('2026-12-22', 'YYYY-MM-DD'), '2026-12-22');

    // 2026-12-18 22:30 UTC == 2026-12-19 04:00 am IST
    const formattedIst = formatDateTimeEnIN('2026-12-18T22:30:00Z', 'Asia/Kolkata', 'DD/MM/YYYY');
    assert.ok(formattedIst.startsWith('19/12/2026'), `Expected 19/12/2026 in ${formattedIst}`);
    assert.ok(formattedIst.toLowerCase().includes('4:00'), `Expected 4:00 in ${formattedIst}`);
  });
});
