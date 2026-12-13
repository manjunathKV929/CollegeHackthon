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
import type { DepartmentRecord } from "@/modules/departments/service";

export interface ClubsDirectoryProps {
  initialClubs: ClubRecord[];
  myProposals: ClubRecord[];
  departments: DepartmentRecord[];
  canPropose: boolean;
}

export function ClubsDirectory({
  initialClubs,
  myProposals,
  departments,
  canPropose,
}: ClubsDirectoryProps): React.JSX.Element {
  const [clubs] = React.useState(initialClubs);
  const [proposals, setProposals] = React.useState(myProposals);
  const [name, setName] = React.useState("");
  const [slug, setSlug] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [departmentId, setDepartmentId] = React.useState("");
  const [membershipPolicy, setMembershipPolicy] = React.useState<
    "open" | "approval_required" | "invite_only"
  >("approval_required");
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    tone: "success" | "danger";
    text: string;
  } | null>(null);

  async function handlePropose(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);

    try {
      const response = await fetch("/api/v1/clubs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          slug,
          description,
          departmentId: departmentId || null,
          membershipPolicy,
          submitImmediately: true,
        }),
      });

      const body = (await response.json()) as {
        data?: ClubRecord;
        error?: { message?: string };
      };

      if (!response.ok || !body.data) {
        setFeedback({
          tone: "danger",
          text: body.error?.message ?? "Unable to submit club proposal.",
        });
        return;
      }

      setProposals((prev) => [body.data!, ...prev]);
      setName("");
      setSlug("");
      setDescription("");
      setDepartmentId("");
      setFeedback({
        tone: "success",
        text: "Club proposal submitted for college administrator review.",
      });
    } catch {
      setFeedback({ tone: "danger", text: "Network error while submitting proposal." });
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitDraft(clubId: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch(`/api/v1/clubs/${clubId}/submit`, {
        method: "POST",
      });
      const body = (await response.json()) as {
        data?: ClubRecord;
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setFeedback({
          tone: "danger",
          text: body.error?.message ?? "Unable to submit draft.",
        });
        return;
      }
      setProposals((prev) => prev.map((c) => (c.id === clubId ? body.data! : c)));
      setFeedback({ tone: "success", text: "Club proposal submitted for approval." });
    } catch {
      setFeedback({ tone: "danger", text: "Network error while submitting draft." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {feedback ? (
        <Alert
          tone={feedback.tone}
          title={feedback.tone === "success" ? "Success" : "Error"}
          description={feedback.text}
        />
      ) : null}

      {canPropose ? (
        <Card>
          <CardHeader>
            <CardTitle>Propose a Campus Club</CardTitle>
            <CardDescription>
              Submit a new student or department club proposal for college review.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handlePropose} className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="club-name" className="block text-sm font-medium">
                  Club Name
                </label>
                <Input
                  id="club-name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={busy}
                  placeholder="Robotics & AI Society"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="club-slug" className="block text-sm font-medium">
                  Club Slug
                </label>
                <Input
                  id="club-slug"
                  required
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  disabled={busy}
                  placeholder="robotics-ai"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="club-dept" className="block text-sm font-medium">
                  Department (Optional)
                </label>
                <select
                  id="club-dept"
                  value={departmentId}
                  onChange={(e) => setDepartmentId(e.target.value)}
                  disabled={busy}
                  className="flex h-10 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                >
                  <option value="">College-wide</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="club-policy" className="block text-sm font-medium">
                  Membership Policy
                </label>
                <select
                  id="club-policy"
                  value={membershipPolicy}
                  onChange={(e) =>
                    setMembershipPolicy(
                      e.target.value as "open" | "approval_required" | "invite_only"
                    )
                  }
                  disabled={busy}
                  className="flex h-10 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                >
                  <option value="approval_required">Approval required</option>
                  <option value="open">Open join</option>
                  <option value="invite_only">Invite only</option>
                </select>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label htmlFor="club-desc" className="block text-sm font-medium">
                  Charter & Description
                </label>
                <Input
                  id="club-desc"
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  disabled={busy}
                  placeholder="Activities, objectives, and student focus"
                />
              </div>

              <div className="sm:col-span-2">
                <Button type="submit" disabled={busy}>
                  {busy ? "Submitting..." : "Submit Club Proposal"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {proposals.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Your Club Proposals</CardTitle>
            <CardDescription>Track approval progress for clubs you created.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {proposals.map((club) => (
              <div
                key={club.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-surface-muted px-4 py-3 text-sm"
              >
                <div>
                  <p className="font-medium text-foreground">{club.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {club.reviewNote ? `Reviewer note: ${club.reviewNote}` : `/${club.slug}`}
                  </p>
                </div>
                <div className="flex items-center gap-2">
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
                  {club.status === "draft" || club.status === "changes_requested" ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => handleSubmitDraft(club.id)}
                    >
                      Submit
                    </Button>
                  ) : null}
                  <Link
                    href={`/club/${club.id}`}
                    className={buttonVariants({ variant: "ghost", size: "sm" })}
                  >
                    Open
                  </Link>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-foreground">Approved Campus Clubs</h2>
        {clubs.length === 0 ? (
          <StatusState
            status="empty"
            title="No approved clubs yet"
            description="Approved campus organizations will appear here once reviewed by your college administration."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {clubs.map((club) => (
              <Card key={club.id} variant="interactive">
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle>{club.name}</CardTitle>
                      <CardDescription className="mt-1">
                        {club.description || "No description provided."}
                      </CardDescription>
                    </div>
                    <Badge tone="neutral">{club.membershipPolicy.replace("_", " ")}</Badge>
                  </div>
                </CardHeader>
                <CardContent className="flex justify-end">
                  <Link
                    href={`/club/${club.id}`}
                    className={buttonVariants({ variant: "outline", size: "sm" })}
                  >
                    View Club
                  </Link>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
