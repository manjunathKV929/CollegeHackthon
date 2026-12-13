export const PERMISSION_KEYS = [
  "platform.college.verify",
  "college.read",
  "college.update",
  "college.domain.manage",
  "college.membership.read",
  "college.membership.decide",
  "college.invitation.create",
  "college.role.assign",
  "college.audit.read",
  "department.read",
  "department.manage",
  "club.read",
  "club.propose",
  "club.approve",
  "club.update",
  "club.member.manage",
  "event.read",
  "event.create",
  "event.approve",
  "event.publish",
  "event.register",
  "event.checkin",
  "social.post.read",
  "social.post.create",
  "social.comment.create",
  "social.moderate",
  "opportunity.read",
  "opportunity.create",
  "opportunity.approve",
  "announcement.read",
  "announcement.create",
] as const;

export type PermissionKey = (typeof PERMISSION_KEYS)[number];

export type ScopeType = "college" | "department" | "club" | "event";

export type MembershipStatus = "pending" | "active" | "suspended" | "revoked" | "rejected";
export type CollegeStatus = "pending" | "verified" | "suspended" | "rejected";

export interface ScopedRoleGrant {
  roleName: string;
  scopeType: ScopeType;
  scopeId: string | null;
  permissions: readonly string[];
  revokedAt: string | null;
}

export interface TargetScope {
  scopeType: ScopeType;
  scopeId?: string | null;
}

/**
 * Pure deny-by-default authorization evaluator.
 * Requires active membership in a verified college plus a matching unrevoked grant.
 */
export function hasGrantedPermission(params: {
  membershipStatus: MembershipStatus;
  collegeStatus: CollegeStatus;
  grants: readonly ScopedRoleGrant[];
  permission: PermissionKey;
  targetScope?: TargetScope;
}): boolean {
  if (params.membershipStatus !== "active" || params.collegeStatus !== "verified") {
    return false;
  }

  for (const grant of params.grants) {
    if (grant.revokedAt !== null) {
      continue;
    }
    if (!grant.permissions.includes(params.permission)) {
      continue;
    }

    if (!params.targetScope) {
      return true;
    }

    if (grant.scopeType === "college") {
      return true;
    }

    if (
      grant.scopeType === params.targetScope.scopeType &&
      (!params.targetScope.scopeId || grant.scopeId === params.targetScope.scopeId)
    ) {
      return true;
    }
  }

  return false;
}
