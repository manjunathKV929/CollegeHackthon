import Link from "next/link";
import { ArrowLeft, KeyRound } from "lucide-react";
import { ResetPasswordForm } from "@/components/forms/reset-password-form";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export default async function ResetPasswordPage(): Promise<React.JSX.Element> {
  let hasSession = false;
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    hasSession = Boolean(user);
  }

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
          <Badge tone="primary">Account Recovery</Badge>
        </div>

        <Card>
          <CardHeader>
            <div className="mb-1 flex h-9 w-9 items-center justify-center rounded-lg bg-surface-muted text-primary">
              <KeyRound className="h-5 w-5" />
            </div>
            <h1 className="text-lg font-semibold leading-snug tracking-tight text-foreground">
              Set New Password
            </h1>
            <CardDescription>
              Choose a strong password of at least 10 characters for your campus account.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <ResetPasswordForm hasSession={hasSession} />
            <div className="pt-1">
              <Link href="/login" className={buttonVariants({ variant: "ghost", size: "sm" })}>
                <ArrowLeft className="h-4 w-4" />
                Back to Sign In
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
