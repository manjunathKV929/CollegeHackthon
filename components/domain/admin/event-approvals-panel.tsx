"use client";

import * as React from "react";
import Link from "next/link";
import { StatusState } from "@/components/feedback/status-state";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { EventRecord } from "@/modules/events/service";

export function EventApprovalsPanel({
  initialEvents,
}: {
  initialEvents: EventRecord[];
}): React.JSX.Element {
  const [events, setEvents] = React.useState(initialEvents);
  const [notes, setNotes] = React.useState<Record<string, string>>({});
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{
    tone: "success" | "danger";
    text: string;
  } | null>(null);

  async function handleDecision(
    eventId: string,
    decision: "approve" | "reject" | "request_changes"
  ) {
    setBusyId(eventId);
    setFeedback(null);
    try {
      const response = await fetch(`/api/v1/events/${eventId}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          ...(notes[eventId]?.trim() ? { note: notes[eventId]!.trim() } : {}),
        }),
      });
      const body = (await response.json()) as {
        data?: EventRecord;
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setFeedback({
          tone: "danger",
          text: body.error?.message ?? "Unable to record event decision.",
        });
        return;
      }

      setEvents((prev) => prev.map((e) => (e.id === eventId ? body.data! : e)));
      setFeedback({
        tone: "success",
        text: `Event "${body.data.title}" updated to ${body.data.status}.`,
      });
    } catch {
      setFeedback({ tone: "danger", text: "Network error while saving decision." });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      {feedback ? (
        <Alert
          tone={feedback.tone}
          title={feedback.tone === "success" ? "Decision saved" : "Decision failed"}
          description={feedback.text}
        />
      ) : null}

      {events.length === 0 ? (
        <StatusState
          status="empty"
          title="No events in review queue"
          description="Submitted campus events will appear here for approval."
        />
      ) : (
        <div className="space-y-4">
          {events.map((ev) => {
            const isBusy = busyId === ev.id;
            return (
              <Card key={ev.id}>
                <CardHeader>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <CardTitle>{ev.title}</CardTitle>
                      <CardDescription>
                        {ev.startsAt} ({ev.timezone}) · {ev.category}
                      </CardDescription>
                    </div>
                    <Badge tone={ev.status === "published" ? "success" : "warning"}>
                      {ev.status}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    {ev.description || "No description provided."}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      aria-label={`Review note for ${ev.title}`}
                      placeholder="Optional review note"
                      value={notes[ev.id] ?? ""}
                      onChange={(e) => setNotes((prev) => ({ ...prev, [ev.id]: e.target.value }))}
                      className="max-w-sm"
                      disabled={isBusy}
                    />
                    {ev.status === "submitted" ? (
                      <>
                        <Button
                          size="sm"
                          disabled={isBusy}
                          onClick={() => handleDecision(ev.id, "approve")}
                        >
                          Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => handleDecision(ev.id, "request_changes")}
                        >
                          Request Changes
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={isBusy}
                          onClick={() => handleDecision(ev.id, "reject")}
                        >
                          Reject
                        </Button>
                      </>
                    ) : null}
                    <Link
                      href={`/events/${ev.id}`}
                      className={buttonVariants({ variant: "ghost", size: "sm" })}
                    >
                      View Event
                    </Link>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
