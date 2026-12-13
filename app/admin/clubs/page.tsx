import { ClubApprovalsPanel } from "@/components/domain/admin/club-approvals-panel";
import { StatusState } from "@/components/feedback/status-state";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { hasGrantedPermission } from "@/modules/authorization/permissions";
import { resolveActiveTenantContext } from "@/modules/authorization/service";
import { listClubs } from "@/modules/clubs/service";

export default async function AdminClubsPage(): Promise<React.JSX.Element> {
  if (!isSupabaseConfigured()) {
    return (
      <Alert
        tone="warning"
        title="Supabase environment not configured"
        description="Configure .env.local to review club proposals."
      />
    );
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return <div />;

  const tenant = await resolveActiveTenantContext({ supabase, user });
  const canApprove = hasGrantedPermission({
    membershipStatus: tenant.membershipStatus,
    collegeStatus: tenant.collegeStatus,
    grants: tenant.grants,
    permission: "club.approve",
  });

  if (!canApprove) {
    return (
      <StatusState
        status="permission-denied"
        title="Club review restricted"
        description="You do not hold permission to approve or reject club proposals."
      />
    );
  }

  const page = await listClubs({ supabase, tenant, limit: 50, cursor: null });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Club Approvals & Governance"
        description={`Review club proposals and manage club lifecycle for ${tenant.collegeName}.`}
      />

      <ClubApprovalsPanel initialClubs={page.items} />
    </div>
  );
}
