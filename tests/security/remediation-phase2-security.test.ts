import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

vi.mock("server-only", () => ({}));

import { signEventQrToken } from "@/lib/security/qr-token";
import { hashOpaqueToken } from "@/lib/security/tokens";
import { hasAnyScopePermission, hasGrantedPermission } from "@/modules/authorization/permissions";
import type { TenantContext } from "@/modules/authorization/service";
import { decideClubProposal } from "@/modules/clubs/service";
import { decideEventApproval, publishEvent } from "@/modules/events/service";
import { createPost } from "@/modules/social/service";
import { manageDomainVerification } from "@/modules/tenancy/service";

const COLLEGE_A_ID = "11111111-1111-4111-8111-111111111111";
const DEPT_1_ID = "22222222-1111-4111-8111-111111111111";
const DEPT_2_ID = "22222222-2222-4222-8222-222222222222";
const CLUB_1_ID = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";
const USER_1_ID = "11111111-aaaa-4111-8111-111111111111";
const USER_2_ID = "11111111-bbbb-4111-8111-111111111111";
const FILE_UUID = "99999999-9999-4999-8999-999999999999";

function makeTenant(grants: TenantContext["grants"], userId = USER_1_ID): TenantContext {
  return {
    userId,
    email: "member@alpha.edu.test",
    collegeId: COLLEGE_A_ID,
    collegeSlug: "alpha-tech-demo",
    collegeName: "Alpha Tech",
    collegeStatus: "verified",
    membershipId: "mem-1",
    membershipType: "faculty",
    membershipStatus: "active",
    grants,
  };
}

describe("Remediation Phase 2 — Critical Security Regression Tests", () => {
  it("P0-1: prevents department/club scoped grants from escalating to college-wide permissions", async () => {
    const deptHeadGrants: TenantContext["grants"] = [
      {
        roleName: "department_head",
        scopeType: "department",
        scopeId: DEPT_1_ID,
        permissions: ["club.approve", "event.approve", "opportunity.approve"],
        revokedAt: null,
      },
    ];

    expect(
      hasGrantedPermission({
        membershipStatus: "active",
        collegeStatus: "verified",
        grants: deptHeadGrants,
        permission: "opportunity.approve",
      })
    ).toBe(false);

    expect(
      hasGrantedPermission({
        membershipStatus: "active",
        collegeStatus: "verified",
        grants: deptHeadGrants,
        permission: "event.approve",
        targetScope: { scopeType: "department", scopeId: DEPT_2_ID },
      })
    ).toBe(false);

    expect(
      hasGrantedPermission({
        membershipStatus: "active",
        collegeStatus: "verified",
        grants: deptHeadGrants,
        permission: "event.approve",
        targetScope: { scopeType: "department", scopeId: DEPT_1_ID },
      })
    ).toBe(true);

    expect(
      hasAnyScopePermission({
        membershipStatus: "active",
        collegeStatus: "verified",
        grants: deptHeadGrants,
        permission: "event.approve",
      })
    ).toBe(true);

    const deptHeadTenant = makeTenant(deptHeadGrants);
    const dept2LookupClient = {
      from: (table: string) => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data:
                  table === "clubs"
                    ? {
                        id: CLUB_1_ID,
                        created_by: USER_2_ID,
                        department_id: DEPT_2_ID,
                        status: "pending_approval",
                      }
                    : {
                        id: "eeeeeeee-1111-4111-8111-eeeeeeeeeeee",
                        college_id: COLLEGE_A_ID,
                        club_id: null,
                        department_id: DEPT_2_ID,
                        created_by: USER_2_ID,
                        title: "Dept 2 Event",
                        description: "Desc",
                        category: "workshop",
                        starts_at: "2027-01-20T09:00:00Z",
                        ends_at: "2027-01-20T12:00:00Z",
                        timezone: "Asia/Kolkata",
                        venue: "Hall B",
                        online_url: null,
                        capacity: 50,
                        registration_deadline: null,
                        eligibility: "all_members",
                        status: "submitted",
                        approval_state: "pending",
                        published_at: null,
                        created_at: "2026-12-12T00:00:00Z",
                        updated_at: "2026-12-12T00:00:00Z",
                      },
                error: null,
              }),
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;

    await expect(
      decideClubProposal({
        supabase: dept2LookupClient,
        tenant: deptHeadTenant,
        clubId: CLUB_1_ID,
        decision: "approve",
        requestId: "req-dept-club",
      })
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });

    await expect(
      decideEventApproval({
        supabase: dept2LookupClient,
        tenant: deptHeadTenant,
        eventId: "eeeeeeee-1111-4111-8111-eeeeeeeeeeee",
        decision: "approve",
        requestId: "req-dept-event",
      })
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });

    const clubPresTenant = makeTenant([
      {
        roleName: "club_president",
        scopeType: "club",
        scopeId: CLUB_1_ID,
        permissions: ["event.publish"],
        revokedAt: null,
      },
    ]);

    await expect(
      publishEvent({
        supabase: dept2LookupClient,
        tenant: clubPresTenant,
        eventId: "eeeeeeee-1111-4111-8111-eeeeeeeeeeee",
        requestId: "req-pres-college-event",
      })
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
  });

  it("P0-3: requires authoritative DNS TXT verification and rejects self-attested challenge tokens", async () => {
    const challengeToken = "valid-challenge-token-12345";
    const expectedHash = hashOpaqueToken(challengeToken);
    let updatedToVerified = false;

    const fakeSupabase = {
      from: (table: string) => {
        if (table === "audit_logs") {
          return { insert: async () => ({ error: null }) };
        }
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { id: "dom-1", verification_token_hash: expectedHash },
                  error: null,
                }),
              }),
            }),
          }),
          update: () => ({
            eq: () => ({
              eq: async () => {
                updatedToVerified = true;
                return { error: null };
              },
            }),
          }),
        };
      },
    } as unknown as SupabaseClient;

    const adminTenant = makeTenant([
      {
        roleName: "college_admin",
        scopeType: "college",
        scopeId: null,
        permissions: ["college.domain.manage"],
        revokedAt: null,
      },
    ]);

    // Replay of challengeToken without matching DNS TXT record MUST fail
    await expect(
      manageDomainVerification({
        supabase: fakeSupabase,
        tenant: adminTenant,
        requestId: "req-dns-fail",
        dnsTxtResolver: async () => [["wrong-record"]],
        input: {
          domain: "alpha.edu.test",
          action: "confirm_verification",
          challengeToken,
        },
      })
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
    expect(updatedToVerified).toBe(false);

    // Succeeds when authoritative DNS TXT matches
    const verified = await manageDomainVerification({
      supabase: fakeSupabase,
      tenant: adminTenant,
      requestId: "req-dns-ok",
      dnsTxtResolver: async (host) => {
        expect(host).toBe("_campusly-verify.alpha.edu.test");
        return [[`campusly-verification=${challengeToken}`]];
      },
      input: {
        domain: "alpha.edu.test",
        action: "confirm_verification",
      },
    });
    expect(verified.status).toBe("verified");
    expect(updatedToVerified).toBe(true);
  });

  it("P0-5: blocks cross-user storage path attachment in posts and unlinked attachment signing", async () => {
    const tenant = makeTenant([
      {
        roleName: "student",
        scopeType: "college",
        scopeId: null,
        permissions: ["social.post.create"],
        revokedAt: null,
      },
    ]);

    const otherUserAttachment = `${COLLEGE_A_ID}/attachments/${USER_2_ID}/${FILE_UUID}.png`;

    await expect(
      createPost({
        supabase: {} as SupabaseClient,
        tenant,
        input: {
          postType: "photo",
          body: "Trying to attach another student's file",
          visibility: "campus",
          media: [
            {
              objectPath: otherUserAttachment,
              mediaType: "image/png",
              sizeBytes: 1200,
            },
          ],
        },
      })
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });

    vi.resetModules();
    vi.doMock("@/lib/env", () => ({
      isSupabaseConfigured: () => true,
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createSupabaseServerClient: async () => ({
        auth: {
          getUser: async () => ({
            data: { user: { id: USER_1_ID, email: "student@alpha.edu.test" } },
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
                      id: "mem-1",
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
          if (table === "post_media") {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    limit: () => ({
                      maybeSingle: async () => ({ data: null, error: null }),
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
                  is: async () => ({ data: [], error: null }),
                }),
              }),
            }),
          };
        },
      }),
    }));

    const { GET: signedUrlGet } = await import("@/app/api/v1/storage/signed-url/route");
    const response = await signedUrlGet(
      new NextRequest(
        `http://localhost:3000/api/v1/storage/signed-url?path=${encodeURIComponent(otherUserAttachment)}`
      )
    );
    expect(response.status).toBe(403);
    vi.resetModules();
  });

  it("SEC-009: returns error instead of false 200 when saving a post fails RLS", async () => {
    vi.resetModules();
    vi.doMock("@/lib/env", () => ({
      isSupabaseConfigured: () => true,
    }));
    vi.doMock("@/lib/supabase/server", () => ({
      createSupabaseServerClient: async () => ({
        auth: {
          getUser: async () => ({
            data: { user: { id: USER_1_ID, email: "student@alpha.edu.test" } },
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
                      id: "mem-1",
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
          if (table === "saved_posts") {
            return {
              upsert: async () => ({
                error: { code: "42501", message: "new row violates row-level security policy" },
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

    const { POST: savePost } = await import("@/app/api/v1/posts/[id]/save/route");
    const response = await savePost(
      new NextRequest(`http://localhost:3000/api/v1/posts/${crypto.randomUUID()}/save`, {
        method: "POST",
      }),
      { params: Promise.resolve({ id: crypto.randomUUID() }) }
    );
    expect(response.status).toBe(403);
    vi.resetModules();
  });

  it("SEC-012: refuses service-role fallback for QR signing in production mode", () => {
    const prevNodeEnv = process.env.NODE_ENV;
    const prevQrSecret = process.env.QR_SIGNING_SECRET;
    const prevServiceRole = process.env.SUPABASE_SERVICE_ROLE_KEY;

    try {
      (process.env as Record<string, string | undefined>).NODE_ENV = "production";
      delete process.env.QR_SIGNING_SECRET;
      process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-secret-only-not-for-qr";

      expect(() =>
        signEventQrToken({
          collegeId: COLLEGE_A_ID,
          eventId: FILE_UUID,
          registrationId: USER_1_ID,
          codeHash: "1234567890abcdef123456",
        })
      ).toThrow();
    } finally {
      (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
      process.env.QR_SIGNING_SECRET = prevQrSecret;
      process.env.SUPABASE_SERVICE_ROLE_KEY = prevServiceRole;
    }
  });
});
