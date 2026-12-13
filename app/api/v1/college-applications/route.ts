import { NextRequest } from "next/server";
import { handleRouteError } from "@/lib/http/errors";
import { assertSupabaseReady, enforceRateLimit, parseValidatedJson } from "@/lib/http/request";
import { jsonSuccess } from "@/lib/http/response";
import { resolveRequestId } from "@/lib/observability/request-id";
import { WRITE_RATE_LIMIT } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireAuthenticatedUser } from "@/modules/authorization/service";
import { collegeApplicationSchema } from "@/modules/tenancy/schemas";
import { createCollegeApplication } from "@/modules/tenancy/service";

export async function POST(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    enforceRateLimit(request, "college_applications.create", WRITE_RATE_LIMIT);
    assertSupabaseReady();

    const body = await parseValidatedJson(request, collegeApplicationSchema);
    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);

    const created = await createCollegeApplication({
      supabase,
      userId: user.id,
      requestId,
      input: body,
    });

    return jsonSuccess(created, { status: 201, requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
