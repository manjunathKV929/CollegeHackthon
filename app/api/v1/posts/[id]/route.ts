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
import { updatePostSchema } from "@/modules/social/schemas";

const uuidSchema = z.string().uuid();

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    enforceRateLimit(request, "social.post.update", WRITE_RATE_LIMIT);
    assertSupabaseReady();
    const { id } = await context.params;
    const postId = uuidSchema.parse(id);

    const body = await parseValidatedJson(request, updatePostSchema);
    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    const { data, error } = await supabase
      .from("posts")
      .update({ body: body.body })
      .eq("college_id", tenant.collegeId)
      .eq("id", postId)
      .eq("author_id", tenant.userId)
      .eq("status", "published")
      .select("id, body, updated_at")
      .maybeSingle();

    if (error || !data) {
      throw new ApiError({
        code: "NOT_FOUND",
        message: "Editable post not found.",
        status: 404,
      });
    }

    return jsonSuccess(data, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    enforceRateLimit(request, "social.post.delete", WRITE_RATE_LIMIT);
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

    const { data, error } = await supabase
      .from("posts")
      .update({ status: "deleted" })
      .eq("college_id", tenant.collegeId)
      .eq("id", postId)
      .eq("author_id", tenant.userId)
      .select("id, status")
      .maybeSingle();

    if (error || !data) {
      throw new ApiError({
        code: "NOT_FOUND",
        message: "Post not found.",
        status: 404,
      });
    }

    return jsonSuccess(data, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
