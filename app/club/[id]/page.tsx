import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { ClubDashboard } from "@/components/domain/clubs/club-dashboard";
import { AppShell, type NavItem } from "@/components/layout/app-shell";
import { Alert } from "@/components/ui/alert";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { hasGrantedPermission } from "@/modules/authorization/permissions";
import { resolveActiveTenantContext } from "@/modules/authorization/service";
import { getClubAnalytics, getClubById } from "@/modules/clubs/service";

const uuidSchema = z.string().uuid();

const CLUB_NAV_ITEMS: NavItem[] = [
  { href: "/home", label: "Campus Home", icon: "home" },
  { href: "/clubs", label: "All Clubs", icon: "users" },
  { href: "/onboarding", label: "College Access", icon: "building" },
];

export default async function ClubPage({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<React.JSX.Element> {
  if (!isSupabaseConfigured()) {
    return (
      <AppShell navItems={CLUB_NAV_ITEMS}>
        <Alert
          tone="warning"
          title="Supabase environment not configured"
          description="Configure .env.local to view club details."
        />
      </AppShell>
    );
  }

  const { id } = await params;
  const parsedId = uuidSchema.safeParse(id);
  if (!parsedId.success) {
    notFound();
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

  let detail;
  try {
    detail = await getClubById({ supabase, tenant, clubId: parsedId.data });
  } catch {
    notFound();
  }

  const canManageMembers =
    hasGrantedPermission({
      membershipStatus: tenant.membershipStatus,
      collegeStatus: tenant.collegeStatus,
      grants: tenant.grants,
      permission: "club.member.manage",
      targetScope: { scopeType: "club", scopeId: detail.club.id },
    }) ||
    hasGrantedPermission({
      membershipStatus: tenant.membershipStatus,
      collegeStatus: tenant.collegeStatus,
      grants: tenant.grants,
      permission: "club.approve",
    });

  const canUpdateClub =
    hasGrantedPermission({
      membershipStatus: tenant.membershipStatus,
      collegeStatus: tenant.collegeStatus,
      grants: tenant.grants,
      permission: "club.update",
      targetScope: { scopeType: "club", scopeId: detail.club.id },
    }) ||
    (detail.club.createdBy === tenant.userId &&
      (detail.club.status === "draft" || detail.club.status === "changes_requested"));

  const canHandoverPresident =
    hasGrantedPermission({
      membershipStatus: tenant.membershipStatus,
      collegeStatus: tenant.collegeStatus,
      grants: tenant.grants,
      permission: "club.update",
      targetScope: { scopeType: "club", scopeId: detail.club.id },
    }) ||
    hasGrantedPermission({
      membershipStatus: tenant.membershipStatus,
      collegeStatus: tenant.collegeStatus,
      grants: tenant.grants,
      permission: "club.approve",
    });

  const analytics = canManageMembers
    ? await getClubAnalytics({ supabase, tenant, clubId: detail.club.id })
    : null;

  return (
    <AppShell navItems={CLUB_NAV_ITEMS} footerNote={`${tenant.collegeName} · ${detail.club.name}`}>
      <ClubDashboard
        initialClub={detail.club}
        initialMembershipStatus={detail.myMembershipStatus}
        initialMembers={detail.members}
        initialLeadershipHistory={detail.leadershipHistory}
        analytics={analytics}
        canManageMembers={canManageMembers}
        canUpdateClub={canUpdateClub}
        canHandoverPresident={canHandoverPresident}
      />
    </AppShell>
  );
}
