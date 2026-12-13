import { z } from "zod";

export const createDepartmentSchema = z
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
      .max(48),
    description: z.string().trim().max(500).default(""),
    headUserId: z.string().uuid().nullable().optional(),
  })
  .strict();

export const updateDepartmentSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    description: z.string().trim().max(500).optional(),
    headUserId: z.string().uuid().nullable().optional(),
    status: z.enum(["active", "archived"]).optional(),
  })
  .strict();

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const createAcademicTermSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    startsOn: z.string().regex(isoDateRegex, "Use YYYY-MM-DD format"),
    endsOn: z.string().regex(isoDateRegex, "Use YYYY-MM-DD format"),
    status: z.enum(["upcoming", "active", "archived"]).default("upcoming"),
  })
  .strict()
  .refine((data) => data.endsOn > data.startsOn, {
    message: "End date must be after start date.",
    path: ["endsOn"],
  });

export const updateAcademicTermSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    status: z.enum(["upcoming", "active", "archived"]).optional(),
  })
  .strict();
