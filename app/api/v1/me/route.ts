import { NextRequest } from "next/server";
import { handleRouteError } from "@/lib/http/errors";
import { assertSupabaseReady, parseValidatedJson } from "@/lib/http/request";
import { jsonSuccess } from "@/lib/http/response";
import { resolveRequestId } from "@/lib/observability/request-id";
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
    assertSupabaseReady();
    const body = await parseValidatedJson(request, updateProfileSchema);
    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);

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
