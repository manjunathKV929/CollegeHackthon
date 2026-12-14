import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/http/errors";
import { encodeCursor, type CursorPayload } from "@/lib/http/pagination";
import { signEventQrToken, verifyEventQrToken } from "@/lib/security/qr-token";
import { generateOpaqueToken, hashOpaqueToken } from "@/lib/security/tokens";
import { hasAnyScopePermission, hasGrantedPermission } from "@/modules/authorization/permissions";
import {
  assertCollegePermission,
  recordAuditLog,
  type TenantContext,
} from "@/modules/authorization/service";

export type EventStatus =
  | "draft"
  | "submitted"
  | "approved"
  | "rejected"
  | "changes_requested"
  | "published"
  | "completed"
  | "cancelled";

export interface EventRecord {
  id: string;
  collegeId: string;
  clubId: string | null;
  departmentId: string | null;
  createdBy: string;
  title: string;
  description: string;
  category: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  venue: string | null;
  onlineUrl: string | null;
  capacity: number | null;
  registrationDeadline: string | null;
  eligibility: string;
  status: EventStatus;
  approvalState: string;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface EventAttendeeRecord {
  registrationId: string;
  userId: string;
  displayName: string;
  status: string;
  registeredAt: string;
  checkedInAt: string | null;
  checkInMethod: string | null;
}

const EVENT_SELECT =
  "id, college_id, club_id, department_id, created_by, title, description, category, starts_at, ends_at, timezone, venue, online_url, capacity, registration_deadline, eligibility, status, approval_state, published_at, created_at, updated_at";

function mapEvent(row: Record<string, unknown>): EventRecord {
  return {
    id: row.id as string,
    collegeId: row.college_id as string,
    clubId: (row.club_id as string | null) ?? null,
    departmentId: (row.department_id as string | null) ?? null,
    createdBy: row.created_by as string,
    title: row.title as string,
    description: (row.description as string) ?? "",
    category: row.category as string,
    startsAt: row.starts_at as string,
    endsAt: row.ends_at as string,
    timezone: row.timezone as string,
    venue: (row.venue as string | null) ?? null,
    onlineUrl: (row.online_url as string | null) ?? null,
    capacity: (row.capacity as number | null) ?? null,
    registrationDeadline: (row.registration_deadline as string | null) ?? null,
    eligibility: row.eligibility as string,
    status: row.status as EventStatus,
    approvalState: row.approval_state as string,
    publishedAt: (row.published_at as string | null) ?? null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

function canManageEvent(
  tenant: TenantContext,
  event: { createdBy: string; clubId: string | null }
) {
  if (event.createdBy === tenant.userId) return true;
  if (
    hasGrantedPermission({
      membershipStatus: tenant.membershipStatus,
      collegeStatus: tenant.collegeStatus,
      grants: tenant.grants,
      permission: "event.approve",
    })
  ) {
    return true;
  }
  if (
    event.clubId &&
    hasGrantedPermission({
      membershipStatus: tenant.membershipStatus,
      collegeStatus: tenant.collegeStatus,
      grants: tenant.grants,
      permission: "event.publish",
      targetScope: { scopeType: "club", scopeId: event.clubId },
    })
  ) {
    return true;
  }
  return false;
}

export async function listEvents(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  status?: EventStatus;
  category?: string;
  mine?: boolean;
  limit: number;
  cursor: CursorPayload | null;
}): Promise<{ items: EventRecord[]; nextCursor: string | null }> {
  const canReview = hasAnyScopePermission({
    membershipStatus: params.tenant.membershipStatus,
    collegeStatus: params.tenant.collegeStatus,
    grants: params.tenant.grants,
    permission: "event.approve",
  });

  let query = params.supabase
    .from("events")
    .select(EVENT_SELECT)
    .eq("college_id", params.tenant.collegeId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(params.limit + 1);

  if (params.category) {
    query = query.eq("category", params.category);
  }

  if (params.mine) {
    query = query.eq("created_by", params.tenant.userId);
  } else if (params.status) {
    if (params.status !== "published" && params.status !== "completed" && !canReview) {
      throw new ApiError({
        code: "FORBIDDEN",
        message: "Only event reviewers can filter unapproved events.",
        status: 403,
      });
    }
    query = query.eq("status", params.status);
  } else if (!canReview) {
    query = query.in("status", ["published", "completed"]);
  }

  if (params.cursor) {
    query = query.or(
      `created_at.lt.${params.cursor.createdAt},and(created_at.eq.${params.cursor.createdAt},id.lt.${params.cursor.id})`
    );
  }

  const { data, error } = await query;
  if (error) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to load events.",
      status: 500,
    });
  }

  const rows = (data ?? []) as Record<string, unknown>[];
  const hasMore = rows.length > params.limit;
  const pageRows = hasMore ? rows.slice(0, params.limit) : rows;
  const items = pageRows.map(mapEvent);
  const last = items[items.length - 1];

  return {
    items,
    nextCursor: hasMore && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null,
  };
}

export async function getEventDetail(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  eventId: string;
}): Promise<{
  event: EventRecord;
  registeredCount: number;
  waitlistCount: number;
  myRegistration: {
    id: string;
    status: string;
    checkedInAt: string | null;
    qrToken: string | null;
  } | null;
  myWaitlistPosition: number | null;
  canScanCheckIn: boolean;
}> {
  const { data: row, error } = await params.supabase
    .from("events")
    .select(EVENT_SELECT)
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.eventId)
    .maybeSingle();

  if (error || !row) {
    throw new ApiError({ code: "NOT_FOUND", message: "Event not found.", status: 404 });
  }

  const event = mapEvent(row as Record<string, unknown>);
  const isPublicToCampus = event.status === "published" || event.status === "completed";
  if (!isPublicToCampus && !canManageEvent(params.tenant, event)) {
    throw new ApiError({ code: "NOT_FOUND", message: "Event not found.", status: 404 });
  }

  const [regCountRes, waitCountRes, myRegRes, myWaitRes] = await Promise.all([
    params.supabase
      .from("event_registrations")
      .select("id", { count: "exact", head: true })
      .eq("college_id", params.tenant.collegeId)
      .eq("event_id", event.id)
      .eq("status", "registered"),
    params.supabase
      .from("event_waitlist")
      .select("id", { count: "exact", head: true })
      .eq("college_id", params.tenant.collegeId)
      .eq("event_id", event.id)
      .eq("status", "waiting"),
    params.supabase
      .from("event_registrations")
      .select("id, status, registration_code_hash")
      .eq("college_id", params.tenant.collegeId)
      .eq("event_id", event.id)
      .eq("user_id", params.tenant.userId)
      .eq("status", "registered")
      .maybeSingle(),
    params.supabase
      .from("event_waitlist")
      .select("position")
      .eq("college_id", params.tenant.collegeId)
      .eq("event_id", event.id)
      .eq("user_id", params.tenant.userId)
      .eq("status", "waiting")
      .maybeSingle(),
  ]);

  let myRegistration: {
    id: string;
    status: string;
    checkedInAt: string | null;
    qrToken: string | null;
  } | null = null;

  if (myRegRes.data) {
    const { data: attRow } = await params.supabase
      .from("event_attendance")
      .select("checked_in_at")
      .eq("college_id", params.tenant.collegeId)
      .eq("event_id", event.id)
      .eq("registration_id", myRegRes.data.id)
      .maybeSingle();

    let qrToken: string | null = null;
    if (!attRow) {
      try {
        qrToken = signEventQrToken({
          collegeId: params.tenant.collegeId,
          eventId: event.id,
          registrationId: myRegRes.data.id as string,
          codeHash: myRegRes.data.registration_code_hash as string,
        });
      } catch {
        qrToken = null;
      }
    }

    myRegistration = {
      id: myRegRes.data.id as string,
      status: myRegRes.data.status as string,
      checkedInAt: (attRow?.checked_in_at as string | undefined) ?? null,
      qrToken,
    };
  }

  const canScanCheckIn =
    event.createdBy === params.tenant.userId ||
    hasGrantedPermission({
      membershipStatus: params.tenant.membershipStatus,
      collegeStatus: params.tenant.collegeStatus,
      grants: params.tenant.grants,
      permission: "event.checkin",
      targetScope: event.clubId ? { scopeType: "club", scopeId: event.clubId } : undefined,
    });

  return {
    event,
    registeredCount: regCountRes.count ?? 0,
    waitlistCount: waitCountRes.count ?? 0,
    myRegistration,
    myWaitlistPosition: (myWaitRes.data?.position as number | undefined) ?? null,
    canScanCheckIn,
  };
}

export async function createEventDraft(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  requestId: string;
  input: {
    title: string;
    description: string;
    category: string;
    clubId?: string | null;
    departmentId?: string | null;
    startsAt: string;
    endsAt: string;
    timezone: string;
    venue?: string | null;
    onlineUrl?: string | null;
    capacity?: number | null;
    registrationDeadline?: string | null;
    eligibility: string;
  };
}): Promise<EventRecord> {
  if (params.input.clubId) {
    const canCreateForClub = hasGrantedPermission({
      membershipStatus: params.tenant.membershipStatus,
      collegeStatus: params.tenant.collegeStatus,
      grants: params.tenant.grants,
      permission: "event.create",
      targetScope: { scopeType: "club", scopeId: params.input.clubId },
    });
    if (!canCreateForClub) {
      throw new ApiError({
        code: "FORBIDDEN",
        message: "You do not have permission to create events for this club.",
        status: 403,
      });
    }

    const { data: club } = await params.supabase
      .from("clubs")
      .select("id, status")
      .eq("college_id", params.tenant.collegeId)
      .eq("id", params.input.clubId)
      .maybeSingle();

    if (!club) {
      throw new ApiError({
        code: "NOT_FOUND",
        message: "Selected club was not found in your college.",
        status: 404,
      });
    }
    if (club.status !== "approved") {
      throw new ApiError({
        code: "CONFLICT",
        message: "Only approved, active clubs can create new events.",
        status: 409,
      });
    }
  } else {
    const canCreateCollegeWide = hasGrantedPermission({
      membershipStatus: params.tenant.membershipStatus,
      collegeStatus: params.tenant.collegeStatus,
      grants: params.tenant.grants,
      permission: "event.create",
      targetScope: { scopeType: "college" },
    });
    if (!canCreateCollegeWide) {
      throw new ApiError({
        code: "FORBIDDEN",
        message: "You do not have permission to create college-wide events.",
        status: 403,
      });
    }
  }

  if (params.input.departmentId) {
    const { data: dept } = await params.supabase
      .from("departments")
      .select("id")
      .eq("college_id", params.tenant.collegeId)
      .eq("id", params.input.departmentId)
      .eq("status", "active")
      .maybeSingle();

    if (!dept) {
      throw new ApiError({
        code: "VALIDATION_ERROR",
        message: "Selected department is not active in this college.",
        status: 422,
      });
    }
  }

  const { data, error } = await params.supabase
    .from("events")
    .insert({
      college_id: params.tenant.collegeId,
      club_id: params.input.clubId ?? null,
      department_id: params.input.departmentId ?? null,
      created_by: params.tenant.userId,
      title: params.input.title,
      description: params.input.description,
      category: params.input.category,
      starts_at: params.input.startsAt,
      ends_at: params.input.endsAt,
      timezone: params.input.timezone,
      venue: params.input.venue ?? null,
      online_url: params.input.onlineUrl ?? null,
      capacity: params.input.capacity ?? null,
      registration_deadline: params.input.registrationDeadline ?? null,
      eligibility: params.input.eligibility,
      status: "draft",
      approval_state: "not_submitted",
    })
    .select(EVENT_SELECT)
    .single();

  if (error || !data) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to create event draft.",
      status: 500,
    });
  }

  const created = mapEvent(data as Record<string, unknown>);
  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: "event.draft_created",
    targetType: "event",
    targetId: created.id,
    requestId: params.requestId,
  });

  return created;
}

export async function updateEventDraft(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  eventId: string;
  requestId: string;
  input: Record<string, unknown>;
}): Promise<EventRecord> {
  const { data: existing, error: fetchErr } = await params.supabase
    .from("events")
    .select(EVENT_SELECT)
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.eventId)
    .maybeSingle();

  if (fetchErr || !existing) {
    throw new ApiError({ code: "NOT_FOUND", message: "Event not found.", status: 404 });
  }

  const mapped = mapEvent(existing as Record<string, unknown>);
  if (!canManageEvent(params.tenant, mapped)) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "You do not have permission to update this event.",
      status: 403,
    });
  }

  if (mapped.status === "completed" || mapped.status === "cancelled") {
    throw new ApiError({
      code: "CONFLICT",
      message: "Completed or cancelled events cannot be edited.",
      status: 409,
    });
  }

  const columnMap: Record<string, string> = {
    title: "title",
    description: "description",
    category: "category",
    startsAt: "starts_at",
    endsAt: "ends_at",
    timezone: "timezone",
    venue: "venue",
    onlineUrl: "online_url",
    capacity: "capacity",
    registrationDeadline: "registration_deadline",
    eligibility: "eligibility",
  };

  const updates: Record<string, unknown> = {};
  for (const [k, col] of Object.entries(columnMap)) {
    if (params.input[k] !== undefined) {
      updates[col] = params.input[k];
    }
  }

  if (Object.keys(updates).length === 0) {
    return mapped;
  }

  const { data, error } = await params.supabase
    .from("events")
    .update(updates)
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.eventId)
    .select(EVENT_SELECT)
    .single();

  if (error || !data) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to update event.",
      status: 500,
    });
  }

  return mapEvent(data as Record<string, unknown>);
}

export async function submitEventForApproval(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  eventId: string;
  requestId: string;
}): Promise<EventRecord> {
  const { data: existing, error: fetchErr } = await params.supabase
    .from("events")
    .select(EVENT_SELECT)
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.eventId)
    .maybeSingle();

  if (fetchErr || !existing) {
    throw new ApiError({ code: "NOT_FOUND", message: "Event not found.", status: 404 });
  }

  const mapped = mapEvent(existing as Record<string, unknown>);
  if (!canManageEvent(params.tenant, mapped)) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "Not permitted to submit event.",
      status: 403,
    });
  }
  if (mapped.status !== "draft" && mapped.status !== "changes_requested") {
    throw new ApiError({
      code: "CONFLICT",
      message: "Only draft or change-requested events can be submitted.",
      status: 409,
    });
  }

  const { data, error } = await params.supabase
    .from("events")
    .update({ status: "submitted", approval_state: "pending" })
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.eventId)
    .select(EVENT_SELECT)
    .single();

  if (error || !data) {
    throw new ApiError({ code: "INTERNAL_ERROR", message: "Unable to submit event.", status: 500 });
  }

  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: "event.submitted",
    targetType: "event",
    targetId: params.eventId,
    requestId: params.requestId,
  });

  return mapEvent(data as Record<string, unknown>);
}

export async function decideEventApproval(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  eventId: string;
  decision: "approve" | "reject" | "request_changes";
  note?: string;
  requestId: string;
}): Promise<EventRecord> {
  const { data: existing, error: fetchErr } = await params.supabase
    .from("events")
    .select(EVENT_SELECT)
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.eventId)
    .maybeSingle();

  if (fetchErr || !existing) {
    throw new ApiError({ code: "NOT_FOUND", message: "Event not found.", status: 404 });
  }

  assertCollegePermission(
    params.tenant,
    "event.approve",
    existing.department_id
      ? { scopeType: "department", scopeId: existing.department_id as string }
      : { scopeType: "college" }
  );

  const nextStatus: EventStatus =
    params.decision === "approve"
      ? "approved"
      : params.decision === "reject"
        ? "rejected"
        : "changes_requested";

  const approvalDecision =
    params.decision === "approve"
      ? "approved"
      : params.decision === "reject"
        ? "rejected"
        : "changes_requested";

  const { data, error } = await params.supabase
    .from("events")
    .update({
      status: nextStatus,
      approval_state: approvalDecision,
    })
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.eventId)
    .select(EVENT_SELECT)
    .single();

  if (error || !data) {
    throw new ApiError({ code: "INTERNAL_ERROR", message: "Unable to update event.", status: 500 });
  }

  await params.supabase.from("event_approvals").insert({
    college_id: params.tenant.collegeId,
    event_id: params.eventId,
    reviewer_id: params.tenant.userId,
    decision: approvalDecision,
    note: params.note ?? null,
  });

  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: `event.${params.decision}`,
    targetType: "event",
    targetId: params.eventId,
    requestId: params.requestId,
  });

  return mapEvent(data as Record<string, unknown>);
}

export async function publishEvent(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  eventId: string;
  requestId: string;
}): Promise<EventRecord> {
  const { data: existing, error: fetchErr } = await params.supabase
    .from("events")
    .select(EVENT_SELECT)
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.eventId)
    .maybeSingle();

  if (fetchErr || !existing) {
    throw new ApiError({ code: "NOT_FOUND", message: "Event not found.", status: 404 });
  }

  const mapped = mapEvent(existing as Record<string, unknown>);
  const hasPublishPerm = hasGrantedPermission({
    membershipStatus: params.tenant.membershipStatus,
    collegeStatus: params.tenant.collegeStatus,
    grants: params.tenant.grants,
    permission: "event.publish",
    targetScope: mapped.clubId
      ? { scopeType: "club", scopeId: mapped.clubId }
      : { scopeType: "college" },
  });

  if (!hasPublishPerm) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "You do not have permission to publish this event.",
      status: 403,
    });
  }

  if (mapped.status !== "approved") {
    throw new ApiError({
      code: "CONFLICT",
      message: "Event must be approved before publishing.",
      status: 409,
    });
  }

  const { data, error } = await params.supabase
    .from("events")
    .update({ status: "published", published_at: new Date().toISOString() })
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.eventId)
    .select(EVENT_SELECT)
    .single();

  if (error || !data) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to publish event.",
      status: 500,
    });
  }

  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: "event.published",
    targetType: "event",
    targetId: params.eventId,
    requestId: params.requestId,
  });

  return mapEvent(data as Record<string, unknown>);
}

export async function completeEvent(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  eventId: string;
  requestId: string;
}): Promise<EventRecord> {
  const { data: existing, error: fetchErr } = await params.supabase
    .from("events")
    .select(EVENT_SELECT)
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.eventId)
    .maybeSingle();

  if (fetchErr || !existing) {
    throw new ApiError({ code: "NOT_FOUND", message: "Event not found.", status: 404 });
  }

  const mapped = mapEvent(existing as Record<string, unknown>);
  if (!canManageEvent(params.tenant, mapped)) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "You do not have permission to complete this event.",
      status: 403,
    });
  }

  if (mapped.status !== "published") {
    throw new ApiError({
      code: "CONFLICT",
      message: "Only published events can be marked completed.",
      status: 409,
    });
  }

  const { data, error } = await params.supabase
    .from("events")
    .update({ status: "completed" })
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.eventId)
    .select(EVENT_SELECT)
    .single();

  if (error || !data) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to complete event.",
      status: 500,
    });
  }

  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: "event.completed",
    targetType: "event",
    targetId: params.eventId,
    requestId: params.requestId,
  });

  return mapEvent(data as Record<string, unknown>);
}

function mapRpcError(message: string): ApiError {
  if (message.includes("UNAUTHORIZED")) {
    return new ApiError({ code: "UNAUTHORIZED", message: "Authentication required.", status: 401 });
  }
  if (message.includes("FORBIDDEN")) {
    return new ApiError({ code: "FORBIDDEN", message: "Permission denied.", status: 403 });
  }
  if (message.includes("NOT_FOUND") || message.includes("REGISTRATION_NOT_FOUND")) {
    return new ApiError({
      code: "NOT_FOUND",
      message: "Event or registration not found.",
      status: 404,
    });
  }
  if (message.includes("ALREADY_CHECKED_IN")) {
    return new ApiError({
      code: "CONFLICT",
      message: "This registration has already been checked in.",
      status: 409,
    });
  }
  if (message.includes("INVALID_TICKET")) {
    return new ApiError({
      code: "NOT_FOUND",
      message: "Valid active registration was not found for this QR ticket.",
      status: 404,
    });
  }
  if (
    message.includes("EVENT_NOT_OPEN") ||
    message.includes("DEADLINE_PASSED") ||
    message.includes("EVENT_ENDED")
  ) {
    return new ApiError({
      code: "CONFLICT",
      message: "Registration is closed for this event.",
      status: 409,
    });
  }
  return new ApiError({
    code: "INTERNAL_ERROR",
    message: "Unable to process event request.",
    status: 500,
  });
}

export async function registerForEvent(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  eventId: string;
}): Promise<{ outcome: string; registrationId?: string; position?: number; qrToken?: string }> {
  const rawSecret = generateOpaqueToken(24);
  const codeHash = hashOpaqueToken(rawSecret);

  const { data, error } = await params.supabase.rpc("register_for_event", {
    target_college_id: params.tenant.collegeId,
    target_event_id: params.eventId,
    target_code_hash: codeHash,
  });

  if (error) {
    throw mapRpcError(error.message);
  }

  const result = (data ?? {}) as {
    outcome: string;
    registrationId?: string;
    position?: number;
  };

  let qrToken: string | undefined;
  if (result.outcome === "registered" && result.registrationId) {
    try {
      qrToken = signEventQrToken({
        collegeId: params.tenant.collegeId,
        eventId: params.eventId,
        registrationId: result.registrationId,
        codeHash,
      });
    } catch {
      qrToken = undefined;
    }
  }

  return {
    ...result,
    qrToken,
  };
}

export async function cancelMyEventRegistration(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  eventId: string;
}): Promise<{ outcome: string }> {
  const promotedHash = hashOpaqueToken(generateOpaqueToken(24));
  const { data, error } = await params.supabase.rpc("cancel_event_registration", {
    target_college_id: params.tenant.collegeId,
    target_event_id: params.eventId,
    promoted_code_hash: promotedHash,
  });

  if (error) {
    throw mapRpcError(error.message);
  }

  return (data ?? { outcome: "cancelled" }) as { outcome: string };
}

export async function listEventRegistrations(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  eventId: string;
}): Promise<EventAttendeeRecord[]> {
  const { data: eventRow, error: eventErr } = await params.supabase
    .from("events")
    .select(EVENT_SELECT)
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.eventId)
    .maybeSingle();

  if (eventErr || !eventRow) {
    throw new ApiError({ code: "NOT_FOUND", message: "Event not found.", status: 404 });
  }

  const event = mapEvent(eventRow as Record<string, unknown>);
  const canInspect =
    event.createdBy === params.tenant.userId ||
    hasGrantedPermission({
      membershipStatus: params.tenant.membershipStatus,
      collegeStatus: params.tenant.collegeStatus,
      grants: params.tenant.grants,
      permission: "event.checkin",
      targetScope: event.clubId ? { scopeType: "club", scopeId: event.clubId } : undefined,
    });

  if (!canInspect) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "You do not have permission to view event attendees.",
      status: 403,
    });
  }

  const [{ data: regs, error: regsErr }, { data: atts }] = await Promise.all([
    params.supabase
      .from("event_registrations")
      .select("id, user_id, status, registered_at, profiles:user_id(display_name)")
      .eq("college_id", params.tenant.collegeId)
      .eq("event_id", params.eventId)
      .eq("status", "registered")
      .order("registered_at", { ascending: true }),
    params.supabase
      .from("event_attendance")
      .select("registration_id, checked_in_at, method")
      .eq("college_id", params.tenant.collegeId)
      .eq("event_id", params.eventId),
  ]);

  if (regsErr) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to load attendee roster.",
      status: 500,
    });
  }

  const attendanceMap = new Map<string, { checkedInAt: string; method: string }>();
  for (const a of atts ?? []) {
    attendanceMap.set(a.registration_id as string, {
      checkedInAt: a.checked_in_at as string,
      method: a.method as string,
    });
  }

  return ((regs ?? []) as Array<Record<string, unknown>>).map((row) => {
    const rawProfile = row.profiles as
      { display_name?: string } | Array<{ display_name?: string }> | null;
    const profile = Array.isArray(rawProfile) ? rawProfile[0] : rawProfile;
    const regId = row.id as string;
    const att = attendanceMap.get(regId);

    return {
      registrationId: regId,
      userId: row.user_id as string,
      displayName: profile?.display_name || "Campus Member",
      status: row.status as string,
      registeredAt: row.registered_at as string,
      checkedInAt: att?.checkedInAt ?? null,
      checkInMethod: att?.method ?? null,
    };
  });
}

export async function checkInWithQrToken(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  eventId: string;
  qrToken: string;
  method: "qr" | "manual";
  requestId: string;
}): Promise<{ attendanceId: string; registrationId: string; attendeeUserId: string }> {
  const verified = verifyEventQrToken(params.qrToken, {
    collegeId: params.tenant.collegeId,
    eventId: params.eventId,
  });

  const { data, error } = await params.supabase.rpc("check_in_event_qr", {
    target_college_id: params.tenant.collegeId,
    target_event_id: params.eventId,
    target_code_hash: verified.codeHash,
    check_in_method: params.method,
  });

  if (error) {
    throw mapRpcError(error.message);
  }

  const result = data as {
    attendanceId: string;
    registrationId: string;
    attendeeUserId: string;
  };

  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: "event.checked_in",
    targetType: "event_attendance",
    targetId: result.attendanceId,
    requestId: params.requestId,
    metadataSafe: {
      eventId: params.eventId,
      method: params.method,
    },
  });

  return result;
}

export async function submitEventFeedback(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  eventId: string;
  rating: number;
  comment: string;
}): Promise<{ id: string; rating: number }> {
  const { data: event } = await params.supabase
    .from("events")
    .select("id, status")
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.eventId)
    .maybeSingle();

  if (!event) {
    throw new ApiError({ code: "NOT_FOUND", message: "Event not found.", status: 404 });
  }
  if (event.status !== "completed") {
    throw new ApiError({
      code: "CONFLICT",
      message: "Feedback can only be submitted after an event is completed.",
      status: 409,
    });
  }

  const { data, error } = await params.supabase
    .from("event_feedback")
    .insert({
      college_id: params.tenant.collegeId,
      event_id: params.eventId,
      user_id: params.tenant.userId,
      rating: params.rating,
      comment: params.comment,
    })
    .select("id, rating")
    .single();

  if (error || !data) {
    if (error?.code === "23505") {
      throw new ApiError({
        code: "CONFLICT",
        message: "You have already submitted feedback for this event.",
        status: 409,
      });
    }
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to submit event feedback.",
      status: 500,
    });
  }

  return { id: data.id as string, rating: data.rating as number };
}
