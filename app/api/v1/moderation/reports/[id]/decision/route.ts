import { NextRequest } from "next/server";
import { z } from "zod";
import { handleRouteError } from "@/lib/http/errors";
import { assertSupabaseReady, enforceRateLimit, parseValidatedJson } from "@/lib/http/request";
import { jsonSuccess } from "@/lib/http/response";
import { resolveRequestId } from "@/lib/observability/request-id";
import { WRITE_RATE_LIMIT } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  assertCollegePermission,
  requireAuthenticatedUser,
  resolveActiveTenantContext,
} from "@/modules/authorization/service";
import { moderationDecisionSchema } from "@/modules/social/schemas";
import { resolveModerationReport } from "@/modules/social/service";

const uuidSchema = z.string().uuid();

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    enforceRateLimit(request, "moderation.decision", WRITE_RATE_LIMIT);
    assertSupabaseReady();
    const { id } = await context.params;
    const reportId = uuidSchema.parse(id);

    const body = await parseValidatedJson(request, moderationDecisionSchema);
    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    assertCollegePermission(tenant, "social.moderate", { scopeType: "college" });

    const result = await resolveModerationReport({
      supabase,
      tenant,
      reportId,
      action: body.action,
      reason: body.reason,
      requestId,
    });

    return jsonSuccess(result, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
