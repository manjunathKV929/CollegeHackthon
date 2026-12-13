import Link from "next/link";
import { Building2 } from "lucide-react";
import { OnboardingForm } from "@/components/forms/onboarding-form";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getMeProfileAndMemberships } from "@/modules/identity/service";

export default async function OnboardingPage(): Promise<React.JSX.Element> {
  const supabaseConfigured = isSupabaseConfigured();
  let memberships: Array<{
    id: string;
    collegeName: string;
    collegeSlug: string;
    collegeStatus: string;
    membershipType: string;
    status: string;
  }> = [];
  let isAuthenticated = false;

  if (supabaseConfigured) {
    const supabase = await createSupabaseServerClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      isAuthenticated = true;
      const me = await getMeProfileAndMemberships(supabase, user);
      memberships = me.memberships;
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-12">
      <div className="w-full max-w-lg space-y-6">
        <Card>
          <CardHeader>
            <div className="mb-1 flex h-9 w-9 items-center justify-center rounded-lg bg-surface-muted text-primary">
              <Building2 className="h-5 w-5" />
            </div>
            <CardTitle>College Membership & Onboarding</CardTitle>
            <CardDescription>
              Access to CAMPUSLY requires an active membership in a verified institution.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {supabaseConfigured && !isAuthenticated ? (
              <Alert
                tone="info"
                title="Sign in required"
                description="Sign in with your institutional account before requesting college access or registering an institution."
              />
            ) : null}

            {memberships.length > 0 ? (
              <div className="space-y-2">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Your Membership Records
                </p>
                <ul className="space-y-2">
                  {memberships.map((m) => (
                    <li
                      key={m.id}
                      className="flex items-center justify-between rounded-lg border border-border bg-surface-muted px-3 py-2 text-sm"
                    >
                      <div>
                        <p className="font-medium text-foreground">{m.collegeName}</p>
                        <p className="text-xs text-muted-foreground">
                          {m.membershipType} · college {m.collegeStatus}
                        </p>
                      </div>
                      <Badge
                        tone={
                          m.status === "active"
                            ? "success"
                            : m.status === "pending"
                              ? "warning"
                              : "danger"
                        }
                      >
                        {m.status}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <OnboardingForm supabaseConfigured={supabaseConfigured} />

            <div className="flex flex-wrap gap-2 border-t border-border pt-3">
              <Link href="/login" className={buttonVariants({ variant: "outline", size: "sm" })}>
                Sign In
              </Link>
              <Link href="/home" className={buttonVariants({ variant: "ghost", size: "sm" })}>
                Campus Home
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
