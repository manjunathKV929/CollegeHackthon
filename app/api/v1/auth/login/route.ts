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
import { loginSchema } from "@/modules/identity/schemas";

export async function POST(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    assertSameOriginMutation(request);
    assertSupabaseReady();

    const body = await parseValidatedJson(request, loginSchema);
    await enforceRateLimitAsync(request, "auth.login", AUTH_RATE_LIMIT, body.email);
    const supabase = await createSupabaseServerClient();

    const { data, error } = await supabase.auth.signInWithPassword({
      email: body.email,
      password: body.password,
    });

    if (error || !data.user) {
      logServerEvent({
        level: "warn",
        event: "auth.login_failed",
        requestId,
      });
      throw new ApiError({
        code: "UNAUTHORIZED",
        message: "Invalid email or password.",
        status: 401,
      });
    }

    logServerEvent({
      level: "info",
      event: "auth.login_succeeded",
      requestId,
      metadata: { userId: data.user.id },
    });

    return jsonSuccess(
      {
        userId: data.user.id,
        email: data.user.email ?? null,
      },
      { requestId }
    );
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
