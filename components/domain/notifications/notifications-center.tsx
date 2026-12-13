"use client";

import * as React from "react";
import { StatusState } from "@/components/feedback/status-state";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type {
  NotificationPreferenceRecord,
  NotificationRecord,
} from "@/modules/notifications/service";

export function NotificationsCenter({
  initialNotifications,
  initialPreferences,
}: {
  initialNotifications: NotificationRecord[];
  initialPreferences: NotificationPreferenceRecord[];
}): React.JSX.Element {
  const [notifications, setNotifications] = React.useState(initialNotifications);
  const [preferences, setPreferences] = React.useState(initialPreferences);
  const [busy, setBusy] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  async function handleMarkRead(id: string) {
    setBusy(true);
    setErrorMessage(null);
    try {
      const response = await fetch(`/api/v1/notifications/${id}/read`, { method: "PATCH" });
      const body = (await response.json()) as { data?: { readAt: string } };
      if (!response.ok || !body.data) {
        setErrorMessage("Unable to mark notification as read.");
        return;
      }
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, readAt: body.data!.readAt } : n))
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleTogglePreference(pref: NotificationPreferenceRecord) {
    setBusy(true);
    setErrorMessage(null);
    const nextEnabled = !pref.enabled;
    try {
      const response = await fetch("/api/v1/notification-preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel: "in_app",
          category: pref.category,
          enabled: nextEnabled,
        }),
      });
      if (!response.ok) {
        setErrorMessage("Unable to update notification preference.");
        return;
      }
      setPreferences((prev) =>
        prev.map((p) => (p.category === pref.category ? { ...p, enabled: nextEnabled } : p))
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="space-y-4 lg:col-span-2">
        {errorMessage ? <Alert tone="danger" title="Error" description={errorMessage} /> : null}

        {notifications.length === 0 ? (
          <StatusState
            status="empty"
            title="You're all caught up"
            description="In-app alerts for college approvals, events, opportunities, and announcements appear here."
          />
        ) : (
          <div className="space-y-3">
            {notifications.map((n) => (
              <Card key={n.id} variant="compact">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Badge tone={n.readAt ? "neutral" : "primary"}>
                        {n.readAt ? "Read" : "Unread"}
                      </Badge>
                      <span className="text-sm font-medium text-foreground">
                        {String(n.payloadSafe.title ?? n.type)}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {n.type} · {n.createdAt}
                    </p>
                  </div>
                  {!n.readAt ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => handleMarkRead(n.id)}
                    >
                      Mark Read
                    </Button>
                  ) : null}
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">In-App Notification Preferences</CardTitle>
          <CardDescription>Choose which campus updates you receive.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {preferences.map((pref) => (
            <label
              key={pref.category}
              className="flex items-center justify-between rounded-lg border border-border bg-surface-muted px-3 py-2 text-sm capitalize"
            >
              <span>{pref.category}</span>
              <input
                type="checkbox"
                checked={pref.enabled}
                disabled={busy}
                onChange={() => handleTogglePreference(pref)}
              />
            </label>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
