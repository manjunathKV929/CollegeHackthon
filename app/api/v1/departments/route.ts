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
import { createDepartmentSchema } from "@/modules/departments/schemas";
import { createDepartment, listDepartments } from "@/modules/departments/service";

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

    assertCollegePermission(tenant, "department.read");

    const statusParam = request.nextUrl.searchParams.get("status");
    if (statusParam && statusParam !== "active" && statusParam !== "archived") {
      throw new ApiError({
        code: "VALIDATION_ERROR",
        message: "Invalid status filter.",
        status: 422,
      });
    }

    const limit = parsePageLimit(request.nextUrl.searchParams.get("limit"));
    const cursor = decodeCursor(request.nextUrl.searchParams.get("cursor"));

    const page = await listDepartments({
      supabase,
      collegeId: tenant.collegeId,
      status: statusParam ? (statusParam as "active" | "archived") : undefined,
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
    enforceRateLimit(request, "departments.create", WRITE_RATE_LIMIT);
    assertSupabaseReady();

    const body = await parseValidatedJson(request, createDepartmentSchema);
    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    assertCollegePermission(tenant, "department.manage", { scopeType: "college" });

    const created = await createDepartment({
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
