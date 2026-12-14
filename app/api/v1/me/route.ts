import { NextRequest } from "next/server";
import { handleRouteError } from "@/lib/http/errors";
import {
  assertSameOriginMutation,
  assertSupabaseReady,
  enforceRateLimitAsync,
  parseValidatedJson,
} from "@/lib/http/request";
import { jsonSuccess } from "@/lib/http/response";
import { resolveRequestId } from "@/lib/observability/request-id";
import { WRITE_RATE_LIMIT } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireAuthenticatedUser } from "@/modules/authorization/service";
import { updateProfileSchema } from "@/modules/identity/schemas";
import { getMeProfileAndMemberships, updateOwnProfile } from "@/modules/identity/service";

export async function GET(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    assertSupabaseReady();
    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const me = await getMeProfileAndMemberships(supabase, user);
    return jsonSuccess(me, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

export async function PATCH(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    assertSameOriginMutation(request);
    assertSupabaseReady();
    const body = await parseValidatedJson(request, updateProfileSchema);
    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    await enforceRateLimitAsync(request, "me.update", WRITE_RATE_LIMIT, user.id);

    await updateOwnProfile({
      supabase,
      userId: user.id,
      input: body,
    });

    const me = await getMeProfileAndMemberships(supabase, user);
    return jsonSuccess(me, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
