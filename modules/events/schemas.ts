import { z } from "zod";

export const EVENT_CATEGORIES = [
  "workshop",
  "seminar",
  "hackathon",
  "cultural",
  "sports",
  "club_meet",
  "general",
] as const;

export function isValidIanaTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const optionalHttpsUrl = z
  .string()
  .trim()
  .url()
  .refine((v) => v.startsWith("https://"), "Online URL must use https://")
  .nullable()
  .optional();

const baseEventObject = z.object({
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().max(4000).default(""),
  category: z.enum(EVENT_CATEGORIES).default("general"),
  clubId: z.string().uuid().nullable().optional(),
  departmentId: z.string().uuid().nullable().optional(),
  startsAt: z.string().datetime({ offset: true }),
  endsAt: z.string().datetime({ offset: true }),
  timezone: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .default("Asia/Kolkata")
    .refine(isValidIanaTimezone, "Invalid IANA timezone"),
  venue: z.string().trim().max(200).nullable().optional(),
  onlineUrl: optionalHttpsUrl,
  capacity: z.number().int().positive().max(100_000).nullable().optional(),
  registrationDeadline: z.string().datetime({ offset: true }).nullable().optional(),
  eligibility: z.string().trim().min(2).max(120).default("all_members"),
});

export const createEventSchema = baseEventObject
  .strict()
  .refine((data) => new Date(data.endsAt).getTime() > new Date(data.startsAt).getTime(), {
    message: "Event end time must be after start time.",
    path: ["endsAt"],
  })
  .refine(
    (data) =>
      !data.registrationDeadline ||
      new Date(data.registrationDeadline).getTime() <= new Date(data.startsAt).getTime(),
    {
      message: "Registration deadline must be on or before event start time.",
      path: ["registrationDeadline"],
    }
  );

export const updateEventSchema = baseEventObject.partial().strict();

export const eventDecisionSchema = z
  .object({
    decision: z.enum(["approve", "reject", "request_changes"]),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export const eventCheckInSchema = z
  .object({
    qrToken: z.string().trim().min(16).max(1024),
    method: z.enum(["qr", "manual"]).default("qr"),
  })
  .strict();

export const eventFeedbackSchema = z
  .object({
    rating: z.number().int().min(1).max(5),
    comment: z.string().trim().max(1000).default(""),
  })
  .strict();
