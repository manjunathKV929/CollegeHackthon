import { redirect } from "next/navigation";
import { TeamFinderBoard } from "@/components/domain/advanced/team-finder-board";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  getTenantFeatureFlags,
  listTeamPosts,
  type TeamPostRecord,
} from "@/modules/advanced/service";
import { resolveActiveTenantContext } from "@/modules/authorization/service";

export default async function TeamFinderPage(): Promise<React.JSX.Element> {
  if (!isSupabaseConfigured()) {
    return (
      <Alert
        tone="warning"
        title="Supabase environment not configured"
        description="Configure .env.local to browse and join college team finder posts."
      />
    );
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  let tenant;
  try {
    tenant = await resolveActiveTenantContext({ supabase, user });
  } catch {
    redirect("/onboarding");
  }

  const flags = await getTenantFeatureFlags({ supabase, collegeId: tenant.collegeId });
  const initialPosts: TeamPostRecord[] = flags.team_finder_enabled
    ? await listTeamPosts({ supabase, tenant })
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Campus Team Finder"
        description={`Collaborate with verified members at ${tenant.collegeName}.`}
      />
      <TeamFinderBoard
        enabled={flags.team_finder_enabled}
        currentUserId={tenant.userId}
        initialPosts={initialPosts}
      />
    </div>
  );
}
