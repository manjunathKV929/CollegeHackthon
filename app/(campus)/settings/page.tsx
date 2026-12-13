import { redirect } from "next/navigation";
import { PrivacySettingsPanel } from "@/components/domain/privacy/privacy-settings-panel";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { resolveActiveTenantContext } from "@/modules/authorization/service";
import { getActiveDeletionRequest } from "@/modules/privacy/service";

export default async function CampusSettingsPage(): Promise<React.JSX.Element> {
  if (!isSupabaseConfigured()) {
    return (
      <Alert
        tone="warning"
        title="Supabase environment not configured"
        description="Configure .env.local to manage privacy export and deletion workflows."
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

  const activeDeletion = await getActiveDeletionRequest({ supabase, tenant });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings & Data Privacy"
        description={`Data portability, retention, and account lifecycle for ${tenant.collegeName}.`}
      />
      <PrivacySettingsPanel initialDeletionRequest={activeDeletion} />
    </div>
  );
}
