import "server-only";
import { createClient } from "@supabase/supabase-js";
import { getServerEnv } from "@/lib/env.server";

/**
 * Privileged service-role Supabase client.
 * Server-only (`server-only` enforced). Never use as a shortcut around user authorization;
 * reserve for pre-membership invitation verification, platform operator actions, and system jobs.
 */
export function createSupabaseAdminClient() {
  const env = getServerEnv();
  return createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
