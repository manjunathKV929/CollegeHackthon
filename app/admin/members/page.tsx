import { MembersPanel } from "@/components/domain/admin/members-panel";
import { StatusState } from "@/components/feedback/status-state";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { hasGrantedPermission } from "@/modules/authorization/permissions";
import { resolveActiveTenantContext } from "@/modules/authorization/service";
import { listCollegeMembers } from "@/modules/tenancy/admin-service";

export default async function AdminMembersPage(): Promise<React.JSX.Element> {
  if (!isSupabaseConfigured()) {
    return (
      <Alert
        tone="warning"
        title="Supabase environment not configured"
        description="Configure .env.local to manage college memberships."
      />
    );
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return <div />;

  const tenant = await resolveActiveTenantContext({ supabase, user });
  const canReadMembers = hasGrantedPermission({
    membershipStatus: tenant.membershipStatus,
    collegeStatus: tenant.collegeStatus,
    grants: tenant.grants,
    permission: "college.membership.read",
  });

  if (!canReadMembers) {
    return (
      <StatusState
        status="permission-denied"
        title="Membership directory restricted"
        description="You do not hold permission to view college membership records."
      />
    );
  }

  const canDecideMembership = hasGrantedPermission({
    membershipStatus: tenant.membershipStatus,
    collegeStatus: tenant.collegeStatus,
    grants: tenant.grants,
    permission: "college.membership.decide",
  });
  const canInvite = hasGrantedPermission({
    membershipStatus: tenant.membershipStatus,
    collegeStatus: tenant.collegeStatus,
    grants: tenant.grants,
    permission: "college.invitation.create",
  });

  const membersPage = await listCollegeMembers({
    supabase,
    collegeId: tenant.collegeId,
    limit: 25,
    cursor: null,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Members & Invitations"
        description={`Review membership requests and issue institutional invitations for ${tenant.collegeName}.`}
      />

      <MembersPanel
        initialMembers={membersPage.items}
        initialNextCursor={membersPage.nextCursor}
        canDecideMembership={canDecideMembership}
        canInvite={canInvite}
      />
    </div>
  );
}
