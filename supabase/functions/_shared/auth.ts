// Shared authorization, CORS (fail-closed), path validation, and magic-byte inspection
// for Tablet Time Supabase Edge Functions (Deno runtime).
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.49.1';

export type CareDocumentFolder = 'medications' | 'records' | 'appointments';
export type CareDocumentAction = 'read' | 'write' | 'delete';

export const MAX_DOCUMENT_BYTES = 8 * 1024 * 1024;
export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const ALLOWED_DOCUMENT_TYPES = [...ALLOWED_IMAGE_TYPES, 'application/pdf'] as const;

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const SAFE_FILENAME_RE = /^[a-zA-Z0-9._-]{1,120}$/;

function getAllowedOrigins(): Set<string> {
  const raw = Deno.env.get('ALLOWED_CORS_ORIGINS') ?? '';
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
}

/**
 * Fail-closed CORS headers: echoes Origin ONLY when explicitly listed in ALLOWED_CORS_ORIGINS.
 * Never falls back to wildcard '*' or echoing arbitrary origins on authenticated endpoints.
 */
export function buildCorsHeaders(req: Request): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Client-Info, Apikey, X-Confirm-Delete',
    'Access-Control-Max-Age': '3600',
    Vary: 'Origin',
  };
  const origin = req.headers.get('origin');
  const allowed = getAllowedOrigins();
  if (origin && allowed.has(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

export function jsonResponse(
  req: Request,
  body: Record<string, unknown>,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...buildCorsHeaders(req),
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
  });
}

export function createServiceClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) {
    throw new Error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY in Edge Function environment.');
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/**
 * Verifies the caller's Bearer JWT directly against Supabase Auth (live user check,
 * respects revoked/deleted sessions).
 */
export async function verifyAuthenticatedUser(
  req: Request,
  adminClient: SupabaseClient
): Promise<{ id: string; email?: string } | null> {
  const authHeader = req.headers.get('authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;

  const { data, error } = await adminClient.auth.getUser(token);
  if (error || !data?.user?.id) {
    return null;
  }
  return { id: data.user.id, email: data.user.email };
}

export function isAllowedFolder(value: string): value is CareDocumentFolder {
  return value === 'medications' || value === 'records' || value === 'appointments';
}

export function sanitizeUploadFileName(rawName: string): string {
  const base = rawName.split(/[/\\]/).pop() || 'document';
  const cleaned = base
    .replace(/\.\.+/g, '.')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 100);
  if (!cleaned || cleaned === '.' || cleaned === '..') return 'document';
  return cleaned;
}

export function parseCareDocumentPath(rawPath: string): {
  profileId: string;
  folder: CareDocumentFolder;
  uploaderUid: string;
  fileName: string;
  normalizedPath: string;
} | null {
  if (!rawPath || typeof rawPath !== 'string') return null;
  const trimmed = rawPath.trim().replace(/^\/+/, '');
  if (
    trimmed.includes('..') ||
    trimmed.includes('\\') ||
    trimmed.includes('\0') ||
    trimmed.includes('%')
  ) {
    return null;
  }
  const parts = trimmed.split('/');
  if (parts.length !== 5) return null;
  const [root, profileId, folder, uploaderUid, fileName] = parts;
  if (root !== 'careProfiles') return null;
  if (!SAFE_ID_RE.test(profileId)) return null;
  if (!isAllowedFolder(folder)) return null;
  if (!SAFE_ID_RE.test(uploaderUid)) return null;
  if (!SAFE_FILENAME_RE.test(fileName) || fileName === '.' || fileName === '..') return null;

  return {
    profileId,
    folder,
    uploaderUid,
    fileName,
    normalizedPath: `careProfiles/${profileId}/${folder}/${uploaderUid}/${fileName}`,
  };
}

/**
 * Inspects file magic bytes so client-declared Content-Type cannot spoof an executable or HTML payload.
 */
export function verifyFileMagicBytes(bytes: Uint8Array, declaredMime: string): boolean {
  const mime = declaredMime.split(';')[0].trim().toLowerCase();
  if (bytes.length < 4) return false;

  if (mime === 'image/jpeg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mime === 'image/png') {
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (mime === 'image/webp') {
    return (
      bytes.length >= 12 &&
      bytes[0] === 0x52 && // R
      bytes[1] === 0x49 && // I
      bytes[2] === 0x46 && // F
      bytes[3] === 0x46 && // F
      bytes[8] === 0x57 && // W
      bytes[9] === 0x45 && // E
      bytes[10] === 0x42 && // B
      bytes[11] === 0x50 // P
    );
  }
  if (mime === 'application/pdf') {
    return (
      bytes[0] === 0x25 && // %
      bytes[1] === 0x50 && // P
      bytes[2] === 0x44 && // D
      bytes[3] === 0x46 // F
    );
  }
  return false;
}

/**
 * Strict live authorization against care_profiles + caregiver_connections + caregiver_permissions.
 * Zero fallbacks: revoked or incomplete rows immediately return { allowed: false }.
 */
export async function authorizeCareDocument(
  adminClient: SupabaseClient,
  params: {
    userId: string;
    profileId: string;
    folder: CareDocumentFolder;
    action: CareDocumentAction;
  }
): Promise<{ allowed: boolean; reason: string }> {
  const { userId, profileId, folder, action } = params;

  const { data: profile, error: profErr } = await adminClient
    .from('care_profiles')
    .select('id, parent_uid')
    .eq('id', profileId)
    .maybeSingle();

  if (profErr || !profile) {
    return { allowed: false, reason: 'Care profile not found.' };
  }

  if (profile.parent_uid === userId) {
    return { allowed: true, reason: 'parent_owner' };
  }

  const { data: conn, error: connErr } = await adminClient
    .from('care_connections')
    .select('id, status')
    .eq('care_profile_id', profileId)
    .eq('caregiver_uid', userId)
    .maybeSingle();

  if (connErr || !conn || conn.status !== 'approved') {
    return { allowed: false, reason: 'Caregiver connection is missing or revoked.' };
  }

  const { data: perms, error: permErr } = await adminClient
    .from('caregiver_permissions')
    .select(
      'view_schedules, edit_medications, view_records, edit_records, view_appointments, manage_appointments'
    )
    .eq('connection_id', conn.id)
    .maybeSingle();

  if (permErr || !perms) {
    return { allowed: false, reason: 'Caregiver permissions are missing.' };
  }

  if (action === 'read') {
    if (folder === 'medications') {
      return perms.view_schedules === true
        ? { allowed: true, reason: 'ok' }
        : { allowed: false, reason: 'Missing view_schedules permission.' };
    }
    if (folder === 'records') {
      return perms.view_records === true
        ? { allowed: true, reason: 'ok' }
        : { allowed: false, reason: 'Missing view_records permission.' };
    }
    return perms.view_appointments === true
      ? { allowed: true, reason: 'ok' }
      : { allowed: false, reason: 'Missing view_appointments permission.' };
  }

  if (folder === 'medications') {
    return perms.edit_medications === true
      ? { allowed: true, reason: 'ok' }
      : { allowed: false, reason: 'Missing edit_medications permission.' };
  }
  if (folder === 'records') {
    return perms.edit_records === true
      ? { allowed: true, reason: 'ok' }
      : { allowed: false, reason: 'Missing edit_records permission.' };
  }
  return perms.manage_appointments === true
    ? { allowed: true, reason: 'ok' }
    : { allowed: false, reason: 'Missing manage_appointments permission.' };
}
