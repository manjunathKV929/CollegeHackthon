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
import { resendVerificationSchema } from "@/modules/identity/schemas";

export async function POST(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    assertSameOriginMutation(request);
    assertSupabaseReady();

    const body = await parseValidatedJson(request, resendVerificationSchema);
    await enforceRateLimitAsync(request, "auth.resend_verification", AUTH_RATE_LIMIT, body.email);

    const supabase = await createSupabaseServerClient();
    const appOrigin = getPublicEnv().NEXT_PUBLIC_APP_URL.replace(/\/+$/, "");

    const { error } = await supabase.auth.resend({
      type: "signup",
      email: body.email,
      options: {
        emailRedirectTo: `${appOrigin}/auth/callback?next=/onboarding`,
      },
    });

    if (error) {
      logServerEvent({
        level: "warn",
        event: "auth.resend_verification_notice",
        requestId,
        metadata: { code: error.code ?? "resend_notice" },
      });
    } else {
      logServerEvent({
        level: "info",
        event: "auth.resend_verification_sent",
        requestId,
      });
    }

    // Generic response prevents email enumeration
    return jsonSuccess(
      {
        sent: true,
        message:
          "If an unverified account exists for that email, a confirmation link has been sent.",
      },
      { requestId }
    );
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
