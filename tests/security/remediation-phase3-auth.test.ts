import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient, User } from "@supabase/supabase-js";

vi.mock("server-only", () => ({}));

import { handleRouteError } from "@/lib/http/errors";
import { isSameOriginRequest } from "@/lib/http/origin";
import { enforceRateLimit } from "@/lib/http/request";
import { authRateLimiter, extractClientIp } from "@/lib/security/rate-limit";
import { sanitizeInternalNextPath } from "@/app/auth/callback/route";
import type { TenantContext } from "@/modules/authorization/service";
import { acceptInvitationWithToken } from "@/modules/identity/service";
import { decideCollegeMembership, requestCollegeMembership } from "@/modules/tenancy/service";

const COLLEGE_A_ID = "11111111-1111-4111-8111-111111111111";
const USER_1_ID = "11111111-aaaa-4111-8111-111111111111";

const adminTenantA: TenantContext = {
  userId: USER_1_ID,
  email: "admin@alpha.edu.test",
  collegeId: COLLEGE_A_ID,
  collegeSlug: "alpha-tech-demo",
  collegeName: "Alpha Tech",
  collegeStatus: "verified",
  membershipId: "mem-admin",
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
};

describe("Remediation Phase 3 — Auth, Rate Limiting, CSRF & Membership Security", () => {
  it("sanitizes post-auth callback redirects against open redirects", () => {
    expect(sanitizeInternalNextPath("/home")).toBe("/home");
    expect(sanitizeInternalNextPath("/reset-password")).toBe("/reset-password");
    expect(sanitizeInternalNextPath("https://evil.example/phish")).toBe("/onboarding");
    expect(sanitizeInternalNextPath("//evil.example")).toBe("/onboarding");
    expect(sanitizeInternalNextPath("/\\evil.example")).toBe("/onboarding");
  });

  it("blocks cross-origin mutations (CSRF defense) while permitting same-origin requests", () => {
    const safeGet = new NextRequest("http://localhost:3000/api/v1/me", {
      method: "GET",
      headers: { origin: "https://evil.example" },
    });
    expect(isSameOriginRequest(safeGet)).toBe(true);

    const sameOriginPost = new NextRequest("http://localhost:3000/api/v1/auth/login", {
      method: "POST",
      headers: { host: "localhost:3000", origin: "http://localhost:3000" },
    });
    expect(isSameOriginRequest(sameOriginPost)).toBe(true);

    const crossOriginPost = new NextRequest("http://localhost:3000/api/v1/auth/login", {
      method: "POST",
      headers: { host: "localhost:3000", origin: "https://attacker.example" },
    });
    expect(isSameOriginRequest(crossOriginPost)).toBe(false);

    const crossRefererPost = new NextRequest("http://localhost:3000/api/v1/auth/login", {
      method: "POST",
      headers: { host: "localhost:3000", referer: "https://attacker.example/form" },
    });
    expect(isSameOriginRequest(crossRefererPost)).toBe(false);
  });

  it("prevents X-Forwarded-For spoofing bypasses and attaches Retry-After on 429", () => {
    const headers = new Headers({
      "x-forwarded-for": "1.2.3.4, 203.0.113.9",
    });
    expect(extractClientIp(headers)).toBe("203.0.113.9");

    authRateLimiter.reset();
    const req = new NextRequest("http://localhost:3000/api/v1/auth/login", {
      method: "POST",
      headers: { "x-forwarded-for": "203.0.113.9" },
    });
    const config = { windowMs: 60_000, maxRequests: 2 };

    enforceRateLimit(req, "test.login", config, "student@alpha.edu.test");
    enforceRateLimit(req, "test.login", config, "student@alpha.edu.test");

    // Rotate client IP header while targeting same email -> still throttled!
    const spoofedIpReq = new NextRequest("http://localhost:3000/api/v1/auth/login", {
      method: "POST",
      headers: { "x-forwarded-for": "198.51.100.77" },
    });
    try {
      enforceRateLimit(spoofedIpReq, "test.login", config, "student@alpha.edu.test");
      expect.unreachable("Should have thrown 429 RATE_LIMITED");
    } catch (error) {
      const response = handleRouteError(error, "req-429");
      expect(response.status).toBe(429);
      expect(Number(response.headers.get("Retry-After"))).toBeGreaterThan(0);
    }
  });

  it("enforces college signup_policy, email confirmation, and verified email domain on membership requests", async () => {
    const makeAdminStub = (policy: string, verifiedDomainMatch: boolean) =>
      ({
        from: (table: string) => {
          if (table === "colleges") {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({
                      data: { id: COLLEGE_A_ID, status: "verified", signup_policy: policy },
                      error: null,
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
                  eq: () => ({
                    maybeSingle: async () => ({
                      data: verifiedDomainMatch ? { id: "dom-1" } : null,
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
          };
        },
      }) as unknown as SupabaseClient;

    await expect(
      requestCollegeMembership({
        supabase: {} as SupabaseClient,
        adminClient: makeAdminStub("invitation_only", true),
        userId: USER_1_ID,
        userEmail: "student@alpha.edu.test",
        emailConfirmed: true,
        requestId: "req-inv-only",
        input: { collegeSlug: "alpha-tech", membershipType: "student" },
      })
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });

    await expect(
      requestCollegeMembership({
        supabase: {} as SupabaseClient,
        adminClient: makeAdminStub("verified_domain", true),
        userId: USER_1_ID,
        userEmail: "student@alpha.edu.test",
        emailConfirmed: false,
        requestId: "req-unverified-email",
        input: { collegeSlug: "alpha-tech", membershipType: "student" },
      })
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });

    await expect(
      requestCollegeMembership({
        supabase: {} as SupabaseClient,
        adminClient: makeAdminStub("verified_domain", false),
        userId: USER_1_ID,
        userEmail: "outsider@gmail.com",
        emailConfirmed: true,
        requestId: "req-wrong-domain",
        input: { collegeSlug: "alpha-tech", membershipType: "student" },
      })
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
  });

  it("enforces membership state transitions and restores base role upon reactivation", async () => {
    let roleInserted: unknown = null;

    const makeClient = (currentStatus: string) =>
      ({
        from: (table: string) => {
          if (table === "college_memberships") {
            return {
              select: () => ({
                eq: () => ({
                  eq: () => ({
                    maybeSingle: async () => ({
                      data: {
                        id: "mem-target",
                        college_id: COLLEGE_A_ID,
                        user_id: "user-target",
                        membership_type: "student",
                        status: currentStatus,
                      },
                      error: null,
                    }),
                  }),
                }),
              }),
              update: () => ({
                eq: () => ({
                  eq: () => ({
                    select: () => ({
                      single: async () => ({
                        data: { id: "mem-target", status: "active" },
                        error: null,
                      }),
                    }),
                  }),
                }),
              }),
            };
          }
          if (table === "roles") {
            return {
              select: () => ({
                is: () => ({
                  eq: () => ({
                    eq: () => ({
                      maybeSingle: async () => ({ data: { id: "role-student" }, error: null }),
                    }),
                  }),
                }),
              }),
            };
          }
          if (table === "user_role_assignments") {
            return {
              insert: async (payload: unknown) => {
                roleInserted = payload;
                return { error: null };
              },
            };
          }
          return {
            insert: async () => ({ error: null }),
          };
        },
      }) as unknown as SupabaseClient;

    await expect(
      decideCollegeMembership({
        supabase: makeClient("revoked"),
        tenant: adminTenantA,
        membershipId: "mem-target",
        decision: "reactivate",
        requestId: "req-invalid-transition",
      })
    ).rejects.toMatchObject({ status: 409, code: "CONFLICT" });

    const reactivated = await decideCollegeMembership({
      supabase: makeClient("suspended"),
      tenant: adminTenantA,
      membershipId: "mem-target",
      decision: "reactivate",
      requestId: "req-reactivate",
    });
    expect(reactivated.status).toBe("active");
    expect(roleInserted).toMatchObject({
      college_id: COLLEGE_A_ID,
      user_id: "user-target",
      role_id: "role-student",
    });
  });

  it("blocks suspended/revoked reactivation via invitation acceptance RPC", async () => {
    const fakeAdmin = {
      rpc: async () => ({
        data: null,
        error: { message: "MEMBER_SUSPENDED_OR_REVOKED" },
      }),
    } as unknown as SupabaseClient;

    await expect(
      acceptInvitationWithToken({
        adminClient: fakeAdmin,
        user: {
          id: USER_1_ID,
          email: "student@alpha.edu.test",
          app_metadata: {},
          user_metadata: {},
          aud: "authenticated",
          created_at: "2026-12-01T00:00:00Z",
        } as User,
        rawToken: "raw-invitation-token-123456",
        requestId: "req-inv-suspended",
      })
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
  });

  it("returns generic non-enumerating 200 responses from forgot-password and resend-verification", async () => {
    vi.resetModules();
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
          resetPasswordForEmail: async () => ({
            error: { code: "user_not_found", message: "missing" },
          }),
          resend: async () => ({ error: { code: "over_email_send_rate_limit", message: "rate" } }),
        },
      }),
    }));

    const { POST: forgotPost } = await import("@/app/api/v1/auth/forgot-password/route");
    const forgotRes = await forgotPost(
      new NextRequest("http://localhost:3000/api/v1/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "nonexistent@alpha.edu.test" }),
      })
    );
    expect(forgotRes.status).toBe(200);

    const { POST: resendPost } = await import("@/app/api/v1/auth/resend-verification/route");
    const resendRes = await resendPost(
      new NextRequest("http://localhost:3000/api/v1/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "nonexistent@alpha.edu.test" }),
      })
    );
    expect(resendRes.status).toBe(200);
    vi.resetModules();
  });
});
