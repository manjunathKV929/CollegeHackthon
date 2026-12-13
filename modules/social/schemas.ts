import { z } from "zod";
import { MAX_UPLOAD_BYTES } from "@/lib/storage/validation";

export const updateSocialPrivacySchema = z
  .object({
    profileVisibility: z.enum(["campus", "followers_only", "private"]).optional(),
    requireFollowApproval: z.boolean().optional(),
    showAcademicInfo: z.boolean().optional(),
    showClubsAndEvents: z.boolean().optional(),
  })
  .strict();

export const postMediaItemSchema = z
  .object({
    objectPath: z.string().trim().min(10).max(512),
    mediaType: z.enum(["image/jpeg", "image/png", "image/webp"]),
    sizeBytes: z.number().int().positive().max(MAX_UPLOAD_BYTES),
  })
  .strict();

export const createPostSchema = z
  .object({
    postType: z.enum(["update", "photo", "club_update", "question"]).default("update"),
    body: z.string().trim().min(1, "Post content cannot be empty").max(3000),
    visibility: z.enum(["campus", "followers_only", "club_only"]).default("campus"),
    clubId: z.string().uuid().nullable().optional(),
    media: z.array(postMediaItemSchema).max(4).default([]),
  })
  .strict()
  .refine((data) => data.visibility !== "club_only" || Boolean(data.clubId), {
    message: "Club-only posts require a clubId.",
    path: ["clubId"],
  });

export const updatePostSchema = z
  .object({
    body: z.string().trim().min(1).max(3000),
  })
  .strict();

export const reactPostSchema = z
  .object({
    reactionType: z.enum(["like", "celebrate", "helpful"]).default("like"),
  })
  .strict();

export const createCommentSchema = z
  .object({
    body: z.string().trim().min(1).max(1500),
    parentCommentId: z.string().uuid().nullable().optional(),
  })
  .strict();

export const followDecisionSchema = z
  .object({
    decision: z.enum(["accept", "reject"]),
  })
  .strict();

export const createReportSchema = z
  .object({
    reason: z.enum(["spam", "harassment", "misinformation", "inappropriate", "other"]),
    details: z.string().trim().max(1000).default(""),
  })
  .strict();

export const moderationDecisionSchema = z
  .object({
    action: z.enum([
      "hide_post",
      "restore_post",
      "hide_comment",
      "suspend_member",
      "dismiss_report",
    ]),
    reason: z.string().trim().min(2).max(500),
  })
  .strict();
