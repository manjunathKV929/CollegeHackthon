import { NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, handleRouteError } from "@/lib/http/errors";
import { assertSupabaseReady, enforceRateLimit, parseValidatedJson } from "@/lib/http/request";
import { jsonSuccess } from "@/lib/http/response";
import { resolveRequestId } from "@/lib/observability/request-id";
import { WRITE_RATE_LIMIT } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { hasAnyScopePermission } from "@/modules/authorization/permissions";
import {
  requireAuthenticatedUser,
  resolveActiveTenantContext,
} from "@/modules/authorization/service";
import { eventDecisionSchema } from "@/modules/events/schemas";
import { decideEventApproval } from "@/modules/events/service";

const uuidSchema = z.string().uuid();

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    enforceRateLimit(request, "events.decision", WRITE_RATE_LIMIT);
    assertSupabaseReady();
    const { id } = await context.params;
    const eventId = uuidSchema.parse(id);

    const body = await parseValidatedJson(request, eventDecisionSchema);
    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    if (
      !hasAnyScopePermission({
        membershipStatus: tenant.membershipStatus,
        collegeStatus: tenant.collegeStatus,
        grants: tenant.grants,
        permission: "event.approve",
      })
    ) {
      throw new ApiError({
        code: "FORBIDDEN",
        message: "You do not have permission to review events.",
        status: 403,
      });
    }

    const updated = await decideEventApproval({
      supabase,
      tenant,
      eventId,
      decision: body.decision,
      note: body.note,
      requestId,
    });

    return jsonSuccess(updated, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
