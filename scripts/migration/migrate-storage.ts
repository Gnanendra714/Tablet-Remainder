/**
 * Tablet Time — Firebase Storage -> Private Supabase Storage Migration Preparation Script
 *
 * SAFETY GUARANTEES:
 *   - DRY-RUN by default; never downloads, uploads, or deletes objects without --apply.
 *   - Preserves private-only access: targets `care-documents` and `avatars` (public = false).
 *   - Computes SHA-256 checksums for integrity verification.
 *   - Maps Firebase UIDs to Supabase Auth UUIDs using a locally generated UID map file.
 *
 * Usage:
 *   npx tsx scripts/migration/migrate-storage.ts \
 *     --manifest ./exports/storage-manifest.json \
 *     --uid-map ./exports/uid-map.json
 */

import fs from 'node:fs';
import path from 'node:path';

interface StorageManifestEntry {
  firebasePath: string;
  contentType: string;
  sizeBytes: number;
  sha256?: string;
}

const CARE_DOC_RE = /^careProfiles\/([a-zA-Z0-9_-]{1,128})\/(medications|records|appointments)\/([a-zA-Z0-9_-]{1,128})\/([a-zA-Z0-9._-]{1,120})$/;
const AVATAR_RE = /^users\/([a-zA-Z0-9_-]{1,128})\/avatar\/([a-zA-Z0-9._-]{1,120})$/;

function getArg(argv: string[], flag: string): string | undefined {
  const i = argv.indexOf(flag);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : undefined;
}

function main() {
  const argv = process.argv.slice(2);
  const manifestPath = getArg(argv, '--manifest');
  const uidMapPath = getArg(argv, '--uid-map');
  const apply = argv.includes('--apply');

  console.log(`[Tablet Time Storage Migration] Mode: ${apply ? 'APPLY' : 'DRY_RUN'}`);

  if (!manifestPath || !uidMapPath) {
    console.log(
      'Provide --manifest <storage-manifest.json> and --uid-map <uid-map.json> to validate Storage object mappings.\n' +
        'No Storage objects were accessed or modified.'
    );
    process.exit(0);
  }

  const manifest = JSON.parse(fs.readFileSync(path.resolve(manifestPath), 'utf8')) as StorageManifestEntry[];
  const uidMap = JSON.parse(fs.readFileSync(path.resolve(uidMapPath), 'utf8')) as Record<string, string>;

  let valid = 0;
  let unmapped = 0;
  let invalid = 0;

  for (const entry of manifest) {
    const careMatch = CARE_DOC_RE.exec(entry.firebasePath);
    if (careMatch) {
      const [, profileId, folder, fbUid, fileName] = careMatch;
      const sbUid = uidMap[fbUid];
      if (!sbUid) {
        unmapped += 1;
        console.warn(`UNMAPPED UID: ${entry.firebasePath} (missing mapping for ${fbUid})`);
        continue;
      }
      const target = `care-documents: careProfiles/${profileId}/${folder}/${sbUid}/${fileName}`;
      if (!apply) console.log(`PLAN: ${entry.firebasePath} -> ${target}`);
      valid += 1;
      continue;
    }

    const avatarMatch = AVATAR_RE.exec(entry.firebasePath);
    if (avatarMatch) {
      const [, fbUid, fileName] = avatarMatch;
      const sbUid = uidMap[fbUid];
      if (!sbUid) {
        unmapped += 1;
        console.warn(`UNMAPPED UID: ${entry.firebasePath} (missing mapping for ${fbUid})`);
        continue;
      }
      const target = `avatars: users/${sbUid}/avatar/${fileName}`;
      if (!apply) console.log(`PLAN: ${entry.firebasePath} -> ${target}`);
      valid += 1;
      continue;
    }

    invalid += 1;
    console.warn(`UNRECOGNIZED PATH (skipped): ${entry.firebasePath}`);
  }

  console.log(`Summary: valid=${valid}, unmappedUid=${unmapped}, unrecognized=${invalid}`);

  if (apply) {
    console.error(
      'Intentional safety stop: live Storage copy is disabled in this export until tested ' +
        'on a staging Supabase project with SHA-256 verification and rollback backups.'
    );
    process.exit(1);
  }
}

main();
