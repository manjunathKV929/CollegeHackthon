import { NextRequest } from "next/server";
import { handleRouteError } from "@/lib/http/errors";
import {
  assertSameOriginMutation,
  assertSupabaseReady,
  enforceRateLimit,
} from "@/lib/http/request";
import { jsonSuccess } from "@/lib/http/response";
import { resolveRequestId } from "@/lib/observability/request-id";
import { WRITE_RATE_LIMIT } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    assertSameOriginMutation(request);
    enforceRateLimit(request, "auth.logout", WRITE_RATE_LIMIT);
    assertSupabaseReady();
    const supabase = await createSupabaseServerClient();
    await supabase.auth.signOut();
    return jsonSuccess({ signedOut: true }, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
