// Supabase Edge Function: upload-care-document
// Authenticated upload gate for private care-documents bucket.
// Enforces live permission checks, encoded payload size guard, and magic-byte verification.

import {
  ALLOWED_DOCUMENT_TYPES,
  ALLOWED_IMAGE_TYPES,
  MAX_DOCUMENT_BYTES,
  authorizeCareDocument,
  buildCorsHeaders,
  createServiceClient,
  isAllowedFolder,
  jsonResponse,
  sanitizeUploadFileName,
  verifyAuthenticatedUser,
  verifyFileMagicBytes,
} from '../_shared/auth.ts';

const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
// Base64 expands data by ~4/3; cap raw encoded string before decoding to bound memory usage.
const MAX_BASE64_LENGTH = Math.ceil((MAX_DOCUMENT_BYTES * 4) / 3) + 128;

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: buildCorsHeaders(req) });
  }
  if (req.method !== 'POST') {
    return jsonResponse(req, { error: 'Method not allowed.' }, 405);
  }

  try {
    const admin = createServiceClient();
    const user = await verifyAuthenticatedUser(req, admin);
    if (!user) {
      return jsonResponse(req, { error: 'Authentication required.' }, 401);
    }

    let body: Record<string, unknown>;
    try {
      const parsed = await req.json();
      if (!parsed || typeof parsed !== 'object') {
        return jsonResponse(req, { error: 'Invalid JSON body.' }, 400);
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return jsonResponse(req, { error: 'Invalid JSON body.' }, 400);
    }
    const profileId = String(body.profileId ?? '').trim();
    const folderRaw = String(body.folder ?? '').trim();
    const fileNameRaw = String(body.fileName ?? 'document');
    const contentType = String(body.contentType ?? '').split(';')[0].trim().toLowerCase();
    const dataBase64 = String(body.dataBase64 ?? '').trim();

    if (!SAFE_ID_RE.test(profileId) || !isAllowedFolder(folderRaw)) {
      return jsonResponse(req, { error: 'Invalid profileId or document folder.' }, 400);
    }
    if (!dataBase64 || dataBase64.length > MAX_BASE64_LENGTH) {
      return jsonResponse(req, { error: 'File payload is empty or exceeds 8 MB limit.' }, 413);
    }

    const allowedTypes: readonly string[] =
      folderRaw === 'medications' ? ALLOWED_IMAGE_TYPES : ALLOWED_DOCUMENT_TYPES;
    if (!allowedTypes.includes(contentType)) {
      return jsonResponse(
        req,
        {
          error:
            folderRaw === 'medications'
              ? 'Medication photos must be JPG, PNG, or WebP images.'
              : 'Documents must be JPG, PNG, WebP images, or PDF files.',
        },
        400
      );
    }

    const authz = await authorizeCareDocument(admin, {
      userId: user.id,
      profileId,
      folder: folderRaw,
      action: 'write',
    });
    if (!authz.allowed) {
      return jsonResponse(req, { error: authz.reason }, 403);
    }

    let bytes: Uint8Array;
    try {
      const binary = atob(dataBase64);
      bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
    } catch {
      return jsonResponse(req, { error: 'Invalid base64 payload.' }, 400);
    }

    if (bytes.length === 0 || bytes.length > MAX_DOCUMENT_BYTES) {
      return jsonResponse(req, { error: 'File must be between 1 byte and 8 MB.' }, 413);
    }

    if (!verifyFileMagicBytes(bytes, contentType)) {
      return jsonResponse(req, { error: 'File contents do not match declared file type.' }, 400);
    }

    const safeName = `${Date.now()}_${sanitizeUploadFileName(fileNameRaw)}`;
    const storagePath = `careProfiles/${profileId}/${folderRaw}/${user.id}/${safeName}`;

    const { error: uploadErr } = await admin.storage
      .from('care-documents')
      .upload(storagePath, bytes, {
        contentType,
        upsert: false,
        cacheControl: 'private, max-age=0, no-store',
      });

    if (uploadErr) {
      console.error('upload-care-document storage error:', uploadErr);
      return jsonResponse(req, { error: 'Failed to store document securely.' }, 500);
    }

    // Never return a permanent public URL; clients fetch via get-care-document with Bearer JWT.
    return jsonResponse(req, {
      ok: true,
      storagePath,
      fileName: safeName,
      contentType,
      sizeBytes: bytes.length,
    }, 201);
  } catch (err) {
    console.error('upload-care-document error:', err);
    return jsonResponse(req, { error: 'Upload failed.' }, 500);
  }
});
