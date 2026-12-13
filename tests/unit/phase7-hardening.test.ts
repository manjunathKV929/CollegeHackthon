import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import nextConfig, { buildSecurityHeaders, CONTENT_SECURITY_POLICY } from "@/next.config";
import { GET as healthGet } from "@/app/api/v1/health/route";
import { logServerEvent, scrubStringSecrets } from "@/lib/observability/logger";
import { deletionRequestSchema } from "@/modules/privacy/schemas";

describe("Phase 7 hardening controls", () => {
  it("builds hardened HTTP security headers and adds HSTS only in production", () => {
    expect(nextConfig.poweredByHeader).toBe(false);
    expect(CONTENT_SECURITY_POLICY).toContain("default-src 'self'");
    expect(CONTENT_SECURITY_POLICY).toContain("frame-ancestors 'none'");
    expect(CONTENT_SECURITY_POLICY).toContain("object-src 'none'");

    const devHeaders = buildSecurityHeaders(false);
    const prodHeaders = buildSecurityHeaders(true);

    const headerMap = new Map(prodHeaders.map((h) => [h.key, h.value]));
    expect(headerMap.get("X-Frame-Options")).toBe("DENY");
    expect(headerMap.get("X-Content-Type-Options")).toBe("nosniff");
    expect(headerMap.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
    expect(headerMap.get("Cross-Origin-Opener-Policy")).toBe("same-origin");
    expect(headerMap.get("Strict-Transport-Security")).toBe("max-age=31536000; includeSubDomains");
    expect(devHeaders.some((h) => h.key === "Strict-Transport-Security")).toBe(false);
  });

  it("scrubs Bearer tokens, JWTs, and Postgres connection strings from log messages", () => {
    const raw =
      "Failed with Bearer secret-token-123 and jwt eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc123def456 at postgres://user:pass@db.example.com:5432/postgres";
    const scrubbed = scrubStringSecrets(raw);
    expect(scrubbed).not.toContain("secret-token-123");
    expect(scrubbed).not.toContain("eyJhbGci");
    expect(scrubbed).not.toContain("postgres://user:pass");
    expect(scrubbed).toContain("[REDACTED_SECRET]");

    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    try {
      logServerEvent({
        level: "info",
        event: "security.test",
        metadata: { authorization: "Bearer abc", note: raw },
      });
      const serialized = infoSpy.mock.calls[0]?.[0] as string;
      expect(serialized).not.toContain("Bearer abc");
      expect(serialized).not.toContain("secret-token-123");
      expect(serialized).toContain("[REDACTED]");
    } finally {
      infoSpy.mockRestore();
    }
  });

  it("validates deletion requests strictly and rejects mass-assignment fields", () => {
    const ok = deletionRequestSchema.safeParse({ reason: "  Graduating soon  " });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.reason).toBe("Graduating soon");
    }

    const withExtra = deletionRequestSchema.safeParse({
      reason: "Leave",
      college_id: "11111111-1111-4111-8111-111111111111",
      status: "approved",
    });
    expect(withExtra.success).toBe(false);

    const tooLong = deletionRequestSchema.safeParse({ reason: "a".repeat(501) });
    expect(tooLong.success).toBe(false);
  });

  it("returns sanitized health response without leaking env configuration", async () => {
    const request = new NextRequest("http://localhost:3000/api/v1/health", {
      headers: { "x-request-id": "req-phase7-health" },
    });
    const response = await healthGet(request);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.meta.requestId).toBe("req-phase7-health");
    expect(body.data.status).toBe("ok");
    expect(body.data.service).toBe("campusly");
    expect(JSON.stringify(body)).not.toContain("SUPABASE");
  });
});
