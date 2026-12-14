import { NextRequest } from "next/server";
import { getPublicEnv } from "@/lib/env";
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
import { signupSchema } from "@/modules/identity/schemas";

export async function POST(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    assertSameOriginMutation(request);
    assertSupabaseReady();

    const body = await parseValidatedJson(request, signupSchema);
    await enforceRateLimitAsync(request, "auth.signup", AUTH_RATE_LIMIT, body.email);

    const supabase = await createSupabaseServerClient();
    const appOrigin = getPublicEnv().NEXT_PUBLIC_APP_URL.replace(/\/+$/, "");

    const { data, error } = await supabase.auth.signUp({
      email: body.email,
      password: body.password,
      options: {
        emailRedirectTo: `${appOrigin}/auth/callback?next=/onboarding`,
        data: {
          display_name: body.displayName,
        },
      },
    });

    if (error) {
      logServerEvent({
        level: "warn",
        event: "auth.signup_rejected",
        requestId,
        metadata: { code: error.code ?? "signup_error" },
      });
      throw new ApiError({
        code: "BAD_REQUEST",
        message: "Unable to complete signup with the provided credentials.",
        status: 400,
      });
    }

    // Supabase returns obfuscated user with empty identities when email already exists under confirmations
    const isObfuscatedExisting =
      Boolean(data.user) &&
      Array.isArray(data.user?.identities) &&
      data.user.identities.length === 0;

    logServerEvent({
      level: "info",
      event: "auth.signup_succeeded",
      requestId,
      metadata: {
        userId: isObfuscatedExisting ? null : (data.user?.id ?? null),
        sessionActive: Boolean(data.session),
      },
    });

    return jsonSuccess(
      {
        userId: isObfuscatedExisting ? null : (data.user?.id ?? null),
        sessionActive: Boolean(data.session),
        verificationRequired: !data.session,
      },
      { status: 201, requestId }
    );
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
