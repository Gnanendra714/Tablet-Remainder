import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import type { NotificationDeliveryStatus, UserAccount } from '../types/care';

const rawUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '';
// Support both legacy anon key and newer publishable key env var conventions.
const rawKey =
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ||
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim() ||
  '';

export const isSupabaseConfigured = Boolean(
  rawUrl &&
    rawKey &&
    /^https?:\/\//i.test(rawUrl) &&
    !rawUrl.includes('your-project-ref')
);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(rawUrl, rawKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export type AuthUser = User;

function requireClient(): SupabaseClient {
  if (!supabase) {
    throw new Error(
      'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env.local file.'
    );
  }
  return supabase;
}

export function getEdgeFunctionsBaseUrl(): string {
  const override = (import.meta.env.VITE_SUPABASE_FUNCTIONS_URL as string | undefined)?.trim();
  if (override) return override.replace(/\/+$/, '');
  return `${rawUrl.replace(/\/+$/, '')}/functions/v1`;
}

export async function getAccessToken(): Promise<string> {
  const client = requireClient();
  const { data, error } = await client.auth.getSession();
  if (error || !data.session?.access_token) {
    throw new Error('Your session has expired. Please sign in again.');
  }
  return data.session.access_token;
}

function buildEdgeHeaders(token: string, json = false): Record<string, string> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${token}`,
  };
  if (rawKey) {
    headers.apikey = rawKey;
  }
  if (json) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

/**
 * Validates that external image or attachment URLs use safe http/https schemes only.
 */
export function sanitizeSafeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return trimmed;
    }
    return '';
  } catch {
    return '';
  }
}

export function isProtectedDocumentPath(value: string): boolean {
  const trimmed = value.trim();
  return (
    trimmed.startsWith('careProfiles/') ||
    trimmed.includes('/functions/v1/get-care-document')
  );
}

export function extractProtectedDocumentPath(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed.startsWith('careProfiles/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.pathname.endsWith('/get-care-document')) {
      return parsed.searchParams.get('path');
    }
    return null;
  } catch {
    return null;
  }
}

export async function registerWithEmail(email: string, password: string, displayName: string) {
  const client = requireClient();
  const { data, error } = await client.auth.signUp({
    email: email.trim(),
    password,
    options: {
      emailRedirectTo: `${window.location.origin}/`,
      data: { display_name: displayName.trim() },
    },
  });
  if (error) throw error;
  return data;
}

export async function loginWithEmail(email: string, password: string) {
  const client = requireClient();
  const { data, error } = await client.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error) throw error;
  return data;
}

export async function signInWithGoogle() {
  const client = requireClient();
  const { error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: `${window.location.origin}/`,
    },
  });
  if (error) throw error;
}

export async function resetPasswordEmail(email: string) {
  const client = requireClient();
  const { error } = await client.auth.resetPasswordForEmail(email.trim(), {
    redirectTo: `${window.location.origin}/`,
  });
  if (error) throw error;
}

export async function updateAccountPassword(newPassword: string) {
  const client = requireClient();
  const { error } = await client.auth.updateUser({ password: newPassword });
  if (error) throw error;
}

export async function updateAccountEmail(newEmail: string) {
  const client = requireClient();
  const { error } = await client.auth.updateUser(
    { email: newEmail.trim() },
    { emailRedirectTo: `${window.location.origin}/` }
  );
  if (error) throw error;
}

export async function resendVerificationEmail(email: string) {
  const client = requireClient();
  const { error } = await client.auth.resend({
    type: 'signup',
    email: email.trim(),
    options: { emailRedirectTo: `${window.location.origin}/` },
  });
  if (error) throw error;
}

export async function updateAuthDisplayName(displayName: string) {
  const client = requireClient();
  await client.auth.updateUser({
    data: { display_name: displayName.trim() },
  });
}

export async function signOutAccount() {
  if (!supabase) return;
  await supabase.auth.signOut();
}

export function formatAuthError(error: unknown): string {
  const msg = error instanceof Error ? error.message : String(error);
  const lower = msg.toLowerCase();
  if (lower.includes('invalid login credentials')) {
    return 'Incorrect email or password. Please check and try again.';
  }
  if (lower.includes('already registered') || lower.includes('already exists')) {
    return 'An account with this email already exists. Try signing in instead.';
  }
  if (lower.includes('email not confirmed')) {
    return 'Please verify your email address before signing in. Check your inbox for the confirmation link.';
  }
  if (lower.includes('rate limit') || lower.includes('too many')) {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  if (lower.includes('password')) {
    return msg;
  }
  return msg || 'Authentication failed. Please try again.';
}

async function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read file for upload.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Uploads user avatars to private `avatars` bucket and private medical documents
 * through the authenticated `upload-care-document` Edge Function.
 * Never creates permanent public URLs for medical documents.
 */
export async function uploadCareFile(
  file: File,
  folder: 'medications' | 'records' | 'appointments' | 'avatars',
  ownerOrProfileId: string
): Promise<{ url: string; storagePath: string; name: string }> {
  const client = requireClient();
  const { data: userData } = await client.auth.getUser();
  const uid = userData.user?.id;
  if (!uid) throw new Error('Please sign in before uploading files.');

  const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
  if (!allowedTypes.includes(file.type)) {
    throw new Error('Please upload a JPG, PNG, WebP image, or PDF document.');
  }
  if ((folder === 'avatars' || folder === 'medications') && file.type === 'application/pdf') {
    throw new Error('Please upload a JPG, PNG, or WebP image file.');
  }
  if (file.size > 8 * 1024 * 1024) {
    throw new Error('File must be 8 MB or smaller.');
  }

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100);

  if (folder === 'avatars') {
    const storagePath = `users/${uid}/avatar/${Date.now()}_${safeName}`;
    const { error } = await client.storage.from('avatars').upload(storagePath, file, {
      contentType: file.type,
      upsert: false,
      cacheControl: '3600',
    });
    if (error) throw new Error(`Avatar upload failed: ${error.message}`);
    const { data: signed, error: signErr } = await client.storage
      .from('avatars')
      .createSignedUrl(storagePath, 3600);
    if (signErr || !signed?.signedUrl) {
      throw new Error('Uploaded avatar, but failed to generate temporary preview URL.');
    }
    return { url: signed.signedUrl, storagePath, name: file.name.slice(0, 150) };
  }

  const token = await getAccessToken();
  const dataBase64 = await fileToBase64(file);
  const response = await fetch(`${getEdgeFunctionsBaseUrl()}/upload-care-document`, {
    method: 'POST',
    headers: buildEdgeHeaders(token, true),
    body: JSON.stringify({
      profileId: ownerOrProfileId,
      folder,
      fileName: safeName,
      contentType: file.type,
      dataBase64,
    }),
  });

  const payload = (await response.json().catch(() => ({}))) as {
    storagePath?: string;
    fileName?: string;
    error?: string;
  };
  if (!response.ok || !payload.storagePath) {
    throw new Error(
      payload.error ||
        'Private document upload failed. Ensure Supabase Edge Functions are deployed.'
    );
  }

  return {
    url: payload.storagePath,
    storagePath: payload.storagePath,
    name: (payload.fileName || file.name).slice(0, 150),
  };
}

export async function createAvatarSignedUrl(storagePath: string): Promise<string> {
  if (!storagePath || !supabase) return '';
  if (/^https?:\/\//i.test(storagePath)) return sanitizeSafeUrl(storagePath);
  const { data } = await supabase.storage.from('avatars').createSignedUrl(storagePath, 3600);
  return data?.signedUrl || '';
}

export async function fetchCareFileBlobUrl(pathOrUrl: string): Promise<{
  objectUrl: string;
  contentType: string;
}> {
  const storagePath = extractProtectedDocumentPath(pathOrUrl);
  if (!storagePath) {
    const safeUrl = sanitizeSafeUrl(pathOrUrl);
    if (!safeUrl) throw new Error('Invalid document path.');
    const resp = await fetch(safeUrl);
    if (!resp.ok) throw new Error('Unable to load document.');
    const blob = await resp.blob();
    return { objectUrl: URL.createObjectURL(blob), contentType: blob.type };
  }

  const token = await getAccessToken();
  const endpoint = `${getEdgeFunctionsBaseUrl()}/get-care-document?path=${encodeURIComponent(storagePath)}`;
  const response = await fetch(endpoint, {
    headers: buildEdgeHeaders(token),
  });
  if (!response.ok) {
    throw new Error('You do not have permission to view this document or it could not be loaded.');
  }
  const blob = await response.blob();
  return { objectUrl: URL.createObjectURL(blob), contentType: blob.type };
}

export async function downloadCareFile(pathOrUrl: string, filename: string): Promise<void> {
  const { objectUrl } = await fetchCareFileBlobUrl(pathOrUrl);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = filename || 'tablet-time-document';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 4000);
}

export async function deleteCareFile(pathOrUrl: string): Promise<void> {
  const storagePath = extractProtectedDocumentPath(pathOrUrl);
  if (!storagePath) return;
  const token = await getAccessToken();
  const response = await fetch(
    `${getEdgeFunctionsBaseUrl()}/delete-care-document?path=${encodeURIComponent(storagePath)}`,
    {
      method: 'DELETE',
      headers: buildEdgeHeaders(token),
    }
  );
  if (!response.ok) {
    console.warn('Could not delete private care document:', response.status);
  }
}

export interface RedeemInviteResult {
  ok: boolean;
  status?: 'pending_approval' | 'approved';
  profileId?: string;
  parentName?: string;
  message: string;
}

export async function redeemInviteViaBackend(
  code: string,
  relationship: string
): Promise<RedeemInviteResult> {
  const token = await getAccessToken();
  const response = await fetch(`${getEdgeFunctionsBaseUrl()}/redeem-care-invite`, {
    method: 'POST',
    headers: buildEdgeHeaders(token, true),
    body: JSON.stringify({
      code: code.trim().toUpperCase(),
      relationship: relationship.trim(),
    }),
  });

  const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    return {
      ok: false,
      message:
        typeof payload.error === 'string' && payload.error.trim()
          ? payload.error
          : response.status === 429
          ? 'Too many invite attempts. Please wait 15 minutes before trying again.'
          : 'Invalid or expired invitation code.',
    };
  }

  return {
    ok: true,
    status: payload.status === 'approved' ? 'approved' : 'pending_approval',
    profileId: typeof payload.profileId === 'string' ? payload.profileId : undefined,
    parentName: typeof payload.parentName === 'string' ? payload.parentName : undefined,
    message:
      typeof payload.message === 'string'
        ? payload.message
        : 'Access request submitted. Waiting for parent approval.',
  };
}

export async function deleteAccountViaBackend(): Promise<{ ok: boolean; message: string }> {
  const token = await getAccessToken();
  const response = await fetch(`${getEdgeFunctionsBaseUrl()}/delete-account`, {
    method: 'POST',
    headers: buildEdgeHeaders(token, true),
    body: JSON.stringify({ confirm: 'DELETE' }),
  });

  const payload = (await response.json().catch(() => ({}))) as { ok?: boolean; message?: string; error?: string };
  if (!response.ok) {
    return { ok: false, message: payload.error || 'Account deletion failed.' };
  }
  return { ok: true, message: payload.message || 'Account deleted permanently.' };
}

export function getNotificationDeliveryCapability(userAccount: UserAccount | null): {
  deliveryStatus: NotificationDeliveryStatus;
  deliveryNote: string;
} {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return {
      deliveryStatus: 'unsupported',
      deliveryNote: 'This browser does not support Web Push notifications; alerts remain in-app.',
    };
  }
  if (!userAccount?.notificationsEnabled || Notification.permission !== 'granted') {
    return {
      deliveryStatus: 'pending',
      deliveryNote: 'Enable browser notifications to receive live alerts (configure Web Push VAPID keys for background delivery).',
    };
  }
  const hasPushToken =
    Boolean(userAccount.pushToken) && userAccount.pushToken !== 'browser-notifications-enabled';
  if (hasPushToken) {
    return {
      deliveryStatus: 'delivered',
      deliveryNote: 'Browser push subscription registered.',
    };
  }
  return {
    deliveryStatus: 'pending',
    deliveryNote: 'In-app & foreground browser alerts enabled; configure external Web Push VAPID keys for background delivery.',
  };
}

export async function registerWebPush(): Promise<{ permission: NotificationPermission; token: string }> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { permission: 'denied', token: '' };
  }
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return { permission, token: '' };

  if ('serviceWorker' in navigator) {
    try {
      await navigator.serviceWorker.register('/push-sw.js');
    } catch {
      // Service worker registration optional for foreground notifications
    }
  }

  return { permission, token: 'browser-notifications-enabled' };
}

export async function callAdminConsole<T extends Record<string, unknown>>(
  action: string,
  payload: Record<string, unknown> = {}
): Promise<T> {
  const token = await getAccessToken();
  const response = await fetch(`${getEdgeFunctionsBaseUrl()}/admin-console`, {
    method: 'POST',
    headers: buildEdgeHeaders(token, true),
    body: JSON.stringify({ action, ...payload }),
  });

  const data = (await response.json().catch(() => ({}))) as T & { error?: string };
  if (!response.ok) {
    throw new Error(data.error || `Administrator request failed (${response.status}).`);
  }
  return data;
}

export async function submitSupportTicket(input: {
  userId: string;
  category: 'general' | 'account' | 'notifications' | 'family_access' | 'bug';
  subject: string;
  message: string;
}): Promise<{ id: string; status: string }> {
  const client = requireClient();
  const { data, error } = await client
    .from('support_tickets')
    .insert({
      user_id: input.userId,
      category: input.category,
      subject: input.subject.trim().slice(0, 140),
      message: input.message.trim().slice(0, 1500),
    })
    .select('id, status')
    .single();
  if (error) throw error;
  return data as { id: string; status: string };
}

export async function listOwnSupportTickets(userId: string): Promise<
  Array<{
    id: string;
    category: string;
    subject: string;
    status: string;
    admin_note: string;
    created_at: string;
  }>
> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('support_tickets')
    .select('id, category, subject, status, admin_note, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(10);
  if (error) return [];
  return (data ?? []) as Array<{
    id: string;
    category: string;
    subject: string;
    status: string;
    admin_note: string;
    created_at: string;
  }>;
}

