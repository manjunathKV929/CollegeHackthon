import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getPublicEnv, isSupabaseConfigured } from "@/lib/env";

export interface RefreshSessionOptions {
  requestHeaders?: Headers;
  responseCsp?: string;
}

export async function refreshSessionCookie(
  request: NextRequest,
  options?: RefreshSessionOptions
): Promise<NextResponse> {
  const createNextResponse = () => {
    const nextResponse = options?.requestHeaders
      ? NextResponse.next({ request: { headers: options.requestHeaders } })
      : NextResponse.next({ request });

    if (options?.responseCsp) {
      nextResponse.headers.set("Content-Security-Policy", options.responseCsp);
    }
    return nextResponse;
  };

  let response = createNextResponse();

  if (!isSupabaseConfigured()) {
    return response;
  }

  const env = getPublicEnv();
  const supabase = createServerClient(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value);
          }
          if (options?.requestHeaders) {
            const updatedCookie = request.headers.get("cookie");
            if (updatedCookie !== null) {
              options.requestHeaders.set("cookie", updatedCookie);
            }
          }
          response = createNextResponse();
          for (const { name, value, options: cookieOptions } of cookiesToSet) {
            response.cookies.set(name, value, cookieOptions);
          }
        },
      },
    }
  );

  // Always call getUser() rather than getSession() to validate the JWT server-side.
  await supabase.auth.getUser();
  return response;
}
