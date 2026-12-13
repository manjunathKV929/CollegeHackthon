import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { EventDetail } from "@/components/domain/events/event-detail";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { resolveActiveTenantContext } from "@/modules/authorization/service";
import { getEventDetail, listEventRegistrations } from "@/modules/events/service";

const uuidSchema = z.string().uuid();

export default async function EventDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<React.JSX.Element> {
  if (!isSupabaseConfigured()) {
    return (
      <Alert
        tone="warning"
        title="Supabase environment not configured"
        description="Configure .env.local to view event details."
      />
    );
  }

  const { id } = await params;
  const parsed = uuidSchema.safeParse(id);
  if (!parsed.success) {
    notFound();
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

  let detail;
  try {
    detail = await getEventDetail({ supabase, tenant, eventId: parsed.data });
  } catch {
    notFound();
  }

  const attendees = detail.canScanCheckIn
    ? await listEventRegistrations({ supabase, tenant, eventId: parsed.data })
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        title={detail.event.title}
        description={`Category: ${detail.event.category.replace("_", " ")} · ${tenant.collegeName}`}
      />

      <EventDetail
        initialEvent={detail.event}
        initialRegisteredCount={detail.registeredCount}
        initialWaitlistCount={detail.waitlistCount}
        initialMyRegistration={detail.myRegistration}
        initialWaitlistPosition={detail.myWaitlistPosition}
        canScanCheckIn={detail.canScanCheckIn}
        initialAttendees={attendees}
      />
    </div>
  );
}
