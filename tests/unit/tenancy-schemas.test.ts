import { describe, expect, it } from "vitest";
import { updateProfileSchema } from "@/modules/identity/schemas";
import {
  collegeApplicationSchema,
  createInvitationSchema,
  membershipDecisionSchema,
  membershipRequestSchema,
} from "@/modules/tenancy/schemas";

describe("Phase 1 strict Zod schemas (anti-mass-assignment)", () => {
  it("rejects protected fields on profile update", () => {
    const result = updateProfileSchema.safeParse({
      displayName: "Aarav",
      college_id: "22222222-2222-4222-8222-222222222222",
    });
    expect(result.success).toBe(false);
  });

  it("rejects non-HTTPS links on profile update and college application", () => {
    expect(
      updateProfileSchema.safeParse({
        portfolioUrl: "javascript:alert(1)",
      }).success
    ).toBe(false);

    expect(
      collegeApplicationSchema.safeParse({
        name: "Alpha Tech",
        slug: "alpha-tech",
        officialWebsite: "http://alpha.edu",
      }).success
    ).toBe(false);
  });

  it("rejects forged status or verification fields on college application", () => {
    expect(
      collegeApplicationSchema.safeParse({
        name: "Alpha Tech",
        slug: "alpha-tech",
        status: "verified",
      }).success
    ).toBe(false);
  });

  it("rejects client-supplied college_id or status on membership request", () => {
    expect(
      membershipRequestSchema.safeParse({
        collegeSlug: "alpha-tech-demo",
        college_id: "22222222-2222-4222-8222-222222222222",
        status: "active",
      }).success
    ).toBe(false);
  });

  it("rejects unknown fields on invitation and membership decision payloads", () => {
    expect(
      createInvitationSchema.safeParse({
        email: "student@alpha.edu.test",
        college_id: "22222222-2222-4222-8222-222222222222",
      }).success
    ).toBe(false);

    expect(
      membershipDecisionSchema.safeParse({
        decision: "approve",
        collegeId: "22222222-2222-4222-8222-222222222222",
      }).success
    ).toBe(false);
  });
});
