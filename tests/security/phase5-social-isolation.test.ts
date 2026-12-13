import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient, User } from "@supabase/supabase-js";

vi.mock("server-only", () => ({}));

import type { TenantContext } from "@/modules/authorization/service";
import { blockUser, createPost, followUser, getCampusUserProfile } from "@/modules/social/service";

const COLLEGE_A_ID = "11111111-1111-4111-8111-111111111111";
const COLLEGE_B_ID = "22222222-2222-4222-8222-222222222222";
const USER_A_1 = "11111111-aaaa-4111-8111-111111111111";
const USER_A_2 = "11111111-bbbb-4111-8111-111111111111";

const studentTenantA: TenantContext = {
  userId: USER_A_1,
  email: "student.a1@alpha.edu.test",
  collegeId: COLLEGE_A_ID,
  collegeSlug: "alpha-tech-demo",
  collegeName: "Alpha Tech",
  collegeStatus: "verified",
  membershipId: "mem-a1",
  membershipType: "student",
  membershipStatus: "active",
  grants: [
    {
      roleName: "student",
      scopeType: "college",
      scopeId: null,
      permissions: ["social.post.read", "social.post.create", "social.comment.create"],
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

describe("Phase 5 social privacy, block, and tenant isolation", () => {
  it("prevents self-follow and self-block", async () => {
    const fakeSupabase = {} as SupabaseClient;

    await expect(
      followUser({ supabase: fakeSupabase, tenant: studentTenantA, targetUserId: USER_A_1 })
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR", status: 422 });

    await expect(
      blockUser({ supabase: fakeSupabase, tenant: studentTenantA, targetUserId: USER_A_1 })
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR", status: 422 });
  });

  it("blocks viewing a profile when a block exists or profile visibility is private/followers_only", async () => {
    const blockedSupabase = {
      from: (table: string) => {
        if (table === "blocks") {
          return {
            select: () => ({
              eq: () => ({
                or: () => ({
                  limit: async () => ({ data: [{ id: "block-1" }], error: null }),
                }),
              }),
            }),
          };
        }
        return {};
      },
    } as unknown as SupabaseClient;

    await expect(
      getCampusUserProfile({
        supabase: blockedSupabase,
        tenant: studentTenantA,
        targetUserId: USER_A_2,
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    const followersOnlySupabase = {
      from: (table: string) => {
        if (table === "blocks") {
          return {
            select: () => ({
              eq: () => ({
                or: () => ({
                  limit: async () => ({ data: [], error: null }),
                }),
              }),
            }),
          };
        }
        if (table === "college_memberships") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({
                      data: { user_id: USER_A_2, program: "B.Tech", academic_year: "2027" },
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
          };
        }
        if (table === "profiles") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: {
                    id: USER_A_2,
                    display_name: "Student A2",
                    bio: "",
                    skills: [],
                    interests: [],
                    profile_visibility: "followers_only",
                    require_follow_approval: true,
                    show_academic_info: false,
                    show_clubs_and_events: false,
                  },
                  error: null,
                }),
              }),
            }),
          };
        }
        if (table === "follows") {
          return {
            select: () => ({
              eq: () => ({
                eq: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({ data: null, error: null }),
                  }),
                }),
              }),
            }),
          };
        }
        return {};
      },
    } as unknown as SupabaseClient;

    await expect(
      getCampusUserProfile({
        supabase: followersOnlySupabase,
        tenant: studentTenantA,
        targetUserId: USER_A_2,
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
  });

  it("rejects attaching a College B storage path to a College A post", async () => {
    const fakeSupabase = {} as SupabaseClient;

    await expect(
      createPost({
        supabase: fakeSupabase,
        tenant: studentTenantA,
        input: {
          postType: "photo",
          body: "Cross-tenant media attempt",
          visibility: "campus",
          media: [
            {
              objectPath: `${COLLEGE_B_ID}/attachments/${USER_A_1}/file.png`,
              mediaType: "image/png",
              sizeBytes: 1024,
            },
          ],
        },
      })
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
  });

  it("rejects ordinary students from reading or deciding moderation reports", async () => {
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
            data: { user: makeFakeUser(USER_A_1, "student.a1@alpha.edu.test") },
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
                      id: "mem-a1",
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
                            { permissions: { permission_key: "social.post.read" } },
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
    const reportsRoute = await import("@/app/api/v1/moderation/reports/route");
    const res = await reportsRoute.GET(
      new NextRequest("http://localhost:3000/api/v1/moderation/reports")
    );
    expect(res.status).toBe(403);

    vi.resetModules();
  });
});
