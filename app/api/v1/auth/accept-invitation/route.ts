import { NextRequest } from "next/server";
import { handleRouteError } from "@/lib/http/errors";
import { assertSupabaseReady, enforceRateLimit, parseValidatedJson } from "@/lib/http/request";
import { jsonSuccess } from "@/lib/http/response";
import { resolveRequestId } from "@/lib/observability/request-id";
import { AUTH_RATE_LIMIT } from "@/lib/security/rate-limit";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireAuthenticatedUser } from "@/modules/authorization/service";
import { acceptInvitationSchema } from "@/modules/identity/schemas";
import { acceptInvitationWithToken } from "@/modules/identity/service";

export async function POST(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    enforceRateLimit(request, "auth.accept_invitation", AUTH_RATE_LIMIT);
    assertSupabaseReady();

    const body = await parseValidatedJson(request, acceptInvitationSchema);
    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const adminClient = createSupabaseAdminClient();

    const result = await acceptInvitationWithToken({
      adminClient,
      user,
      rawToken: body.token,
      requestId,
    });

    return jsonSuccess(result, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
