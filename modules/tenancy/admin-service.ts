import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/http/errors";
import { encodeCursor, type CursorPayload } from "@/lib/http/pagination";
import { recordAuditLog, type TenantContext } from "@/modules/authorization/service";

export interface CollegeSettingsRecord {
  id: string;
  name: string;
  slug: string;
  officialWebsite: string | null;
  address: string | null;
  timezone: string;
  signupPolicy: string;
  status: string;
  verifiedAt: string | null;
  domains: Array<{
    id: string;
    domain: string;
    status: string;
    verifiedAt: string | null;
  }>;
}

export interface AdminMemberRecord {
  id: string;
  userId: string;
  displayName: string;
  membershipType: string;
  status: string;
  departmentId: string | null;
  program: string | null;
  academicYear: string | null;
  createdAt: string;
}

export interface AuditLogRecord {
  id: string;
  actorId: string | null;
  action: string;
  targetType: string;
  targetId: string;
  requestId: string | null;
  metadataSafe: Record<string, unknown>;
  createdAt: string;
}

export async function getCollegeDetails(params: {
  supabase: SupabaseClient;
  collegeId: string;
}): Promise<CollegeSettingsRecord> {
  const [{ data: college, error: colErr }, { data: domains }] = await Promise.all([
    params.supabase
      .from("colleges")
      .select(
        "id, name, slug, official_website, address, timezone, signup_policy, status, verified_at"
      )
      .eq("id", params.collegeId)
      .single(),
    params.supabase
      .from("college_domains")
      .select("id, domain, status, verified_at")
      .eq("college_id", params.collegeId)
      .order("created_at", { ascending: true }),
  ]);

  if (colErr || !college) {
    throw new ApiError({
      code: "NOT_FOUND",
      message: "College details could not be loaded.",
      status: 404,
    });
  }

  return {
    id: college.id as string,
    name: college.name as string,
    slug: college.slug as string,
    officialWebsite: (college.official_website as string | null) ?? null,
    address: (college.address as string | null) ?? null,
    timezone: college.timezone as string,
    signupPolicy: college.signup_policy as string,
    status: college.status as string,
    verifiedAt: (college.verified_at as string | null) ?? null,
    domains: (domains ?? []).map((d) => ({
      id: d.id as string,
      domain: d.domain as string,
      status: d.status as string,
      verifiedAt: (d.verified_at as string | null) ?? null,
    })),
  };
}

export async function updateCollegeSettings(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  requestId: string;
  input: {
    name?: string;
    officialWebsite?: string | null;
    address?: string | null;
    timezone?: string;
    signupPolicy?: "invitation_only" | "verified_domain" | "both";
  };
}): Promise<CollegeSettingsRecord> {
  const updates: Record<string, unknown> = {};
  if (params.input.name !== undefined) updates.name = params.input.name;
  if (params.input.officialWebsite !== undefined)
    updates.official_website = params.input.officialWebsite;
  if (params.input.address !== undefined) updates.address = params.input.address;
  if (params.input.timezone !== undefined) updates.timezone = params.input.timezone;
  if (params.input.signupPolicy !== undefined) updates.signup_policy = params.input.signupPolicy;

  if (Object.keys(updates).length > 0) {
    const { error } = await params.supabase
      .from("colleges")
      .update(updates)
      .eq("id", params.tenant.collegeId);

    if (error) {
      throw new ApiError({
        code: "INTERNAL_ERROR",
        message: "Unable to update college settings.",
        status: 500,
      });
    }

    await recordAuditLog({
      supabase: params.supabase,
      collegeId: params.tenant.collegeId,
      actorId: params.tenant.userId,
      action: "college.settings.updated",
      targetType: "college",
      targetId: params.tenant.collegeId,
      requestId: params.requestId,
      metadataSafe: {
        updatedFields: Object.keys(updates).join(","),
      },
    });
  }

  return getCollegeDetails({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
  });
}

export async function listCollegeMembers(params: {
  supabase: SupabaseClient;
  collegeId: string;
  status?: string | null;
  limit: number;
  cursor: CursorPayload | null;
}): Promise<{ items: AdminMemberRecord[]; nextCursor: string | null }> {
  let query = params.supabase
    .from("college_memberships")
    .select(
      "id, user_id, membership_type, status, department_id, program, academic_year, created_at, profiles(display_name)"
    )
    .eq("college_id", params.collegeId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(params.limit + 1);

  if (params.status) {
    query = query.eq("status", params.status);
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
      message: "Unable to load college members.",
      status: 500,
    });
  }

  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const hasMore = rows.length > params.limit;
  const pageRows = hasMore ? rows.slice(0, params.limit) : rows;

  const items: AdminMemberRecord[] = pageRows.map((row) => {
    const rawProfile = row.profiles as
      { display_name?: string } | Array<{ display_name?: string }> | null;
    const profile = Array.isArray(rawProfile) ? rawProfile[0] : rawProfile;
    return {
      id: row.id as string,
      userId: row.user_id as string,
      displayName: profile?.display_name || "Campus Member",
      membershipType: row.membership_type as string,
      status: row.status as string,
      departmentId: (row.department_id as string | null) ?? null,
      program: (row.program as string | null) ?? null,
      academicYear: (row.academic_year as string | null) ?? null,
      createdAt: row.created_at as string,
    };
  });

  const last = items[items.length - 1];
  return {
    items,
    nextCursor: hasMore && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null,
  };
}

export async function mutateScopedRoleAssignment(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  requestId: string;
  input: {
    action: "grant" | "revoke";
    userId: string;
    roleName: "college_admin" | "department_head" | "faculty" | "student";
    scopeType: "college" | "department";
    scopeId?: string | null;
  };
}): Promise<{ status: "granted" | "revoked" }> {
  // Verify target user holds an active membership in the caller's verified college
  const { data: targetMember, error: memErr } = await params.supabase
    .from("college_memberships")
    .select("id, status")
    .eq("college_id", params.tenant.collegeId)
    .eq("user_id", params.input.userId)
    .eq("status", "active")
    .maybeSingle();

  if (memErr || !targetMember) {
    throw new ApiError({
      code: "NOT_FOUND",
      message: "Active college member not found in your college.",
      status: 404,
    });
  }

  if (params.input.scopeType === "department" && params.input.scopeId) {
    const { data: dept } = await params.supabase
      .from("departments")
      .select("id")
      .eq("college_id", params.tenant.collegeId)
      .eq("id", params.input.scopeId)
      .maybeSingle();

    if (!dept) {
      throw new ApiError({
        code: "NOT_FOUND",
        message: "Department not found in your college.",
        status: 404,
      });
    }
  }

  const { data: roleRow, error: roleErr } = await params.supabase
    .from("roles")
    .select("id, scope_type")
    .is("college_id", null)
    .eq("name", params.input.roleName)
    .maybeSingle();

  if (roleErr || !roleRow) {
    throw new ApiError({
      code: "NOT_FOUND",
      message: "Requested role does not exist.",
      status: 404,
    });
  }

  if (params.input.action === "grant") {
    const { error: grantErr } = await params.supabase.from("user_role_assignments").insert({
      college_id: params.tenant.collegeId,
      user_id: params.input.userId,
      role_id: roleRow.id,
      scope_type: params.input.scopeType,
      scope_id: params.input.scopeType === "department" ? (params.input.scopeId ?? null) : null,
      granted_by: params.tenant.userId,
    });

    if (grantErr && grantErr.code !== "23505") {
      throw new ApiError({
        code: "INTERNAL_ERROR",
        message: "Unable to grant scoped role.",
        status: 500,
      });
    }

    await recordAuditLog({
      supabase: params.supabase,
      collegeId: params.tenant.collegeId,
      actorId: params.tenant.userId,
      action: "role_assignment.granted",
      targetType: "user",
      targetId: params.input.userId,
      requestId: params.requestId,
      metadataSafe: {
        roleName: params.input.roleName,
        scopeType: params.input.scopeType,
        scopeId: params.input.scopeId ?? null,
      },
    });

    return { status: "granted" };
  }

  let revokeQuery = params.supabase
    .from("user_role_assignments")
    .update({ revoked_at: new Date().toISOString() })
    .eq("college_id", params.tenant.collegeId)
    .eq("user_id", params.input.userId)
    .eq("role_id", roleRow.id)
    .eq("scope_type", params.input.scopeType)
    .is("revoked_at", null);

  if (params.input.scopeType === "department" && params.input.scopeId) {
    revokeQuery = revokeQuery.eq("scope_id", params.input.scopeId);
  } else {
    revokeQuery = revokeQuery.is("scope_id", null);
  }

  const { error: revokeErr } = await revokeQuery;
  if (revokeErr) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to revoke scoped role.",
      status: 500,
    });
  }

  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: "role_assignment.revoked",
    targetType: "user",
    targetId: params.input.userId,
    requestId: params.requestId,
    metadataSafe: {
      roleName: params.input.roleName,
      scopeType: params.input.scopeType,
      scopeId: params.input.scopeId ?? null,
    },
  });

  return { status: "revoked" };
}

export async function listCollegeAuditLogs(params: {
  supabase: SupabaseClient;
  collegeId: string;
  limit: number;
  cursor: CursorPayload | null;
}): Promise<{ items: AuditLogRecord[]; nextCursor: string | null }> {
  let query = params.supabase
    .from("audit_logs")
    .select("id, actor_id, action, target_type, target_id, request_id, metadata_safe, created_at")
    .eq("college_id", params.collegeId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(params.limit + 1);

  if (params.cursor) {
    query = query.or(
      `created_at.lt.${params.cursor.createdAt},and(created_at.eq.${params.cursor.createdAt},id.lt.${params.cursor.id})`
    );
  }

  const { data, error } = await query;
  if (error) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to load audit logs.",
      status: 500,
    });
  }

  const rows = (data ?? []) as Array<Record<string, unknown>>;
  const hasMore = rows.length > params.limit;
  const pageRows = hasMore ? rows.slice(0, params.limit) : rows;

  const items: AuditLogRecord[] = pageRows.map((row) => ({
    id: row.id as string,
    actorId: (row.actor_id as string | null) ?? null,
    action: row.action as string,
    targetType: row.target_type as string,
    targetId: row.target_id as string,
    requestId: (row.request_id as string | null) ?? null,
    metadataSafe: (row.metadata_safe as Record<string, unknown>) ?? {},
    createdAt: row.created_at as string,
  }));

  const last = items[items.length - 1];
  return {
    items,
    nextCursor: hasMore && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null,
  };
}
