import { z } from "zod";

export const deletionRequestSchema = z
  .object({
    reason: z.string().trim().max(500).default(""),
  })
  .strict();
