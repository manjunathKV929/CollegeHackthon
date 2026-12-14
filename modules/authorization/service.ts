import "server-only";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { isSupabaseAdminConfigured } from "@/lib/env.server";
import { ApiError } from "@/lib/http/errors";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  hasGrantedPermission,
  type CollegeStatus,
  type MembershipStatus,
  type PermissionKey,
  type ScopedRoleGrant,
  type ScopeType,
  type TargetScope,
} from "@/modules/authorization/permissions";

export interface TenantContext {
  userId: string;
  email: string | null;
  collegeId: string;
  collegeSlug: string;
  collegeName: string;
  collegeStatus: CollegeStatus;
  membershipId: string;
  membershipType: string;
  membershipStatus: MembershipStatus;
  grants: ScopedRoleGrant[];
}

interface RawMembershipRow {
  id: string;
  college_id: string;
  membership_type: string;
  status: MembershipStatus;
  colleges:
    | {
        id: string;
        name: string;
        slug: string;
        status: CollegeStatus;
      }
    | Array<{
        id: string;
        name: string;
        slug: string;
        status: CollegeStatus;
      }>
    | null;
}

interface RawAssignmentRow {
  scope_type: ScopeType;
  scope_id: string | null;
  revoked_at: string | null;
  roles:
    | {
        name: string;
        role_permissions: Array<{
          permissions: { permission_key: string } | Array<{ permission_key: string }> | null;
        }>;
      }
    | Array<{
        name: string;
        role_permissions: Array<{
          permissions: { permission_key: string } | Array<{ permission_key: string }> | null;
        }>;
      }>
    | null;
}

function unwrapOne<T>(value: T | T[] | null | undefined): T | null {
  if (!value) return null;
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

export async function requireAuthenticatedUser(supabase: SupabaseClient): Promise<User> {
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    throw new ApiError({
      code: "UNAUTHORIZED",
      message: "Authentication is required.",
      status: 401,
    });
  }

  return user;
}

/**
 * Resolves the caller's active verified college membership from the database.
 * Optional `requestedCollegeSlug` is only treated as a selector among the caller's
 * own verified active memberships — never as authority.
 */
export async function resolveActiveTenantContext(params: {
  supabase: SupabaseClient;
  user: User;
  requestedCollegeSlug?: string | null;
}): Promise<TenantContext> {
  const { data: memberships, error: memError } = await params.supabase
    .from("college_memberships")
    .select("id, college_id, membership_type, status, colleges(id, name, slug, status)")
    .eq("user_id", params.user.id);

  if (memError) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to resolve college membership.",
      status: 500,
    });
  }

  const rows = (memberships ?? []) as RawMembershipRow[];
  const activeRows = rows.filter((row) => {
    const college = unwrapOne(row.colleges);
    return row.status === "active" && college?.status === "verified";
  });

  if (activeRows.length === 0) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "An active verified college membership is required.",
      status: 403,
    });
  }

  const selected = params.requestedCollegeSlug
    ? activeRows.find((row) => unwrapOne(row.colleges)?.slug === params.requestedCollegeSlug)
    : activeRows[0];

  if (!selected) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "You do not have active access to the requested college.",
      status: 403,
    });
  }

  const college = unwrapOne(selected.colleges);
  if (!college) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "College context could not be verified.",
      status: 403,
    });
  }

  const { data: assignments, error: roleError } = await params.supabase
    .from("user_role_assignments")
    .select(
      "scope_type, scope_id, revoked_at, roles(name, role_permissions(permissions(permission_key)))"
    )
    .eq("college_id", college.id)
    .eq("user_id", params.user.id)
    .is("revoked_at", null);

  if (roleError) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to resolve role permissions.",
      status: 500,
    });
  }

  const grants: ScopedRoleGrant[] = ((assignments ?? []) as RawAssignmentRow[]).map((row) => {
    const role = unwrapOne(row.roles);
    const permissionKeys: string[] = [];
    for (const rp of role?.role_permissions ?? []) {
      const perm = unwrapOne(rp.permissions);
      if (perm?.permission_key) {
        permissionKeys.push(perm.permission_key);
      }
    }

    return {
      roleName: role?.name ?? "unknown",
      scopeType: row.scope_type,
      scopeId: row.scope_id,
      permissions: permissionKeys,
      revokedAt: row.revoked_at,
    };
  });

  return {
    userId: params.user.id,
    email: params.user.email ?? null,
    collegeId: college.id,
    collegeSlug: college.slug,
    collegeName: college.name,
    collegeStatus: college.status,
    membershipId: selected.id,
    membershipType: selected.membership_type,
    membershipStatus: selected.status,
    grants,
  };
}

export function assertCollegePermission(
  context: TenantContext,
  permission: PermissionKey,
  targetScope?: TargetScope
): void {
  const allowed = hasGrantedPermission({
    membershipStatus: context.membershipStatus,
    collegeStatus: context.collegeStatus,
    grants: context.grants,
    permission,
    targetScope,
  });

  if (!allowed) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "You do not have permission to perform this action.",
      status: 403,
    });
  }
}

export async function requirePlatformOperator(supabase: SupabaseClient, user: User): Promise<void> {
  const { data, error } = await supabase
    .from("platform_operators")
    .select("user_id, status")
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();

  if (error || !data) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "Platform operator privileges are required.",
      status: 403,
    });
  }
}

export async function recordAuditLog(params: {
  supabase: SupabaseClient;
  collegeId: string | null;
  actorId: string;
  action: string;
  targetType: string;
  targetId: string;
  requestId: string;
  metadataSafe?: Record<string, string | number | boolean | null>;
}): Promise<void> {
  // Write audit records via privileged service role in live environments because direct
  // authenticated INSERTs on audit_logs are locked down by RLS.
  const writer = isSupabaseAdminConfigured() ? createSupabaseAdminClient() : params.supabase;
  const { error } = await writer.from("audit_logs").insert({
    college_id: params.collegeId,
    actor_id: params.actorId,
    action: params.action,
    target_type: params.targetType,
    target_id: params.targetId,
    request_id: params.requestId,
    metadata_safe: params.metadataSafe ?? {},
  });

  if (error) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Unable to record audit event.",
      status: 500,
    });
  }
}
