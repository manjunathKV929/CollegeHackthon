import { NextRequest } from "next/server";
import { handleRouteError } from "@/lib/http/errors";
import { assertSupabaseReady, enforceRateLimit } from "@/lib/http/request";
import { jsonSuccess } from "@/lib/http/response";
import { resolveRequestId } from "@/lib/observability/request-id";
import { WRITE_RATE_LIMIT } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireAuthenticatedUser,
  resolveActiveTenantContext,
} from "@/modules/authorization/service";
import { exportOwnCampusData } from "@/modules/privacy/service";

export async function GET(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    enforceRateLimit(request, "privacy.export", WRITE_RATE_LIMIT);
    assertSupabaseReady();
    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    const exported = await exportOwnCampusData({ supabase, tenant, requestId });
    return jsonSuccess(exported, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
