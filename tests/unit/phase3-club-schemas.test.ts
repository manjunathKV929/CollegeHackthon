import { describe, expect, it } from "vitest";
import {
  assignClubRoleSchema,
  clubProposalDecisionSchema,
  createClubSchema,
  updateClubSchema,
} from "@/modules/clubs/schemas";

describe("Phase 3 strict club schemas", () => {
  it("rejects mass-assigned protected fields on create and update", () => {
    expect(
      createClubSchema.safeParse({
        name: "AI Club",
        slug: "ai-club",
        status: "approved",
      }).success
    ).toBe(false);

    expect(
      createClubSchema.safeParse({
        name: "AI Club",
        slug: "ai-club",
        college_id: "22222222-2222-4222-8222-222222222222",
      }).success
    ).toBe(false);

    expect(
      updateClubSchema.safeParse({
        name: "AI Club",
        approved_by: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      }).success
    ).toBe(false);
  });

  it("rejects non-HTTPS external links in club profile", () => {
    expect(
      createClubSchema.safeParse({
        name: "AI Club",
        slug: "ai-club",
        links: { website: "javascript:alert(1)" },
      }).success
    ).toBe(false);

    expect(
      createClubSchema.safeParse({
        name: "AI Club",
        slug: "ai-club",
        links: { website: "https://aiclub.edu.test" },
      }).success
    ).toBe(true);
  });

  it("validates decision and role handover payloads", () => {
    expect(
      clubProposalDecisionSchema.safeParse({
        decision: "approve",
        reviewNote: "Approved for semester",
      }).success
    ).toBe(true);

    expect(
      assignClubRoleSchema.safeParse({
        action: "grant",
        roleKey: "president",
        handover: true,
      }).success
    ).toBe(true);
  });
});
