import { EventApprovalsPanel } from "@/components/domain/admin/event-approvals-panel";
import { StatusState } from "@/components/feedback/status-state";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { hasGrantedPermission } from "@/modules/authorization/permissions";
import { resolveActiveTenantContext } from "@/modules/authorization/service";
import { listEvents } from "@/modules/events/service";

export default async function AdminEventsPage(): Promise<React.JSX.Element> {
  if (!isSupabaseConfigured()) {
    return (
      <Alert
        tone="warning"
        title="Supabase environment not configured"
        description="Configure .env.local to review campus events."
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
    permission: "event.approve",
  });

  if (!canApprove) {
    return (
      <StatusState
        status="permission-denied"
        title="Event review restricted"
        description="You do not hold permission to approve or reject event submissions."
      />
    );
  }

  const page = await listEvents({ supabase, tenant, limit: 50, cursor: null });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Event Approvals"
        description={`Review submitted campus and club events for ${tenant.collegeName}.`}
      />

      <EventApprovalsPanel initialEvents={page.items} />
    </div>
  );
}
