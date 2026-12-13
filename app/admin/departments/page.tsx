import { DepartmentsPanel } from "@/components/domain/admin/departments-panel";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { hasGrantedPermission } from "@/modules/authorization/permissions";
import { resolveActiveTenantContext } from "@/modules/authorization/service";
import { listDepartments } from "@/modules/departments/service";
import { listCollegeMembers } from "@/modules/tenancy/admin-service";

export default async function AdminDepartmentsPage(): Promise<React.JSX.Element> {
  if (!isSupabaseConfigured()) {
    return (
      <Alert
        tone="warning"
        title="Supabase environment not configured"
        description="Configure .env.local to manage college departments."
      />
    );
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return <div />;

  const tenant = await resolveActiveTenantContext({ supabase, user });
  const canManageDepartments = hasGrantedPermission({
    membershipStatus: tenant.membershipStatus,
    collegeStatus: tenant.collegeStatus,
    grants: tenant.grants,
    permission: "department.manage",
  });
  const canReadMembers = hasGrantedPermission({
    membershipStatus: tenant.membershipStatus,
    collegeStatus: tenant.collegeStatus,
    grants: tenant.grants,
    permission: "college.membership.read",
  });

  const [departmentsPage, membersPage] = await Promise.all([
    listDepartments({
      supabase,
      collegeId: tenant.collegeId,
      limit: 50,
      cursor: null,
    }),
    canReadMembers
      ? listCollegeMembers({
          supabase,
          collegeId: tenant.collegeId,
          status: "active",
          limit: 100,
          cursor: null,
        })
      : Promise.resolve({ items: [], nextCursor: null }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Departments"
        description={`Manage academic departments and department heads for ${tenant.collegeName}.`}
      />

      <DepartmentsPanel
        initialDepartments={departmentsPage.items}
        activeMembers={membersPage.items}
        canManageDepartments={canManageDepartments}
      />
    </div>
  );
}
