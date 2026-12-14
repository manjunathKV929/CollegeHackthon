import { NextRequest } from "next/server";
import { getPublicEnv } from "@/lib/env";
import { handleRouteError } from "@/lib/http/errors";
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
import { forgotPasswordSchema } from "@/modules/identity/schemas";

export async function POST(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    assertSameOriginMutation(request);
    assertSupabaseReady();

    const body = await parseValidatedJson(request, forgotPasswordSchema);
    await enforceRateLimitAsync(request, "auth.forgot_password", AUTH_RATE_LIMIT, body.email);

    const supabase = await createSupabaseServerClient();
    const appOrigin = getPublicEnv().NEXT_PUBLIC_APP_URL.replace(/\/+$/, "");

    const { error } = await supabase.auth.resetPasswordForEmail(body.email, {
      redirectTo: `${appOrigin}/auth/callback?next=/reset-password`,
    });

    if (error) {
      logServerEvent({
        level: "warn",
        event: "auth.forgot_password_provider_notice",
        requestId,
        metadata: { code: error.code ?? "reset_notice" },
      });
    } else {
      logServerEvent({
        level: "info",
        event: "auth.forgot_password_requested",
        requestId,
      });
    }

    // Always return a generic 200 to prevent account enumeration
    return jsonSuccess(
      {
        requested: true,
        message: "If an account exists for that email, password reset instructions have been sent.",
      },
      { requestId }
    );
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
