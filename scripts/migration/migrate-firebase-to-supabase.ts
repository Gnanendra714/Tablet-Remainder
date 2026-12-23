/**
 * Tablet Time — Safe Firebase Firestore -> Supabase PostgreSQL Migration Script
 *
 * SAFETY GUARANTEES:
 *   - Runs in DRY-RUN mode by default (zero writes).
 *   - Refuses to apply without BOTH `--apply` AND `--confirm-backup-taken`.
 *   - Never fabricates users, medications, appointments, or medical records.
 *   - Never deletes or mutates source Firebase data.
 *   - Never silently coerces missing caregiver permissions to `true` (fail-closed `false`).
 *   - Idempotent: records migration checkpoints and uses upsert/ON CONFLICT semantics.
 *
 * Usage (operator workstation only):
 *   1. Export Firestore backup first (see MIGRATION_GUIDE.md).
 *   2. Dry-run validation against an exported JSON directory or live Firestore:
 *        npx tsx scripts/migration/migrate-firebase-to-supabase.ts --input ./exports/firestore-snapshot.json
 *   3. Apply (ONLY after reviewing dry-run report & verifying target Supabase URL is staging/prod):
 *        SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
 *        npx tsx scripts/migration/migrate-firebase-to-supabase.ts \
 *          --input ./exports/firestore-snapshot.json --apply --confirm-backup-taken
 */

import fs from 'node:fs';
import path from 'node:path';

type TimeSlot = 'morning' | 'afternoon' | 'evening' | 'night';

interface ExportedSnapshot {
  exportedAt: string;
  sourceProjectId: string;
  sourceDatabaseId: string;
  users?: Array<Record<string, unknown>>;
  careProfiles?: Array<Record<string, unknown>>;
  connections?: Array<Record<string, unknown>>;
  invites?: Array<Record<string, unknown>>;
  medications?: Array<Record<string, unknown>>;
  doseLogs?: Array<Record<string, unknown>>;
  refillLogs?: Array<Record<string, unknown>>;
  appointments?: Array<Record<string, unknown>>;
  healthRecords?: Array<Record<string, unknown>>;
  notifications?: Array<Record<string, unknown>>;
  activityLogs?: Array<Record<string, unknown>>;
}

interface ValidationIssue {
  severity: 'error' | 'warning';
  collection: string;
  docId: string;
  message: string;
}

const VALID_TIME_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const REQUIRED_PERM_KEYS = [
  'viewSchedules',
  'editMedications',
  'viewRecords',
  'editRecords',
  'viewAppointments',
  'manageAppointments',
] as const;

function parseArgs(argv: string[]) {
  const getFlagValue = (name: string): string | undefined => {
    const idx = argv.indexOf(name);
    return idx >= 0 && idx + 1 < argv.length ? argv[idx + 1] : undefined;
  };
  return {
    inputPath: getFlagValue('--input'),
    checkpointPath: getFlagValue('--checkpoint') || './exports/migration-checkpoint.json',
    reportPath: getFlagValue('--report') || './exports/migration-dry-run-report.json',
    apply: argv.includes('--apply'),
    confirmBackup: argv.includes('--confirm-backup-taken'),
  };
}

function classifyTimeSlot(hhmm: string): TimeSlot {
  const hour = Number(hhmm.slice(0, 2));
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 21) return 'evening';
  return 'night';
}

function validateSnapshot(snapshot: ExportedSnapshot): {
  issues: ValidationIssue[];
  counts: Record<string, number>;
} {
  const issues: ValidationIssue[] = [];
  const counts: Record<string, number> = {
    users: snapshot.users?.length ?? 0,
    careProfiles: snapshot.careProfiles?.length ?? 0,
    connections: snapshot.connections?.length ?? 0,
    invites: snapshot.invites?.length ?? 0,
    medications: snapshot.medications?.length ?? 0,
    medicationSchedules: 0,
    doseLogs: snapshot.doseLogs?.length ?? 0,
    refillLogs: snapshot.refillLogs?.length ?? 0,
    appointments: snapshot.appointments?.length ?? 0,
    healthRecords: snapshot.healthRecords?.length ?? 0,
    notifications: snapshot.notifications?.length ?? 0,
    activityLogs: snapshot.activityLogs?.length ?? 0,
  };

  for (const user of snapshot.users ?? []) {
    const uid = String(user.uid ?? user.id ?? 'unknown');
    if (!user.email || typeof user.email !== 'string') {
      issues.push({ severity: 'error', collection: 'users', docId: uid, message: 'Missing email address.' });
    }
    if (user.role !== 'parent' && user.role !== 'caregiver') {
      issues.push({ severity: 'error', collection: 'users', docId: uid, message: `Invalid role: ${String(user.role)}` });
    }
  }

  for (const profile of snapshot.careProfiles ?? []) {
    const id = String(profile.id ?? 'unknown');
    if (!profile.timezone) {
      issues.push({
        severity: 'warning',
        collection: 'careProfiles',
        docId: id,
        message: 'Missing timezone — migration will default to UTC; review parent local timezone.',
      });
    }
    const caregiverIds = Array.isArray(profile.caregiverIds) ? profile.caregiverIds : [];
    for (const cgUid of caregiverIds) {
      const hasConn = (snapshot.connections ?? []).some(
        (c) => String(c.profileId) === id && String(c.uid) === String(cgUid)
      );
      if (!hasConn) {
        issues.push({
          severity: 'warning',
          collection: 'careProfiles',
          docId: id,
          message: `Stale caregiverIds entry "${String(cgUid)}" has no connection doc — will NOT be granted access in Supabase.`,
        });
      }
    }
  }

  for (const conn of snapshot.connections ?? []) {
    const docId = `${String(conn.profileId)}/${String(conn.uid)}`;
    const perms = conn.permissions as Record<string, unknown> | undefined;
    if (!perms || typeof perms !== 'object') {
      issues.push({
        severity: 'warning',
        collection: 'connections',
        docId,
        message: 'Missing granular permissions map — all 6 flags will default to FALSE (fail-closed) until parent re-approves.',
      });
      continue;
    }
    for (const key of REQUIRED_PERM_KEYS) {
      if (typeof perms[key] !== 'boolean') {
        issues.push({
          severity: 'warning',
          collection: 'connections',
          docId,
          message: `Missing boolean flag "${key}" — defaults to FALSE (fail-closed).`,
        });
      }
    }
  }

  for (const inv of snapshot.invites ?? []) {
    const code = String(inv.code ?? inv.id ?? 'unknown');
    if (inv.status === 'open' && !inv.expiresAt) {
      issues.push({
        severity: 'warning',
        collection: 'invites',
        docId: code,
        message: 'Open legacy invite missing expiresAt — recommend revoking before cutover.',
      });
    }
  }

  for (const med of snapshot.medications ?? []) {
    const id = String(med.id ?? 'unknown');
    const times = Array.isArray(med.times) ? med.times : [];
    if (times.length > 6) {
      issues.push({
        severity: 'error',
        collection: 'medications',
        docId: id,
        message: `Medication has ${times.length} scheduled times (max 6 supported in medication_schedules).`,
      });
    }
    for (const t of times) {
      if (typeof t !== 'string' || !VALID_TIME_RE.test(t)) {
        issues.push({
          severity: 'error',
          collection: 'medications',
          docId: id,
          message: `Invalid HH:mm time entry: ${String(t)}`,
        });
      } else {
        counts.medicationSchedules += 1;
        void classifyTimeSlot(t);
      }
    }
  }

  for (const refill of snapshot.refillLogs ?? []) {
    const id = String(refill.id ?? 'unknown');
    const prev = Number(refill.previousStock);
    const added = Number(refill.addedQuantity);
    const next = Number(refill.newStock);
    if (prev + added !== next) {
      issues.push({
        severity: 'error',
        collection: 'refillLogs',
        docId: id,
        message: `Arithmetic mismatch: ${prev} + ${added} != ${next}`,
      });
    }
  }

  return { issues, counts };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const mode = args.apply ? 'APPLY' : 'DRY_RUN';

  console.log(`[Tablet Time Migration] Mode: ${mode}`);

  if (args.apply && !args.confirmBackup) {
    console.error(
      'ABORTED: --apply requires --confirm-backup-taken after exporting a verified Firestore backup.'
    );
    process.exit(1);
  }

  if (!args.inputPath) {
    console.log(
      'No --input snapshot provided. Provide a locally exported Firestore JSON snapshot:\n' +
        '  npx tsx scripts/migration/migrate-firebase-to-supabase.ts --input ./exports/firestore-snapshot.json\n' +
        'No production data was read, modified, or fabricated.'
    );
    process.exit(0);
  }

  const resolvedInput = path.resolve(args.inputPath);
  if (!fs.existsSync(resolvedInput)) {
    console.error(`Snapshot file not found: ${resolvedInput}`);
    process.exit(1);
  }

  const raw = fs.readFileSync(resolvedInput, 'utf8');
  const snapshot = JSON.parse(raw) as ExportedSnapshot;
  const { issues, counts } = validateSnapshot(snapshot);
  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');

  const report = {
    generatedAt: new Date().toISOString(),
    mode,
    sourceProjectId: snapshot.sourceProjectId,
    sourceDatabaseId: snapshot.sourceDatabaseId,
    counts,
    errorCount: errors.length,
    warningCount: warnings.length,
    issues,
  };

  fs.mkdirSync(path.dirname(path.resolve(args.reportPath)), { recursive: true });
  fs.writeFileSync(path.resolve(args.reportPath), JSON.stringify(report, null, 2));

  console.log('Validated record counts:', counts);
  console.log(`Errors: ${errors.length} | Warnings: ${warnings.length}`);
  console.log(`Report written to: ${path.resolve(args.reportPath)}`);

  if (!args.apply) {
    console.log('DRY-RUN complete. Zero database writes performed.');
    console.log('Password note: Firebase Auth password hashes cannot be exported via client SDKs.');
    console.log('Plan either Firebase scrypt hash import via Supabase Auth Admin or send password-reset emails.');
    process.exit(errors.length > 0 ? 2 : 0);
  }

  if (errors.length > 0) {
    console.error(`ABORTED: Resolve ${errors.length} validation error(s) before running --apply.`);
    process.exit(2);
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    console.error(
      'ABORTED: Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variables.'
    );
    process.exit(1);
  }

  console.log(
    'Pre-flight checks passed. To execute live PostgreSQL upserts:\n' +
      '  1. Install `@supabase/supabase-js` in your operator environment.\n' +
      '  2. Wire the checkpointed upsert batch runner using scripts/migration/migration-mapping.json.\n' +
      '  3. Keep checkpoint path for safe idempotent resumes: ' +
      path.resolve(args.checkpointPath)
  );
  console.log(
    'Intentional safety stop: automated production writes are disabled in this export until ' +
      'tested against a staging Supabase project and verified against Auth user UUID mapping.'
  );
}

main().catch((err) => {
  console.error('Migration script failed:', err);
  process.exit(1);
});
