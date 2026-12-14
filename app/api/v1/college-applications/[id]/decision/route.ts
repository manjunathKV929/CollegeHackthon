import { NextRequest } from "next/server";
import { z } from "zod";
import { handleRouteError } from "@/lib/http/errors";
import {
  assertSameOriginMutation,
  assertSupabaseReady,
  enforceRateLimitAsync,
  parseValidatedJson,
} from "@/lib/http/request";
import { jsonSuccess } from "@/lib/http/response";
import { resolveRequestId } from "@/lib/observability/request-id";
import { WRITE_RATE_LIMIT } from "@/lib/security/rate-limit";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireAuthenticatedUser, requirePlatformOperator } from "@/modules/authorization/service";
import { collegeApplicationDecisionSchema } from "@/modules/tenancy/schemas";
import { decideCollegeApplication } from "@/modules/tenancy/service";

const uuidSchema = z.string().uuid();

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    assertSameOriginMutation(request);
    assertSupabaseReady();
    const { id } = await context.params;
    const collegeId = uuidSchema.parse(id);

    const body = await parseValidatedJson(request, collegeApplicationDecisionSchema);
    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    await enforceRateLimitAsync(
      request,
      "college_applications.decision",
      WRITE_RATE_LIMIT,
      user.id
    );
    await requirePlatformOperator(supabase, user);

    const adminClient = createSupabaseAdminClient();
    const result = await decideCollegeApplication({
      adminClient,
      operatorId: user.id,
      collegeId,
      decision: body.decision,
      reason: body.reason,
      requestId,
    });

    return jsonSuccess(result, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
