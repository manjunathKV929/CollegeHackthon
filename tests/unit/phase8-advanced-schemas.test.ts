import { describe, expect, it } from "vitest";
import { buildIcsCalendar, escapeIcsText, formatIcsUtc } from "@/modules/advanced/ics";
import {
  createTeamPostSchema,
  issueEventCertificatesSchema,
  tenantFeatureFlagsSchema,
} from "@/modules/advanced/schemas";

describe("Phase 8 advanced schemas and ICS sanitization", () => {
  it("validates tenant feature flag updates strictly", () => {
    expect(tenantFeatureFlagsSchema.safeParse({ certificates_enabled: true }).success).toBe(true);
    expect(tenantFeatureFlagsSchema.safeParse({}).success).toBe(false);
    expect(
      tenantFeatureFlagsSchema.safeParse({
        certificates_enabled: true,
        college_id: "11111111-1111-4111-8111-111111111111",
      }).success
    ).toBe(false);
  });

  it("validates team post and certificate issuance payloads", () => {
    const validTeam = createTeamPostSchema.safeParse({
      title: "AI Campus Assistant",
      description: "Looking for two builders for Saturday hackathon",
      neededRoles: ["Backend", "UI/UX"],
      maxTeamSize: 4,
    });
    expect(validTeam.success).toBe(true);

    expect(
      createTeamPostSchema.safeParse({
        title: "No",
        description: "Short",
        maxTeamSize: 20,
      }).success
    ).toBe(false);

    expect(
      issueEventCertificatesSchema.safeParse({
        title: "Verified Workshop Certificate",
      }).success
    ).toBe(true);
  });

  it("neutralizes CRLF header injection and escapes RFC 5545 text", () => {
    const injected = "Hackathon Finals\r\nATTENDEE:mailto:attacker@evil.test";
    const escaped = escapeIcsText(injected);
    expect(escaped).not.toContain("\r");
    expect(escaped).not.toContain("\n");
    expect(escaped).toBe("Hackathon Finals\\nATTENDEE:mailto:attacker@evil.test");

    expect(formatIcsUtc("2026-12-20T10:30:00Z")).toBe("20261220T103000Z");

    const ics = buildIcsCalendar({
      calendarName: "Alpha Tech Events",
      collegeSlug: "alpha-tech",
      events: [
        {
          id: "evt-1",
          title: injected,
          description: "Hall A; Floor 2, Main Campus",
          startsAt: "2026-12-20T10:30:00Z",
          endsAt: "2026-12-20T12:30:00Z",
          location: "Main Auditorium, Block A",
        },
      ],
    });

    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics).toContain("SUMMARY:Hackathon Finals\\nATTENDEE:mailto:attacker@evil.test");
    expect(ics).toContain("DESCRIPTION:Hall A\\; Floor 2\\, Main Campus");
    expect(ics).not.toContain("\r\nATTENDEE:mailto:");
  });
});
