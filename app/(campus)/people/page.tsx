import { redirect } from "next/navigation";
import { PeopleDirectory } from "@/components/domain/social/people-directory";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { resolveActiveTenantContext } from "@/modules/authorization/service";
import { listCampusPeople } from "@/modules/social/service";

export default async function CampusPeoplePage(): Promise<React.JSX.Element> {
  if (!isSupabaseConfigured()) {
    return (
      <Alert
        tone="warning"
        title="Supabase environment not configured"
        description="Configure .env.local to discover campus peers."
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

  const people = await listCampusPeople({ supabase, tenant });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Campus People"
        description={`Connect with peers and faculty inside ${tenant.collegeName}.`}
      />
      <PeopleDirectory initialPeople={people} />
    </div>
  );
}
