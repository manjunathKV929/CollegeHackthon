import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

vi.mock("server-only", () => ({}));

import { signEventQrToken } from "@/lib/security/qr-token";
import type { TenantContext } from "@/modules/authorization/service";
import { checkInWithQrToken, createEventDraft, getEventDetail } from "@/modules/events/service";

const COLLEGE_A_ID = "11111111-1111-4111-8111-111111111111";
const CLUB_A_ID = "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa";
const EVENT_A_ID = "eeeeeeee-1111-4111-8111-eeeeeeeeeeee";

const studentTenantA: TenantContext = {
  userId: "student-a-1",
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
      permissions: ["event.read", "event.register"],
      revokedAt: null,
    },
  ],
};

const clubPresidentTenantA: TenantContext = {
  ...studentTenantA,
  userId: "pres-a-1",
  grants: [
    {
      roleName: "club_president",
      scopeType: "club",
      scopeId: CLUB_A_ID,
      permissions: ["event.read", "event.create", "event.publish", "event.checkin"],
      revokedAt: null,
    },
  ],
};

describe("Phase 4 event security, archived club guard, and QR replay", () => {
  it("prevents creating an event under an archived club", async () => {
    const fakeSupabase = {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: CLUB_A_ID, status: "archived" },
                error: null,
              }),
            }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;

    await expect(
      createEventDraft({
        supabase: fakeSupabase,
        tenant: clubPresidentTenantA,
        requestId: "req-ev-arch-1",
        input: {
          title: "Archived Club Event",
          description: "Should fail",
          category: "workshop",
          clubId: CLUB_A_ID,
          startsAt: "2027-02-01T10:00:00Z",
          endsAt: "2027-02-01T12:00:00Z",
          timezone: "Asia/Kolkata",
          eligibility: "all_members",
        },
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      status: 409,
    });
  });

  it("hides draft events from ordinary students", async () => {
    const fakeSupabase = {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: EVENT_A_ID,
                  college_id: COLLEGE_A_ID,
                  club_id: CLUB_A_ID,
                  department_id: null,
                  created_by: "pres-a-1",
                  title: "Secret Draft",
                  description: "",
                  category: "workshop",
                  starts_at: "2027-02-01T10:00:00Z",
                  ends_at: "2027-02-01T12:00:00Z",
                  timezone: "Asia/Kolkata",
                  venue: null,
                  online_url: null,
                  capacity: 50,
                  registration_deadline: null,
                  eligibility: "all_members",
                  status: "draft",
                  approval_state: "not_submitted",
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
      getEventDetail({
        supabase: fakeSupabase,
        tenant: studentTenantA,
        eventId: EVENT_A_ID,
      })
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
      status: 404,
    });
  });

  it("maps duplicate QR check-in replay to 409 CONFLICT and blocks unauthorized scanners", async () => {
    process.env.QR_SIGNING_SECRET = "test-qr-signing-secret-at-least-32-chars";
    const validQrToken = signEventQrToken({
      collegeId: COLLEGE_A_ID,
      eventId: EVENT_A_ID,
      registrationId: "99999999-1111-4111-8111-999999999999",
      codeHash: "abcdef0123456789abcdef0123456789",
    });

    const replaySupabase = {
      rpc: async () => ({
        data: null,
        error: { message: "ALREADY_CHECKED_IN" },
      }),
    } as unknown as SupabaseClient;

    await expect(
      checkInWithQrToken({
        supabase: replaySupabase,
        tenant: clubPresidentTenantA,
        eventId: EVENT_A_ID,
        qrToken: validQrToken,
        method: "qr",
        requestId: "req-qr-replay",
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
      status: 409,
    });

    const unauthorizedSupabase = {
      rpc: async () => ({
        data: null,
        error: { message: "FORBIDDEN" },
      }),
    } as unknown as SupabaseClient;

    await expect(
      checkInWithQrToken({
        supabase: unauthorizedSupabase,
        tenant: studentTenantA,
        eventId: EVENT_A_ID,
        qrToken: validQrToken,
        method: "qr",
        requestId: "req-qr-unauth",
      })
    ).rejects.toMatchObject({
      code: "FORBIDDEN",
      status: 403,
    });
  });
});
