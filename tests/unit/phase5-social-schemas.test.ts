import { describe, expect, it } from "vitest";
import {
  createCommentSchema,
  createPostSchema,
  moderationDecisionSchema,
  updateSocialPrivacySchema,
} from "@/modules/social/schemas";

describe("Phase 5 strict social & privacy schemas", () => {
  it("requires clubId for club_only visibility and rejects mass-assigned fields", () => {
    expect(
      createPostSchema.safeParse({
        body: "Club meeting today!",
        visibility: "club_only",
        clubId: null,
      }).success
    ).toBe(false);

    expect(
      createPostSchema.safeParse({
        body: "Valid campus post",
        visibility: "campus",
        college_id: "22222222-2222-4222-8222-222222222222",
      }).success
    ).toBe(false);

    expect(
      createPostSchema.safeParse({
        body: "   ",
        visibility: "campus",
      }).success
    ).toBe(false);
  });

  it("validates privacy, comment, and moderation decision schemas", () => {
    expect(
      updateSocialPrivacySchema.safeParse({
        profileVisibility: "followers_only",
        requireFollowApproval: true,
        showAcademicInfo: false,
      }).success
    ).toBe(true);

    expect(
      createCommentSchema.safeParse({
        body: "Great event!",
        status: "hidden",
      }).success
    ).toBe(false);

    expect(
      moderationDecisionSchema.safeParse({
        action: "hide_post",
        reason: "Violates community guidelines",
      }).success
    ).toBe(true);
  });
});
