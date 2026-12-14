import { NextRequest } from "next/server";
import { z } from "zod";
import { ApiError, handleRouteError } from "@/lib/http/errors";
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
import { adminMemberStatusSchema } from "@/modules/tenancy/admin-schemas";
import { decideCollegeMembership } from "@/modules/tenancy/service";

const uuidSchema = z.string().uuid();

export async function PATCH(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    enforceRateLimit(request, "admin.members.status", WRITE_RATE_LIMIT);
    assertSupabaseReady();

    const { id } = await context.params;
    const membershipId = uuidSchema.parse(id);

    const body = await parseValidatedJson(request, adminMemberStatusSchema);
    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    assertCollegePermission(tenant, "college.membership.decide", { scopeType: "college" });

    const result = await decideCollegeMembership({
      supabase,
      tenant,
      membershipId,
      decision: body.decision,
      assignedRole: body.assignedRole,
      reason: body.reason,
      requestId,
    });

    if (body.departmentId !== undefined && body.departmentId !== null) {
      const { data: dept } = await supabase
        .from("departments")
        .select("id")
        .eq("college_id", tenant.collegeId)
        .eq("id", body.departmentId)
        .maybeSingle();

      if (!dept) {
        throw new ApiError({
          code: "VALIDATION_ERROR",
          message: "Selected department does not exist in your college.",
          status: 422,
        });
      }

      const { error: deptUpdErr } = await supabase
        .from("college_memberships")
        .update({ department_id: body.departmentId })
        .eq("id", membershipId)
        .eq("college_id", tenant.collegeId);

      if (deptUpdErr) {
        throw new ApiError({
          code: "INTERNAL_ERROR",
          message: "Unable to update member department assignment.",
          status: 500,
        });
      }
    }

    return jsonSuccess(result, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
