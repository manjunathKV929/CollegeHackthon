import { NextRequest } from "next/server";
import { handleRouteError } from "@/lib/http/errors";
import { assertSupabaseReady, enforceRateLimit, parseValidatedJson } from "@/lib/http/request";
import { jsonSuccess } from "@/lib/http/response";
import { resolveRequestId } from "@/lib/observability/request-id";
import { WRITE_RATE_LIMIT } from "@/lib/security/rate-limit";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireAuthenticatedUser } from "@/modules/authorization/service";
import { membershipRequestSchema } from "@/modules/tenancy/schemas";
import { requestCollegeMembership } from "@/modules/tenancy/service";

export async function POST(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    enforceRateLimit(request, "college_memberships.request", WRITE_RATE_LIMIT);
    assertSupabaseReady();

    const body = await parseValidatedJson(request, membershipRequestSchema);
    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const adminClient = createSupabaseAdminClient();

    const created = await requestCollegeMembership({
      supabase,
      adminClient,
      userId: user.id,
      requestId,
      input: body,
    });

    return jsonSuccess(created, { status: 201, requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
