import { redirect } from "next/navigation";
import { ProfileView } from "@/components/domain/social/profile-view";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { resolveActiveTenantContext } from "@/modules/authorization/service";
import { getCampusUserProfile } from "@/modules/social/service";

export default async function OwnProfilePage(): Promise<React.JSX.Element> {
  if (!isSupabaseConfigured()) {
    return (
      <Alert
        tone="warning"
        title="Supabase environment not configured"
        description="Configure .env.local to manage your profile."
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

  const profile = await getCampusUserProfile({
    supabase,
    tenant,
    targetUserId: user.id,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Your Profile & Privacy"
        description={`Campus identity in ${tenant.collegeName}.`}
      />
      <ProfileView initialProfile={profile} isSelf />
    </div>
  );
}
