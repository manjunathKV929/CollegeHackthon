"use client";

import * as React from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { TenantFeatureFlags, TenantFeatureKey } from "@/modules/advanced/schemas";

const FEATURE_ITEMS: Array<{
  key: TenantFeatureKey;
  title: string;
  description: string;
}> = [
  {
    key: "calendar_export_enabled",
    title: "Calendar Integration (.ics Export)",
    description:
      "Allow verified college members to download RFC 5545 .ics schedules for campus events and personal registrations.",
  },
  {
    key: "certificates_enabled",
    title: "Verified Event Certificates",
    description:
      "Allow event organizers and staff to issue verifiable participation certificates exclusively to checked-in attendees.",
  },
  {
    key: "transcript_enabled",
    title: "Co-Curricular Transcript",
    description:
      "Enable students to view and export their verified college clubs, attendance history, and certificates.",
  },
  {
    key: "team_finder_enabled",
    title: "Campus Team Finder",
    description:
      "Allow college members to recruit hackathon, project, and event teammates inside their college boundary.",
  },
];

export function FeatureFlagsPanel({
  initialFlags,
}: {
  initialFlags: TenantFeatureFlags;
}): React.JSX.Element {
  const [flags, setFlags] = React.useState<TenantFeatureFlags>(initialFlags);
  const [busyKey, setBusyKey] = React.useState<TenantFeatureKey | null>(null);
  const [feedback, setFeedback] = React.useState<{
    tone: "success" | "danger";
    text: string;
  } | null>(null);

  async function toggleFlag(key: TenantFeatureKey) {
    const nextValue = !flags[key];
    setBusyKey(key);
    setFeedback(null);

    try {
      const response = await fetch("/api/v1/college/features", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [key]: nextValue }),
      });
      const body = (await response.json()) as {
        data?: TenantFeatureFlags;
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setFeedback({
          tone: "danger",
          text: body.error?.message ?? "Unable to update feature setting.",
        });
        return;
      }

      setFlags(body.data);
      setFeedback({
        tone: "success",
        text: "Tenant advanced feature configuration updated and audited.",
      });
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="space-y-4">
      {feedback ? (
        <Alert
          tone={feedback.tone}
          title={feedback.tone === "success" ? "Settings Saved" : "Update Failed"}
          description={feedback.text}
        />
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        {FEATURE_ITEMS.map((item) => {
          const enabled = flags[item.key];
          return (
            <Card key={item.key}>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base">{item.title}</CardTitle>
                  <Badge tone={enabled ? "success" : "neutral"}>
                    {enabled ? "Enabled" : "Disabled"}
                  </Badge>
                </div>
                <CardDescription>{item.description}</CardDescription>
              </CardHeader>
              <CardContent>
                <Button
                  variant={enabled ? "secondary" : "primary"}
                  size="sm"
                  disabled={busyKey !== null}
                  onClick={() => void toggleFlag(item.key)}
                >
                  {busyKey === item.key
                    ? "Saving..."
                    : enabled
                      ? "Disable Feature"
                      : "Enable Feature"}
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
