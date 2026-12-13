"use client";

import * as React from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { DeletionRequestRecord } from "@/modules/privacy/service";

export function PrivacySettingsPanel({
  initialDeletionRequest,
}: {
  initialDeletionRequest: DeletionRequestRecord | null;
}): React.JSX.Element {
  const [deletionRequest, setDeletionRequest] = React.useState(initialDeletionRequest);
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    tone: "success" | "danger";
    text: string;
  } | null>(null);

  async function handleExportData() {
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/v1/privacy/export");
      const body = (await response.json()) as {
        data?: unknown;
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setFeedback({
          tone: "danger",
          text: body.error?.message ?? "Unable to export campus data.",
        });
        return;
      }

      const blob = new Blob([JSON.stringify(body.data, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "campusly-data-export.json";
      anchor.click();
      URL.revokeObjectURL(url);
      setFeedback({ tone: "success", text: "Your campus data export has been downloaded." });
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestDeletion(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/v1/privacy/deletion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason }),
      });
      const body = (await response.json()) as {
        data?: DeletionRequestRecord;
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setFeedback({
          tone: "danger",
          text: body.error?.message ?? "Unable to submit deletion request.",
        });
        return;
      }
      setDeletionRequest(body.data);
      setReason("");
      setFeedback({
        tone: "success",
        text: "Deletion request submitted for institutional retention review.",
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelDeletion() {
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/v1/privacy/deletion", { method: "DELETE" });
      if (!response.ok) {
        setFeedback({ tone: "danger", text: "Unable to cancel deletion request." });
        return;
      }
      setDeletionRequest(null);
      setFeedback({ tone: "success", text: "Pending deletion request cancelled." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {feedback ? (
        <Alert
          tone={feedback.tone}
          title={feedback.tone === "success" ? "Completed" : "Error"}
          description={feedback.text}
        />
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Campus Privacy Notice & Data Portability</CardTitle>
          <CardDescription>
            Your profile, posts, club memberships, and event records are strictly scoped to your
            verified institution and never shared across colleges.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <p className="text-muted-foreground">
            Download a JSON copy of your own profile, membership, clubs, event registrations, posts,
            and notification preferences recorded inside this college workspace.
          </p>
          <Button variant="outline" disabled={busy} onClick={handleExportData}>
            {busy ? "Preparing..." : "Download My Data (JSON)"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Account Deletion Request</CardTitle>
          <CardDescription>
            Request account removal or anonymization subject to institutional attendance and audit
            retention policies.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {deletionRequest ? (
            <div className="space-y-3 rounded-lg border border-border bg-surface-muted p-4 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-foreground">Deletion Request Status</span>
                <Badge tone="warning">{deletionRequest.status}</Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Submitted: {deletionRequest.requestedAt}
              </p>
              {deletionRequest.status === "pending_review" ? (
                <Button variant="outline" size="sm" disabled={busy} onClick={handleCancelDeletion}>
                  Cancel Deletion Request
                </Button>
              ) : null}
            </div>
          ) : (
            <form onSubmit={handleRequestDeletion} className="space-y-3">
              <div className="space-y-1">
                <label htmlFor="del-reason" className="block text-sm font-medium">
                  Reason (Optional)
                </label>
                <Input
                  id="del-reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  disabled={busy}
                  placeholder="Graduated or leaving institution"
                />
              </div>
              <Button type="submit" variant="destructive" size="sm" disabled={busy}>
                Request Account Deletion
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
