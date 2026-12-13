import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient, User } from "@supabase/supabase-js";

vi.mock("server-only", () => ({}));

import { ApiError } from "@/lib/http/errors";
import type { TenantContext } from "@/modules/authorization/service";
import { assignClubRole, requestClubMembership, updateClubProfile } from "@/modules/clubs/service";

const COLLEGE_A_ID = "11111111-1111-4111-8111-111111111111";
const CLUB_A_ID = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";
const CLUB_B_ID = "bbbbbbbb-2222-4222-8222-bbbbbbbbbbbb";

function makeClubOfficerTenant(): TenantContext {
  return {
    userId: "officer-a-1",
    email: "officer@alpha.edu.test",
    collegeId: COLLEGE_A_ID,
    collegeSlug: "alpha-tech-demo",
    collegeName: "Alpha Tech",
    collegeStatus: "verified",
    membershipId: "mem-officer-a",
    membershipType: "student",
    membershipStatus: "active",
    grants: [
      {
        roleName: "club_officer",
        scopeType: "club",
        scopeId: CLUB_A_ID,
        permissions: ["club.read", "club.member.manage"],
        revokedAt: null,
      },
    ],
  };
}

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

describe("Phase 3 club permission & cross-tenant isolation", () => {
  it("prevents club officer from granting president role (president/admin-only)", async () => {
    const fakeSupabase = {} as SupabaseClient;

    await expect(
      assignClubRole({
        supabase: fakeSupabase,
        tenant: makeClubOfficerTenant(),
        clubId: CLUB_A_ID,
        targetUserId: "student-2",
        action: "grant",
        roleKey: "president",
        handover: true,
        requestId: "req-club-role-1",
      })
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      status: 403,
    });
  });

  it("prevents club officer from updating club profile without club.update", async () => {
    const fakeSupabase = {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: CLUB_A_ID, status: "approved", created_by: "someone-else" },
                error: null,
              }),
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;

    await expect(
      updateClubProfile({
        supabase: fakeSupabase,
        tenant: makeClubOfficerTenant(),
        clubId: CLUB_A_ID,
        requestId: "req-club-upd-1",
        input: { name: "Tampered Club" },
      })
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      status: 403,
    });
  });

  it("rejects modifying an archived club", async () => {
    const presidentTenant: TenantContext = {
      ...makeClubOfficerTenant(),
      grants: [
        {
          roleName: "club_president",
          scopeType: "club",
          scopeId: CLUB_A_ID,
          permissions: ["club.read", "club.update", "club.member.manage"],
          revokedAt: null,
        },
      ],
    };

    const fakeSupabase = {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: CLUB_A_ID, status: "archived", created_by: "officer-a-1" },
                error: null,
              }),
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;

    await expect(
      updateClubProfile({
        supabase: fakeSupabase,
        tenant: presidentTenant,
        clubId: CLUB_A_ID,
        requestId: "req-club-arch-1",
        input: { name: "Reactivate Attempt" },
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      status: 409,
    });
  });

  it("queries only caller's college_id when requesting membership for a foreign club ID", async () => {
    const queriedCollegeIds: string[] = [];
    const fakeSupabase = {
      from: () => ({
        select: () => ({
          eq: (_col: string, val: string) => {
            queriedCollegeIds.push(val);
            return {
              eq: () => ({
                maybeSingle: async () => ({ data: null, error: null }),
              }),
            };
          },
        }),
      }),
    } as unknown as SupabaseClient;

    await expect(
      requestClubMembership({
        supabase: fakeSupabase,
        tenant: makeClubOfficerTenant(),
        clubId: CLUB_B_ID,
      })
    ).rejects.toBeInstanceOf(ApiError);

    expect(queriedCollegeIds).toEqual([COLLEGE_A_ID]);
  });

  it("denies Club A officer from managing Club B or approving proposals via API routes", async () => {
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
            data: { user: makeFakeUser("officer-a-1", "officer@alpha.edu.test") },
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
                      id: "mem-officer-a",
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
                        scope_type: "club",
                        scope_id: CLUB_A_ID,
                        revoked_at: null,
                        roles: {
                          name: "club_officer",
                          role_permissions: [
                            { permissions: { permission_key: "club.read" } },
                            { permissions: { permission_key: "club.member.manage" } },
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
    const analyticsRoute = await import("@/app/api/v1/clubs/[id]/analytics/route");
    const decisionRoute = await import("@/app/api/v1/clubs/[id]/decision/route");

    // Club A officer cannot view Club B analytics
    const analyticsRes = await analyticsRoute.GET(
      new NextRequest(`http://localhost:3000/api/v1/clubs/${CLUB_B_ID}/analytics`),
      { params: Promise.resolve({ id: CLUB_B_ID }) }
    );
    expect(analyticsRes.status).toBe(403);

    // Club A officer cannot approve clubs
    const approveRes = await decisionRoute.POST(
      new NextRequest(`http://localhost:3000/api/v1/clubs/${CLUB_A_ID}/decision`, {
        method: "POST",
        body: JSON.stringify({ decision: "approve" }),
      }),
      { params: Promise.resolve({ id: CLUB_A_ID }) }
    );
    expect(approveRes.status).toBe(403);

    vi.resetModules();
  });
});
