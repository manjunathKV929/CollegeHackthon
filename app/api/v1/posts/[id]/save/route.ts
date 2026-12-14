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

const uuidSchema = z.string().uuid();

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    enforceRateLimit(request, "social.save", WRITE_RATE_LIMIT);
    assertSupabaseReady();
    const { id } = await context.params;
    const postId = uuidSchema.parse(id);

    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    const { error } = await supabase.from("saved_posts").upsert(
      {
        college_id: tenant.collegeId,
        post_id: postId,
        user_id: tenant.userId,
      },
      { onConflict: "college_id,post_id,user_id" }
    );

    if (error) {
      throw new ApiError({
        code: error.code === "42501" ? "FORBIDDEN" : "NOT_FOUND",
        message: "Unable to save this post.",
        status: error.code === "42501" ? 403 : 404,
      });
    }

    return jsonSuccess({ saved: true }, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    enforceRateLimit(request, "social.save", WRITE_RATE_LIMIT);
    assertSupabaseReady();
    const { id } = await context.params;
    const postId = uuidSchema.parse(id);

    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    const { error } = await supabase
      .from("saved_posts")
      .delete()
      .eq("college_id", tenant.collegeId)
      .eq("post_id", postId)
      .eq("user_id", tenant.userId);

    if (error) {
      throw new ApiError({
        code: "INTERNAL_ERROR",
        message: "Unable to remove saved post.",
        status: 500,
      });
    }

    return jsonSuccess({ saved: false }, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
