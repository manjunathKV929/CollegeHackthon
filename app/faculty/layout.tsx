import Link from "next/link";
import { redirect } from "next/navigation";
import { StatusState } from "@/components/feedback/status-state";
import { AppShell, type NavItem } from "@/components/layout/app-shell";
import { buttonVariants } from "@/components/ui/button";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { hasAnyScopePermission } from "@/modules/authorization/permissions";
import { resolveActiveTenantContext } from "@/modules/authorization/service";

const FACULTY_NAV_ITEMS: NavItem[] = [
  { href: "/faculty", label: "Faculty Studio", icon: "briefcase" },
  { href: "/opportunities", label: "Campus Opportunities", icon: "layers" },
  { href: "/home", label: "Back to Campus", icon: "home" },
];

export default async function FacultyLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>): Promise<React.JSX.Element> {
  if (!isSupabaseConfigured()) {
    return (
      <AppShell navItems={FACULTY_NAV_ITEMS} footerNote="Faculty Workspace">
        {children}
      </AppShell>
    );
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  let tenant;
  try {
    tenant = await resolveActiveTenantContext({ supabase, user });
  } catch {
    redirect("/onboarding");
  }

  const canAccessFaculty = (
    ["opportunity.create", "announcement.create", "event.approve"] as const
  ).some((permission) =>
    hasAnyScopePermission({
      membershipStatus: tenant.membershipStatus,
      collegeStatus: tenant.collegeStatus,
      grants: tenant.grants,
      permission,
    })
  );

  if (!canAccessFaculty) {
    return (
      <AppShell navItems={[{ href: "/home", label: "Campus Home", icon: "home" }]}>
        <StatusState
          status="permission-denied"
          title="Faculty workspace restricted"
          description="Only authorized faculty, department heads, or college administrators can access this workspace."
          action={
            <Link href="/home" className={buttonVariants({ variant: "primary", size: "sm" })}>
              Return to Campus Home
            </Link>
          }
        />
      </AppShell>
    );
  }

  return (
    <AppShell navItems={FACULTY_NAV_ITEMS} footerNote={`${tenant.collegeName} · Faculty`}>
      {children}
    </AppShell>
  );
}
