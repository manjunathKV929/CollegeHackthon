import "server-only";
import { z } from "zod";
import { getPublicEnv, type PublicEnv } from "@/lib/env";

const serverOnlyEnvSchema = z.object({
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),
});

export type ServerEnv = PublicEnv & z.infer<typeof serverOnlyEnvSchema>;

export function isSupabaseAdminConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.SUPABASE_SERVICE_ROLE_KEY &&
    !process.env.NEXT_PUBLIC_SUPABASE_URL.includes("your-project-ref") &&
    process.env.SUPABASE_SERVICE_ROLE_KEY.length >= 20
  );
}

export function getServerEnv(): ServerEnv {
  const pub = getPublicEnv();
  const parsed = serverOnlyEnvSchema.safeParse({
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY,
  });

  if (!parsed.success) {
    throw new Error("Server-only Supabase credentials are missing or invalid.");
  }

  return {
    ...pub,
    ...parsed.data,
  };
}
