import { NextRequest } from "next/server";
import { z } from "zod";
import { handleRouteError } from "@/lib/http/errors";
import { assertSupabaseReady, enforceRateLimitAsync } from "@/lib/http/request";
import { jsonSuccess } from "@/lib/http/response";
import { resolveRequestId } from "@/lib/observability/request-id";
import { READ_RATE_LIMIT } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireAuthenticatedUser,
  resolveActiveTenantContext,
} from "@/modules/authorization/service";
import { listCampusPeople } from "@/modules/social/service";

const querySchema = z.string().trim().max(100).optional();

export async function GET(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    assertSupabaseReady();
    const rawQ = request.nextUrl.searchParams.get("q") ?? undefined;
    const queryText = querySchema.parse(rawQ);
    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    await enforceRateLimitAsync(request, "people.search", READ_RATE_LIMIT, user.id);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    const people = await listCampusPeople({ supabase, tenant, queryText });
    return jsonSuccess({ items: people }, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
