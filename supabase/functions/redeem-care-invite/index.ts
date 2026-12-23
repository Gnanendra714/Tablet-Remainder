// Supabase Edge Function: redeem-care-invite
// Hardened invitation redemption delegating rate-limiting, validation, replay
// protection, and parent care-profile claiming to a single atomic PostgreSQL
// transaction (public.redeem_care_invitation, executable only by service_role).

import {
  buildCorsHeaders,
  createServiceClient,
  jsonResponse,
  verifyAuthenticatedUser,
} from '../_shared/auth.ts';

const INVITE_CODE_RE = /^[A-Z0-9_-]{8,32}$/;
const RATE_LIMIT_MAX_ATTEMPTS = 5;
const RATE_LIMIT_WINDOW_SECONDS = 15 * 60;
const MAX_ATTEMPTS_PER_CODE = 10;
const GENERIC_ERROR = 'Invalid or expired invitation code.';

interface RedeemRpcResult {
  ok?: boolean;
  httpStatus?: number;
  retryAfterSeconds?: number;
  status?: string;
  action?: string;
  profileId?: string;
  parentName?: string;
  message?: string;
  error?: string;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: buildCorsHeaders(req) });
  }
  if (req.method !== 'POST') {
    return jsonResponse(req, { ok: false, error: 'Method not allowed.' }, 405);
  }

  try {
    const admin = createServiceClient();
    const user = await verifyAuthenticatedUser(req, admin);
    if (!user) {
      return jsonResponse(req, { ok: false, error: 'Authentication required.' }, 401);
    }

    let body: Record<string, unknown>;
    try {
      const parsed = await req.json();
      if (!parsed || typeof parsed !== 'object') {
        return jsonResponse(req, { ok: false, error: 'Invalid JSON request body.' }, 400);
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return jsonResponse(req, { ok: false, error: 'Invalid JSON request body.' }, 400);
    }

    const rawCode = String(body.code ?? '').trim().toUpperCase();
    if (!INVITE_CODE_RE.test(rawCode)) {
      return jsonResponse(req, { ok: false, error: GENERIC_ERROR }, 400);
    }

    const relationship =
      String(body.relationship ?? 'Family Caregiver').trim().slice(0, 60) || 'Family Caregiver';

    const { data, error } = await admin.rpc('redeem_care_invitation', {
      p_user_id: user.id,
      p_code: rawCode,
      p_relationship: relationship,
      p_rate_limit_max: RATE_LIMIT_MAX_ATTEMPTS,
      p_window_seconds: RATE_LIMIT_WINDOW_SECONDS,
      p_max_code_attempts: MAX_ATTEMPTS_PER_CODE,
    });

    if (error || !data || typeof data !== 'object') {
      console.error('redeem_care_invitation rpc error:', error);
      return jsonResponse(req, { ok: false, error: 'Unable to process invitation right now.' }, 500);
    }

    const result = data as RedeemRpcResult;
    const statusCode =
      typeof result.httpStatus === 'number' && result.httpStatus >= 200 && result.httpStatus <= 599
        ? result.httpStatus
        : result.ok
        ? 200
        : 400;

    if (!result.ok) {
      const extraHeaders: Record<string, string> = {};
      if (statusCode === 429 && typeof result.retryAfterSeconds === 'number') {
        extraHeaders['Retry-After'] = String(Math.max(1, Math.ceil(result.retryAfterSeconds)));
      }
      return jsonResponse(
        req,
        { ok: false, error: result.error || GENERIC_ERROR },
        statusCode,
        extraHeaders
      );
    }

    if (result.action === 'claim_parent') {
      return jsonResponse(req, {
        ok: true,
        status: 'approved',
        action: 'claim_parent',
        profileId: result.profileId,
        parentName: result.parentName,
        message: result.message || 'Connected to your Care Circle as Parent.',
      });
    }

    return jsonResponse(req, {
      ok: true,
      status: 'pending_approval',
      action: 'request_caregiver',
      message: result.message || 'Access request submitted. Waiting for parent approval.',
    });
  } catch (err) {
    console.error('redeem-care-invite error:', err);
    return jsonResponse(req, { ok: false, error: 'Unable to process invitation right now.' }, 500);
  }
});
