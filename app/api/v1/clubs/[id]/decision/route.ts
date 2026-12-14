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
import { clubProposalDecisionSchema } from "@/modules/clubs/schemas";
import { decideClubProposal } from "@/modules/clubs/service";

const uuidSchema = z.string().uuid();

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    enforceRateLimit(request, "clubs.decision", WRITE_RATE_LIMIT);
    assertSupabaseReady();
    const { id } = await context.params;
    const clubId = uuidSchema.parse(id);

    const body = await parseValidatedJson(request, clubProposalDecisionSchema);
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
        permission: "club.approve",
      })
    ) {
      throw new ApiError({
        code: "FORBIDDEN",
        message: "You do not have permission to review club proposals.",
        status: 403,
      });
    }

    const updated = await decideClubProposal({
      supabase,
      tenant,
      clubId,
      decision: body.decision,
      reviewNote: body.reviewNote,
      requestId,
    });

    return jsonSuccess(updated, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
