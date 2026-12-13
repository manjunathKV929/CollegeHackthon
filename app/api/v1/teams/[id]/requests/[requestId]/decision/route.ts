import { NextRequest } from "next/server";
import { z } from "zod";
import { handleRouteError } from "@/lib/http/errors";
import { assertSupabaseReady, enforceRateLimit, parseValidatedJson } from "@/lib/http/request";
import { jsonSuccess } from "@/lib/http/response";
import { resolveRequestId } from "@/lib/observability/request-id";
import { WRITE_RATE_LIMIT } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  requireAuthenticatedUser,
  resolveActiveTenantContext,
} from "@/modules/authorization/service";
import { decideTeamJoinRequestSchema } from "@/modules/advanced/schemas";
import { decideTeamJoinRequest } from "@/modules/advanced/service";

const uuidSchema = z.string().uuid();

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string; requestId: string }> }
) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    enforceRateLimit(request, "teams.request.decide", WRITE_RATE_LIMIT);
    assertSupabaseReady();
    const resolved = await context.params;
    const teamPostId = uuidSchema.parse(resolved.id);
    const joinRequestId = uuidSchema.parse(resolved.requestId);

    const body = await parseValidatedJson(request, decideTeamJoinRequestSchema);
    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    const updated = await decideTeamJoinRequest({
      supabase,
      tenant,
      teamPostId,
      joinRequestId,
      decision: body.decision,
      requestId,
    });

    return jsonSuccess(updated, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
