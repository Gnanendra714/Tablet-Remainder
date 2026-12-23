// Supabase Edge Function: delete-care-document
// Authenticated delete gate for the private `care-documents` bucket.

import {
  authorizeCareDocument,
  buildCorsHeaders,
  createServiceClient,
  jsonResponse,
  parseCareDocumentPath,
  verifyAuthenticatedUser,
} from '../_shared/auth.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: buildCorsHeaders(req) });
  }
  if (req.method !== 'DELETE' && req.method !== 'POST') {
    return jsonResponse(req, { error: 'Method not allowed.' }, 405);
  }

  try {
    const admin = createServiceClient();
    const user = await verifyAuthenticatedUser(req, admin);
    if (!user) {
      return jsonResponse(req, { error: 'Authentication required.' }, 401);
    }

    let rawPath = new URL(req.url).searchParams.get('path') ?? '';
    if (!rawPath && req.method === 'POST') {
      try {
        const parsedBody = await req.json();
        if (!parsedBody || typeof parsedBody !== 'object') {
          return jsonResponse(req, { error: 'Invalid JSON body.' }, 400);
        }
        rawPath = String((parsedBody as Record<string, unknown>).path ?? '');
      } catch {
        return jsonResponse(req, { error: 'Invalid JSON body.' }, 400);
      }
    }

    const parsed = parseCareDocumentPath(rawPath);
    if (!parsed) {
      return jsonResponse(req, { error: 'Invalid document path.' }, 400);
    }

    const authz = await authorizeCareDocument(admin, {
      userId: user.id,
      profileId: parsed.profileId,
      folder: parsed.folder,
      action: 'delete',
    });
    if (!authz.allowed) {
      return jsonResponse(req, { error: authz.reason }, 403);
    }

    const { error } = await admin.storage
      .from('care-documents')
      .remove([parsed.normalizedPath]);

    if (error) {
      console.error('delete-care-document storage error:', error);
      return jsonResponse(req, { error: 'Failed to delete document.' }, 500);
    }

    return jsonResponse(req, { ok: true, deletedPath: parsed.normalizedPath });
  } catch (err) {
    console.error('delete-care-document error:', err);
    return jsonResponse(req, { error: 'Delete failed.' }, 500);
  }
});
