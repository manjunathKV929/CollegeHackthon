import type { NextRequest } from "next/server";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Validates that state-changing requests sent with browser Origin/Referer headers
 * originate from the expected host/app origin, providing defense-in-depth against CSRF.
 */
export function isSameOriginRequest(request: NextRequest): boolean {
  if (SAFE_METHODS.has(request.method.toUpperCase())) {
    return true;
  }

  const expectedHosts = new Set<string>();
  const requestHost = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (requestHost) {
    expectedHosts.add(requestHost.split(",")[0]!.trim().toLowerCase());
  }
  if (request.nextUrl.host) {
    expectedHosts.add(request.nextUrl.host.toLowerCase());
  }
  const configuredUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (configuredUrl) {
    try {
      expectedHosts.add(new URL(configuredUrl).host.toLowerCase());
    } catch {
      // Ignore malformed env fallback
    }
  }

  const originHeader = request.headers.get("origin");
  if (originHeader) {
    try {
      const originHost = new URL(originHeader).host.toLowerCase();
      return expectedHosts.has(originHost);
    } catch {
      return false;
    }
  }

  const refererHeader = request.headers.get("referer");
  if (refererHeader) {
    try {
      const refererHost = new URL(refererHeader).host.toLowerCase();
      return expectedHosts.has(refererHost);
    } catch {
      return false;
    }
  }

  return true;
}
