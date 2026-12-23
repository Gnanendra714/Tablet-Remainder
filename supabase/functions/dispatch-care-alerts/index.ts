// Supabase Edge Function: dispatch-care-alerts
// Server-side scheduled alert evaluator with IANA timezone & DST-safe scheduling,
// weekday filtering, idempotency_key deduplication, and strict live recipient checks.
// Never records a dose as taken merely because an alert was generated or delivered.

import { createServiceClient } from '../_shared/auth.ts';

type AlertType = 'upcoming_dose' | 'missed_dose' | 'low_stock' | 'appointment_reminder';

interface ZonedParts {
  dateStr: string;
  timeStr: string;
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  isoWeekday: number; // 1 = Mon ... 7 = Sun
}

function resolveTimezone(tz?: string | null): string {
  if (tz && typeof tz === 'string' && tz.length <= 64) {
    try {
      Intl.DateTimeFormat(undefined, { timeZone: tz.trim() });
      return tz.trim();
    } catch {
      // Fallback to Asia/Kolkata default for India-first Tablet Time
    }
  }
  return 'Asia/Kolkata';
}

function getZonedParts(date: Date, timeZone: string): ZonedParts {
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  });
  const m: Record<string, string> = {};
  for (const p of fmt.formatToParts(date)) {
    m[p.type] = p.value;
  }
  const hourNum = Number(m.hour ?? 0) === 24 ? 0 : Number(m.hour ?? 0);
  const year = Number(m.year ?? date.getUTCFullYear());
  const month = Number(m.month ?? date.getUTCMonth() + 1);
  const day = Number(m.day ?? date.getUTCDate());
  const weekdayMap: Record<string, number> = {
    Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7,
  };
  return {
    year,
    month,
    day,
    hour: hourNum,
    minute: Number(m.minute ?? 0),
    second: Number(m.second ?? 0),
    isoWeekday: weekdayMap[m.weekday ?? 'Mon'] ?? 1,
    dateStr: `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    timeStr: `${String(hourNum).padStart(2, '0')}:${String(Number(m.minute ?? 0)).padStart(2, '0')}`,
  };
}

function zonedDateTimeToUtcMs(dateStr: string, timeStr: string, timeZone: string): number | null {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  const tm = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(timeStr.trim());
  if (!dm || !tm) return null;
  const targetAsUtc = Date.UTC(
    Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]),
    Number(tm[1]), Number(tm[2]), Number(tm[3] ?? '0')
  );
  const offsetAt = (ms: number): number => {
    const p = getZonedParts(new Date(ms), timeZone);
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - ms;
  };
  let guess = targetAsUtc - offsetAt(targetAsUtc);
  const refined = targetAsUtc - offsetAt(guess);
  if (refined !== guess) {
    guess = refined;
    const finalPass = targetAsUtc - offsetAt(guess);
    if (finalPass !== guess) guess = Math.max(refined, finalPass);
  }
  return guess;
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function resolveAlertRecipients(
  admin: ReturnType<typeof createServiceClient>,
  careProfileId: string,
  parentUid: string | null,
  alertType: AlertType
): Promise<{
  authorizedCount: number;
  inAppOptedInUids: string[];
  pushEnabledUids: string[];
}> {
  const recipients = new Set<string>();
  if (parentUid) recipients.add(parentUid);

  const requiredFlag =
    alertType === 'appointment_reminder' ? 'view_appointments' : 'view_schedules';

  const { data: conns } = await admin
    .from('care_connections')
    .select('id, caregiver_uid')
    .eq('care_profile_id', careProfileId)
    .eq('status', 'approved');

  if (conns && conns.length > 0) {
    const { data: perms } = await admin
      .from('caregiver_permissions')
      .select('connection_id, view_schedules, view_appointments')
      .in('connection_id', conns.map((c) => c.id));

    const permMap = new Map((perms ?? []).map((p) => [p.connection_id, p]));
    for (const conn of conns) {
      if (permMap.get(conn.id)?.[requiredFlag] === true) {
        recipients.add(conn.caregiver_uid);
      }
    }
  }

  const allAuthorized = Array.from(recipients);
  if (allAuthorized.length === 0) {
    return { authorizedCount: 0, inAppOptedInUids: [], pushEnabledUids: [] };
  }

  const { data: prefs } = await admin
    .from('notification_preferences')
    .select('user_id, notifications_enabled, notify_missed_dose, notify_low_stock, notify_appointments')
    .in('user_id', allAuthorized);

  const prefMap = new Map((prefs ?? []).map((p) => [p.user_id, p]));
  const inAppOptedInUids: string[] = [];
  const pushEnabledUids: string[] = [];

  for (const uid of allAuthorized) {
    const pref = prefMap.get(uid);
    // Missing preference row defaults to enabled for alert categories per schema defaults.
    const categoryEnabled = (() => {
      if (!pref) return true;
      if (alertType === 'missed_dose') return pref.notify_missed_dose !== false;
      if (alertType === 'low_stock') return pref.notify_low_stock !== false;
      if (alertType === 'appointment_reminder') return pref.notify_appointments !== false;
      return true;
    })();
    if (!categoryEnabled) continue;
    inAppOptedInUids.push(uid);
    if (pref?.notifications_enabled === true) {
      pushEnabledUids.push(uid);
    }
  }

  return {
    authorizedCount: allAuthorized.length,
    inAppOptedInUids,
    pushEnabledUids,
  };
}

function jsonAlertResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') {
    return jsonAlertResponse({ error: 'Method not allowed.' }, 405);
  }

  const cronSecret = Deno.env.get('CARE_ALERTS_CRON_SECRET') ?? '';
  const provided = req.headers.get('x-cron-secret') ?? '';
  if (!cronSecret || !timingSafeEqual(provided, cronSecret)) {
    return jsonAlertResponse({ error: 'Unauthorized.' }, 401);
  }

  try {
    const admin = createServiceClient();
    const now = new Date();
    const webPushConfigured = Boolean(
      Deno.env.get('WEB_PUSH_VAPID_PRIVATE_KEY')?.trim() &&
        Deno.env.get('WEB_PUSH_VAPID_SUBJECT')?.trim()
    );
    let processed = 0;
    let skippedByPrefs = 0;
    let deliveryFailures = 0;

    const recordDeliveryLog = async (entry: {
      notificationId: string | null;
      idempotencyKey: string;
      careProfileId: string;
      channel: 'in_app' | 'web_push';
      status: 'queued' | 'sent' | 'retrying' | 'failed' | 'skipped_unconfigured';
      authorizedRecipients: number;
      optedInRecipients: number;
      lastError?: string;
    }) => {
      try {
        const { data: existing } = await admin
          .from('notification_delivery_logs')
          .select('id, attempt_count')
          .eq('idempotency_key', entry.idempotencyKey)
          .eq('channel', entry.channel)
          .maybeSingle();

        const nextAttempt = existing ? Math.min(20, (existing.attempt_count ?? 1) + 1) : 1;
        const effectiveStatus =
          entry.status === 'retrying' && nextAttempt >= 5 ? 'failed' : entry.status;
        const nextRetryAt =
          effectiveStatus === 'retrying'
            ? new Date(Date.now() + Math.min(60, 5 * nextAttempt) * 60_000).toISOString()
            : null;

        await admin.from('notification_delivery_logs').upsert(
          {
            notification_id: entry.notificationId,
            idempotency_key: entry.idempotencyKey.slice(0, 160),
            care_profile_id: entry.careProfileId,
            channel: entry.channel,
            status: effectiveStatus,
            attempt_count: nextAttempt,
            authorized_recipients: entry.authorizedRecipients,
            opted_in_recipients: entry.optedInRecipients,
            last_error: (entry.lastError ?? '').slice(0, 400),
            next_retry_at: nextRetryAt,
          },
          { onConflict: 'idempotency_key,channel' }
        );
      } catch (logErr) {
        console.error('notification_delivery_logs write warning:', logErr);
      }
    };

    const { data: profiles } = await admin
      .from('care_profiles')
      .select('id, parent_name, parent_uid, grace_period_minutes, timezone');

    for (const profile of profiles ?? []) {
      const tz = resolveTimezone(profile.timezone);
      const localNow = getZonedParts(now, tz);
      const today = localNow.dateStr;

      const [{ data: meds }, { data: schedules }, { data: doseLogs }, { data: appts }] =
        await Promise.all([
          admin.from('medications').select('id, name, dosage, start_date, end_date, stock_count, low_stock_threshold, grace_period_minutes, refill_reminder_enabled, active').eq('care_profile_id', profile.id).eq('active', true),
          admin.from('medication_schedules').select('medication_id, scheduled_time, days_of_week').eq('care_profile_id', profile.id),
          admin.from('dose_logs').select('medication_id, scheduled_time, status').eq('care_profile_id', profile.id).eq('scheduled_date', today),
          admin.from('appointments').select('id, doctor_name, specialty, hospital_name, appointment_at, reminder_lead_minutes, status').eq('care_profile_id', profile.id).eq('status', 'upcoming'),
        ]);

      const settledKeys = new Set((doseLogs ?? []).map((d) => `${d.medication_id}_${d.scheduled_time}`));
      const schedByMed = new Map<string, Array<{ scheduled_time: string; days_of_week: number[] }>>();
      for (const s of schedules ?? []) {
        const list = schedByMed.get(s.medication_id) ?? [];
        list.push({ scheduled_time: s.scheduled_time, days_of_week: s.days_of_week ?? [1, 2, 3, 4, 5, 6, 7] });
        schedByMed.set(s.medication_id, list);
      }

      const emit = async (item: {
        idempotency_key: string;
        type: AlertType;
        title: string;
        message: string;
        related_id: string;
        scheduled_date: string;
        scheduled_time: string;
      }) => {
        const resolved = await resolveAlertRecipients(admin, profile.id, profile.parent_uid, item.type);
        if (resolved.inAppOptedInUids.length === 0) {
          skippedByPrefs += 1;
          return;
        }
        const pushStatusLabel = webPushConfigured
          ? `${resolved.pushEnabledUids.length} push-ready (background sender required)`
          : 'Web Push VAPID not configured';
        const deliveryNote = `In-app queued for ${resolved.inAppOptedInUids.length}/${resolved.authorizedCount} authorized; ${pushStatusLabel}.`.slice(0, 200);
        const { data, error } = await admin
          .from('notifications')
          .upsert(
            {
              ...item,
              care_profile_id: profile.id,
              status: 'unread',
              delivery_status: 'pending',
              delivery_note: deliveryNote,
              created_by: 'edge_scheduler',
            },
            { onConflict: 'idempotency_key', ignoreDuplicates: true }
          )
          .select('id');

        if (error) {
          deliveryFailures += 1;
          await recordDeliveryLog({
            notificationId: null,
            idempotencyKey: item.idempotency_key,
            careProfileId: profile.id,
            channel: 'in_app',
            status: 'retrying',
            authorizedRecipients: resolved.authorizedCount,
            optedInRecipients: resolved.inAppOptedInUids.length,
            lastError: error.message,
          });
          return;
        }

        if (Array.isArray(data) && data.length > 0) {
          const notificationId = data[0].id as string;
          processed += data.length;
          await recordDeliveryLog({
            notificationId,
            idempotencyKey: item.idempotency_key,
            careProfileId: profile.id,
            channel: 'in_app',
            status: 'sent',
            authorizedRecipients: resolved.authorizedCount,
            optedInRecipients: resolved.inAppOptedInUids.length,
          });

          if (resolved.pushEnabledUids.length > 0) {
            await recordDeliveryLog({
              notificationId,
              idempotencyKey: item.idempotency_key,
              careProfileId: profile.id,
              channel: 'web_push',
              status: webPushConfigured ? 'queued' : 'skipped_unconfigured',
              authorizedRecipients: resolved.authorizedCount,
              optedInRecipients: resolved.pushEnabledUids.length,
              lastError: webPushConfigured
                ? 'Awaiting external Web Push transport execution (not yet confirmed delivered).'
                : 'WEB_PUSH_VAPID_PRIVATE_KEY / WEB_PUSH_VAPID_SUBJECT not configured.',
            });
          }
        }
      };

      for (const med of meds ?? []) {
        if (med.start_date && today < med.start_date) continue;
        if (med.end_date && today > med.end_date) continue;
        const grace = Math.max(5, Math.min(240, med.grace_period_minutes || profile.grace_period_minutes || 30));

        for (const s of schedByMed.get(med.id) ?? []) {
          if (!s.days_of_week.includes(localNow.isoWeekday)) continue;
          if (settledKeys.has(`${med.id}_${s.scheduled_time}`)) continue;
          const utcMs = zonedDateTimeToUtcMs(today, s.scheduled_time, tz);
          if (utcMs === null) continue;
          const minutesPastDue = Math.floor((now.getTime() - utcMs) / 60000);
          const compact = s.scheduled_time.replace(':', '');

          if (minutesPastDue > grace) {
            await emit({
              idempotency_key: `missed_dose_${med.id}_${today}_${compact}`,
              type: 'missed_dose',
              title: `Missed dose: ${med.name}`,
              message: `${med.name} (${med.dosage}) scheduled for ${s.scheduled_time} (${tz}) passed its ${grace}-minute grace period.`,
              related_id: med.id,
              scheduled_date: today,
              scheduled_time: s.scheduled_time,
            });
          } else if (minutesPastDue >= -15 && minutesPastDue <= 5) {
            await emit({
              idempotency_key: `upcoming_dose_${med.id}_${today}_${compact}`,
              type: 'upcoming_dose',
              title: `Dose reminder: ${med.name}`,
              message: `Upcoming dose: ${med.name} (${med.dosage}) at ${s.scheduled_time} (${tz}).`,
              related_id: med.id,
              scheduled_date: today,
              scheduled_time: s.scheduled_time,
            });
          }
        }

        if (med.refill_reminder_enabled && Number(med.stock_count) <= Number(med.low_stock_threshold)) {
          await emit({
            idempotency_key: `low_stock_${med.id}_${today}`,
            type: 'low_stock',
            title: `Low stock: ${med.name}`,
            message: `${med.name} has ${med.stock_count} remaining (threshold: ${med.low_stock_threshold}).`,
            related_id: med.id,
            scheduled_date: today,
            scheduled_time: '',
          });
        }
      }

      for (const appt of appts ?? []) {
        const apptMs = /[zZ]$|[+-]\d{2}:?\d{2}$/.test(appt.appointment_at)
          ? new Date(appt.appointment_at).getTime()
          : (() => {
              const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}(?::\d{2})?)/.exec(appt.appointment_at);
              return m ? zonedDateTimeToUtcMs(m[1], m[2], tz) : null;
            })();
        if (!apptMs || Number.isNaN(apptMs)) continue;
        const diffMin = (apptMs - now.getTime()) / 60000;
        if (diffMin > 0 && diffMin <= appt.reminder_lead_minutes) {
          const ap = getZonedParts(new Date(apptMs), tz);
          await emit({
            idempotency_key: `appt_rem_${appt.id}_${ap.dateStr}`,
            type: 'appointment_reminder',
            title: `Upcoming visit: ${appt.doctor_name}`,
            message: `${appt.doctor_name} (${appt.specialty}) at ${appt.hospital_name} on ${ap.dateStr} at ${ap.timeStr} (${tz}).`,
            related_id: appt.id,
            scheduled_date: ap.dateStr,
            scheduled_time: ap.timeStr,
          });
        }
      }
    }

    return jsonAlertResponse(
      {
        ok: true,
        processedNotifications: processed,
        skippedByPreferences: skippedByPrefs,
        deliveryFailures,
        webPushConfigured,
      },
      200
    );
  } catch (err) {
    console.error('dispatch-care-alerts error:', err);
    return jsonAlertResponse({ error: 'Alert dispatch failed.' }, 500);
  }
});
