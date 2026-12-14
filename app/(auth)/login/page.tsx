import Link from "next/link";
import { ArrowLeft, Shield } from "lucide-react";
import { AuthForm } from "@/components/forms/auth-form";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { isSupabaseConfigured } from "@/lib/env";

export default async function LoginPage({
  searchParams,
}: {
  searchParams?: Promise<{ error?: string }>;
}): Promise<React.JSX.Element> {
  const supabaseConfigured = isSupabaseConfigured();
  const resolved = searchParams ? await searchParams : undefined;
  const initialError =
    resolved?.error === "verification_failed"
      ? "Email verification link is invalid or expired. Request a new link below."
      : null;

  return (
    <main
      id="main-content"
      className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-12"
    >
      <div className="w-full max-w-md space-y-6">
        <div className="flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2 font-semibold text-foreground">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
              C
            </span>
            <span>CAMPUSLY</span>
          </Link>
          <Badge tone="primary">Campus Access</Badge>
        </div>

        <Card>
          <CardHeader>
            <div className="mb-1 flex h-9 w-9 items-center justify-center rounded-lg bg-surface-muted text-primary">
              <Shield className="h-5 w-5" />
            </div>
            <h1 className="text-lg font-semibold leading-snug tracking-tight text-foreground">
              Institutional Sign In
            </h1>
            <CardDescription>
              Sign in or create an account to access your verified college workspace.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <AuthForm supabaseConfigured={supabaseConfigured} initialError={initialError} />
            <div className="pt-1">
              <Link href="/" className={buttonVariants({ variant: "ghost", size: "sm" })}>
                <ArrowLeft className="h-4 w-4" />
                Back to Overview
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
