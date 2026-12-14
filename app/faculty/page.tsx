import { FacultyDashboard } from "@/components/domain/faculty/faculty-dashboard";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { hasAnyScopePermission } from "@/modules/authorization/permissions";
import { resolveActiveTenantContext } from "@/modules/authorization/service";
import { listDepartments } from "@/modules/departments/service";
import { listAnnouncements, listOpportunities } from "@/modules/opportunities/service";

export default async function FacultyPage(): Promise<React.JSX.Element> {
  if (!isSupabaseConfigured()) {
    return (
      <Alert
        tone="warning"
        title="Supabase environment not configured"
        description="Configure .env.local to access the faculty workspace."
      />
    );
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return <div />;

  const tenant = await resolveActiveTenantContext({ supabase, user });

  const canCreateOpportunity = hasAnyScopePermission({
    membershipStatus: tenant.membershipStatus,
    collegeStatus: tenant.collegeStatus,
    grants: tenant.grants,
    permission: "opportunity.create",
  });
  const canCreateAnnouncement = hasAnyScopePermission({
    membershipStatus: tenant.membershipStatus,
    collegeStatus: tenant.collegeStatus,
    grants: tenant.grants,
    permission: "announcement.create",
  });

  const [oppPage, annPage, deptPage] = await Promise.all([
    listOpportunities({ supabase, tenant, mine: true, limit: 25, cursor: null }),
    listAnnouncements({ supabase, tenant, mine: true, limit: 25, cursor: null }),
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
        title="Faculty Workspace"
        description={`Publish verified external opportunities and audience-scoped notices for ${tenant.collegeName}.`}
      />

      <FacultyDashboard
        initialOpportunities={oppPage.items}
        initialAnnouncements={annPage.items}
        departments={deptPage.items}
        canCreateOpportunity={canCreateOpportunity}
        canCreateAnnouncement={canCreateAnnouncement}
      />
    </div>
  );
}
