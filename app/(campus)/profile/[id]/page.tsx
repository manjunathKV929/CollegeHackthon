import { redirect } from "next/navigation";
import { z } from "zod";
import { ProfileView } from "@/components/domain/social/profile-view";
import { StatusState } from "@/components/feedback/status-state";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { resolveActiveTenantContext } from "@/modules/authorization/service";
import { getCampusUserProfile } from "@/modules/social/service";

const uuidSchema = z.string().uuid();

export default async function CampusMemberProfilePage({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<React.JSX.Element> {
  if (!isSupabaseConfigured()) {
    return (
      <Alert
        tone="warning"
        title="Supabase environment not configured"
        description="Configure .env.local to view campus profiles."
      />
    );
  }

  const { id } = await params;
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) {
    return (
      <StatusState status="empty" title="Profile not found" description="Invalid profile ID." />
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

  let profile = null;
  try {
    profile = await getCampusUserProfile({
      supabase,
      tenant,
      targetUserId: parsed.data,
    });
  } catch {
    profile = null;
  }

  if (!profile) {
    return (
      <StatusState
        status="permission-denied"
        title="Profile restricted or unavailable"
        description="This profile is either private, restricted to followers, blocked, or belongs to another institution."
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={profile.displayName}
        description={`Member profile at ${tenant.collegeName}`}
      />
      <ProfileView initialProfile={profile} isSelf={parsed.data === user.id} />
    </div>
  );
}
