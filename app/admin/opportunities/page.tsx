import { OpportunityApprovalsPanel } from "@/components/domain/admin/opportunity-approvals-panel";
import { StatusState } from "@/components/feedback/status-state";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { hasGrantedPermission } from "@/modules/authorization/permissions";
import { resolveActiveTenantContext } from "@/modules/authorization/service";
import { listOpportunities } from "@/modules/opportunities/service";

export default async function AdminOpportunitiesPage(): Promise<React.JSX.Element> {
  if (!isSupabaseConfigured()) {
    return (
      <Alert
        tone="warning"
        title="Supabase environment not configured"
        description="Configure .env.local to review opportunities."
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
    permission: "opportunity.approve",
  });

  if (!canApprove) {
    return (
      <StatusState
        status="permission-denied"
        title="Opportunity review restricted"
        description="You do not hold permission to approve external opportunities."
      />
    );
  }

  const page = await listOpportunities({ supabase, tenant, limit: 50, cursor: null });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Opportunity Approvals"
        description={`Verify and publish external opportunities shared inside ${tenant.collegeName}.`}
      />
      <OpportunityApprovalsPanel initialOpportunities={page.items} />
    </div>
  );
}
