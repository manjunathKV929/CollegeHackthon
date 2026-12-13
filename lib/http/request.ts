import { NextRequest } from "next/server";
import type { ZodType } from "zod";
import { isSupabaseConfigured } from "@/lib/env";
import { ApiError } from "@/lib/http/errors";
import { authRateLimiter, extractClientIp, type RateLimitConfig } from "@/lib/security/rate-limit";

export function assertSupabaseReady(): void {
  if (!isSupabaseConfigured()) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Authentication and database services are not configured in this environment.",
      status: 500,
    });
  }
}

export function enforceRateLimit(
  request: NextRequest,
  bucket: string,
  config: RateLimitConfig
): void {
  const ip = extractClientIp(request.headers);
  const result = authRateLimiter.check(`${bucket}:${ip}`, config);
  if (!result.allowed) {
    throw new ApiError({
      code: "RATE_LIMITED",
      message: `Too many requests. Please try again in ${result.retryAfterSeconds} seconds.`,
      status: 429,
    });
  }
}

export async function parseValidatedJson<T>(request: NextRequest, schema: ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    throw new ApiError({
      code: "BAD_REQUEST",
      message: "Request body must be valid JSON.",
      status: 400,
    });
  }

  return schema.parse(raw);
}
