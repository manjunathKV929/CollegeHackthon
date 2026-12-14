export interface RateLimitConfig {
  windowMs: number;
  maxRequests: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

interface BucketEntry {
  count: number;
  resetAtMs: number;
}

const MAX_IN_MEMORY_BUCKETS = 10_000;

/**
 * Bounded in-memory sliding window fallback used in local dev/unit tests when
 * the distributed Supabase rate-limit RPC is unavailable.
 */
export class InMemoryRateLimiter {
  private readonly buckets = new Map<string, BucketEntry>();

  private prune(nowMs: number): void {
    for (const [key, entry] of this.buckets.entries()) {
      if (entry.resetAtMs <= nowMs) {
        this.buckets.delete(key);
      }
    }
    while (this.buckets.size >= MAX_IN_MEMORY_BUCKETS) {
      const oldestKey = this.buckets.keys().next().value;
      if (oldestKey === undefined) break;
      this.buckets.delete(oldestKey);
    }
  }

  check(key: string, config: RateLimitConfig, nowMs = Date.now()): RateLimitResult {
    const existing = this.buckets.get(key);
    if (!existing || existing.resetAtMs <= nowMs) {
      if (this.buckets.size >= MAX_IN_MEMORY_BUCKETS) {
        this.prune(nowMs);
      }
      this.buckets.set(key, {
        count: 1,
        resetAtMs: nowMs + config.windowMs,
      });
      return {
        allowed: true,
        remaining: Math.max(0, config.maxRequests - 1),
        retryAfterSeconds: Math.ceil(config.windowMs / 1000),
      };
    }

    if (existing.count >= config.maxRequests) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAtMs - nowMs) / 1000)),
      };
    }

    existing.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, config.maxRequests - existing.count),
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAtMs - nowMs) / 1000)),
    };
  }

  reset(): void {
    this.buckets.clear();
  }
}

export const authRateLimiter = new InMemoryRateLimiter();

export const AUTH_RATE_LIMIT: RateLimitConfig = {
  windowMs: 60_000,
  maxRequests: 10,
};

export const WRITE_RATE_LIMIT: RateLimitConfig = {
  windowMs: 60_000,
  maxRequests: 20,
};

export const READ_RATE_LIMIT: RateLimitConfig = {
  windowMs: 60_000,
  maxRequests: 60,
};

/**
 * Resolves client IP while avoiding spoofable client-prepended X-Forwarded-For values.
 * Prefers platform-verified single-client headers, then the rightmost proxy-appended hop.
 */
export function extractClientIp(headers: Headers): string {
  const platformIp =
    headers.get("cf-connecting-ip")?.trim() ||
    headers.get("x-vercel-forwarded-for")?.split(",").pop()?.trim() ||
    headers.get("x-real-ip")?.trim();
  if (platformIp) {
    return platformIp.slice(0, 64);
  }

  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const parts = forwarded
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    const rightmost = parts[parts.length - 1];
    if (rightmost) {
      return rightmost.slice(0, 64);
    }
  }
  return "unknown";
}
