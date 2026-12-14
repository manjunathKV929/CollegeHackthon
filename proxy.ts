import type { NextRequest } from "next/server";
import { isSameOriginRequest } from "@/lib/http/origin";
import { jsonError } from "@/lib/http/response";
import { resolveRequestId } from "@/lib/observability/request-id";
import { buildCspHeader } from "@/lib/security/csp";
import { refreshSessionCookie } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  if (request.nextUrl.pathname.startsWith("/api/")) {
    if (!isSameOriginRequest(request)) {
      const requestId = resolveRequestId(request.headers.get("x-request-id"));
      return jsonError({
        code: "FORBIDDEN",
        message: "Cross-origin state-changing request rejected.",
        status: 403,
        requestId,
      });
    }

    return refreshSessionCookie(request);
  }

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const cspHeader = buildCspHeader({
    nonce,
    isProd: process.env.NODE_ENV === "production",
  });

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", cspHeader);

  return refreshSessionCookie(request, {
    requestHeaders,
    responseCsp: cspHeader,
  });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};
