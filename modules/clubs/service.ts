import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/http/errors";
import { encodeCursor, type CursorPayload } from "@/lib/http/pagination";
import { hasAnyScopePermission, hasGrantedPermission } from "@/modules/authorization/permissions";
import {
  assertCollegePermission,
  recordAuditLog,
  type TenantContext,
} from "@/modules/authorization/service";

export type ClubStatus =
  "draft" | "pending_approval" | "changes_requested" | "approved" | "rejected" | "archived";

export interface ClubRecord {
  id: string;
  collegeId: string;
  departmentId: string | null;
  name: string;
  slug: string;
  description: string;
  status: ClubStatus;
  membershipPolicy: string;
  links: Record<string, string>;
  createdBy: string;
  approvedBy: string | null;
  approvedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ClubMemberRecord {
  id: string;
  userId: string;
  displayName: string;
  status: string;
  joinedAt: string | null;
  roles: string[];
}

export interface LeadershipHistoryRecord {
  id: string;
  userId: string;
  displayName: string;
  title: string;
  startsOn: string;
  endsOn: string | null;
}

function mapClub(row: Record<string, unknown>): ClubRecord {
  return {
    id: row.id as string,
    collegeId: row.college_id as string,
    departmentId: (row.department_id as string | null) ?? null,
    name: row.name as string,
    slug: row.slug as string,
    description: (row.description as string) ?? "",
    status: row.status as ClubStatus,
    membershipPolicy: row.membership_policy as string,
    links: ((row.links_json as Record<string, string> | null) ?? {}) as Record<string, string>,
    createdBy: row.created_by as string,
    approvedBy: (row.approved_by as string | null) ?? null,
    approvedAt: (row.approved_at as string | null) ?? null,
    reviewNote: (row.review_note as string | null) ?? null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

async function verifyDepartmentInCollege(
  supabase: SupabaseClient,
  collegeId: string,
  departmentId: string
): Promise<void> {
  const { data, error } = await supabase
    .from("departments")
    .select("id")
    .eq("college_id", collegeId)
    .eq("id", departmentId)
    .eq("status", "active")
    .maybeSingle();

  if (error || !data) {
    throw new ApiError({
      code: "VALIDATION_ERROR",
      message: "Selected department is not active in this college.",
      status: 422,
    });
  }
}

async function syncCollegeClubRole(params: {
  supabase: SupabaseClient;
  collegeId: string;
  clubId: string;
  userId: string;
  clubRoleKey: "president" | "vice_president" | "officer" | "coordinator";
  action: "grant" | "revoke";
  grantedBy: string;
}): Promise<void> {
  const systemRoleName = params.clubRoleKey === "president" ? "club_president" : "club_officer";
  const { data: roleRow } = await params.supabase
    .from("roles")
    .select("id")
    .is("college_id", null)
    .eq("name", systemRoleName)
    .eq("scope_type", "club")
    .maybeSingle();

  if (!roleRow) {
    return;
  }

  if (params.action === "grant") {
    await params.supabase.from("user_role_assignments").insert({
      college_id: params.collegeId,
      user_id: params.userId,
      role_id: roleRow.id,
      scope_type: "club",
      scope_id: params.clubId,
      granted_by: params.grantedBy,
    });
    return;
  }

  await params.supabase
    .from("user_role_assignments")
    .update({ revoked_at: new Date().toISOString() })
    .eq("college_id", params.collegeId)
    .eq("user_id", params.userId)
    .eq("role_id", roleRow.id)
    .eq("scope_type", "club")
    .eq("scope_id", params.clubId)
    .is("revoked_at", null);
}

export async function listClubs(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  status?: ClubStatus;
  mine?: boolean;
  limit: number;
  cursor: CursorPayload | null;
}): Promise<{ items: ClubRecord[]; nextCursor: string | null }> {
  const canApproveClubs = hasAnyScopePermission({
    membershipStatus: params.tenant.membershipStatus,
    collegeStatus: params.tenant.collegeStatus,
    grants: params.tenant.grants,
    permission: "club.approve",
  });

  let query = params.supabase
    .from("clubs")
    .select(
      "id, college_id, department_id, name, slug, description, status, membership_policy, links_json, created_by, approved_by, approved_at, review_note, created_at, updated_at"
    )
    .eq("college_id", params.tenant.collegeId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(params.limit + 1);

  if (params.mine) {
    query = query.eq("created_by", params.tenant.userId);
  } else if (params.status) {
    if (params.status !== "approved" && !canApproveClubs) {
      throw new ApiError({
        code: "FORBIDDEN",
        message: "Only club reviewers can filter non-approved club proposals.",
        status: 403,
      });
    }
    query = query.eq("status", params.status);
  } else if (!canApproveClubs) {
    query = query.eq("status", "approved");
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
      message: "Unable to load clubs.",
      status: 500,
    });
  }

  const rows = (data ?? []) as Record<string, unknown>[];
  const hasMore = rows.length > params.limit;
  const pageRows = hasMore ? rows.slice(0, params.limit) : rows;
  const items = pageRows.map(mapClub);
  const last = items[items.length - 1];

  return {
    items,
    nextCursor: hasMore && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null,
  };
}

export async function getClubById(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  clubId: string;
}): Promise<{
  club: ClubRecord;
  myMembershipStatus: string | null;
  members: ClubMemberRecord[];
  leadershipHistory: LeadershipHistoryRecord[];
}> {
  const { data: clubRow, error: clubErr } = await params.supabase
    .from("clubs")
    .select(
      "id, college_id, department_id, name, slug, description, status, membership_policy, links_json, created_by, approved_by, approved_at, review_note, created_at, updated_at"
    )
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.clubId)
    .maybeSingle();

  if (clubErr || !clubRow) {
    throw new ApiError({
      code: "NOT_FOUND",
      message: "Club not found.",
      status: 404,
    });
  }

  const club = mapClub(clubRow as Record<string, unknown>);
  const canManageClub =
    hasGrantedPermission({
      membershipStatus: params.tenant.membershipStatus,
      collegeStatus: params.tenant.collegeStatus,
      grants: params.tenant.grants,
      permission: "club.member.manage",
      targetScope: { scopeType: "club", scopeId: club.id },
    }) ||
    hasGrantedPermission({
      membershipStatus: params.tenant.membershipStatus,
      collegeStatus: params.tenant.collegeStatus,
      grants: params.tenant.grants,
      permission: "club.approve",
    });

  if (club.status !== "approved" && club.createdBy !== params.tenant.userId && !canManageClub) {
    throw new ApiError({
      code: "NOT_FOUND",
      message: "Club not found.",
      status: 404,
    });
  }

  const [{ data: memberRows }, { data: roleRows }, { data: historyRows }] = await Promise.all([
    params.supabase
      .from("club_memberships")
      .select("id, user_id, status, joined_at, profiles:user_id(display_name)")
      .eq("college_id", params.tenant.collegeId)
      .eq("club_id", club.id)
      .order("created_at", { ascending: false }),
    params.supabase
      .from("club_role_assignments")
      .select("user_id, role_key")
      .eq("college_id", params.tenant.collegeId)
      .eq("club_id", club.id)
      .is("revoked_at", null),
    params.supabase
      .from("club_leadership_history")
      .select("id, user_id, title, starts_on, ends_on, profiles:user_id(display_name)")
      .eq("college_id", params.tenant.collegeId)
      .eq("club_id", club.id)
      .order("starts_on", { ascending: false }),
  ]);

  const rolesByUser = new Map<string, string[]>();
  for (const r of roleRows ?? []) {
    const uid = r.user_id as string;
    const list = rolesByUser.get(uid) ?? [];
    list.push(r.role_key as string);
    rolesByUser.set(uid, list);
  }

  let myMembershipStatus: string | null = null;
  const members: ClubMemberRecord[] = [];
  for (const row of (memberRows ?? []) as Array<Record<string, unknown>>) {
    const uid = row.user_id as string;
    const status = row.status as string;
    if (uid === params.tenant.userId) {
      myMembershipStatus = status;
    }
    if (!canManageClub && status !== "active") {
      continue;
    }
    const rawProfile = row.profiles as
      { display_name?: string } | Array<{ display_name?: string }> | null;
    const profile = Array.isArray(rawProfile) ? rawProfile[0] : rawProfile;
    members.push({
      id: row.id as string,
      userId: uid,
      displayName: profile?.display_name || "Campus Member",
      status,
      joinedAt: (row.joined_at as string | null) ?? null,
      roles: rolesByUser.get(uid) ?? [],
    });
  }

  const leadershipHistory: LeadershipHistoryRecord[] = (
    (historyRows ?? []) as Array<Record<string, unknown>>
  ).map((row) => {
    const rawProfile = row.profiles as
      { display_name?: string } | Array<{ display_name?: string }> | null;
    const profile = Array.isArray(rawProfile) ? rawProfile[0] : rawProfile;
    return {
      id: row.id as string,
      userId: row.user_id as string,
      displayName: profile?.display_name || "Campus Member",
      title: row.title as string,
      startsOn: row.starts_on as string,
      endsOn: (row.ends_on as string | null) ?? null,
    };
  });

  return { club, myMembershipStatus, members, leadershipHistory };
}

export async function createClubProposal(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  requestId: string;
  input: {
    name: string;
    slug: string;
    description: string;
    departmentId?: string | null;
    membershipPolicy: "open" | "approval_required" | "invite_only";
    submitImmediately: boolean;
    links?: Record<string, string | undefined>;
  };
}): Promise<ClubRecord> {
  if (params.input.departmentId) {
    await verifyDepartmentInCollege(
      params.supabase,
      params.tenant.collegeId,
      params.input.departmentId
    );
  }

  const status: ClubStatus = params.input.submitImmediately ? "pending_approval" : "draft";

  const { data, error } = await params.supabase
    .from("clubs")
    .insert({
      college_id: params.tenant.collegeId,
      department_id: params.input.departmentId ?? null,
      name: params.input.name,
      slug: params.input.slug,
      description: params.input.description,
      membership_policy: params.input.membershipPolicy,
      links_json: params.input.links ?? {},
      status,
      created_by: params.tenant.userId,
    })
    .select(
      "id, college_id, department_id, name, slug, description, status, membership_policy, links_json, created_by, approved_by, approved_at, review_note, created_at, updated_at"
    )
    .single();

  if (error || !data) {
    if (error?.code === "23505") {
      throw new ApiError({
        code: "CONFLICT",
        message: "A club with this slug already exists in your college.",
        status: 409,
      });
    }
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to create club proposal.",
      status: 500,
    });
  }

  const created = mapClub(data as Record<string, unknown>);
  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: "club.proposed",
    targetType: "club",
    targetId: created.id,
    requestId: params.requestId,
    metadataSafe: { status: created.status },
  });

  return created;
}

export async function submitClubProposal(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  clubId: string;
  requestId: string;
}): Promise<ClubRecord> {
  const { data: existing, error: fetchErr } = await params.supabase
    .from("clubs")
    .select("id, created_by, department_id, status")
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.clubId)
    .maybeSingle();

  if (fetchErr || !existing) {
    throw new ApiError({ code: "NOT_FOUND", message: "Club not found.", status: 404 });
  }

  if (existing.created_by !== params.tenant.userId) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "Only the club proposer can submit this proposal.",
      status: 403,
    });
  }

  if (existing.status !== "draft" && existing.status !== "changes_requested") {
    throw new ApiError({
      code: "CONFLICT",
      message: "Only draft or change-requested proposals can be submitted.",
      status: 409,
    });
  }

  const { data, error } = await params.supabase
    .from("clubs")
    .update({ status: "pending_approval" })
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.clubId)
    .select(
      "id, college_id, department_id, name, slug, description, status, membership_policy, links_json, created_by, approved_by, approved_at, review_note, created_at, updated_at"
    )
    .single();

  if (error || !data) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to submit club proposal.",
      status: 500,
    });
  }

  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: "club.submitted",
    targetType: "club",
    targetId: params.clubId,
    requestId: params.requestId,
  });

  return mapClub(data as Record<string, unknown>);
}

export async function decideClubProposal(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  clubId: string;
  decision: "approve" | "reject" | "request_changes" | "archive";
  reviewNote?: string;
  requestId: string;
}): Promise<ClubRecord> {
  const { data: existing, error: fetchErr } = await params.supabase
    .from("clubs")
    .select("id, created_by, department_id, status")
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.clubId)
    .maybeSingle();

  if (fetchErr || !existing) {
    throw new ApiError({ code: "NOT_FOUND", message: "Club not found.", status: 404 });
  }

  assertCollegePermission(
    params.tenant,
    "club.approve",
    existing.department_id
      ? { scopeType: "department", scopeId: existing.department_id as string }
      : { scopeType: "college" }
  );

  const nextStatus: ClubStatus =
    params.decision === "approve"
      ? "approved"
      : params.decision === "reject"
        ? "rejected"
        : params.decision === "request_changes"
          ? "changes_requested"
          : "archived";

  const { data, error } = await params.supabase
    .from("clubs")
    .update({
      status: nextStatus,
      approved_by: params.decision === "approve" ? params.tenant.userId : undefined,
      approved_at: params.decision === "approve" ? new Date().toISOString() : undefined,
      review_note: params.reviewNote ?? null,
    })
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.clubId)
    .select(
      "id, college_id, department_id, name, slug, description, status, membership_policy, links_json, created_by, approved_by, approved_at, review_note, created_at, updated_at"
    )
    .single();

  if (error || !data) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to record club decision.",
      status: 500,
    });
  }

  if (params.decision === "approve") {
    const founderId = existing.created_by as string;
    await params.supabase.from("club_memberships").upsert(
      {
        college_id: params.tenant.collegeId,
        club_id: params.clubId,
        user_id: founderId,
        status: "active",
        joined_at: new Date().toISOString(),
        left_at: null,
      },
      { onConflict: "college_id,club_id,user_id" }
    );

    await params.supabase.from("club_role_assignments").insert({
      college_id: params.tenant.collegeId,
      club_id: params.clubId,
      user_id: founderId,
      role_key: "president",
      granted_by: params.tenant.userId,
    });

    await syncCollegeClubRole({
      supabase: params.supabase,
      collegeId: params.tenant.collegeId,
      clubId: params.clubId,
      userId: founderId,
      clubRoleKey: "president",
      action: "grant",
      grantedBy: params.tenant.userId,
    });

    await params.supabase.from("club_leadership_history").insert({
      college_id: params.tenant.collegeId,
      club_id: params.clubId,
      user_id: founderId,
      title: "Founding President",
      approved_by: params.tenant.userId,
    });
  }

  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: `club.${params.decision}`,
    targetType: "club",
    targetId: params.clubId,
    requestId: params.requestId,
    metadataSafe: { previousStatus: existing.status as string, nextStatus },
  });

  return mapClub(data as Record<string, unknown>);
}

export async function updateClubProfile(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  clubId: string;
  requestId: string;
  input: {
    name?: string;
    description?: string;
    departmentId?: string | null;
    membershipPolicy?: "open" | "approval_required" | "invite_only";
    links?: Record<string, string | undefined>;
  };
}): Promise<ClubRecord> {
  const { data: existing, error: fetchErr } = await params.supabase
    .from("clubs")
    .select("id, status, created_by")
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.clubId)
    .maybeSingle();

  if (fetchErr || !existing) {
    throw new ApiError({ code: "NOT_FOUND", message: "Club not found.", status: 404 });
  }

  if (existing.status === "archived") {
    throw new ApiError({
      code: "CONFLICT",
      message: "Archived clubs cannot be modified.",
      status: 409,
    });
  }

  const canUpdateClub =
    hasGrantedPermission({
      membershipStatus: params.tenant.membershipStatus,
      collegeStatus: params.tenant.collegeStatus,
      grants: params.tenant.grants,
      permission: "club.update",
      targetScope: { scopeType: "club", scopeId: params.clubId },
    }) ||
    (existing.created_by === params.tenant.userId &&
      (existing.status === "draft" || existing.status === "changes_requested"));

  if (!canUpdateClub) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "You do not have permission to update this club.",
      status: 403,
    });
  }

  if (params.input.departmentId) {
    await verifyDepartmentInCollege(
      params.supabase,
      params.tenant.collegeId,
      params.input.departmentId
    );
  }

  const updates: Record<string, unknown> = {};
  if (params.input.name !== undefined) updates.name = params.input.name;
  if (params.input.description !== undefined) updates.description = params.input.description;
  if (params.input.departmentId !== undefined) updates.department_id = params.input.departmentId;
  if (params.input.membershipPolicy !== undefined)
    updates.membership_policy = params.input.membershipPolicy;
  if (params.input.links !== undefined) updates.links_json = params.input.links;

  const { data, error } = await params.supabase
    .from("clubs")
    .update(updates)
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.clubId)
    .select(
      "id, college_id, department_id, name, slug, description, status, membership_policy, links_json, created_by, approved_by, approved_at, review_note, created_at, updated_at"
    )
    .single();

  if (error || !data) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to update club profile.",
      status: 500,
    });
  }

  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: "club.updated",
    targetType: "club",
    targetId: params.clubId,
    requestId: params.requestId,
  });

  return mapClub(data as Record<string, unknown>);
}

export async function requestClubMembership(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  clubId: string;
}): Promise<{ clubId: string; status: string }> {
  const { data: club, error: clubErr } = await params.supabase
    .from("clubs")
    .select("id, status, membership_policy")
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.clubId)
    .maybeSingle();

  if (clubErr || !club || club.status !== "approved") {
    throw new ApiError({
      code: "NOT_FOUND",
      message: "Approved club not found.",
      status: 404,
    });
  }

  if (club.membership_policy === "invite_only") {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "This club is invite-only.",
      status: 403,
    });
  }

  const { data: existing } = await params.supabase
    .from("club_memberships")
    .select("id, status")
    .eq("college_id", params.tenant.collegeId)
    .eq("club_id", params.clubId)
    .eq("user_id", params.tenant.userId)
    .maybeSingle();

  if (existing && (existing.status === "pending" || existing.status === "active")) {
    throw new ApiError({
      code: "CONFLICT",
      message:
        existing.status === "active"
          ? "You are already an active member of this club."
          : "You already have a pending membership request for this club.",
      status: 409,
    });
  }

  if (existing && existing.status === "suspended") {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "Your membership in this club is currently suspended.",
      status: 403,
    });
  }

  const nextStatus = club.membership_policy === "open" ? "active" : "pending";
  const { error: upsertErr } = await params.supabase.from("club_memberships").upsert(
    {
      college_id: params.tenant.collegeId,
      club_id: params.clubId,
      user_id: params.tenant.userId,
      status: nextStatus,
      joined_at: nextStatus === "active" ? new Date().toISOString() : null,
      left_at: null,
    },
    { onConflict: "college_id,club_id,user_id" }
  );

  if (upsertErr) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to process club membership request.",
      status: 500,
    });
  }

  return { clubId: params.clubId, status: nextStatus };
}

export async function decideClubMembership(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  clubId: string;
  targetUserId: string;
  decision: "approve" | "reject" | "suspend";
  requestId: string;
}): Promise<{ clubId: string; userId: string; status: string }> {
  const { data: target, error: fetchErr } = await params.supabase
    .from("club_memberships")
    .select("id, status")
    .eq("college_id", params.tenant.collegeId)
    .eq("club_id", params.clubId)
    .eq("user_id", params.targetUserId)
    .maybeSingle();

  if (fetchErr || !target) {
    throw new ApiError({
      code: "NOT_FOUND",
      message: "Club membership record not found.",
      status: 404,
    });
  }

  const nextStatus =
    params.decision === "approve"
      ? "active"
      : params.decision === "reject"
        ? "rejected"
        : "suspended";

  const { error: updErr } = await params.supabase
    .from("club_memberships")
    .update({
      status: nextStatus,
      joined_at: nextStatus === "active" ? new Date().toISOString() : undefined,
    })
    .eq("id", target.id)
    .eq("college_id", params.tenant.collegeId);

  if (updErr) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to update club membership.",
      status: 500,
    });
  }

  if (nextStatus === "suspended") {
    await params.supabase
      .from("club_role_assignments")
      .update({ revoked_at: new Date().toISOString() })
      .eq("college_id", params.tenant.collegeId)
      .eq("club_id", params.clubId)
      .eq("user_id", params.targetUserId)
      .is("revoked_at", null);

    await syncCollegeClubRole({
      supabase: params.supabase,
      collegeId: params.tenant.collegeId,
      clubId: params.clubId,
      userId: params.targetUserId,
      clubRoleKey: "president",
      action: "revoke",
      grantedBy: params.tenant.userId,
    });
    await syncCollegeClubRole({
      supabase: params.supabase,
      collegeId: params.tenant.collegeId,
      clubId: params.clubId,
      userId: params.targetUserId,
      clubRoleKey: "officer",
      action: "revoke",
      grantedBy: params.tenant.userId,
    });
  }

  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: `club.membership.${params.decision}`,
    targetType: "club_membership",
    targetId: `${params.clubId}:${params.targetUserId}`,
    requestId: params.requestId,
  });

  return { clubId: params.clubId, userId: params.targetUserId, status: nextStatus };
}

export async function leaveClub(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  clubId: string;
}): Promise<{ clubId: string; status: "left" }> {
  const { data: existing, error: fetchErr } = await params.supabase
    .from("club_memberships")
    .select("id, status")
    .eq("college_id", params.tenant.collegeId)
    .eq("club_id", params.clubId)
    .eq("user_id", params.tenant.userId)
    .maybeSingle();

  if (fetchErr || !existing || existing.status === "left") {
    throw new ApiError({
      code: "NOT_FOUND",
      message: "Active club membership not found.",
      status: 404,
    });
  }

  const { error: updErr } = await params.supabase
    .from("club_memberships")
    .update({
      status: "left",
      left_at: new Date().toISOString(),
    })
    .eq("id", existing.id)
    .eq("college_id", params.tenant.collegeId);

  if (updErr) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to leave club.",
      status: 500,
    });
  }

  await params.supabase
    .from("club_role_assignments")
    .update({ revoked_at: new Date().toISOString() })
    .eq("college_id", params.tenant.collegeId)
    .eq("club_id", params.clubId)
    .eq("user_id", params.tenant.userId)
    .is("revoked_at", null);

  await syncCollegeClubRole({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    clubId: params.clubId,
    userId: params.tenant.userId,
    clubRoleKey: "president",
    action: "revoke",
    grantedBy: params.tenant.userId,
  });
  await syncCollegeClubRole({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    clubId: params.clubId,
    userId: params.tenant.userId,
    clubRoleKey: "officer",
    action: "revoke",
    grantedBy: params.tenant.userId,
  });

  return { clubId: params.clubId, status: "left" };
}

export async function assignClubRole(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  clubId: string;
  targetUserId: string;
  action: "grant" | "revoke";
  roleKey: "president" | "vice_president" | "officer" | "coordinator";
  title?: string;
  handover: boolean;
  requestId: string;
}): Promise<{ clubId: string; userId: string; roleKey: string; action: "grant" | "revoke" }> {
  // Assigning or revoking the president role requires club.update (president) or club.approve (admin)
  if (params.roleKey === "president") {
    const canHandoverPresident =
      hasGrantedPermission({
        membershipStatus: params.tenant.membershipStatus,
        collegeStatus: params.tenant.collegeStatus,
        grants: params.tenant.grants,
        permission: "club.update",
        targetScope: { scopeType: "club", scopeId: params.clubId },
      }) ||
      hasGrantedPermission({
        membershipStatus: params.tenant.membershipStatus,
        collegeStatus: params.tenant.collegeStatus,
        grants: params.tenant.grants,
        permission: "club.approve",
      });

    if (!canHandoverPresident) {
      throw new ApiError({
        code: "FORBIDDEN",
        message: "Only the club president or a college admin can assign president leadership.",
        status: 403,
      });
    }
  }

  const { data: member } = await params.supabase
    .from("club_memberships")
    .select("id")
    .eq("college_id", params.tenant.collegeId)
    .eq("club_id", params.clubId)
    .eq("user_id", params.targetUserId)
    .eq("status", "active")
    .maybeSingle();

  if (!member) {
    throw new ApiError({
      code: "VALIDATION_ERROR",
      message: "User must be an active member of this club before receiving a club role.",
      status: 422,
    });
  }

  if (params.action === "grant") {
    if (params.roleKey === "president" && params.handover) {
      // Close outgoing president roles & leadership term while preserving history
      const { data: currentPresidents } = await params.supabase
        .from("club_role_assignments")
        .select("user_id")
        .eq("college_id", params.tenant.collegeId)
        .eq("club_id", params.clubId)
        .eq("role_key", "president")
        .is("revoked_at", null);

      const today = new Date().toISOString().slice(0, 10);
      await params.supabase
        .from("club_role_assignments")
        .update({ revoked_at: new Date().toISOString() })
        .eq("college_id", params.tenant.collegeId)
        .eq("club_id", params.clubId)
        .eq("role_key", "president")
        .is("revoked_at", null);

      await params.supabase
        .from("club_leadership_history")
        .update({ ends_on: today })
        .eq("college_id", params.tenant.collegeId)
        .eq("club_id", params.clubId)
        .is("ends_on", null);

      for (const prev of currentPresidents ?? []) {
        await syncCollegeClubRole({
          supabase: params.supabase,
          collegeId: params.tenant.collegeId,
          clubId: params.clubId,
          userId: prev.user_id as string,
          clubRoleKey: "president",
          action: "revoke",
          grantedBy: params.tenant.userId,
        });
      }
    }

    const { error: insertErr } = await params.supabase.from("club_role_assignments").insert({
      college_id: params.tenant.collegeId,
      club_id: params.clubId,
      user_id: params.targetUserId,
      role_key: params.roleKey,
      granted_by: params.tenant.userId,
    });

    if (insertErr && insertErr.code !== "23505") {
      throw new ApiError({
        code: "INTERNAL_ERROR",
        message: "Unable to assign club role.",
        status: 500,
      });
    }

    await syncCollegeClubRole({
      supabase: params.supabase,
      collegeId: params.tenant.collegeId,
      clubId: params.clubId,
      userId: params.targetUserId,
      clubRoleKey: params.roleKey,
      action: "grant",
      grantedBy: params.tenant.userId,
    });

    if (params.roleKey === "president" || params.title) {
      await params.supabase.from("club_leadership_history").insert({
        college_id: params.tenant.collegeId,
        club_id: params.clubId,
        user_id: params.targetUserId,
        title: params.title ?? (params.roleKey === "president" ? "Club President" : params.roleKey),
        approved_by: params.tenant.userId,
      });
    }
  } else {
    await params.supabase
      .from("club_role_assignments")
      .update({ revoked_at: new Date().toISOString() })
      .eq("college_id", params.tenant.collegeId)
      .eq("club_id", params.clubId)
      .eq("user_id", params.targetUserId)
      .eq("role_key", params.roleKey)
      .is("revoked_at", null);

    await syncCollegeClubRole({
      supabase: params.supabase,
      collegeId: params.tenant.collegeId,
      clubId: params.clubId,
      userId: params.targetUserId,
      clubRoleKey: params.roleKey,
      action: "revoke",
      grantedBy: params.tenant.userId,
    });
  }

  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: `club.role.${params.action}`,
    targetType: "club",
    targetId: params.clubId,
    requestId: params.requestId,
    metadataSafe: {
      targetUserId: params.targetUserId,
      roleKey: params.roleKey,
      handover: params.handover,
    },
  });

  return {
    clubId: params.clubId,
    userId: params.targetUserId,
    roleKey: params.roleKey,
    action: params.action,
  };
}

export async function getClubAnalytics(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  clubId: string;
}): Promise<{
  clubId: string;
  activeMembers: number;
  pendingRequests: number;
  activeOfficers: number;
  leadershipTerms: number;
}> {
  const { data: club } = await params.supabase
    .from("clubs")
    .select("id")
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.clubId)
    .maybeSingle();

  if (!club) {
    throw new ApiError({ code: "NOT_FOUND", message: "Club not found.", status: 404 });
  }

  const [activeRes, pendingRes, officersRes, historyRes] = await Promise.all([
    params.supabase
      .from("club_memberships")
      .select("id", { count: "exact", head: true })
      .eq("college_id", params.tenant.collegeId)
      .eq("club_id", params.clubId)
      .eq("status", "active"),
    params.supabase
      .from("club_memberships")
      .select("id", { count: "exact", head: true })
      .eq("college_id", params.tenant.collegeId)
      .eq("club_id", params.clubId)
      .eq("status", "pending"),
    params.supabase
      .from("club_role_assignments")
      .select("id", { count: "exact", head: true })
      .eq("college_id", params.tenant.collegeId)
      .eq("club_id", params.clubId)
      .is("revoked_at", null),
    params.supabase
      .from("club_leadership_history")
      .select("id", { count: "exact", head: true })
      .eq("college_id", params.tenant.collegeId)
      .eq("club_id", params.clubId),
  ]);

  return {
    clubId: params.clubId,
    activeMembers: activeRes.count ?? 0,
    pendingRequests: pendingRes.count ?? 0,
    activeOfficers: officersRes.count ?? 0,
    leadershipTerms: historyRes.count ?? 0,
  };
}
