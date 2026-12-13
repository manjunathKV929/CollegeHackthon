import { z } from "zod";

export const OPPORTUNITY_TYPES = [
  "hackathon",
  "internship",
  "fellowship",
  "scholarship",
  "competition",
  "research",
  "workshop",
] as const;

const httpsUrl = z
  .string()
  .trim()
  .url()
  .refine((v) => v.startsWith("https://"), "External URL must use https://");

const opportunityBaseSchema = z.object({
  title: z.string().trim().min(2).max(160),
  opportunityType: z.enum(OPPORTUNITY_TYPES),
  organizer: z.string().trim().min(2).max(160),
  description: z.string().trim().max(4000).default(""),
  sourceUrl: httpsUrl,
  registrationUrl: httpsUrl.nullable().optional(),
  locationMode: z.enum(["onsite", "online", "hybrid"]).default("online"),
  startsAt: z.string().datetime({ offset: true }).nullable().optional(),
  deadlineAt: z.string().datetime({ offset: true }).nullable().optional(),
  eligibility: z.string().trim().min(2).max(160).default("all_students"),
});

export const createOpportunitySchema = opportunityBaseSchema.strict();
export const updateOpportunitySchema = opportunityBaseSchema.partial().strict();

export const opportunityDecisionSchema = z
  .object({
    decision: z.enum(["approve", "reject"]),
    reviewNote: z.string().trim().max(500).optional(),
  })
  .strict();

export const createAnnouncementSchema = z
  .object({
    title: z.string().trim().min(2).max(160),
    body: z.string().trim().min(1).max(4000),
    audienceScope: z
      .enum(["college", "department", "students_only", "faculty_only"])
      .default("college"),
    departmentId: z.string().uuid().nullable().optional(),
  })
  .strict()
  .refine((data) => data.audienceScope !== "department" || Boolean(data.departmentId), {
    message: "Department-scoped announcements require a departmentId.",
    path: ["departmentId"],
  });
