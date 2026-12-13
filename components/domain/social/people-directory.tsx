"use client";

import * as React from "react";
import Link from "next/link";
import { StatusState } from "@/components/feedback/status-state";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { CampusPersonRecord } from "@/modules/social/service";

export function PeopleDirectory({
  initialPeople,
}: {
  initialPeople: CampusPersonRecord[];
}): React.JSX.Element {
  const [people, setPeople] = React.useState(initialPeople);
  const [search, setSearch] = React.useState("");
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<{
    tone: "success" | "danger";
    text: string;
  } | null>(null);

  const filtered = people.filter((p) =>
    p.displayName.toLowerCase().includes(search.trim().toLowerCase())
  );

  async function handleFollowToggle(person: CampusPersonRecord) {
    setBusyId(person.userId);
    setFeedback(null);
    try {
      const isFollowing = person.followStatus !== "none";
      const response = await fetch(`/api/v1/users/${person.userId}/follow`, {
        method: isFollowing ? "DELETE" : "POST",
      });
      const body = (await response.json()) as {
        data?: { status?: "pending" | "accepted" };
        error?: { message?: string };
      };
      if (!response.ok) {
        setFeedback({ tone: "danger", text: body.error?.message ?? "Follow update failed." });
        return;
      }
      setPeople((prev) =>
        prev.map((p) =>
          p.userId === person.userId
            ? { ...p, followStatus: isFollowing ? "none" : (body.data?.status ?? "accepted") }
            : p
        )
      );
    } finally {
      setBusyId(null);
    }
  }

  async function handleFollowDecision(person: CampusPersonRecord, decision: "accept" | "reject") {
    setBusyId(person.userId);
    try {
      const response = await fetch(`/api/v1/users/${person.userId}/follow/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      if (response.ok) {
        setPeople((prev) =>
          prev.map((p) => (p.userId === person.userId ? { ...p, incomingPendingFollow: false } : p))
        );
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleBlockToggle(person: CampusPersonRecord) {
    setBusyId(person.userId);
    try {
      const response = await fetch(`/api/v1/users/${person.userId}/block`, {
        method: person.isBlocked ? "DELETE" : "POST",
      });
      if (response.ok) {
        setPeople((prev) =>
          prev.map((p) =>
            p.userId === person.userId ? { ...p, isBlocked: !p.isBlocked, followStatus: "none" } : p
          )
        );
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      {feedback ? <Alert tone={feedback.tone} title="Notice" description={feedback.text} /> : null}

      <Input
        aria-label="Search campus members"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search peers in your college..."
        className="max-w-sm"
      />

      {filtered.length === 0 ? (
        <StatusState
          status="empty"
          title="No matching campus members"
          description="Only active, non-private members of your college appear here."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filtered.map((person) => {
            const busy = busyId === person.userId;
            return (
              <Card key={person.userId}>
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-base">{person.displayName}</CardTitle>
                      <CardDescription className="capitalize">
                        {person.membershipType}
                      </CardDescription>
                    </div>
                    {person.isBlocked ? <Badge tone="danger">Blocked</Badge> : null}
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <p className="text-xs text-muted-foreground">
                    {person.bio || "No bio provided."}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Link
                      href={`/profile/${person.userId}`}
                      className={buttonVariants({ variant: "outline", size: "sm" })}
                    >
                      View Profile
                    </Link>
                    {!person.isBlocked ? (
                      <Button
                        size="sm"
                        variant={person.followStatus === "none" ? "primary" : "secondary"}
                        disabled={busy}
                        onClick={() => handleFollowToggle(person)}
                      >
                        {person.followStatus === "accepted"
                          ? "Following"
                          : person.followStatus === "pending"
                            ? "Requested"
                            : "Follow"}
                      </Button>
                    ) : null}
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => handleBlockToggle(person)}
                    >
                      {person.isBlocked ? "Unblock" : "Block"}
                    </Button>
                    {person.incomingPendingFollow ? (
                      <>
                        <Button
                          size="sm"
                          disabled={busy}
                          onClick={() => handleFollowDecision(person, "accept")}
                        >
                          Accept Follow
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => handleFollowDecision(person, "reject")}
                        >
                          Decline
                        </Button>
                      </>
                    ) : null}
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
