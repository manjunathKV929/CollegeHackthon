import { NextRequest } from "next/server";
import { z } from "zod";
import { handleRouteError } from "@/lib/http/errors";
import { assertSupabaseReady, enforceRateLimit, parseValidatedJson } from "@/lib/http/request";
import { jsonSuccess } from "@/lib/http/response";
import { resolveRequestId } from "@/lib/observability/request-id";
import { WRITE_RATE_LIMIT } from "@/lib/security/rate-limit";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  assertCollegePermission,
  requireAuthenticatedUser,
  resolveActiveTenantContext,
} from "@/modules/authorization/service";
import { opportunityDecisionSchema } from "@/modules/opportunities/schemas";
import { decideOpportunity } from "@/modules/opportunities/service";

const uuidSchema = z.string().uuid();

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    enforceRateLimit(request, "opportunities.decision", WRITE_RATE_LIMIT);
    assertSupabaseReady();
    const { id } = await context.params;
    const opportunityId = uuidSchema.parse(id);

    const body = await parseValidatedJson(request, opportunityDecisionSchema);
    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    assertCollegePermission(tenant, "opportunity.approve", { scopeType: "college" });

    const adminClient = createSupabaseAdminClient();
    const updated = await decideOpportunity({
      supabase,
      adminClient,
      tenant,
      opportunityId,
      decision: body.decision,
      reviewNote: body.reviewNote,
      requestId,
    });

    return jsonSuccess(updated, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
