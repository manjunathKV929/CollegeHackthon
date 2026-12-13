import { z } from "zod";

export const collegeApplicationSchema = z
  .object({
    name: z.string().trim().min(2).max(160),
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
    officialWebsite: z
      .string()
      .trim()
      .url()
      .refine((v) => v.startsWith("https://"), "Official website must use https://")
      .optional(),
    address: z.string().trim().min(4).max(300).optional(),
    timezone: z.string().trim().min(2).max(64).default("Asia/Kolkata"),
    initialDomain: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/, "Enter a valid domain name (e.g. college.edu)")
      .optional(),
  })
  .strict();

export const collegeApplicationDecisionSchema = z
  .object({
    decision: z.enum(["verify", "reject", "suspend"]),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const domainVerifyRequestSchema = z
  .object({
    domain: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9.-]+\.[a-z]{2,}$/),
    action: z.enum(["issue_challenge", "confirm_verification"]),
    challengeToken: z.string().trim().min(16).max(256).optional(),
  })
  .strict();

export const membershipRequestSchema = z
  .object({
    collegeSlug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    membershipType: z.enum(["student", "faculty"]).default("student"),
    studentNumber: z.string().trim().min(3).max(64).optional(),
    program: z.string().trim().max(120).optional(),
    academicYear: z.string().trim().max(40).optional(),
  })
  .strict();

export const membershipDecisionSchema = z
  .object({
    decision: z.enum(["approve", "reject", "suspend", "reactivate", "revoke"]),
    assignedRole: z.enum(["student", "faculty", "college_admin"]).optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .strict();

export const createInvitationSchema = z
  .object({
    email: z.string().trim().email().max(254),
    membershipType: z.enum(["student", "faculty", "staff", "admin"]).default("student"),
    intendedRole: z.enum(["student", "faculty", "college_admin"]).default("student"),
    expiresInDays: z.number().int().min(1).max(30).default(7),
  })
  .strict();
