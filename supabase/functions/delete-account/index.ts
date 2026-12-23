// Supabase Edge Function: delete-account
// Authenticated self-service account deletion workflow.
// Verifies Bearer JWT live, removes user's avatar files, cleans up profile records,
// and deletes the auth.users record via service_role.

import {
  buildCorsHeaders,
  createServiceClient,
  jsonResponse,
  verifyAuthenticatedUser,
} from '../_shared/auth.ts';

async function removeCareDocumentFolder(
  admin: ReturnType<typeof createServiceClient>,
  folderPath: string
): Promise<void> {
  const { data: entries } = await admin.storage
    .from('care-documents')
    .list(folderPath, { limit: 200 });
  if (!entries || entries.length === 0) return;

  const filesToDelete: string[] = [];
  for (const entry of entries) {
    const childPath = `${folderPath}/${entry.name}`;
    if (entry.id === null) {
      // Subfolder (e.g., uploader UID directory)
      const { data: nested } = await admin.storage
        .from('care-documents')
        .list(childPath, { limit: 200 });
      for (const file of nested ?? []) {
        if (file.id !== null) {
          filesToDelete.push(`${childPath}/${file.name}`);
        }
      }
    } else {
      filesToDelete.push(childPath);
    }
  }

  for (let i = 0; i < filesToDelete.length; i += 100) {
    await admin.storage.from('care-documents').remove(filesToDelete.slice(i, i + 100));
  }
}

async function hasRestrictedReferences(
  admin: ReturnType<typeof createServiceClient>,
  userId: string
): Promise<boolean> {
  const checks = await Promise.all([
    admin.from('care_profiles').select('id', { count: 'exact', head: true }).eq('owner_uid', userId),
    admin.from('care_connections').select('id', { count: 'exact', head: true }).eq('updated_by_uid', userId),
    admin.from('caregiver_permissions').select('connection_id', { count: 'exact', head: true }).eq('updated_by_uid', userId),
    admin.from('medications').select('id', { count: 'exact', head: true }).eq('created_by_uid', userId),
    admin.from('dose_logs').select('id', { count: 'exact', head: true }).eq('confirmed_by_uid', userId),
    admin.from('refill_logs').select('id', { count: 'exact', head: true }).eq('performed_by_uid', userId),
    admin.from('appointments').select('id', { count: 'exact', head: true }).eq('created_by_uid', userId),
    admin.from('health_records').select('id', { count: 'exact', head: true }).eq('created_by_uid', userId),
    admin.from('activity_logs').select('id', { count: 'exact', head: true }).eq('actor_uid', userId),
  ]);

  if (checks.some((res) => Boolean(res.error))) {
    console.error('delete-account reference check error; defaulting to anonymize path.');
    return true;
  }

  return checks.some((res) => (res.count ?? 0) > 0);
}

async function anonymizeAndBanAccount(
  admin: ReturnType<typeof createServiceClient>,
  userId: string,
  bearerToken: string
): Promise<void> {
  await Promise.all([
    admin.from('device_tokens').delete().eq('user_id', userId),
    admin.from('notification_preferences').delete().eq('user_id', userId),
    admin.from('user_preferences').delete().eq('user_id', userId),
    admin.from('invitations').delete().eq('created_by_uid', userId).eq('status', 'open'),
    admin.from('invitations').update({ requester_name: 'Deleted User' }).eq('requester_uid', userId),
    admin.from('care_connections').update({ status: 'revoked' }).eq('caregiver_uid', userId),
    admin.from('profiles').update({
      email: `deleted+${userId}@deleted.invalid`,
      display_name: 'Deleted User',
      photo_storage_path: '',
      account_status: 'pending_deletion',
    }).eq('id', userId),
  ]);

  // Revoke active Auth refresh sessions globally before banning the user.
  if (bearerToken) {
    try {
      await admin.auth.admin.signOut(bearerToken, 'global');
    } catch (signOutErr) {
      console.error('delete-account global signOut warning:', signOutErr);
    }
  }

  await admin.auth.admin.updateUserById(userId, {
    ban_duration: '876000h',
    user_metadata: { display_name: 'Deleted User', deleted: true },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: buildCorsHeaders(req) });
  }
  if (req.method !== 'POST' && req.method !== 'DELETE') {
    return jsonResponse(req, { error: 'Method not allowed.' }, 405);
  }

  try {
    const admin = createServiceClient();
    const user = await verifyAuthenticatedUser(req, admin);
    if (!user) {
      return jsonResponse(req, { error: 'Authentication required.' }, 401);
    }
    const authHeader = req.headers.get('authorization') ?? '';
    const bearerToken = authHeader.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length).trim()
      : '';

    let confirmToken = '';
    if (req.method === 'POST') {
      const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
      if (!body || typeof body !== 'object') {
        return jsonResponse(req, { error: 'Invalid JSON body.' }, 400);
      }
      confirmToken = String(body.confirm ?? '');
    } else {
      const url = new URL(req.url);
      confirmToken =
        req.headers.get('x-confirm-delete') ?? url.searchParams.get('confirm') ?? '';
    }

    if (confirmToken !== 'DELETE') {
      return jsonResponse(req, { error: 'Confirmation token DELETE is required.' }, 400);
    }

    // 1. Delete private avatar files owned by this user.
    const avatarFolder = `users/${user.id}/avatar`;
    const { data: avatarFiles } = await admin.storage.from('avatars').list(avatarFolder, { limit: 100 });
    if (avatarFiles && avatarFiles.length > 0) {
      await admin.storage
        .from('avatars')
        .remove(avatarFiles.map((f) => `${avatarFolder}/${f.name}`));
    }

    // 2. Remove private care-documents files for sole-owner profiles before deleting them.
    const { data: soleProfiles } = await admin
      .from('care_profiles')
      .select('id')
      .eq('parent_uid', user.id)
      .eq('owner_uid', user.id);

    for (const prof of soleProfiles ?? []) {
      for (const folder of ['medications', 'records', 'appointments'] as const) {
        await removeCareDocumentFolder(admin, `careProfiles/${prof.id}/${folder}`);
      }
    }

    // 3. Delete care_profiles where this user is the sole parent owner.
    if (soleProfiles && soleProfiles.length > 0) {
      await admin.from('care_profiles').delete().eq('parent_uid', user.id).eq('owner_uid', user.id);
    }

    // 4. Revoke any remaining caregiver connections referencing this user.
    await admin
      .from('care_connections')
      .update({ status: 'revoked' })
      .eq('caregiver_uid', user.id);

    // 5. If immutable clinical/audit rows still reference this user on another family's profile,
    //    anonymize PII, wipe credentials/tokens, revoke access, and ban the Auth login cleanly.
    if (await hasRestrictedReferences(admin, user.id)) {
      await anonymizeAndBanAccount(admin, user.id, bearerToken);
      return jsonResponse(req, {
        ok: true,
        mode: 'anonymized',
        message:
          'Your account access has been permanently revoked and personal details removed. Shared immutable medical audit logs were retained for family safety.',
      });
    }

    // 6. Hard-delete Auth user (cascades profiles, user_preferences, notification_preferences, device_tokens).
    const { error: deleteErr } = await admin.auth.admin.deleteUser(user.id);
    if (deleteErr) {
      console.error('delete-account hard delete fell back to anonymize:', deleteErr);
      await anonymizeAndBanAccount(admin, user.id, bearerToken);
      return jsonResponse(req, {
        ok: true,
        mode: 'anonymized',
        message:
          'Your account access has been permanently revoked and personal details removed. Shared historical logs were retained.',
      });
    }

    return jsonResponse(req, {
      ok: true,
      mode: 'deleted',
      message: 'Account deleted permanently.',
    });
  } catch (err) {
    console.error('delete-account error:', err);
    return jsonResponse(req, { error: 'Account deletion failed.' }, 500);
  }
});
