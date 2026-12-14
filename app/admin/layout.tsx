import Link from "next/link";
import { redirect } from "next/navigation";
import { StatusState } from "@/components/feedback/status-state";
import { AppShell, type NavItem } from "@/components/layout/app-shell";
import { buttonVariants } from "@/components/ui/button";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { hasAnyScopePermission } from "@/modules/authorization/permissions";
import { resolveActiveTenantContext } from "@/modules/authorization/service";

const ADMIN_NAV_ITEMS: NavItem[] = [
  { href: "/admin", label: "College Settings", icon: "settings" },
  { href: "/admin/departments", label: "Departments", icon: "layers" },
  { href: "/admin/clubs", label: "Clubs Queue", icon: "building" },
  { href: "/admin/events", label: "Events Queue", icon: "layers" },
  { href: "/admin/opportunities", label: "Opportunities Queue", icon: "briefcase" },
  { href: "/admin/moderation", label: "Moderation", icon: "audit" },
  { href: "/admin/members", label: "Members & Invites", icon: "users" },
  { href: "/admin/audit", label: "Audit Logs", icon: "audit" },
  { href: "/admin/features", label: "Advanced Features", icon: "settings" },
  { href: "/home", label: "Back to Campus", icon: "home" },
];

export default async function AdminLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>): Promise<React.JSX.Element> {
  if (!isSupabaseConfigured()) {
    return (
      <AppShell navItems={ADMIN_NAV_ITEMS} footerNote="College Administration">
        {children}
      </AppShell>
    );
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  let tenant;
  try {
    tenant = await resolveActiveTenantContext({ supabase, user });
  } catch {
    redirect("/onboarding");
  }

  const canAccessAdmin = (
    [
      "college.update",
      "department.manage",
      "club.approve",
      "event.approve",
      "college.membership.read",
      "college.role.assign",
      "college.audit.read",
      "social.moderate",
      "opportunity.approve",
    ] as const
  ).some((permission) =>
    hasAnyScopePermission({
      membershipStatus: tenant.membershipStatus,
      collegeStatus: tenant.collegeStatus,
      grants: tenant.grants,
      permission,
    })
  );

  if (!canAccessAdmin) {
    return (
      <AppShell navItems={[{ href: "/home", label: "Campus Home", icon: "home" }]}>
        <StatusState
          status="permission-denied"
          title="College administration access required"
          description="Only authorized college administrators or department managers can access this area."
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
    <AppShell
      navItems={ADMIN_NAV_ITEMS}
      footerNote={`${tenant.collegeName} (${tenant.collegeSlug})`}
    >
      {children}
    </AppShell>
  );
}
