import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient, User } from "@supabase/supabase-js";

vi.mock("server-only", () => ({}));

import { ApiError } from "@/lib/http/errors";
import type { TenantContext } from "@/modules/authorization/service";
import { createDepartment } from "@/modules/departments/service";
import { mutateScopedRoleAssignment } from "@/modules/tenancy/admin-service";

const COLLEGE_A_ID = "11111111-1111-4111-8111-111111111111";
const COLLEGE_B_ID = "22222222-2222-4222-8222-222222222222";

const adminTenantA: TenantContext = {
  userId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  email: "admin.a@alpha.edu.test",
  collegeId: COLLEGE_A_ID,
  collegeSlug: "alpha-tech-demo",
  collegeName: "Alpha Tech",
  collegeStatus: "verified",
  membershipId: "mem-admin-a",
  membershipType: "admin",
  membershipStatus: "active",
  grants: [
    {
      roleName: "college_admin",
      scopeType: "college",
      scopeId: null,
      permissions: [
        "college.read",
        "college.update",
        "department.read",
        "department.manage",
        "college.membership.read",
        "college.role.assign",
        "college.audit.read",
      ],
      revokedAt: null,
    },
  ],
};

function makeFakeUser(id: string, email: string): User {
  return {
    id,
    email,
    app_metadata: {},
    user_metadata: {},
    aud: "authenticated",
    created_at: "2026-12-01T00:00:00Z",
  };
}

describe("Phase 2 admin authorization & cross-tenant rejection", () => {
  it("rejects assigning a non-member or College B user as department head in College A", async () => {
    const queriedCollegeIds: string[] = [];
    const fakeSupabase = {
      from: () => ({
        select: () => ({
          eq: (_col: string, val: string) => {
            queriedCollegeIds.push(val);
            return {
              eq: () => ({
                eq: () => ({
                  maybeSingle: async () => ({ data: null, error: null }),
                }),
              }),
            };
          },
        }),
      }),
    } as unknown as SupabaseClient;

    await expect(
      createDepartment({
        supabase: fakeSupabase,
        tenant: adminTenantA,
        requestId: "req-dept-1",
        input: {
          name: "Physics",
          slug: "physics",
          description: "Physics dept",
          headUserId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        },
      })
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
      status: 422,
    });

    expect(queriedCollegeIds).toEqual([COLLEGE_A_ID]);
    expect(queriedCollegeIds).not.toContain(COLLEGE_B_ID);
  });

  it("rejects granting a College A role to a user who is not an active member of College A", async () => {
    const fakeSupabase = {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;

    await expect(
      mutateScopedRoleAssignment({
        supabase: fakeSupabase,
        tenant: adminTenantA,
        requestId: "req-role-1",
        input: {
          action: "grant",
          userId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
          roleName: "faculty",
          scopeType: "college",
          scopeId: null,
        },
      })
    ).rejects.toBeInstanceOf(ApiError);
  });

  it("returns 403 FORBIDDEN when a student calls admin endpoints", async () => {
    vi.doMock("@/lib/env", () => ({
      isSupabaseConfigured: () => true,
      getPublicEnv: () => ({
        NEXT_PUBLIC_APP_NAME: "CAMPUSLY",
        NEXT_PUBLIC_APP_URL: "http://localhost:3000",
        NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-key-placeholder-1234567890",
      }),
    }));

    vi.doMock("@/lib/supabase/server", () => ({
      createSupabaseServerClient: async () => ({
        auth: {
          getUser: async () => ({
            data: { user: makeFakeUser("student-a", "student.a@alpha.edu.test") },
            error: null,
          }),
        },
        from: (table: string) => {
          if (table === "college_memberships") {
            return {
              select: () => ({
                eq: async () => ({
                  data: [
                    {
                      id: "mem-student-a",
                      college_id: COLLEGE_A_ID,
                      membership_type: "student",
                      status: "active",
                      colleges: {
                        id: COLLEGE_A_ID,
                        name: "Alpha Tech",
                        slug: "alpha-tech-demo",
                        status: "verified",
                      },
                    },
                  ],
                  error: null,
                }),
              }),
            };
          }
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  is: async () => ({
                    data: [
                      {
                        scope_type: "college",
                        scope_id: null,
                        revoked_at: null,
                        roles: {
                          name: "student",
                          role_permissions: [
                            { permissions: { permission_key: "college.read" } },
                            { permissions: { permission_key: "department.read" } },
                          ],
                        },
                      },
                    ],
                    error: null,
                  }),
                }),
              }),
            }),
          };
        },
      }),
    }));

    const { NextRequest } = await import("next/server");
    const collegeRoute = await import("@/app/api/v1/college/route");
    const departmentsRoute = await import("@/app/api/v1/departments/route");
    const membersRoute = await import("@/app/api/v1/admin/members/route");
    const auditRoute = await import("@/app/api/v1/admin/audit-logs/route");

    const patchCollegeRes = await collegeRoute.PATCH(
      new NextRequest("http://localhost:3000/api/v1/college", {
        method: "PATCH",
        body: JSON.stringify({ name: "Tampered" }),
      })
    );
    expect(patchCollegeRes.status).toBe(403);

    const postDeptRes = await departmentsRoute.POST(
      new NextRequest("http://localhost:3000/api/v1/departments", {
        method: "POST",
        body: JSON.stringify({ name: "Unauthorized", slug: "unauth", description: "" }),
      })
    );
    expect(postDeptRes.status).toBe(403);

    const getMembersRes = await membersRoute.GET(
      new NextRequest("http://localhost:3000/api/v1/admin/members")
    );
    expect(getMembersRes.status).toBe(403);

    const getAuditRes = await auditRoute.GET(
      new NextRequest("http://localhost:3000/api/v1/admin/audit-logs")
    );
    expect(getAuditRes.status).toBe(403);

    vi.resetModules();
  });
});
