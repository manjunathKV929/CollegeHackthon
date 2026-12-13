import { redirect } from "next/navigation";
import { NotificationsCenter } from "@/components/domain/notifications/notifications-center";
import { PageHeader } from "@/components/layout/page-header";
import { Alert } from "@/components/ui/alert";
import { isSupabaseConfigured } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { resolveActiveTenantContext } from "@/modules/authorization/service";
import { listMyNotifications, listNotificationPreferences } from "@/modules/notifications/service";

export default async function CampusNotificationsPage(): Promise<React.JSX.Element> {
  if (!isSupabaseConfigured()) {
    return (
      <Alert
        tone="warning"
        title="Supabase environment not configured"
        description="Configure .env.local to view notifications."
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

  const [notifPage, prefs] = await Promise.all([
    listMyNotifications({ supabase, tenant, limit: 30, cursor: null }),
    listNotificationPreferences({ supabase, tenant }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications"
        description={`In-app updates and preferences for ${tenant.collegeName}.`}
      />
      <NotificationsCenter initialNotifications={notifPage.items} initialPreferences={prefs} />
    </div>
  );
}
