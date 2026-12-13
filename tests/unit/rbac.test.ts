import { describe, expect, it } from "vitest";
import { hasGrantedPermission, type ScopedRoleGrant } from "@/modules/authorization/permissions";

const studentGrant: ScopedRoleGrant = {
  roleName: "student",
  scopeType: "college",
  scopeId: null,
  permissions: ["college.read", "event.read", "event.register", "social.post.create"],
  revokedAt: null,
};

const clubPresidentGrant: ScopedRoleGrant = {
  roleName: "club_president",
  scopeType: "club",
  scopeId: "club-alpha-1",
  permissions: ["club.update", "club.member.manage"],
  revokedAt: null,
};

describe("hasGrantedPermission", () => {
  it("denies access by default when grants are empty", () => {
    expect(
      hasGrantedPermission({
        membershipStatus: "active",
        collegeStatus: "verified",
        grants: [],
        permission: "college.read",
      })
    ).toBe(false);
  });

  it("denies pending, suspended, and revoked memberships", () => {
    for (const membershipStatus of ["pending", "suspended", "revoked", "rejected"] as const) {
      expect(
        hasGrantedPermission({
          membershipStatus,
          collegeStatus: "verified",
          grants: [studentGrant],
          permission: "college.read",
        })
      ).toBe(false);
    }
  });

  it("denies access when college is not verified", () => {
    for (const collegeStatus of ["pending", "suspended", "rejected"] as const) {
      expect(
        hasGrantedPermission({
          membershipStatus: "active",
          collegeStatus,
          grants: [studentGrant],
          permission: "college.read",
        })
      ).toBe(false);
    }
  });

  it("ignores revoked role grants", () => {
    expect(
      hasGrantedPermission({
        membershipStatus: "active",
        collegeStatus: "verified",
        grants: [{ ...studentGrant, revokedAt: "2026-12-01T00:00:00Z" }],
        permission: "college.read",
      })
    ).toBe(false);
  });

  it("enforces resource scope boundaries for club-scoped roles", () => {
    expect(
      hasGrantedPermission({
        membershipStatus: "active",
        collegeStatus: "verified",
        grants: [clubPresidentGrant],
        permission: "club.update",
        targetScope: { scopeType: "club", scopeId: "club-alpha-1" },
      })
    ).toBe(true);

    expect(
      hasGrantedPermission({
        membershipStatus: "active",
        collegeStatus: "verified",
        grants: [clubPresidentGrant],
        permission: "club.update",
        targetScope: { scopeType: "club", scopeId: "club-beta-2" },
      })
    ).toBe(false);
  });
});
