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
import { updateDepartmentSchema } from "@/modules/departments/schemas";
import { getDepartmentById, updateDepartment } from "@/modules/departments/service";

const uuidSchema = z.string().uuid();

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    assertSupabaseReady();
    const { id } = await context.params;
    const departmentId = uuidSchema.parse(id);

    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    assertCollegePermission(tenant, "department.read");

    const department = await getDepartmentById({
      supabase,
      collegeId: tenant.collegeId,
      departmentId,
    });

    return jsonSuccess(department, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    enforceRateLimit(request, "departments.update", WRITE_RATE_LIMIT);
    assertSupabaseReady();
    const { id } = await context.params;
    const departmentId = uuidSchema.parse(id);

    const body = await parseValidatedJson(request, updateDepartmentSchema);
    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    assertCollegePermission(tenant, "department.manage", { scopeType: "college" });

    const updated = await updateDepartment({
      supabase,
      tenant,
      departmentId,
      requestId,
      input: body,
    });

    return jsonSuccess(updated, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

export async function DELETE(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    enforceRateLimit(request, "departments.archive", WRITE_RATE_LIMIT);
    assertSupabaseReady();
    const { id } = await context.params;
    const departmentId = uuidSchema.parse(id);

    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    assertCollegePermission(tenant, "department.manage", { scopeType: "college" });

    const archived = await updateDepartment({
      supabase,
      tenant,
      departmentId,
      requestId,
      input: { status: "archived" },
    });

    return jsonSuccess(archived, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
