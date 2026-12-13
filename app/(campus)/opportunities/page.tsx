import { redirect } from "next/navigation";
import { OpportunitiesBoard } from "@/components/domain/opportunities/opportunities-board";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { resolveActiveTenantContext } from "@/modules/authorization/service";
import { listAnnouncements, listOpportunities } from "@/modules/opportunities/service";

export default async function CampusOpportunitiesPage(): Promise<React.JSX.Element> {
  if (!isSupabaseConfigured()) {
    return (
      <Alert
        tone="warning"
        title="Supabase environment not configured"
        description="Configure .env.local to view campus opportunities."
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

  const [oppPage, annPage] = await Promise.all([
    listOpportunities({ supabase, tenant, status: "published", limit: 30, cursor: null }),
    listAnnouncements({ supabase, tenant, limit: 30, cursor: null }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Opportunities & Notices"
        description={`External opportunities and official announcements scoped to ${tenant.collegeName}.`}
      />
      <OpportunitiesBoard opportunities={oppPage.items} announcements={annPage.items} />
    </div>
  );
}
