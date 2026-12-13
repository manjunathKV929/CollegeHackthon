import { redirect } from "next/navigation";
import { EventsDirectory } from "@/components/domain/events/events-directory";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { hasGrantedPermission } from "@/modules/authorization/permissions";
import { resolveActiveTenantContext } from "@/modules/authorization/service";
import { listClubs } from "@/modules/clubs/service";
import { listEvents } from "@/modules/events/service";

export default async function CampusEventsPage(): Promise<React.JSX.Element> {
  if (!isSupabaseConfigured()) {
    return (
      <Alert
        tone="warning"
        title="Supabase environment not configured"
        description="Configure .env.local to discover and manage campus events."
      />
    );
  }

  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    redirect("/login");
  }

  let tenant;
  try {
    tenant = await resolveActiveTenantContext({ supabase, user });
  } catch {
    redirect("/onboarding");
  }

  const canCreateEvent =
    hasGrantedPermission({
      membershipStatus: tenant.membershipStatus,
      collegeStatus: tenant.collegeStatus,
      grants: tenant.grants,
      permission: "event.create",
    }) || tenant.grants.some((g) => g.revokedAt === null && g.permissions.includes("event.create"));

  const [publishedPage, myEventsPage, approvedClubsPage] = await Promise.all([
    listEvents({ supabase, tenant, status: "published", limit: 50, cursor: null }),
    canCreateEvent
      ? listEvents({ supabase, tenant, mine: true, limit: 25, cursor: null })
      : Promise.resolve({ items: [], nextCursor: null }),
    canCreateEvent
      ? listClubs({ supabase, tenant, status: "approved", limit: 50, cursor: null })
      : Promise.resolve({ items: [], nextCursor: null }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Campus Events"
        description={`Discover workshops, seminars, hackathons, and club events at ${tenant.collegeName}.`}
      />

      <EventsDirectory
        initialEvents={publishedPage.items}
        myEvents={myEventsPage.items}
        approvedClubs={approvedClubsPage.items}
        canCreateEvent={canCreateEvent}
      />
    </div>
  );
}
