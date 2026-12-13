import { redirect } from "next/navigation";
import { FeatureFlagsPanel } from "@/components/domain/admin/feature-flags-panel";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getTenantFeatureFlags } from "@/modules/advanced/service";
import {
  assertCollegePermission,
  resolveActiveTenantContext,
} from "@/modules/authorization/service";

export default async function AdminFeaturesPage(): Promise<React.JSX.Element> {
  if (!isSupabaseConfigured()) {
    return (
      <Alert
        tone="warning"
        title="Supabase environment not configured"
        description="Configure .env.local to manage college advanced feature flags."
      />
    );
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const tenant = await resolveActiveTenantContext({ supabase, user });
  assertCollegePermission(tenant, "college.update", { scopeType: "college" });

  const flags = await getTenantFeatureFlags({ supabase, collegeId: tenant.collegeId });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Advanced Feature Controls"
        description={`Enable or disable Phase 8 pilot modules specifically for ${tenant.collegeName}.`}
      />
      <FeatureFlagsPanel initialFlags={flags} />
    </div>
  );
}
