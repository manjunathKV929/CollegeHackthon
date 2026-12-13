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
import { createClubSchema } from "@/modules/clubs/schemas";
import { createClubProposal, listClubs, type ClubStatus } from "@/modules/clubs/service";

const VALID_CLUB_STATUSES = new Set<ClubStatus>([
  "draft",
  "pending_approval",
  "changes_requested",
  "approved",
  "rejected",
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

    assertCollegePermission(tenant, "club.read");

    const statusParam = request.nextUrl.searchParams.get("status");
    if (statusParam && !VALID_CLUB_STATUSES.has(statusParam as ClubStatus)) {
      throw new ApiError({
        code: "VALIDATION_ERROR",
        message: "Invalid club status filter.",
        status: 422,
      });
    }

    const mine = request.nextUrl.searchParams.get("mine") === "true";
    const limit = parsePageLimit(request.nextUrl.searchParams.get("limit"));
    const cursor = decodeCursor(request.nextUrl.searchParams.get("cursor"));

    const page = await listClubs({
      supabase,
      tenant,
      status: statusParam ? (statusParam as ClubStatus) : undefined,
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
    enforceRateLimit(request, "clubs.create", WRITE_RATE_LIMIT);
    assertSupabaseReady();

    const body = await parseValidatedJson(request, createClubSchema);
    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    assertCollegePermission(tenant, "club.propose");

    const created = await createClubProposal({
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
