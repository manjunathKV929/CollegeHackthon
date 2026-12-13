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
import { createEventSchema, EVENT_CATEGORIES } from "@/modules/events/schemas";
import { createEventDraft, listEvents, type EventStatus } from "@/modules/events/service";

const VALID_STATUSES = new Set<EventStatus>([
  "draft",
  "submitted",
  "approved",
  "rejected",
  "changes_requested",
  "published",
  "completed",
  "cancelled",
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

    assertCollegePermission(tenant, "event.read");

    const statusParam = request.nextUrl.searchParams.get("status");
    if (statusParam && !VALID_STATUSES.has(statusParam as EventStatus)) {
      throw new ApiError({
        code: "VALIDATION_ERROR",
        message: "Invalid event status filter.",
        status: 422,
      });
    }

    const categoryParam = request.nextUrl.searchParams.get("category");
    if (categoryParam && !(EVENT_CATEGORIES as readonly string[]).includes(categoryParam)) {
      throw new ApiError({
        code: "VALIDATION_ERROR",
        message: "Invalid event category filter.",
        status: 422,
      });
    }

    const mine = request.nextUrl.searchParams.get("mine") === "true";
    const limit = parsePageLimit(request.nextUrl.searchParams.get("limit"));
    const cursor = decodeCursor(request.nextUrl.searchParams.get("cursor"));

    const page = await listEvents({
      supabase,
      tenant,
      status: statusParam ? (statusParam as EventStatus) : undefined,
      category: categoryParam ?? undefined,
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
    enforceRateLimit(request, "events.create", WRITE_RATE_LIMIT);
    assertSupabaseReady();

    const body = await parseValidatedJson(request, createEventSchema);
    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    const created = await createEventDraft({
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
