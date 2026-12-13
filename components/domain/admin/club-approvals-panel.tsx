"use client";

import * as React from "react";
import Link from "next/link";
import { StatusState } from "@/components/feedback/status-state";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { ClubRecord } from "@/modules/clubs/service";

export function ClubApprovalsPanel({
  initialClubs,
}: {
  initialClubs: ClubRecord[];
}): React.JSX.Element {
  const [clubs, setClubs] = React.useState(initialClubs);
  const [reviewNotes, setReviewNotes] = React.useState<Record<string, string>>({});
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{
    tone: "success" | "danger";
    text: string;
  } | null>(null);

  async function handleDecision(
    clubId: string,
    decision: "approve" | "reject" | "request_changes" | "archive"
  ) {
    setBusyId(clubId);
    setFeedback(null);
    try {
      const response = await fetch(`/api/v1/clubs/${clubId}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          decision,
          ...(reviewNotes[clubId]?.trim() ? { reviewNote: reviewNotes[clubId]!.trim() } : {}),
        }),
      });
      const body = (await response.json()) as {
        data?: ClubRecord;
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setFeedback({
          tone: "danger",
          text: body.error?.message ?? "Unable to process club decision.",
        });
        return;
      }

      setClubs((prev) => prev.map((c) => (c.id === clubId ? body.data! : c)));
      setFeedback({
        tone: "success",
        text: `Club "${body.data.name}" updated to ${body.data.status}.`,
      });
    } catch {
      setFeedback({ tone: "danger", text: "Network error while recording decision." });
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

      {clubs.length === 0 ? (
        <StatusState
          status="empty"
          title="No club proposals in queue"
          description="Submitted club proposals and approved clubs will appear here."
        />
      ) : (
        <div className="space-y-4">
          {clubs.map((club) => {
            const isBusy = busyId === club.id;
            return (
              <Card key={club.id}>
                <CardHeader>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <CardTitle>{club.name}</CardTitle>
                      <CardDescription>
                        Slug: <span className="font-mono text-xs">{club.slug}</span> · Policy:{" "}
                        {club.membershipPolicy}
                      </CardDescription>
                    </div>
                    <Badge
                      tone={
                        club.status === "approved"
                          ? "success"
                          : club.status === "rejected" || club.status === "archived"
                            ? "danger"
                            : "warning"
                      }
                    >
                      {club.status}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <p className="text-sm text-muted-foreground">
                    {club.description || "No description provided."}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      aria-label={`Review note for ${club.name}`}
                      placeholder="Optional review note"
                      value={reviewNotes[club.id] ?? ""}
                      onChange={(e) =>
                        setReviewNotes((prev) => ({ ...prev, [club.id]: e.target.value }))
                      }
                      className="max-w-sm"
                      disabled={isBusy}
                    />
                    {club.status !== "approved" && club.status !== "archived" ? (
                      <>
                        <Button
                          size="sm"
                          disabled={isBusy}
                          onClick={() => handleDecision(club.id, "approve")}
                        >
                          Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => handleDecision(club.id, "request_changes")}
                        >
                          Request Changes
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={isBusy}
                          onClick={() => handleDecision(club.id, "reject")}
                        >
                          Reject
                        </Button>
                      </>
                    ) : null}
                    {club.status === "approved" ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isBusy}
                        onClick={() => handleDecision(club.id, "archive")}
                      >
                        Archive
                      </Button>
                    ) : null}
                    <Link
                      href={`/club/${club.id}`}
                      className={buttonVariants({ variant: "ghost", size: "sm" })}
                    >
                      Open Club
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
