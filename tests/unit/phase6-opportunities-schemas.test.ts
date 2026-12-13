import { describe, expect, it } from "vitest";
import { updateNotificationPreferenceSchema } from "@/modules/notifications/schemas";
import { createAnnouncementSchema, createOpportunitySchema } from "@/modules/opportunities/schemas";

describe("Phase 6 strict opportunity, announcement & notification schemas", () => {
  it("rejects non-HTTPS external URLs and mass-assigned verification/status fields", () => {
    expect(
      createOpportunitySchema.safeParse({
        title: "External Hackathon",
        opportunityType: "hackathon",
        organizer: "National Tech",
        sourceUrl: "javascript:alert(1)",
      }).success
    ).toBe(false);

    expect(
      createOpportunitySchema.safeParse({
        title: "External Hackathon",
        opportunityType: "hackathon",
        organizer: "National Tech",
        sourceUrl: "http://insecure.example.org",
      }).success
    ).toBe(false);

    expect(
      createOpportunitySchema.safeParse({
        title: "External Hackathon",
        opportunityType: "hackathon",
        organizer: "National Tech",
        sourceUrl: "https://example.org/hackathon",
        verification_state: "verified",
        status: "published",
      }).success
    ).toBe(false);
  });

  it("enforces departmentId when audienceScope is department", () => {
    expect(
      createAnnouncementSchema.safeParse({
        title: "Department Notice",
        body: "Lab timings updated",
        audienceScope: "department",
        departmentId: null,
      }).success
    ).toBe(false);

    expect(
      createAnnouncementSchema.safeParse({
        title: "Department Notice",
        body: "Lab timings updated",
        audienceScope: "department",
        departmentId: "11111111-aaaa-4111-8111-111111111101",
      }).success
    ).toBe(true);
  });

  it("validates notification preference updates", () => {
    expect(
      updateNotificationPreferenceSchema.safeParse({
        channel: "in_app",
        category: "opportunities",
        enabled: false,
      }).success
    ).toBe(true);
  });
});
