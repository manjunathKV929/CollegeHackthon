import { CollegeSettingsPanel } from "@/components/domain/admin/college-settings-panel";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { hasGrantedPermission } from "@/modules/authorization/permissions";
import { resolveActiveTenantContext } from "@/modules/authorization/service";
import { listAcademicTerms } from "@/modules/departments/service";
import { getCollegeDetails } from "@/modules/tenancy/admin-service";

export default async function AdminSettingsPage(): Promise<React.JSX.Element> {
  if (!isSupabaseConfigured()) {
    return (
      <Alert
        tone="warning"
        title="Supabase environment not configured"
        description="Configure .env.local to load and manage college settings."
      />
    );
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return <div />;

  const tenant = await resolveActiveTenantContext({ supabase, user });
  const [college, terms] = await Promise.all([
    getCollegeDetails({ supabase, collegeId: tenant.collegeId }),
    listAcademicTerms({ supabase, collegeId: tenant.collegeId }),
  ]);

  const canUpdateCollege = hasGrantedPermission({
    membershipStatus: tenant.membershipStatus,
    collegeStatus: tenant.collegeStatus,
    grants: tenant.grants,
    permission: "college.update",
  });
  const canManageDomains = hasGrantedPermission({
    membershipStatus: tenant.membershipStatus,
    collegeStatus: tenant.collegeStatus,
    grants: tenant.grants,
    permission: "college.domain.manage",
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="College Administration"
        description={`Configure ${college.name} profile, domains, signup policy, and academic terms.`}
        badge={<Badge tone="primary">Phase 2 Admin</Badge>}
      />

      <CollegeSettingsPanel
        initialCollege={college}
        initialTerms={terms}
        canUpdateCollege={canUpdateCollege}
        canManageDomains={canManageDomains}
      />
    </div>
  );
}
