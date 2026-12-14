import { NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, handleRouteError } from "@/lib/http/errors";
import { assertSupabaseReady, enforceRateLimit } from "@/lib/http/request";
import { jsonSuccess } from "@/lib/http/response";
import { resolveRequestId } from "@/lib/observability/request-id";
import { WRITE_RATE_LIMIT } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireAuthenticatedUser,
  resolveActiveTenantContext,
} from "@/modules/authorization/service";
import { blockUser } from "@/modules/social/service";

const uuidSchema = z.string().uuid();

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    enforceRateLimit(request, "social.block", WRITE_RATE_LIMIT);
    assertSupabaseReady();
    const { id } = await context.params;
    const targetUserId = uuidSchema.parse(id);

    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    await blockUser({ supabase, tenant, targetUserId });
    return jsonSuccess({ blocked: true }, { status: 201, requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    enforceRateLimit(request, "social.unblock", WRITE_RATE_LIMIT);
    assertSupabaseReady();
    const { id } = await context.params;
    const targetUserId = uuidSchema.parse(id);

    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    const { error } = await supabase
      .from("blocks")
      .delete()
      .eq("college_id", tenant.collegeId)
      .eq("blocker_id", tenant.userId)
      .eq("blocked_id", targetUserId);

    if (error) {
      throw new ApiError({
        code: "INTERNAL_ERROR",
        message: "Unable to unblock user.",
        status: 500,
      });
    }

    return jsonSuccess({ blocked: false }, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
