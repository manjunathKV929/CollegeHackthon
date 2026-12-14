import type { EmailOtpType } from "@supabase/supabase-js";
import { NextRequest, NextResponse } from "next/server";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const ALLOWED_OTP_TYPES: readonly EmailOtpType[] = [
  "signup",
  "recovery",
  "email",
  "invite",
  "magiclink",
  "email_change",
];

/**
 * Restricts post-auth redirects strictly to same-origin relative paths,
 * preventing open redirects (//attacker.example or protocol URLs).
 */
export function sanitizeInternalNextPath(rawNext: string | null, fallback = "/onboarding"): string {
  if (!rawNext) {
    return fallback;
  }
  const trimmed = rawNext.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.includes("\\")) {
    return fallback;
  }
  return trimmed;
}

export async function GET(request: NextRequest) {
  const nextPath = sanitizeInternalNextPath(request.nextUrl.searchParams.get("next"));
  const origin = request.nextUrl.origin;

  if (!isSupabaseConfigured()) {
    return NextResponse.redirect(new URL("/login?error=auth_unconfigured", origin));
  }

  const code = request.nextUrl.searchParams.get("code");
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  const typeRaw = request.nextUrl.searchParams.get("type");

  const supabase = await createSupabaseServerClient();

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      return NextResponse.redirect(new URL(nextPath, origin));
    }
  } else if (tokenHash && typeRaw && (ALLOWED_OTP_TYPES as readonly string[]).includes(typeRaw)) {
    const { error } = await supabase.auth.verifyOtp({
      type: typeRaw as EmailOtpType,
      token_hash: tokenHash,
    });
    if (!error) {
      const target =
        typeRaw === "recovery" && nextPath === "/onboarding" ? "/reset-password" : nextPath;
      return NextResponse.redirect(new URL(target, origin));
    }
  }

  return NextResponse.redirect(new URL("/login?error=verification_failed", origin));
}
