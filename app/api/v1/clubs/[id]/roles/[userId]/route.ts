import { NextRequest } from "next/server";
import { z } from "zod";
import { handleRouteError } from "@/lib/http/errors";
import { assertSupabaseReady, enforceRateLimit, parseValidatedJson } from "@/lib/http/request";
import { jsonSuccess } from "@/lib/http/response";
import { resolveRequestId } from "@/lib/observability/request-id";
import { WRITE_RATE_LIMIT } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  assertCollegePermission,
  requireAuthenticatedUser,
  resolveActiveTenantContext,
} from "@/modules/authorization/service";
import { assignClubRoleSchema } from "@/modules/clubs/schemas";
import { assignClubRole } from "@/modules/clubs/service";

const uuidSchema = z.string().uuid();

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string; userId: string }> }
) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    enforceRateLimit(request, "clubs.role_assign", WRITE_RATE_LIMIT);
    assertSupabaseReady();
    const { id, userId } = await context.params;
    const clubId = uuidSchema.parse(id);
    const targetUserId = uuidSchema.parse(userId);

    const body = await parseValidatedJson(request, assignClubRoleSchema);
    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    assertCollegePermission(tenant, "club.member.manage", {
      scopeType: "club",
      scopeId: clubId,
    });

    const result = await assignClubRole({
      supabase,
      tenant,
      clubId,
      targetUserId,
      action: body.action,
      roleKey: body.roleKey,
      title: body.title,
      handover: body.handover,
      requestId,
    });

    return jsonSuccess(result, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
