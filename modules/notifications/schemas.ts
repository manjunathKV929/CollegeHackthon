import { z } from "zod";

export const NOTIFICATION_CATEGORIES = [
  "approvals",
  "events",
  "clubs",
  "opportunities",
  "announcements",
  "social",
] as const;

export const updateNotificationPreferenceSchema = z
  .object({
    channel: z.enum(["in_app", "email"]).default("in_app"),
    category: z.enum(NOTIFICATION_CATEGORIES),
    enabled: z.boolean(),
  })
  .strict();
