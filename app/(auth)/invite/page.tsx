import Link from "next/link";
import { MailCheck } from "lucide-react";
import { InviteForm } from "@/components/forms/invite-form";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isSupabaseConfigured } from "@/lib/env";

export default async function InvitePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}): Promise<React.JSX.Element> {
  const params = await searchParams;
  const supabaseConfigured = isSupabaseConfigured();

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <Card>
          <CardHeader>
            <div className="mb-1 flex h-9 w-9 items-center justify-center rounded-lg bg-surface-muted text-primary">
              <MailCheck className="h-5 w-5" />
            </div>
            <CardTitle>Accept College Invitation</CardTitle>
            <CardDescription>
              Join your institution using the single-use invitation issued by your college admin.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <InviteForm initialToken={params.token ?? ""} supabaseConfigured={supabaseConfigured} />
            <Link href="/" className={buttonVariants({ variant: "ghost", size: "sm" })}>
              Back to Overview
            </Link>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
