import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient, User } from "@supabase/supabase-js";

vi.mock("server-only", () => ({}));

import type { TenantContext } from "@/modules/authorization/service";
import { markNotificationRead } from "@/modules/notifications/service";
import { listAnnouncements, listOpportunities } from "@/modules/opportunities/service";

const COLLEGE_A_ID = "11111111-1111-4111-8111-111111111111";
const DEPT_A1 = "11111111-aaaa-4111-8111-111111111101";
const DEPT_A2 = "11111111-aaaa-4111-8111-111111111102";
const USER_STUDENT_A = "11111111-bbbb-4111-8111-111111111111";

const studentTenantA: TenantContext = {
  userId: USER_STUDENT_A,
  email: "student.a@alpha.edu.test",
  collegeId: COLLEGE_A_ID,
  collegeSlug: "alpha-tech-demo",
  collegeName: "Alpha Tech",
  collegeStatus: "verified",
  membershipId: "mem-student-a",
  membershipType: "student",
  membershipStatus: "active",
  grants: [
    {
      roleName: "student",
      scopeType: "college",
      scopeId: null,
      permissions: ["opportunity.read", "announcement.read"],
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

describe("Phase 6 audience scope, expiration, and notification isolation", () => {
  it("runs server-side expiration and excludes expired opportunities from student view", async () => {
    const rpcCalls: string[] = [];
    const pastIso = new Date(Date.now() - 86_400_000).toISOString();
    const futureIso = new Date(Date.now() + 86_400_000).toISOString();

    const fakeSupabase = {
      rpc: async (fnName: string) => {
        rpcCalls.push(fnName);
        return { data: 1, error: null };
      },
      from: () => ({
        select: () => ({
          eq: () => ({
            order: () => ({
              order: () => ({
                limit: () => ({
                  eq: async () => ({
                    data: [
                      {
                        id: "opp-expired",
                        college_id: COLLEGE_A_ID,
                        created_by: "faculty-1",
                        title: "Expired Hackathon",
                        opportunity_type: "hackathon",
                        organizer: "Org",
                        description: "",
                        source_url: "https://example.org/expired",
                        registration_url: null,
                        location_mode: "online",
                        starts_at: null,
                        deadline_at: pastIso,
                        eligibility: "all_students",
                        verification_state: "verified",
                        status: "published",
                        review_note: null,
                        created_at: "2026-12-01T00:00:00Z",
                        updated_at: "2026-12-01T00:00:00Z",
                      },
                      {
                        id: "opp-active",
                        college_id: COLLEGE_A_ID,
                        created_by: "faculty-1",
                        title: "Active Internship",
                        opportunity_type: "internship",
                        organizer: "Org",
                        description: "",
                        source_url: "https://example.org/active",
                        registration_url: null,
                        location_mode: "online",
                        starts_at: null,
                        deadline_at: futureIso,
                        eligibility: "all_students",
                        verification_state: "verified",
                        status: "published",
                        review_note: null,
                        created_at: "2026-12-02T00:00:00Z",
                        updated_at: "2026-12-02T00:00:00Z",
                      },
                    ],
                    error: null,
                  }),
                }),
              }),
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;

    const result = await listOpportunities({
      supabase: fakeSupabase,
      tenant: studentTenantA,
      limit: 20,
      cursor: null,
    });

    expect(rpcCalls).toEqual(["expire_due_opportunities"]);
    expect(result.items.map((i) => i.id)).toEqual(["opp-active"]);
  });

  it("enforces audience_scope and department_id on announcements", async () => {
    const fakeSupabase = {
      from: (table: string) => {
        if (table === "announcements") {
          return {
            select: () => ({
              eq: () => ({
                order: () => ({
                  order: () => ({
                    limit: () => ({
                      eq: async () => ({
                        data: [
                          {
                            id: "ann-college",
                            college_id: COLLEGE_A_ID,
                            department_id: null,
                            created_by: "faculty-1",
                            title: "College Notice",
                            body: "All members",
                            audience_scope: "college",
                            status: "published",
                            published_at: "2026-12-10T00:00:00Z",
                            created_at: "2026-12-10T00:00:00Z",
                          },
                          {
                            id: "ann-faculty",
                            college_id: COLLEGE_A_ID,
                            department_id: null,
                            created_by: "faculty-1",
                            title: "Faculty Only",
                            body: "Faculty meeting",
                            audience_scope: "faculty_only",
                            status: "published",
                            published_at: "2026-12-10T00:00:00Z",
                            created_at: "2026-12-10T00:00:00Z",
                          },
                          {
                            id: "ann-dept2",
                            college_id: COLLEGE_A_ID,
                            department_id: DEPT_A2,
                            created_by: "faculty-1",
                            title: "Dept 2 Notice",
                            body: "Dept 2 only",
                            audience_scope: "department",
                            status: "published",
                            published_at: "2026-12-10T00:00:00Z",
                            created_at: "2026-12-10T00:00:00Z",
                          },
                          {
                            id: "ann-dept1",
                            college_id: COLLEGE_A_ID,
                            department_id: DEPT_A1,
                            created_by: "faculty-1",
                            title: "Dept 1 Notice",
                            body: "Dept 1 only",
                            audience_scope: "department",
                            status: "published",
                            published_at: "2026-12-10T00:00:00Z",
                            created_at: "2026-12-10T00:00:00Z",
                          },
                        ],
                        error: null,
                      }),
                    }),
                  }),
                }),
              }),
            }),
          };
        }
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { department_id: DEPT_A1 },
                  error: null,
                }),
              }),
            }),
          }),
        };
      },
    } as unknown as SupabaseClient;

    const result = await listAnnouncements({
      supabase: fakeSupabase,
      tenant: studentTenantA,
      limit: 20,
      cursor: null,
    });

    expect(result.items.map((i) => i.id)).toEqual(["ann-college", "ann-dept1"]);
  });

  it("scopes notification mark-read strictly to caller user_id and college_id", async () => {
    const eqArgs: Array<[string, string]> = [];
    const fakeSupabase = {
      from: () => ({
        update: () => ({
          eq: (col: string, val: string) => {
            eqArgs.push([col, val]);
            return {
              eq: (col2: string, val2: string) => {
                eqArgs.push([col2, val2]);
                return {
                  eq: () => ({
                    select: () => ({
                      maybeSingle: async () => ({ data: null, error: null }),
                    }),
                  }),
                };
              },
            };
          },
        }),
      }),
    } as unknown as SupabaseClient;

    await expect(
      markNotificationRead({
        supabase: fakeSupabase,
        tenant: studentTenantA,
        notificationId: "99999999-9999-4999-8999-999999999999",
      })
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    expect(eqArgs).toContainEqual(["college_id", COLLEGE_A_ID]);
    expect(eqArgs).toContainEqual(["user_id", USER_STUDENT_A]);
  });

  it("denies students and non-reviewers from creating or approving opportunities via API", async () => {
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
            data: { user: makeFakeUser(USER_STUDENT_A, "student.a@alpha.edu.test") },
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
                            { permissions: { permission_key: "opportunity.read" } },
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
    const oppRoute = await import("@/app/api/v1/opportunities/route");
    const decisionRoute = await import("@/app/api/v1/opportunities/[id]/decision/route");

    const createRes = await oppRoute.POST(
      new NextRequest("http://localhost:3000/api/v1/opportunities", {
        method: "POST",
        body: JSON.stringify({
          title: "Unauthorized Opp",
          opportunityType: "hackathon",
          organizer: "Org",
          sourceUrl: "https://example.org",
        }),
      })
    );
    expect(createRes.status).toBe(403);

    const approveRes = await decisionRoute.POST(
      new NextRequest(
        "http://localhost:3000/api/v1/opportunities/11111111-1111-4111-8111-111111111111/decision",
        {
          method: "POST",
          body: JSON.stringify({ decision: "approve" }),
        }
      ),
      { params: Promise.resolve({ id: "11111111-1111-4111-8111-111111111111" }) }
    );
    expect(approveRes.status).toBe(403);

    vi.resetModules();
  });
});
