import { NextRequest } from "next/server";
import { ApiError, handleRouteError } from "@/lib/http/errors";
import { decodeCursor, parsePageLimit } from "@/lib/http/pagination";
import { assertSupabaseReady } from "@/lib/http/request";
import { jsonSuccess } from "@/lib/http/response";
import { resolveRequestId } from "@/lib/observability/request-id";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  assertCollegePermission,
  requireAuthenticatedUser,
  resolveActiveTenantContext,
} from "@/modules/authorization/service";
import { listCollegeMembers } from "@/modules/tenancy/admin-service";

const VALID_STATUSES = new Set(["pending", "active", "suspended", "revoked", "rejected"]);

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

    assertCollegePermission(tenant, "college.membership.read", { scopeType: "college" });

    const statusParam = request.nextUrl.searchParams.get("status");
    if (statusParam && !VALID_STATUSES.has(statusParam)) {
      throw new ApiError({
        code: "VALIDATION_ERROR",
        message: "Invalid membership status filter.",
        status: 422,
      });
    }

    const limit = parsePageLimit(request.nextUrl.searchParams.get("limit"));
    const cursor = decodeCursor(request.nextUrl.searchParams.get("cursor"));

    const page = await listCollegeMembers({
      supabase,
      collegeId: tenant.collegeId,
      status: statusParam,
      limit,
      cursor,
    });

    return jsonSuccess(page, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
