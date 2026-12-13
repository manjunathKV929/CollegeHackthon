"use client";

import * as React from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import type { TeamPostRecord } from "@/modules/advanced/service";

export function TeamFinderBoard({
  enabled,
  currentUserId,
  initialPosts,
}: {
  enabled: boolean;
  currentUserId: string;
  initialPosts: TeamPostRecord[];
}): React.JSX.Element {
  const [posts, setPosts] = React.useState<TeamPostRecord[]>(initialPosts);
  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [rolesInput, setRolesInput] = React.useState("");
  const [maxTeamSize, setMaxTeamSize] = React.useState("4");
  const [applyMessages, setApplyMessages] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    tone: "success" | "danger";
    text: string;
  } | null>(null);

  if (!enabled) {
    return (
      <Alert
        tone="info"
        title="Campus Team Finder Disabled"
        description="Your college administrator has not enabled Team Finder yet."
      />
    );
  }

  async function refreshPosts() {
    const res = await fetch("/api/v1/teams");
    if (res.ok) {
      const json = (await res.json()) as { data?: { items: TeamPostRecord[] } };
      if (json.data?.items) {
        setPosts(json.data.items);
      }
    }
  }

  async function handleCreatePost(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);

    try {
      const neededRoles = rolesInput
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      const response = await fetch("/api/v1/teams", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          description,
          neededRoles,
          maxTeamSize: Number(maxTeamSize) || 4,
        }),
      });
      const body = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setFeedback({
          tone: "danger",
          text: body.error?.message ?? "Unable to create team post.",
        });
        return;
      }

      setTitle("");
      setDescription("");
      setRolesInput("");
      await refreshPosts();
      setFeedback({ tone: "success", text: "Team post published to your college." });
    } finally {
      setBusy(false);
    }
  }

  async function handleApply(teamPostId: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch(`/api/v1/teams/${teamPostId}/requests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: applyMessages[teamPostId] ?? "" }),
      });
      const body = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setFeedback({
          tone: "danger",
          text: body.error?.message ?? "Unable to send join request.",
        });
        return;
      }
      await refreshPosts();
      setFeedback({ tone: "success", text: "Join request submitted." });
    } finally {
      setBusy(false);
    }
  }

  async function handleDecision(
    teamPostId: string,
    requestId: string,
    decision: "accepted" | "rejected"
  ) {
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch(`/api/v1/teams/${teamPostId}/requests/${requestId}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      if (!response.ok) {
        setFeedback({ tone: "danger", text: "Unable to update join request." });
        return;
      }
      await refreshPosts();
      setFeedback({ tone: "success", text: `Join request ${decision}.` });
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleStatus(teamPostId: string, status: "open" | "closed") {
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch(`/api/v1/teams/${teamPostId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!response.ok) {
        setFeedback({ tone: "danger", text: "Unable to update team status." });
        return;
      }
      await refreshPosts();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {feedback ? (
        <Alert
          tone={feedback.tone}
          title={feedback.tone === "success" ? "Updated" : "Action Failed"}
          description={feedback.text}
        />
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Recruit Teammates</CardTitle>
          <CardDescription>
            Post a hackathon, project, or competition team callout visible only within your college.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleCreatePost} className="grid gap-3 md:grid-cols-2">
            <Input
              aria-label="Team title"
              placeholder="Team title (e.g., Smart Campus Hackathon Team)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
            <Input
              aria-label="Max team size"
              type="number"
              min={2}
              max={10}
              value={maxTeamSize}
              onChange={(e) => setMaxTeamSize(e.target.value)}
            />
            <Input
              aria-label="Needed roles"
              placeholder="Needed roles, comma-separated (e.g., Frontend, ML, Designer)"
              value={rolesInput}
              onChange={(e) => setRolesInput(e.target.value)}
            />
            <Input
              aria-label="Description"
              placeholder="Short pitch and timeline"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              required
            />
            <div className="md:col-span-2">
              <Button type="submit" disabled={busy}>
                Publish Team Callout
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {posts.length === 0 ? (
        <EmptyState
          title="No active team posts yet"
          description="Start the first team callout for an upcoming hackathon or campus project."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {posts.map((post) => {
            const isCreator = post.creatorId === currentUserId;
            return (
              <Card key={post.id}>
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-base">{post.title}</CardTitle>
                      <CardDescription>
                        By {post.creatorName}
                        {post.eventTitle ? ` · ${post.eventTitle}` : ""} · Max {post.maxTeamSize}
                      </CardDescription>
                    </div>
                    <Badge tone={post.status === "open" ? "success" : "neutral"}>
                      {post.status}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <p className="text-sm text-foreground">{post.description}</p>
                  {post.neededRoles.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {post.neededRoles.map((role) => (
                        <Badge key={role} tone="primary">
                          {role}
                        </Badge>
                      ))}
                    </div>
                  ) : null}

                  {isCreator ? (
                    <div className="space-y-2 border-t border-border pt-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-muted-foreground">
                          Incoming Requests ({post.incomingRequests.length})
                        </span>
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={busy}
                          onClick={() =>
                            void handleToggleStatus(
                              post.id,
                              post.status === "open" ? "closed" : "open"
                            )
                          }
                        >
                          {post.status === "open" ? "Close Team" : "Reopen Team"}
                        </Button>
                      </div>
                      {post.incomingRequests.map((req) => (
                        <div
                          key={req.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border p-2 text-xs"
                        >
                          <div>
                            <p className="font-medium text-foreground">{req.applicantName}</p>
                            {req.message ? (
                              <p className="text-muted-foreground">{req.message}</p>
                            ) : null}
                          </div>
                          {req.status === "pending" ? (
                            <div className="flex gap-1.5">
                              <Button
                                size="sm"
                                disabled={busy}
                                onClick={() => void handleDecision(post.id, req.id, "accepted")}
                              >
                                Accept
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={busy}
                                onClick={() => void handleDecision(post.id, req.id, "rejected")}
                              >
                                Reject
                              </Button>
                            </div>
                          ) : (
                            <Badge tone="neutral">{req.status}</Badge>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : post.myRequestStatus ? (
                    <Badge tone="primary">Your request: {post.myRequestStatus}</Badge>
                  ) : post.status === "open" ? (
                    <div className="flex gap-2 pt-1">
                      <Input
                        aria-label={`Application note for ${post.title}`}
                        placeholder="Skills or role you bring (optional)"
                        value={applyMessages[post.id] ?? ""}
                        onChange={(e) =>
                          setApplyMessages((prev) => ({ ...prev, [post.id]: e.target.value }))
                        }
                      />
                      <Button size="sm" disabled={busy} onClick={() => void handleApply(post.id)}>
                        Apply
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
