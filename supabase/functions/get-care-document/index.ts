// Supabase Edge Function: get-care-document
// Authenticated private download proxy for the `care-documents` bucket.
// Never generates permanent public URLs; streams bytes with private no-store headers.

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
  if (req.method !== 'GET') {
    return jsonResponse(req, { error: 'Method not allowed.' }, 405);
  }

  try {
    const admin = createServiceClient();
    const user = await verifyAuthenticatedUser(req, admin);
    if (!user) {
      return jsonResponse(req, { error: 'Authentication required.' }, 401);
    }

    const url = new URL(req.url);
    const rawPath = url.searchParams.get('path') ?? '';
    const parsed = parseCareDocumentPath(rawPath);
    if (!parsed) {
      return jsonResponse(req, { error: 'Invalid document path.' }, 400);
    }

    const authz = await authorizeCareDocument(admin, {
      userId: user.id,
      profileId: parsed.profileId,
      folder: parsed.folder,
      action: 'read',
    });
    if (!authz.allowed) {
      return jsonResponse(req, { error: authz.reason }, 403);
    }

    const { data: blob, error } = await admin.storage
      .from('care-documents')
      .download(parsed.normalizedPath);

    if (error || !blob) {
      return jsonResponse(req, { error: 'Document not found.' }, 404);
    }

    const disposition = url.searchParams.get('download') === '1' ? 'attachment' : 'inline';
    return new Response(blob, {
      status: 200,
      headers: {
        ...buildCorsHeaders(req),
        'Content-Type': blob.type || 'application/octet-stream',
        'Cache-Control': 'private, no-store, max-age=0',
        'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': `${disposition}; filename="${parsed.fileName}"`,
      },
    });
  } catch (err) {
    console.error('get-care-document error:', err);
    return jsonResponse(req, { error: 'Unable to retrieve document.' }, 500);
  }
});
