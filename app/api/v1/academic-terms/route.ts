import { NextRequest } from "next/server";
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
import { createAcademicTermSchema } from "@/modules/departments/schemas";
import { createAcademicTerm, listAcademicTerms } from "@/modules/departments/service";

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

    assertCollegePermission(tenant, "college.read");

    const terms = await listAcademicTerms({
      supabase,
      collegeId: tenant.collegeId,
    });

    return jsonSuccess({ items: terms }, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

export async function POST(request: NextRequest) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    enforceRateLimit(request, "academic_terms.create", WRITE_RATE_LIMIT);
    assertSupabaseReady();

    const body = await parseValidatedJson(request, createAcademicTermSchema);
    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    assertCollegePermission(tenant, "college.update", { scopeType: "college" });

    const created = await createAcademicTerm({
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
