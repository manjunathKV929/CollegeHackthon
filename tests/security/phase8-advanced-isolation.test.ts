import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

vi.mock("server-only", () => ({}));

import type { TenantContext } from "@/modules/authorization/service";
import {
  applyToTeamPost,
  createTeamPost,
  decideTeamJoinRequest,
  exportSingleEventIcs,
  getStudentCoCurricularTranscript,
  issueCertificatesForEvent,
} from "@/modules/advanced/service";

const COLLEGE_A_ID = "11111111-1111-4111-8111-111111111111";
const EVENT_A_ID = "33333333-3333-4333-8333-333333333333";
const USER_STUDENT_A = "11111111-aaaa-4111-8111-111111111111";
const USER_ORGANIZER_A = "11111111-cccc-4111-8111-111111111111";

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
      permissions: ["event.read", "club.read"],
      revokedAt: null,
    },
  ],
};

const organizerTenantA: TenantContext = {
  ...studentTenantA,
  userId: USER_ORGANIZER_A,
  email: "organizer.a@alpha.edu.test",
  membershipId: "mem-organizer-a",
  grants: [
    {
      roleName: "club_officer",
      scopeType: "college",
      scopeId: null,
      permissions: ["event.read", "event.checkin"],
      revokedAt: null,
    },
  ],
};

function makeCollegeFlagsClient(
  flags: Record<string, boolean>,
  overrides?: {
    eventRow?: Record<string, unknown> | null;
    attendanceRows?: Array<Record<string, unknown>>;
    teamPostRow?: Record<string, unknown> | null;
  }
): SupabaseClient {
  return {
    from: (table: string) => {
      if (table === "colleges") {
        return {
          select: () => ({
            eq: () => ({
              single: async () => ({ data: { feature_flags: flags }, error: null }),
            }),
          }),
        };
      }
      if (table === "events") {
        const builder = {
          select: () => builder,
          eq: () => builder,
          maybeSingle: async () => ({ data: overrides?.eventRow ?? null, error: null }),
        };
        return builder;
      }
      if (table === "event_attendance") {
        const result = { data: overrides?.attendanceRows ?? [], error: null };
        const builder = {
          select: () => builder,
          eq: () => builder,
          in: () => Promise.resolve(result),
          then: (resolve: (value: unknown) => void) => resolve(result),
        };
        return builder;
      }
      if (table === "team_posts") {
        const builder = {
          select: () => builder,
          eq: () => builder,
          maybeSingle: async () => ({ data: overrides?.teamPostRow ?? null, error: null }),
        };
        return builder;
      }
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({ data: null, error: null }),
          }),
        }),
      };
    },
  } as unknown as SupabaseClient;
}

describe("Phase 8 feature flag gating, RBAC, and tenant isolation", () => {
  it("blocks access with 403 FORBIDDEN when a Phase 8 feature flag is disabled for the college", async () => {
    const disabledClient = makeCollegeFlagsClient({
      certificates_enabled: false,
      transcript_enabled: false,
      calendar_export_enabled: false,
      team_finder_enabled: false,
    });

    await expect(
      issueCertificatesForEvent({
        supabase: disabledClient,
        tenant: organizerTenantA,
        eventId: EVENT_A_ID,
        requestId: "req-1",
      })
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });

    await expect(
      getStudentCoCurricularTranscript({
        supabase: disabledClient,
        tenant: studentTenantA,
      })
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });

    await expect(
      exportSingleEventIcs({
        supabase: disabledClient,
        tenant: studentTenantA,
        eventId: EVENT_A_ID,
      })
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });

    await expect(
      createTeamPost({
        supabase: disabledClient,
        tenant: studentTenantA,
        input: {
          title: "Team Alpha",
          description: "Need backend developer",
          neededRoles: ["Backend"],
          maxTeamSize: 4,
        },
        requestId: "req-2",
      })
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
  });

  it("denies students without event.checkin/event.approve from issuing certificates and requires checked-in attendees", async () => {
    const client = makeCollegeFlagsClient(
      { certificates_enabled: true },
      {
        eventRow: {
          id: EVENT_A_ID,
          college_id: COLLEGE_A_ID,
          club_id: null,
          department_id: null,
          title: "Cloud Workshop",
          status: "completed",
        },
        attendanceRows: [],
      }
    );

    await expect(
      issueCertificatesForEvent({
        supabase: client,
        tenant: studentTenantA,
        eventId: EVENT_A_ID,
        requestId: "req-cert-student",
      })
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });

    await expect(
      issueCertificatesForEvent({
        supabase: client,
        tenant: organizerTenantA,
        eventId: EVENT_A_ID,
        requestId: "req-cert-empty",
      })
    ).rejects.toMatchObject({ status: 400, code: "BAD_REQUEST" });
  });

  it("enforces tenant event lookup for ICS export and prevents self-apply or unauthorized team request decisions", async () => {
    const client = makeCollegeFlagsClient(
      { calendar_export_enabled: true, team_finder_enabled: true },
      {
        eventRow: null,
        teamPostRow: {
          id: "team-1",
          creator_id: USER_ORGANIZER_A,
          status: "open",
        },
      }
    );

    await expect(
      exportSingleEventIcs({
        supabase: client,
        tenant: studentTenantA,
        eventId: EVENT_A_ID,
      })
    ).rejects.toMatchObject({ status: 404, code: "NOT_FOUND" });

    await expect(
      applyToTeamPost({
        supabase: client,
        tenant: organizerTenantA,
        teamPostId: "team-1",
        message: "Self apply",
        requestId: "req-self",
      })
    ).rejects.toMatchObject({ status: 400, code: "BAD_REQUEST" });

    await expect(
      decideTeamJoinRequest({
        supabase: client,
        tenant: studentTenantA,
        teamPostId: "team-1",
        joinRequestId: "jr-1",
        decision: "accepted",
        requestId: "req-noncreator",
      })
    ).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
  });
});
