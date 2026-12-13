import { NextRequest } from "next/server";
import { z } from "zod";
import { handleRouteError } from "@/lib/http/errors";
import { assertSupabaseReady, enforceRateLimit } from "@/lib/http/request";
import { jsonSuccess } from "@/lib/http/response";
import { resolveRequestId } from "@/lib/observability/request-id";
import { WRITE_RATE_LIMIT } from "@/lib/security/rate-limit";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  assertCollegePermission,
  requireAuthenticatedUser,
  resolveActiveTenantContext,
} from "@/modules/authorization/service";
import { listEventRegistrations, registerForEvent } from "@/modules/events/service";

const uuidSchema = z.string().uuid();

export async function GET(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    assertSupabaseReady();
    const { id } = await context.params;
    const eventId = uuidSchema.parse(id);

    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    const attendees = await listEventRegistrations({ supabase, tenant, eventId });
    return jsonSuccess({ items: attendees }, { requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const requestId = resolveRequestId(request.headers.get("x-request-id"));

  try {
    enforceRateLimit(request, "events.register", WRITE_RATE_LIMIT);
    assertSupabaseReady();
    const { id } = await context.params;
    const eventId = uuidSchema.parse(id);

    const supabase = await createSupabaseServerClient();
    const user = await requireAuthenticatedUser(supabase);
    const tenant = await resolveActiveTenantContext({
      supabase,
      user,
      requestedCollegeSlug: request.headers.get("x-college-slug"),
    });

    assertCollegePermission(tenant, "event.register");

    const result = await registerForEvent({ supabase, tenant, eventId });
    const status = result.outcome === "registered" || result.outcome === "waitlisted" ? 201 : 200;
    return jsonSuccess(result, { status, requestId });
  } catch (error) {
    return handleRouteError(error, requestId);
  }
}
