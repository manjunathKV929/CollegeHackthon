export interface CspOptions {
  nonce?: string;
  isProd?: boolean;
  supabaseUrl?: string | null;
}

function resolveSupabaseOrigins(supabaseUrl?: string | null): {
  httpsOrigin: string;
  wsOrigin: string;
} {
  const raw = supabaseUrl ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (raw) {
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") {
        const wsProtocol = parsed.protocol === "https:" ? "wss:" : "ws:";
        return {
          httpsOrigin: parsed.origin,
          wsOrigin: `${wsProtocol}//${parsed.host}`,
        };
      }
    } catch {
      // Fall back to canonical Supabase wildcard when URL is absent or invalid in tests.
    }
  }

  return {
    httpsOrigin: "https://*.supabase.co",
    wsOrigin: "wss://*.supabase.co",
  };
}

/**
 * Builds a strict Content-Security-Policy header value.
 * In production SSR responses, inline script execution is governed by a per-request nonce
 * and `'strict-dynamic'` rather than `'unsafe-inline'`.
 */
export function buildCspHeader(options: CspOptions = {}): string {
  const isProd = options.isProd ?? process.env.NODE_ENV === "production";
  const { httpsOrigin, wsOrigin } = resolveSupabaseOrigins(options.supabaseUrl);

  const scriptDirectives = ["'self'"];
  if (options.nonce) {
    scriptDirectives.push(`'nonce-${options.nonce}'`, "'strict-dynamic'");
  }
  if (!isProd) {
    // Next.js / React Fast Refresh requires eval in local development mode only.
    scriptDirectives.push("'unsafe-eval'");
  }

  const imgSources = ["'self'", "data:", "blob:", httpsOrigin];
  const connectSources = ["'self'", httpsOrigin, wsOrigin];

  return [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    `img-src ${imgSources.join(" ")}`,
    "font-src 'self' data:",
    "style-src 'self' 'unsafe-inline'",
    `script-src ${scriptDirectives.join(" ")}`,
    `connect-src ${connectSources.join(" ")}`,
    ...(isProd ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}
