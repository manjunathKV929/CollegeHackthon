import { AuditLogsPanel } from "@/components/domain/admin/audit-logs-panel";
import { StatusState } from "@/components/feedback/status-state";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { hasGrantedPermission } from "@/modules/authorization/permissions";
import { resolveActiveTenantContext } from "@/modules/authorization/service";
import { listCollegeAuditLogs } from "@/modules/tenancy/admin-service";

export default async function AdminAuditPage(): Promise<React.JSX.Element> {
  if (!isSupabaseConfigured()) {
    return (
      <Alert
        tone="warning"
        title="Supabase environment not configured"
        description="Configure .env.local to view college audit logs."
      />
    );
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return <div />;

  const tenant = await resolveActiveTenantContext({ supabase, user });
  const canReadAudit = hasGrantedPermission({
    membershipStatus: tenant.membershipStatus,
    collegeStatus: tenant.collegeStatus,
    grants: tenant.grants,
    permission: "college.audit.read",
  });

  if (!canReadAudit) {
    return (
      <StatusState
        status="permission-denied"
        title="Audit logs restricted"
        description="You do not hold permission to view audit records for this college."
      />
    );
  }

  const page = await listCollegeAuditLogs({
    supabase,
    collegeId: tenant.collegeId,
    limit: 25,
    cursor: null,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Audit Logs"
        description={`Tenant-scoped security and administrative events for ${tenant.collegeName}.`}
      />

      <AuditLogsPanel initialLogs={page.items} initialNextCursor={page.nextCursor} />
    </div>
  );
}
