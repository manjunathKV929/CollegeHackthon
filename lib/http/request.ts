import { NextRequest } from "next/server";
import type { ZodType } from "zod";
import { isSupabaseConfigured } from "@/lib/env";
import { isSupabaseAdminConfigured } from "@/lib/env.server";
import { ApiError } from "@/lib/http/errors";
import { isSameOriginRequest } from "@/lib/http/origin";
import { authRateLimiter, extractClientIp, type RateLimitConfig } from "@/lib/security/rate-limit";
import { hashOpaqueToken } from "@/lib/security/tokens";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export function assertSupabaseReady(): void {
  if (!isSupabaseConfigured()) {
    throw new ApiError({
      code: "INTERNAL_ERROR",
      message: "Authentication and database services are not configured in this environment.",
      status: 500,
    });
  }
}

export function assertSameOriginMutation(request: NextRequest): void {
  if (!isSameOriginRequest(request)) {
    throw new ApiError({
      code: "FORBIDDEN",
      message: "Cross-origin state-changing request rejected.",
      status: 403,
    });
  }
}

function buildRateLimitKeys(request: NextRequest, bucket: string, identifier?: string): string[] {
  const ip = extractClientIp(request.headers);
  const keys = [`${bucket}:ip:${ip}`];
  if (identifier && identifier.trim()) {
    keys.push(`${bucket}:id:${hashOpaqueToken(identifier.trim().toLowerCase())}`);
  }
  return keys;
}

function throwRateLimited(retryAfterSeconds: number): never {
  throw new ApiError({
    code: "RATE_LIMITED",
    message: `Too many requests. Please try again in ${retryAfterSeconds} seconds.`,
    status: 429,
    headers: {
      "Retry-After": String(retryAfterSeconds),
    },
  });
}

export function enforceRateLimit(
  request: NextRequest,
  bucket: string,
  config: RateLimitConfig,
  identifier?: string
): void {
  for (const key of buildRateLimitKeys(request, bucket, identifier)) {
    const result = authRateLimiter.check(key, config);
    if (!result.allowed) {
      throwRateLimited(result.retryAfterSeconds);
    }
  }
}

/**
 * Distributed PostgreSQL-backed rate limiter when Supabase admin credentials are configured,
 * falling back to the bounded in-memory limiter in tests/unconfigured local runs.
 */
export async function enforceRateLimitAsync(
  request: NextRequest,
  bucket: string,
  config: RateLimitConfig,
  identifier?: string
): Promise<void> {
  const keys = buildRateLimitKeys(request, bucket, identifier);
  if (!isSupabaseAdminConfigured()) {
    enforceRateLimit(request, bucket, config, identifier);
    return;
  }

  const adminClient = createSupabaseAdminClient();
  const windowSeconds = Math.max(1, Math.ceil(config.windowMs / 1000));

  for (const key of keys) {
    const { data, error } = await adminClient.rpc("check_rate_limit", {
      p_bucket_key: key,
      p_max_requests: config.maxRequests,
      p_window_seconds: windowSeconds,
    });

    if (error) {
      // Degrade cleanly to bounded local limiter if RPC is temporarily unreachable
      enforceRateLimit(request, bucket, config, identifier);
      return;
    }

    const row = Array.isArray(data) ? data[0] : data;
    if (row && row.allowed === false) {
      throwRateLimited(Number(row.retry_after_seconds) || windowSeconds);
    }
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
