import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient, User } from "@supabase/supabase-js";

vi.mock("server-only", () => ({}));

import { ApiError } from "@/lib/http/errors";
import {
  assertCollegePermission,
  resolveActiveTenantContext,
} from "@/modules/authorization/service";
import { decideCollegeMembership } from "@/modules/tenancy/service";

const COLLEGE_A_ID = "11111111-1111-4111-8111-111111111111";
const COLLEGE_B_ID = "22222222-2222-4222-8222-222222222222";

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

describe("Two-tenant server authorization & isolation", () => {
  it("rejects header slug spoofing into College B by a College A member", async () => {
    const fakeSupabase = {
      from: (table: string) => {
        if (table === "college_memberships") {
          return {
            select: () => ({
              eq: async () => ({
                data: [
                  {
                    id: "mem-a-1",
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
                is: async () => ({ data: [], error: null }),
              }),
            }),
          }),
        };
      },
    } as unknown as SupabaseClient;

    await expect(
      resolveActiveTenantContext({
        supabase: fakeSupabase,
        user: makeFakeUser("user-a", "student.a@alpha.edu.test"),
        requestedCollegeSlug: "beta-eng-demo",
      })
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      status: 403,
    });
  });

  it("denies pending, suspended, or revoked College A members from resolving active context", async () => {
    for (const status of ["pending", "suspended", "revoked"] as const) {
      const fakeSupabase = {
        from: () => ({
          select: () => ({
            eq: async () => ({
              data: [
                {
                  id: "mem-a-pending",
                  college_id: COLLEGE_A_ID,
                  membership_type: "student",
                  status,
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
        }),
      } as unknown as SupabaseClient;

      await expect(
        resolveActiveTenantContext({
          supabase: fakeSupabase,
          user: makeFakeUser("user-a", "pending.a@alpha.edu.test"),
        })
      ).rejects.toBeInstanceOf(ApiError);
    }
  });

  it("prevents College A admin from approving/deciding a College B membership ID", async () => {
    const eqCollegeIdCaptured: string[] = [];
    const fakeSupabase = {
      from: (table: string) => {
        if (table === "college_memberships") {
          return {
            select: () => ({
              eq: () => ({
                eq: (_col: string, val: string) => {
                  eqCollegeIdCaptured.push(val);
                  return {
                    maybeSingle: async () => ({ data: null, error: null }),
                  };
                },
              }),
            }),
          };
        }
        return {};
      },
    } as unknown as SupabaseClient;

    await expect(
      decideCollegeMembership({
        supabase: fakeSupabase,
        tenant: {
          userId: "admin-a",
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
              permissions: ["college.membership.decide"],
              revokedAt: null,
            },
          ],
        },
        membershipId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", // belongs to College B
        decision: "approve",
        requestId: "req-isolation-1",
      })
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      status: 404,
    });

    // Verify query strictly filtered by College A's resolved tenant ID, never College B
    expect(eqCollegeIdCaptured).toEqual([COLLEGE_A_ID]);
    expect(eqCollegeIdCaptured).not.toContain(COLLEGE_B_ID);
  });

  it("denies student role from performing admin membership decisions", () => {
    const studentTenant = {
      userId: "student-a",
      email: "student.a@alpha.edu.test",
      collegeId: COLLEGE_A_ID,
      collegeSlug: "alpha-tech-demo",
      collegeName: "Alpha Tech",
      collegeStatus: "verified" as const,
      membershipId: "mem-student-a",
      membershipType: "student",
      membershipStatus: "active" as const,
      grants: [
        {
          roleName: "student",
          scopeType: "college" as const,
          scopeId: null,
          permissions: ["college.read", "event.read"],
          revokedAt: null,
        },
      ],
    };

    expect(() =>
      assertCollegePermission(studentTenant, "college.membership.decide", { scopeType: "college" })
    ).toThrowError(ApiError);
  });
});

describe("Storage signed-url route cross-tenant rejection", () => {
  it("rejects a College A member requesting a College B object path", async () => {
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
            data: { user: makeFakeUser("user-a", "student.a@alpha.edu.test") },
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
                      id: "mem-a",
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
                  is: async () => ({ data: [], error: null }),
                }),
              }),
            }),
          };
        },
      }),
    }));

    const { NextRequest } = await import("next/server");
    const { GET } = await import("@/app/api/v1/storage/signed-url/route");

    const req = new NextRequest(
      `http://localhost:3000/api/v1/storage/signed-url?path=${COLLEGE_B_ID}/avatars/user-b/secret.png`
    );

    const response = await GET(req);
    const body = (await response.json()) as { error: { code: string } };

    expect(response.status).toBe(403);
    expect(body.error.code).toBe("FORBIDDEN");

    vi.resetModules();
  });
});
