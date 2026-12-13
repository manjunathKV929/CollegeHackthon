import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/http/errors";
import { encodeCursor, type CursorPayload } from "@/lib/http/pagination";
import { recordAuditLog, type TenantContext } from "@/modules/authorization/service";

export interface DepartmentRecord {
  id: string;
  collegeId: string;
  name: string;
  slug: string;
  description: string;
  headUserId: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
}

export interface AcademicTermRecord {
  id: string;
  collegeId: string;
  name: string;
  startsOn: string;
  endsOn: string;
  status: string;
  createdAt: string;
}

function mapDepartment(row: Record<string, unknown>): DepartmentRecord {
  return {
    id: row.id as string,
    collegeId: row.college_id as string,
    name: row.name as string,
    slug: row.slug as string,
    description: (row.description as string) ?? "",
    headUserId: (row.head_user_id as string | null) ?? null,
    status: row.status as string,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
  };
}

async function verifyActiveSameCollegeMember(
  supabase: SupabaseClient,
  collegeId: string,
  userId: string
): Promise<void> {
  const { data, error } = await supabase
    .from("college_memberships")
    .select("id, status")
    .eq("college_id", collegeId)
    .eq("user_id", userId)
    .eq("status", "active")
    .maybeSingle();

  if (error || !data) {
    throw new ApiError({
      code: "VALIDATION_ERROR",
      message: "Department head must be an active member of this college.",
      status: 422,
    });
  }
}

async function syncDepartmentHeadRole(params: {
  supabase: SupabaseClient;
  collegeId: string;
  departmentId: string;
  previousHeadUserId: string | null;
  nextHeadUserId: string | null;
  grantedBy: string;
}): Promise<void> {
  if (params.previousHeadUserId === params.nextHeadUserId) {
    return;
  }

  const { data: deptHeadRole } = await params.supabase
    .from("roles")
    .select("id")
    .is("college_id", null)
    .eq("name", "department_head")
    .eq("scope_type", "department")
    .maybeSingle();

  if (!deptHeadRole) {
    return;
  }

  if (params.previousHeadUserId) {
    await params.supabase
      .from("user_role_assignments")
      .update({ revoked_at: new Date().toISOString() })
      .eq("college_id", params.collegeId)
      .eq("user_id", params.previousHeadUserId)
      .eq("role_id", deptHeadRole.id)
      .eq("scope_type", "department")
      .eq("scope_id", params.departmentId)
      .is("revoked_at", null);
  }

  if (params.nextHeadUserId) {
    await params.supabase.from("user_role_assignments").insert({
      college_id: params.collegeId,
      user_id: params.nextHeadUserId,
      role_id: deptHeadRole.id,
      scope_type: "department",
      scope_id: params.departmentId,
      granted_by: params.grantedBy,
    });
  }
}

export async function listDepartments(params: {
  supabase: SupabaseClient;
  collegeId: string;
  status?: "active" | "archived";
  limit: number;
  cursor: CursorPayload | null;
}): Promise<{ items: DepartmentRecord[]; nextCursor: string | null }> {
  let query = params.supabase
    .from("departments")
    .select("id, college_id, name, slug, description, head_user_id, status, created_at, updated_at")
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
      message: "Unable to load departments.",
      status: 500,
    });
  }

  const rows = (data ?? []) as Record<string, unknown>[];
  const hasMore = rows.length > params.limit;
  const pageRows = hasMore ? rows.slice(0, params.limit) : rows;
  const items = pageRows.map(mapDepartment);
  const last = items[items.length - 1];

  return {
    items,
    nextCursor: hasMore && last ? encodeCursor({ createdAt: last.createdAt, id: last.id }) : null,
  };
}

export async function getDepartmentById(params: {
  supabase: SupabaseClient;
  collegeId: string;
  departmentId: string;
}): Promise<DepartmentRecord> {
  const { data, error } = await params.supabase
    .from("departments")
    .select("id, college_id, name, slug, description, head_user_id, status, created_at, updated_at")
    .eq("college_id", params.collegeId)
    .eq("id", params.departmentId)
    .maybeSingle();

  if (error || !data) {
    throw new ApiError({
      code: "NOT_FOUND",
      message: "Department not found.",
      status: 404,
    });
  }

  return mapDepartment(data as Record<string, unknown>);
}

export async function createDepartment(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  requestId: string;
  input: {
    name: string;
    slug: string;
    description: string;
    headUserId?: string | null;
  };
}): Promise<DepartmentRecord> {
  if (params.input.headUserId) {
    await verifyActiveSameCollegeMember(
      params.supabase,
      params.tenant.collegeId,
      params.input.headUserId
    );
  }

  const { data, error } = await params.supabase
    .from("departments")
    .insert({
      college_id: params.tenant.collegeId,
      name: params.input.name,
      slug: params.input.slug,
      description: params.input.description,
      head_user_id: params.input.headUserId ?? null,
      status: "active",
    })
    .select("id, college_id, name, slug, description, head_user_id, status, created_at, updated_at")
    .single();

  if (error || !data) {
    if (error?.code === "23505") {
      throw new ApiError({
        code: "CONFLICT",
        message: "A department with this slug already exists in your college.",
        status: 409,
      });
    }
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to create department.",
      status: 500,
    });
  }

  const created = mapDepartment(data as Record<string, unknown>);

  if (created.headUserId) {
    await syncDepartmentHeadRole({
      supabase: params.supabase,
      collegeId: params.tenant.collegeId,
      departmentId: created.id,
      previousHeadUserId: null,
      nextHeadUserId: created.headUserId,
      grantedBy: params.tenant.userId,
    });
  }

  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: "department.created",
    targetType: "department",
    targetId: created.id,
    requestId: params.requestId,
    metadataSafe: {
      slug: created.slug,
      headAssigned: Boolean(created.headUserId),
    },
  });

  return created;
}

export async function updateDepartment(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  departmentId: string;
  requestId: string;
  input: {
    name?: string;
    description?: string;
    headUserId?: string | null;
    status?: "active" | "archived";
  };
}): Promise<DepartmentRecord> {
  const existing = await getDepartmentById({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    departmentId: params.departmentId,
  });

  if (params.input.headUserId) {
    await verifyActiveSameCollegeMember(
      params.supabase,
      params.tenant.collegeId,
      params.input.headUserId
    );
  }

  const updates: Record<string, unknown> = {};
  if (params.input.name !== undefined) updates.name = params.input.name;
  if (params.input.description !== undefined) updates.description = params.input.description;
  if (params.input.headUserId !== undefined) updates.head_user_id = params.input.headUserId;
  if (params.input.status !== undefined) updates.status = params.input.status;

  if (Object.keys(updates).length === 0) {
    return existing;
  }

  const { data, error } = await params.supabase
    .from("departments")
    .update(updates)
    .eq("college_id", params.tenant.collegeId)
    .eq("id", params.departmentId)
    .select("id, college_id, name, slug, description, head_user_id, status, created_at, updated_at")
    .single();

  if (error || !data) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to update department.",
      status: 500,
    });
  }

  const updated = mapDepartment(data as Record<string, unknown>);

  if (params.input.headUserId !== undefined) {
    await syncDepartmentHeadRole({
      supabase: params.supabase,
      collegeId: params.tenant.collegeId,
      departmentId: updated.id,
      previousHeadUserId: existing.headUserId,
      nextHeadUserId: updated.headUserId,
      grantedBy: params.tenant.userId,
    });
  }

  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: params.input.status === "archived" ? "department.archived" : "department.updated",
    targetType: "department",
    targetId: updated.id,
    requestId: params.requestId,
    metadataSafe: {
      status: updated.status,
      headChanged: params.input.headUserId !== undefined,
    },
  });

  return updated;
}

export async function listAcademicTerms(params: {
  supabase: SupabaseClient;
  collegeId: string;
}): Promise<AcademicTermRecord[]> {
  const { data, error } = await params.supabase
    .from("academic_terms")
    .select("id, college_id, name, starts_on, ends_on, status, created_at")
    .eq("college_id", params.collegeId)
    .order("starts_on", { ascending: false });

  if (error) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to load academic terms.",
      status: 500,
    });
  }

  return (data ?? []).map((row) => ({
    id: row.id as string,
    collegeId: row.college_id as string,
    name: row.name as string,
    startsOn: row.starts_on as string,
    endsOn: row.ends_on as string,
    status: row.status as string,
    createdAt: row.created_at as string,
  }));
}

export async function createAcademicTerm(params: {
  supabase: SupabaseClient;
  tenant: TenantContext;
  requestId: string;
  input: {
    name: string;
    startsOn: string;
    endsOn: string;
    status: "upcoming" | "active" | "archived";
  };
}): Promise<AcademicTermRecord> {
  const { data, error } = await params.supabase
    .from("academic_terms")
    .insert({
      college_id: params.tenant.collegeId,
      name: params.input.name,
      starts_on: params.input.startsOn,
      ends_on: params.input.endsOn,
      status: params.input.status,
    })
    .select("id, college_id, name, starts_on, ends_on, status, created_at")
    .single();

  if (error || !data) {
    if (error?.code === "23505") {
      throw new ApiError({
        code: "CONFLICT",
        message: "An academic term with this name already exists.",
        status: 409,
      });
    }
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to create academic term.",
      status: 500,
    });
  }

  await recordAuditLog({
    supabase: params.supabase,
    collegeId: params.tenant.collegeId,
    actorId: params.tenant.userId,
    action: "academic_term.created",
    targetType: "academic_term",
    targetId: data.id as string,
    requestId: params.requestId,
    metadataSafe: { name: data.name as string },
  });

  return {
    id: data.id as string,
    collegeId: data.college_id as string,
    name: data.name as string,
    startsOn: data.starts_on as string,
    endsOn: data.ends_on as string,
    status: data.status as string,
    createdAt: data.created_at as string,
  };
}
