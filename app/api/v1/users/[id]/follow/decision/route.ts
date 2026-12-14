import { NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, handleRouteError } from "@/lib/http/errors";
import { assertSupabaseReady, enforceRateLimit, parseValidatedJson } from "@/lib/http/request";
import { jsonSuccess } from "@/lib/http/response";
import { resolveRequestId } from "@/lib/observability/request-id";
import { WRITE_RATE_LIMIT } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireAuthenticatedUser,
  resolveActiveTenantContext,
} from "@/modules/authorization/service";
import { followDecisionSchema } from "@/modules/social/schemas";

const uuidSchema = z.string().uuid();

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    enforceRateLimit(request, "social.follow_decision", WRITE_RATE_LIMIT);
    assertSupabaseReady();
    const { id } = await context.params;
    const followerId = uuidSchema.parse(id);

    const body = await parseValidatedJson(request, followDecisionSchema);
    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    const nextStatus = body.decision === "accept" ? "accepted" : "rejected";
    const { data, error } = await supabase
      .from("follows")
      .update({ status: nextStatus })
      .eq("college_id", tenant.collegeId)
      .eq("follower_id", followerId)
      .eq("followed_id", tenant.userId)
      .eq("status", "pending")
      .select("id, status")
      .maybeSingle();

    if (error || !data) {
      throw new ApiError({
        code: "NOT_FOUND",
        message: "Pending follow request not found.",
        status: 404,
      });
    }

    return jsonSuccess(data, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
