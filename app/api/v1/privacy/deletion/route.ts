import { NextRequest } from "next/server";
import { handleRouteError } from "@/lib/http/errors";
import { assertSupabaseReady, enforceRateLimit, parseValidatedJson } from "@/lib/http/request";
import { jsonSuccess } from "@/lib/http/response";
import { resolveRequestId } from "@/lib/observability/request-id";
import { WRITE_RATE_LIMIT } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireAuthenticatedUser,
  resolveActiveTenantContext,
} from "@/modules/authorization/service";
import { deletionRequestSchema } from "@/modules/privacy/schemas";
import {
  cancelAccountDeletion,
  getActiveDeletionRequest,
  requestAccountDeletion,
} from "@/modules/privacy/service";

export async function GET(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    assertSupabaseReady();
    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    const activeRequest = await getActiveDeletionRequest({ supabase, tenant });
    return jsonSuccess({ activeRequest }, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

export async function POST(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    enforceRateLimit(request, "privacy.deletion", WRITE_RATE_LIMIT);
    assertSupabaseReady();
    const body = await parseValidatedJson(request, deletionRequestSchema);
    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    const created = await requestAccountDeletion({
      supabase,
      tenant,
      reason: body.reason,
      requestId,
    });

    return jsonSuccess(created, { status: 201, requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

export async function DELETE(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    enforceRateLimit(request, "privacy.deletion.cancel", WRITE_RATE_LIMIT);
    assertSupabaseReady();
    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    const result = await cancelAccountDeletion({ supabase, tenant, requestId });
    return jsonSuccess(result, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
