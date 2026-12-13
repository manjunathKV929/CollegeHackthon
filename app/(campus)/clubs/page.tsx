import { redirect } from "next/navigation";
import { ClubsDirectory } from "@/components/domain/clubs/clubs-directory";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { hasGrantedPermission } from "@/modules/authorization/permissions";
import { resolveActiveTenantContext } from "@/modules/authorization/service";
import { listClubs } from "@/modules/clubs/service";
import { listDepartments } from "@/modules/departments/service";

export default async function CampusClubsPage(): Promise<React.JSX.Element> {
  if (!isSupabaseConfigured()) {
    return (
      <Alert
        tone="warning"
        title="Supabase environment not configured"
        description="Configure .env.local to view and propose campus clubs."
      />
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

  const canPropose = hasGrantedPermission({
    membershipStatus: tenant.membershipStatus,
    collegeStatus: tenant.collegeStatus,
    grants: tenant.grants,
    permission: "club.propose",
  });

  const [approvedPage, myProposalsPage, departmentsPage] = await Promise.all([
    listClubs({ supabase, tenant, status: "approved", limit: 50, cursor: null }),
    listClubs({ supabase, tenant, mine: true, limit: 25, cursor: null }),
    listDepartments({
      supabase,
      collegeId: tenant.collegeId,
      status: "active",
      limit: 50,
      cursor: null,
    }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Campus Clubs"
        description={`Discover student organizations and propose new clubs at ${tenant.collegeName}.`}
      />

      <ClubsDirectory
        initialClubs={approvedPage.items}
        myProposals={myProposalsPage.items}
        departments={departmentsPage.items}
        canPropose={canPropose}
      />
    </div>
  );
}
