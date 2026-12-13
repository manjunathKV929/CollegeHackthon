import { NextRequest } from "next/server";
import { z } from "zod";
import { handleRouteError } from "@/lib/http/errors";
import { assertSupabaseReady } from "@/lib/http/request";
import { jsonSuccess } from "@/lib/http/response";
import { resolveRequestId } from "@/lib/observability/request-id";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireAuthenticatedUser,
  resolveActiveTenantContext,
} from "@/modules/authorization/service";
import { removeReaction } from "@/modules/social/service";

const uuidSchema = z.string().uuid();

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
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

    await removeReaction({ supabase, tenant, postId });
    return jsonSuccess({ reacted: false }, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
