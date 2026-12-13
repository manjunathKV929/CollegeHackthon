"use client";

import * as React from "react";
import { StatusState } from "@/components/feedback/status-state";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { OpportunityRecord } from "@/modules/opportunities/service";

export function OpportunityApprovalsPanel({
  initialOpportunities,
}: {
  initialOpportunities: OpportunityRecord[];
}): React.JSX.Element {
  const [items, setItems] = React.useState(initialOpportunities);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{
    tone: "success" | "danger";
    text: string;
  } | null>(null);

  async function handleDecision(id: string, decision: "approve" | "reject") {
    setBusyId(id);
    setFeedback(null);
    try {
      const response = await fetch(`/api/v1/opportunities/${id}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      const body = (await response.json()) as {
        data?: OpportunityRecord;
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setFeedback({ tone: "danger", text: body.error?.message ?? "Decision failed." });
        return;
      }
      setItems((prev) => prev.map((o) => (o.id === id ? body.data! : o)));
      setFeedback({
        tone: "success",
        text: `Opportunity updated to ${body.data.status}.`,
      });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      {feedback ? (
        <Alert
          tone={feedback.tone}
          title={feedback.tone === "success" ? "Updated" : "Error"}
          description={feedback.text}
        />
      ) : null}

      {items.length === 0 ? (
        <StatusState
          status="empty"
          title="No submitted opportunities"
          description="Faculty-submitted external opportunities awaiting review will appear here."
        />
      ) : (
        <div className="space-y-4">
          {items.map((opp) => (
            <Card key={opp.id}>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">{opp.title}</CardTitle>
                    <CardDescription>
                      {opp.organizer} ·{" "}
                      <a
                        href={opp.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-primary hover:underline"
                      >
                        {opp.sourceUrl}
                      </a>
                    </CardDescription>
                  </div>
                  <Badge tone={opp.status === "published" ? "success" : "warning"}>
                    {opp.status}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="flex flex-wrap items-center gap-2">
                {opp.status === "submitted" ? (
                  <>
                    <Button
                      size="sm"
                      disabled={busyId === opp.id}
                      onClick={() => handleDecision(opp.id, "approve")}
                    >
                      Approve & Publish
                    </Button>
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={busyId === opp.id}
                      onClick={() => handleDecision(opp.id, "reject")}
                    >
                      Reject
                    </Button>
                  </>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
