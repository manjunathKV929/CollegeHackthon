"use client";

import * as React from "react";
import { StatusState } from "@/components/feedback/status-state";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { ModerationReportRecord } from "@/modules/social/service";

export function ModerationQueuePanel({
  initialReports,
}: {
  initialReports: ModerationReportRecord[];
}): React.JSX.Element {
  const [reports, setReports] = React.useState(initialReports);
  const [reasons, setReasons] = React.useState<Record<string, string>>({});
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{
    tone: "success" | "danger";
    text: string;
  } | null>(null);

  async function handleAction(
    reportId: string,
    action: "hide_post" | "hide_comment" | "dismiss_report"
  ) {
    setBusyId(reportId);
    setFeedback(null);
    try {
      const reasonText = reasons[reportId]?.trim() || `Moderation action: ${action}`;
      const response = await fetch(`/api/v1/moderation/reports/${reportId}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, reason: reasonText }),
      });
      const body = (await response.json()) as {
        data?: { status: string };
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setFeedback({
          tone: "danger",
          text: body.error?.message ?? "Unable to resolve report.",
        });
        return;
      }

      setReports((prev) =>
        prev.map((r) => (r.id === reportId ? { ...r, status: body.data!.status } : r))
      );
      setFeedback({ tone: "success", text: "Moderation decision recorded and audited." });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      {feedback ? (
        <Alert
          tone={feedback.tone}
          title={feedback.tone === "success" ? "Resolved" : "Error"}
          description={feedback.text}
        />
      ) : null}

      {reports.length === 0 ? (
        <StatusState
          status="empty"
          title="Moderation queue is clear"
          description="Submitted content and safety reports in your college will appear here."
        />
      ) : (
        <div className="space-y-4">
          {reports.map((report) => {
            const busy = busyId === report.id;
            return (
              <Card key={report.id}>
                <CardHeader>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-base">
                        Reported {report.targetType} ({report.reason})
                      </CardTitle>
                      <CardDescription>
                        Target ID: <span className="font-mono text-xs">{report.targetId}</span>
                      </CardDescription>
                    </div>
                    <Badge tone={report.status === "open" ? "warning" : "success"}>
                      {report.status}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  {report.details ? (
                    <p className="text-sm text-muted-foreground">{report.details}</p>
                  ) : null}
                  {report.status === "open" ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        aria-label={`Moderation note for report ${report.id}`}
                        placeholder="Audit reason"
                        value={reasons[report.id] ?? ""}
                        onChange={(e) =>
                          setReasons((prev) => ({ ...prev, [report.id]: e.target.value }))
                        }
                        className="max-w-sm"
                        disabled={busy}
                      />
                      {report.targetType === "post" ? (
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={busy}
                          onClick={() => handleAction(report.id, "hide_post")}
                        >
                          Hide Post
                        </Button>
                      ) : null}
                      {report.targetType === "comment" ? (
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={busy}
                          onClick={() => handleAction(report.id, "hide_comment")}
                        >
                          Hide Comment
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => handleAction(report.id, "dismiss_report")}
                      >
                        Dismiss
                      </Button>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
