import { NextRequest } from "next/server";
import { ApiError, handleRouteError } from "@/lib/http/errors";
import {
  assertSameOriginMutation,
  assertSupabaseReady,
  enforceRateLimitAsync,
  parseValidatedJson,
} from "@/lib/http/request";
import { jsonSuccess } from "@/lib/http/response";
import { logServerEvent } from "@/lib/observability/logger";
import { resolveRequestId } from "@/lib/observability/request-id";
import { AUTH_RATE_LIMIT } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireAuthenticatedUser } from "@/modules/authorization/service";
import { resetPasswordSchema } from "@/modules/identity/schemas";

export async function POST(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    assertSameOriginMutation(request);
    assertSupabaseReady();

    const body = await parseValidatedJson(request, resetPasswordSchema);
    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);

    await enforceRateLimitAsync(request, "auth.reset_password", AUTH_RATE_LIMIT, user.id);

    const { error } = await supabase.auth.updateUser({ password: body.password });
    if (error) {
      logServerEvent({
        level: "warn",
        event: "auth.password_reset_failed",
        requestId,
        metadata: { userId: user.id, code: error.code ?? "update_error" },
      });
      throw new ApiError({
        code: "BAD_REQUEST",
        message: "Unable to update password. Please request a fresh recovery link.",
        status: 400,
      });
    }

    logServerEvent({
      level: "info",
      event: "auth.password_updated",
      requestId,
      metadata: { userId: user.id },
    });

    return jsonSuccess({ updated: true }, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
