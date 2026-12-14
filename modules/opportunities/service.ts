import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isSupabaseAdminConfigured } from "@/lib/env.server";
import { ApiError } from "@/lib/http/errors";
import { encodeCursor, type CursorPayload } from "@/lib/http/pagination";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { hasGrantedPermission } from "@/modules/authorization/permissions";
import { recordAuditLog, type TenantContext } from "@/modules/authorization/service";
import { dispatchTenantNotifications } from "@/modules/notifications/service";

export type OpportunityStatus =
  "draft" | "submitted" | "published" | "rejected" | "expired" | "archived";

export interface OpportunityRecord {
  id: string;
  collegeId: string;
  createdBy: string;
  title: string;
  opportunityType: string;
  organizer: string;
  description: string;
  sourceUrl: string;
  registrationUrl: string | null;
  locationMode: string;
  startsAt: string | null;
  deadlineAt: string | null;
  eligibility: string;
  verificationState: string;
  status: OpportunityStatus;
  reviewNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AnnouncementRecord {
  id: string;
  collegeId: string;
  departmentId: string | null;
  createdBy: string;
  title: string;
  body: string;
  audienceScope: "college" | "department" | "students_only" | "faculty_only";
  status: "draft" | "published" | "archived";
  publishedAt: string | null;
  createdAt: string;
}

const OPP_SELECT =
  "id, college_id, created_by, title, opportunity_type, organizer, description, source_url, registration_url, location_mode, starts_at, deadline_at, eligibility, verification_state, status, review_note, created_at, updated_at";

function mapOpportunity(row: Record<string, unknown>): OpportunityRecord {
  return {
    id: row.id as string,
    collegeId: row.college_id as string,
    createdBy: row.created_by as string,
    title: row.title as string,
    opportunityType: row.opportunity_type as string,
    organizer: row.organizer as string,
    description: (row.description as string) ?? "",
    sourceUrl: row.source_url as string,
    registrationUrl: (row.registration_url as string | null) ?? null,
    locationMode: row.location_mode as string,
    startsAt: (row.starts_at as string | null) ?? null,
    deadlineAt: (row.deadline_at as string | null) ?? null,
    eligibility: row.eligibility as string,
    verificationState: row.verification_state as string,
    status: row.status as OpportunityStatus,
    reviewNote: (row.review_note as string | null) ?? null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

function isOpportunityExpired(deadlineAt: string | null, nowMs = Date.now()): boolean {
  return Boolean(deadlineAt && new Date(deadlineAt).getTime() <= nowMs);
}

export async function listOpportunities(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  status?: OpportunityStatus;
  mine?: boolean;
  limit: number;
  cursor: CursorPayload | null;
}): Promise<{ items: OpportunityRecord[]; nextCursor: string | null }> {
  // Server-side expiration sweep on read via service role (RPC locked down from authenticated users)
  const rpcClient = isSupabaseAdminConfigured() ? createSupabaseAdminClient() : params.supabase;
  if (typeof rpcClient.rpc === "function") {
    const { error: expireErr } = await rpcClient.rpc("expire_due_opportunities", {
      target_college_id: params.tenant.collegeId,
    });
    if (expireErr) {
      throw new ApiError({
        code: "INTERNAL_ERROR",
        message: "Unable to refresh opportunity expiration states.",
        status: 500,
      });
    }
  }

  const canApprove = hasGrantedPermission({
    membershipStatus: params.tenant.membershipStatus,
    collegeStatus: params.tenant.collegeStatus,
    grants: params.tenant.grants,
    permission: "opportunity.approve",
  });

  let query = params.supabase
    .from("opportunities")
    .select(OPP_SELECT)
    .eq("college_id", params.tenant.collegeId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(params.limit + 1);

  if (params.mine) {
    query = query.eq("created_by", params.tenant.userId);
  } else if (params.status) {
    if (params.status !== "published" && !canApprove) {
      throw new ApiError({
        code: "FORBIDDEN",
        message: "Only opportunity reviewers can filter non-published opportunities.",
        status: 403,
      });
    }
    query = query.eq("status", params.status);
  } else if (!canApprove) {
    query = query.eq("status", "published");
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
      message: "Unable to load opportunities.",
      status: 500,
    });
  }

  const rows = (data ?? []) as Record<string, unknown>[];
  const hasMore = rows.length > params.limit;
  const pageRows = hasMore ? rows.slice(0, params.limit) : rows;
  const nowMs = Date.now();
  const items = pageRows
    .map(mapOpportunity)
    .map((item) =>
      item.status === "published" && isOpportunityExpired(item.deadlineAt, nowMs)
        ? { ...item, status: "expired" as const }
        : item
    )
    .filter((item) => params.mine || canApprove || item.status === "published");

  const last = items[items.length - 1];
  return {
    items,
    nextCursor: hasMore && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null,
  };
}

export async function createOpportunityDraft(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  requestId: string;
  input: {
    title: string;
    opportunityType: string;
    organizer: string;
    description: string;
    sourceUrl: string;
    registrationUrl?: string | null;
    locationMode: string;
    startsAt?: string | null;
    deadlineAt?: string | null;
    eligibility: string;
  };
}): Promise<OpportunityRecord> {
  const { data, error } = await params.supabase
    .from("opportunities")
    .insert({
      college_id: params.tenant.collegeId,
      created_by: params.tenant.userId,
      title: params.input.title,
      opportunity_type: params.input.opportunityType,
      organizer: params.input.organizer,
      description: params.input.description,
      source_url: params.input.sourceUrl,
      registration_url: params.input.registrationUrl ?? null,
      location_mode: params.input.locationMode,
      starts_at: params.input.startsAt ?? null,
      deadline_at: params.input.deadlineAt ?? null,
      eligibility: params.input.eligibility,
      verification_state: "unverified",
      status: "draft",
    })
    .select(OPP_SELECT)
    .single();

  if (error || !data) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to create opportunity draft.",
      status: 500,
    });
  }

  const created = mapOpportunity(data as Record<string, unknown>);
  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: "opportunity.created",
    targetType: "opportunity",
    targetId: created.id,
    requestId: params.requestId,
  });

  return created;
}

export async function submitOpportunity(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  opportunityId: string;
}): Promise<OpportunityRecord> {
  const { data: existing, error: fetchErr } = await params.supabase
    .from("opportunities")
    .select("id, created_by, status")
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.opportunityId)
    .maybeSingle();

  if (fetchErr || !existing) {
    throw new ApiError({ code: "NOT_FOUND", message: "Opportunity not found.", status: 404 });
  }
  if (existing.created_by !== params.tenant.userId) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "Only the author can submit this opportunity.",
      status: 403,
    });
  }
  if (existing.status !== "draft") {
    throw new ApiError({
      code: "CONFLICT",
      message: "Only draft opportunities can be submitted.",
      status: 409,
    });
  }

  const { data, error } = await params.supabase
    .from("opportunities")
    .update({ status: "submitted", verification_state: "pending_review" })
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.opportunityId)
    .select(OPP_SELECT)
    .single();

  if (error || !data) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to submit opportunity.",
      status: 500,
    });
  }

  return mapOpportunity(data as Record<string, unknown>);
}

export async function decideOpportunity(params: {
  supabase: SupabaseClient;
  adminClient: SupabaseClient;
  tenant: TenantContext;
  opportunityId: string;
  decision: "approve" | "reject";
  reviewNote?: string;
  requestId: string;
}): Promise<OpportunityRecord> {
  const { data: existing, error: fetchErr } = await params.supabase
    .from("opportunities")
    .select(OPP_SELECT)
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.opportunityId)
    .maybeSingle();

  if (fetchErr || !existing) {
    throw new ApiError({ code: "NOT_FOUND", message: "Opportunity not found.", status: 404 });
  }

  const expired = isOpportunityExpired((existing.deadline_at as string | null) ?? null);
  const nextStatus: OpportunityStatus =
    params.decision === "approve" ? (expired ? "expired" : "published") : "rejected";

  const { data, error } = await params.supabase
    .from("opportunities")
    .update({
      status: nextStatus,
      verification_state: params.decision === "approve" ? "verified" : "rejected",
      approved_by: params.decision === "approve" ? params.tenant.userId : null,
      approved_at: params.decision === "approve" ? new Date().toISOString() : null,
      review_note: params.reviewNote ?? null,
    })
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.opportunityId)
    .select(OPP_SELECT)
    .single();

  if (error || !data) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to update opportunity status.",
      status: 500,
    });
  }

  const updated = mapOpportunity(data as Record<string, unknown>);

  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: `opportunity.${params.decision}`,
    targetType: "opportunity",
    targetId: updated.id,
    requestId: params.requestId,
  });

  if (updated.status === "published") {
    await dispatchTenantNotifications({
      adminClient: params.adminClient,
      collegeId: params.tenant.collegeId,
      category: "opportunities",
      type: "opportunity.published",
      entityType: "opportunity",
      entityId: updated.id,
      payloadSafe: {
        title: updated.title,
        organizer: updated.organizer,
      },
      audienceScope: "college",
      excludeUserId: updated.createdBy,
    });
  }

  return updated;
}

export async function listAnnouncements(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  mine?: boolean;
  limit: number;
  cursor: CursorPayload | null;
}): Promise<{ items: AnnouncementRecord[]; nextCursor: string | null }> {
  let query = params.supabase
    .from("announcements")
    .select(
      "id, college_id, department_id, created_by, title, body, audience_scope, status, published_at, created_at"
    )
    .eq("college_id", params.tenant.collegeId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(params.limit + 1);

  if (params.mine) {
    query = query.eq("created_by", params.tenant.userId);
  } else {
    query = query.eq("status", "published");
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
      message: "Unable to load announcements.",
      status: 500,
    });
  }

  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const hasMore = rows.length > params.limit;
  const pageRows = hasMore ? rows.slice(0, params.limit) : rows;

  // Enforce audience scope in service layer as defense-in-depth alongside RLS
  let viewerDepartmentId: string | null = null;
  if (!params.mine) {
    const { data: memRow } = await params.supabase
      .from("college_memberships")
      .select("department_id")
      .eq("college_id", params.tenant.collegeId)
      .eq("user_id", params.tenant.userId)
      .maybeSingle();
    viewerDepartmentId = (memRow?.department_id as string | null) ?? null;
  }

  const isCollegeAdmin = hasGrantedPermission({
    membershipStatus: params.tenant.membershipStatus,
    collegeStatus: params.tenant.collegeStatus,
    grants: params.tenant.grants,
    permission: "college.update",
  });

  const items: AnnouncementRecord[] = pageRows
    .map((row) => ({
      id: row.id as string,
      collegeId: row.college_id as string,
      departmentId: (row.department_id as string | null) ?? null,
      createdBy: row.created_by as string,
      title: row.title as string,
      body: row.body as string,
      audienceScope: row.audience_scope as AnnouncementRecord["audienceScope"],
      status: row.status as AnnouncementRecord["status"],
      publishedAt: (row.published_at as string | null) ?? null,
      createdAt: row.created_at as string,
    }))
    .filter((ann) => {
      if (isCollegeAdmin || ann.createdBy === params.tenant.userId) return true;
      if (ann.audienceScope === "college") return true;
      if (ann.audienceScope === "students_only") {
        return params.tenant.membershipType === "student";
      }
      if (ann.audienceScope === "faculty_only") {
        return ["faculty", "staff", "admin"].includes(params.tenant.membershipType);
      }
      if (ann.audienceScope === "department") {
        return (
          Boolean(ann.departmentId) &&
          (viewerDepartmentId === ann.departmentId ||
            hasGrantedPermission({
              membershipStatus: params.tenant.membershipStatus,
              collegeStatus: params.tenant.collegeStatus,
              grants: params.tenant.grants,
              permission: "announcement.create",
              targetScope: { scopeType: "department", scopeId: ann.departmentId },
            }))
        );
      }
      return false;
    });

  const last = items[items.length - 1];
  return {
    items,
    nextCursor: hasMore && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null,
  };
}

export async function createAnnouncementDraft(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  input: {
    title: string;
    body: string;
    audienceScope: "college" | "department" | "students_only" | "faculty_only";
    departmentId?: string | null;
  };
}): Promise<AnnouncementRecord> {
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
        message: "Selected department is not active in your college.",
        status: 422,
      });
    }
  }

  const { data, error } = await params.supabase
    .from("announcements")
    .insert({
      college_id: params.tenant.collegeId,
      department_id: params.input.departmentId ?? null,
      created_by: params.tenant.userId,
      title: params.input.title,
      body: params.input.body,
      audience_scope: params.input.audienceScope,
      status: "draft",
    })
    .select(
      "id, college_id, department_id, created_by, title, body, audience_scope, status, published_at, created_at"
    )
    .single();

  if (error || !data) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to create announcement draft.",
      status: 500,
    });
  }

  return {
    id: data.id as string,
    collegeId: data.college_id as string,
    departmentId: (data.department_id as string | null) ?? null,
    createdBy: data.created_by as string,
    title: data.title as string,
    body: data.body as string,
    audienceScope: data.audience_scope as AnnouncementRecord["audienceScope"],
    status: data.status as AnnouncementRecord["status"],
    publishedAt: (data.published_at as string | null) ?? null,
    createdAt: data.created_at as string,
  };
}

export async function publishAnnouncement(params: {
  supabase: SupabaseClient;
  adminClient: SupabaseClient;
  tenant: TenantContext;
  announcementId: string;
  requestId: string;
}): Promise<AnnouncementRecord> {
  const { data: existing, error: fetchErr } = await params.supabase
    .from("announcements")
    .select("id, created_by, status, title, audience_scope, department_id")
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.announcementId)
    .maybeSingle();

  if (fetchErr || !existing) {
    throw new ApiError({ code: "NOT_FOUND", message: "Announcement not found.", status: 404 });
  }

  const canPublish =
    existing.created_by === params.tenant.userId ||
    hasGrantedPermission({
      membershipStatus: params.tenant.membershipStatus,
      collegeStatus: params.tenant.collegeStatus,
      grants: params.tenant.grants,
      permission: "college.update",
    });

  if (!canPublish) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "You do not have permission to publish this announcement.",
      status: 403,
    });
  }

  const { data, error } = await params.supabase
    .from("announcements")
    .update({ status: "published", published_at: new Date().toISOString() })
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.announcementId)
    .select(
      "id, college_id, department_id, created_by, title, body, audience_scope, status, published_at, created_at"
    )
    .single();

  if (error || !data) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to publish announcement.",
      status: 500,
    });
  }

  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: "announcement.published",
    targetType: "announcement",
    targetId: data.id as string,
    requestId: params.requestId,
    metadataSafe: { audienceScope: data.audience_scope as string },
  });

  await dispatchTenantNotifications({
    adminClient: params.adminClient,
    collegeId: params.tenant.collegeId,
    category: "announcements",
    type: "announcement.published",
    entityType: "announcement",
    entityId: data.id as string,
    payloadSafe: { title: data.title as string },
    audienceScope: data.audience_scope as AnnouncementRecord["audienceScope"],
    departmentId: (data.department_id as string | null) ?? null,
    excludeUserId: params.tenant.userId,
  });

  return {
    id: data.id as string,
    collegeId: data.college_id as string,
    departmentId: (data.department_id as string | null) ?? null,
    createdBy: data.created_by as string,
    title: data.title as string,
    body: data.body as string,
    audienceScope: data.audience_scope as AnnouncementRecord["audienceScope"],
    status: data.status as AnnouncementRecord["status"],
    publishedAt: (data.published_at as string | null) ?? null,
    createdAt: data.created_at as string,
  };
}
