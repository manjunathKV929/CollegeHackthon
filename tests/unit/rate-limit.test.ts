import { describe, expect, it } from "vitest";
import { InMemoryRateLimiter } from "@/lib/security/rate-limit";

describe("InMemoryRateLimiter", () => {
  it("allows requests within quota and blocks excess requests until window resets", () => {
    const limiter = new InMemoryRateLimiter();
    const config = { windowMs: 60_000, maxRequests: 2 };

    expect(limiter.check("login:127.0.0.1", config, 1000).allowed).toBe(true);
    expect(limiter.check("login:127.0.0.1", config, 2000).allowed).toBe(true);

    const blocked = limiter.check("login:127.0.0.1", config, 3000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBe(58);

    // After window expires, requests are allowed again
    expect(limiter.check("login:127.0.0.1", config, 62_000).allowed).toBe(true);
  });
});
