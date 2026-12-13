import { z } from "zod";
import { ApiError } from "@/lib/http/errors";

const cursorPayloadSchema = z
  .object({
    createdAt: z.string().datetime({ offset: true }),
    id: z.string().uuid(),
  })
  .strict();

export type CursorPayload = z.infer<typeof cursorPayloadSchema>;

export function encodeCursor(payload: CursorPayload): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeCursor(rawCursor: string | null): CursorPayload | null {
  if (!rawCursor) {
    return null;
  }

  try {
    const decoded = Buffer.from(rawCursor, "base64url").toString("utf8");
    const parsedJson = JSON.parse(decoded) as unknown;
    return cursorPayloadSchema.parse(parsedJson);
  } catch {
    throw new ApiError({
      code: "VALIDATION_ERROR",
      message: "Invalid pagination cursor.",
      status: 422,
    });
  }
}

export function parsePageLimit(rawLimit: string | null, defaultLimit = 25, maxLimit = 100): number {
  if (!rawLimit) {
    return defaultLimit;
  }
  const parsed = Number(rawLimit);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > maxLimit) {
    throw new ApiError({
      code: "VALIDATION_ERROR",
      message: `Limit must be an integer between 1 and ${maxLimit}.`,
      status: 422,
    });
  }
  return parsed;
}
