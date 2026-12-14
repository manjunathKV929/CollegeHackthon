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
import { followUser } from "@/modules/social/service";

const uuidSchema = z.string().uuid();

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    enforceRateLimit(request, "social.follow", WRITE_RATE_LIMIT);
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

    const result = await followUser({ supabase, tenant, targetUserId });
    return jsonSuccess(result, { status: 201, requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    enforceRateLimit(request, "social.unfollow", WRITE_RATE_LIMIT);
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
      .from("follows")
      .delete()
      .eq("college_id", tenant.collegeId)
      .eq("follower_id", tenant.userId)
      .eq("followed_id", targetUserId);

    if (error) {
      throw new ApiError({
        code: "INTERNAL_ERROR",
        message: "Unable to unfollow user.",
        status: 500,
      });
    }

    return jsonSuccess({ unfollowed: true }, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
