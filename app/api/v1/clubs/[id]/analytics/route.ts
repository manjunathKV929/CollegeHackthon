import { NextRequest } from "next/server";
import { z } from "zod";
import { handleRouteError } from "@/lib/http/errors";
import { assertSupabaseReady } from "@/lib/http/request";
import { jsonSuccess } from "@/lib/http/response";
import { resolveRequestId } from "@/lib/observability/request-id";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  assertCollegePermission,
  requireAuthenticatedUser,
  resolveActiveTenantContext,
} from "@/modules/authorization/service";
import { getClubAnalytics } from "@/modules/clubs/service";

const uuidSchema = z.string().uuid();

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    assertSupabaseReady();
    const { id } = await context.params;
    const clubId = uuidSchema.parse(id);

    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    assertCollegePermission(tenant, "club.member.manage", {
      scopeType: "club",
      scopeId: clubId,
    });

    const analytics = await getClubAnalytics({ supabase, tenant, clubId });
    return jsonSuccess(analytics, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
