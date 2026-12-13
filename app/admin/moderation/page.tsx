import { ModerationQueuePanel } from "@/components/domain/admin/moderation-queue-panel";
import { StatusState } from "@/components/feedback/status-state";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { hasGrantedPermission } from "@/modules/authorization/permissions";
import { resolveActiveTenantContext } from "@/modules/authorization/service";
import { listModerationReports } from "@/modules/social/service";

export default async function AdminModerationPage(): Promise<React.JSX.Element> {
  if (!isSupabaseConfigured()) {
    return (
      <Alert
        tone="warning"
        title="Supabase environment not configured"
        description="Configure .env.local to review moderation reports."
      />
    );
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return <div />;

  const tenant = await resolveActiveTenantContext({ supabase, user });
  const canModerate = hasGrantedPermission({
    membershipStatus: tenant.membershipStatus,
    collegeStatus: tenant.collegeStatus,
    grants: tenant.grants,
    permission: "social.moderate",
  });

  if (!canModerate) {
    return (
      <StatusState
        status="permission-denied"
        title="Moderation queue restricted"
        description="You do not hold permission to moderate campus reports."
      />
    );
  }

  const page = await listModerationReports({ supabase, tenant, limit: 50, cursor: null });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Content Moderation Queue"
        description={`Review and resolve tenant-scoped safety reports for ${tenant.collegeName}.`}
      />
      <ModerationQueuePanel initialReports={page.items} />
    </div>
  );
}
