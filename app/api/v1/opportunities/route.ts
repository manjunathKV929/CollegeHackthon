import { NextRequest } from "next/server";
import { ApiError, handleRouteError } from "@/lib/http/errors";
import { decodeCursor, parsePageLimit } from "@/lib/http/pagination";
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
import { createOpportunitySchema } from "@/modules/opportunities/schemas";
import {
  createOpportunityDraft,
  listOpportunities,
  type OpportunityStatus,
} from "@/modules/opportunities/service";

const VALID_OPP_STATUSES = new Set<OpportunityStatus>([
  "draft",
  "submitted",
  "published",
  "rejected",
  "expired",
  "archived",
]);

export async function GET(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    assertSupabaseReady();
    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    assertCollegePermission(tenant, "opportunity.read");

    const statusParam = request.nextUrl.searchParams.get("status");
    if (statusParam && !VALID_OPP_STATUSES.has(statusParam as OpportunityStatus)) {
      throw new ApiError({
        code: "VALIDATION_ERROR",
        message: "Invalid opportunity status filter.",
        status: 422,
      });
    }

    const mine = request.nextUrl.searchParams.get("mine") === "true";
    const limit = parsePageLimit(request.nextUrl.searchParams.get("limit"));
    const cursor = decodeCursor(request.nextUrl.searchParams.get("cursor"));

    const page = await listOpportunities({
      supabase,
      tenant,
      status: statusParam ? (statusParam as OpportunityStatus) : undefined,
      mine,
      limit,
      cursor,
    });

    return jsonSuccess(page, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

export async function POST(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    enforceRateLimit(request, "opportunities.create", WRITE_RATE_LIMIT);
    assertSupabaseReady();

    const body = await parseValidatedJson(request, createOpportunitySchema);
    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    assertCollegePermission(tenant, "opportunity.create");

    const created = await createOpportunityDraft({
      supabase,
      tenant,
      requestId,
      input: body,
    });

    return jsonSuccess(created, { status: 201, requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
