import { NextRequest } from "next/server";
import { ApiError, handleRouteError } from "@/lib/http/errors";
import { assertSupabaseReady, enforceRateLimit, parseValidatedJson } from "@/lib/http/request";
import { jsonSuccess } from "@/lib/http/response";
import { logServerEvent } from "@/lib/observability/logger";
import { resolveRequestId } from "@/lib/observability/request-id";
import { AUTH_RATE_LIMIT } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { signupSchema } from "@/modules/identity/schemas";

export async function POST(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    enforceRateLimit(request, "auth.signup", AUTH_RATE_LIMIT);
    assertSupabaseReady();

    const body = await parseValidatedJson(request, signupSchema);
    const supabase = await createSupabaseServerClient();

    const { data, error } = await supabase.auth.signUp({
      email: body.email,
      password: body.password,
      options: {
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

    logServerEvent({
      level: "info",
      event: "auth.signup_succeeded",
      requestId,
      metadata: { userId: data.user?.id ?? null },
    });

    return jsonSuccess(
      {
        userId: data.user?.id ?? null,
        sessionActive: Boolean(data.session),
      },
      { status: 201, requestId }
    );
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
