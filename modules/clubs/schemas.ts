import { z } from "zod";

const httpsUrl = z
  .string()
  .trim()
  .url()
  .refine((value) => value.startsWith("https://"), {
    message: "External links must use https://",
  });

export const clubLinksSchema = z
  .object({
    website: httpsUrl.optional(),
    instagram: httpsUrl.optional(),
    github: httpsUrl.optional(),
    linkedin: httpsUrl.optional(),
  })
  .strict();

export const createClubSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(
        /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
        "Slug may only contain lowercase letters, numbers, and hyphens"
      )
      .min(2)
      .max(64),
    description: z.string().trim().max(2000).default(""),
    departmentId: z.string().uuid().nullable().optional(),
    membershipPolicy: z
      .enum(["open", "approval_required", "invite_only"])
      .default("approval_required"),
    submitImmediately: z.boolean().default(false),
    links: clubLinksSchema.optional(),
  })
  .strict();

export const updateClubSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    description: z.string().trim().max(2000).optional(),
    departmentId: z.string().uuid().nullable().optional(),
    membershipPolicy: z.enum(["open", "approval_required", "invite_only"]).optional(),
    links: clubLinksSchema.optional(),
  })
  .strict();

export const clubProposalDecisionSchema = z
  .object({
    decision: z.enum(["approve", "reject", "request_changes", "archive"]),
    reviewNote: z.string().trim().max(500).optional(),
  })
  .strict();

export const clubMemberDecisionSchema = z
  .object({
    decision: z.enum(["approve", "reject", "suspend"]),
  })
  .strict();

export const assignClubRoleSchema = z
  .object({
    action: z.enum(["grant", "revoke"]),
    roleKey: z.enum(["president", "vice_president", "officer", "coordinator"]),
    title: z.string().trim().min(2).max(80).optional(),
    handover: z.boolean().default(false),
  })
  .strict();
