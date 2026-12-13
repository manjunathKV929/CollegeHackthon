"use client";

import * as React from "react";
import Link from "next/link";
import { StatusState } from "@/components/feedback/status-state";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type {
  ClubMemberRecord,
  ClubRecord,
  LeadershipHistoryRecord,
} from "@/modules/clubs/service";

export interface ClubDashboardProps {
  initialClub: ClubRecord;
  initialMembershipStatus: string | null;
  initialMembers: ClubMemberRecord[];
  initialLeadershipHistory: LeadershipHistoryRecord[];
  analytics: {
    activeMembers: number;
    pendingRequests: number;
    activeOfficers: number;
    leadershipTerms: number;
  } | null;
  canManageMembers: boolean;
  canUpdateClub: boolean;
  canHandoverPresident: boolean;
}

export function ClubDashboard({
  initialClub,
  initialMembershipStatus,
  initialMembers,
  initialLeadershipHistory,
  analytics,
  canManageMembers,
  canUpdateClub,
  canHandoverPresident,
}: ClubDashboardProps): React.JSX.Element {
  const [club, setClub] = React.useState(initialClub);
  const [membershipStatus, setMembershipStatus] = React.useState(initialMembershipStatus);
  const [members, setMembers] = React.useState(initialMembers);
  const [history] = React.useState(initialLeadershipHistory);

  const [editName, setEditName] = React.useState(initialClub.name);
  const [editDescription, setEditDescription] = React.useState(initialClub.description);
  const [editPolicy, setEditPolicy] = React.useState(initialClub.membershipPolicy);

  const [roleUserId, setRoleUserId] = React.useState("");
  const [roleKey, setRoleKey] = React.useState<
    "president" | "vice_president" | "officer" | "coordinator"
  >("officer");
  const [handover, setHandover] = React.useState(false);

  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    tone: "success" | "danger";
    text: string;
  } | null>(null);

  const activeMembers = members.filter((m) => m.status === "active");

  async function handleJoin() {
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch(`/api/v1/clubs/${club.id}/membership-requests`, {
        method: "POST",
      });
      const body = (await response.json()) as {
        data?: { status: string };
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setFeedback({ tone: "danger", text: body.error?.message ?? "Unable to join club." });
        return;
      }
      setMembershipStatus(body.data.status);
      setFeedback({
        tone: "success",
        text:
          body.data.status === "active"
            ? "You are now an active member of this club."
            : "Membership request sent for club officer review.",
      });
    } catch {
      setFeedback({ tone: "danger", text: "Network error while requesting membership." });
    } finally {
      setBusy(false);
    }
  }

  async function handleLeave() {
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch(`/api/v1/clubs/${club.id}/members/me`, {
        method: "DELETE",
      });
      const body = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setFeedback({ tone: "danger", text: body.error?.message ?? "Unable to leave club." });
        return;
      }
      setMembershipStatus("left");
      setFeedback({ tone: "success", text: "You have left this club." });
    } catch {
      setFeedback({ tone: "danger", text: "Network error while leaving club." });
    } finally {
      setBusy(false);
    }
  }

  async function handleUpdateClub(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch(`/api/v1/clubs/${club.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editName,
          description: editDescription,
          membershipPolicy: editPolicy,
        }),
      });
      const body = (await response.json()) as {
        data?: ClubRecord;
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setFeedback({ tone: "danger", text: body.error?.message ?? "Unable to update club." });
        return;
      }
      setClub(body.data);
      setFeedback({ tone: "success", text: "Club profile updated." });
    } catch {
      setFeedback({ tone: "danger", text: "Network error while updating club." });
    } finally {
      setBusy(false);
    }
  }

  async function handleMemberDecision(
    member: ClubMemberRecord,
    decision: "approve" | "reject" | "suspend"
  ) {
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch(`/api/v1/clubs/${club.id}/members/${member.userId}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      const body = (await response.json()) as {
        data?: { status: string };
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setFeedback({
          tone: "danger",
          text: body.error?.message ?? "Unable to update club member.",
        });
        return;
      }
      setMembers((prev) =>
        prev.map((m) => (m.userId === member.userId ? { ...m, status: body.data!.status } : m))
      );
      setFeedback({
        tone: "success",
        text: `${member.displayName} updated to ${body.data.status}.`,
      });
    } catch {
      setFeedback({ tone: "danger", text: "Network error while updating member." });
    } finally {
      setBusy(false);
    }
  }

  async function handleAssignRole(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!roleUserId) return;
    setBusy(true);
    setFeedback(null);

    try {
      const response = await fetch(`/api/v1/clubs/${club.id}/roles/${roleUserId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "grant",
          roleKey,
          handover: roleKey === "president" ? handover : false,
        }),
      });
      const body = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setFeedback({ tone: "danger", text: body.error?.message ?? "Unable to assign role." });
        return;
      }
      setMembers((prev) =>
        prev.map((m) =>
          m.userId === roleUserId && !m.roles.includes(roleKey)
            ? { ...m, roles: [...m.roles, roleKey] }
            : m
        )
      );
      setFeedback({ tone: "success", text: `Assigned ${roleKey} role.` });
    } catch {
      setFeedback({ tone: "danger", text: "Network error while assigning club role." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/clubs" className={buttonVariants({ variant: "outline", size: "sm" })}>
          Back to Clubs
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={club.status === "approved" ? "success" : "warning"}>{club.status}</Badge>
          {club.status === "approved" && membershipStatus === null ? (
            club.membershipPolicy !== "invite_only" ? (
              <Button size="sm" disabled={busy} onClick={handleJoin}>
                {club.membershipPolicy === "open" ? "Join Club" : "Request Membership"}
              </Button>
            ) : (
              <Badge tone="neutral">Invite Only</Badge>
            )
          ) : null}
          {club.status === "approved" &&
          (membershipStatus === "left" || membershipStatus === "rejected") &&
          club.membershipPolicy !== "invite_only" ? (
            <Button size="sm" disabled={busy} onClick={handleJoin}>
              Rejoin Club
            </Button>
          ) : null}
          {membershipStatus === "pending" ? <Badge tone="warning">Membership Pending</Badge> : null}
          {membershipStatus === "active" ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={handleLeave}>
              Leave Club
            </Button>
          ) : null}
        </div>
      </div>

      {feedback ? (
        <Alert
          tone={feedback.tone}
          title={feedback.tone === "success" ? "Updated" : "Action failed"}
          description={feedback.text}
        />
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{club.name}</CardTitle>
          <CardDescription>
            Slug: <span className="font-mono text-xs">{club.slug}</span> · Membership policy:{" "}
            {club.membershipPolicy.replace("_", " ")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-foreground">
            {club.description || "No description provided."}
          </p>
        </CardContent>
      </Card>

      {analytics ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card variant="compact">
            <p className="text-xs text-muted-foreground">Active Members</p>
            <p className="mt-1 text-2xl font-semibold text-foreground">{analytics.activeMembers}</p>
          </Card>
          <Card variant="compact">
            <p className="text-xs text-muted-foreground">Pending Requests</p>
            <p className="mt-1 text-2xl font-semibold text-foreground">
              {analytics.pendingRequests}
            </p>
          </Card>
          <Card variant="compact">
            <p className="text-xs text-muted-foreground">Active Officers</p>
            <p className="mt-1 text-2xl font-semibold text-foreground">
              {analytics.activeOfficers}
            </p>
          </Card>
          <Card variant="compact">
            <p className="text-xs text-muted-foreground">Leadership Terms</p>
            <p className="mt-1 text-2xl font-semibold text-foreground">
              {analytics.leadershipTerms}
            </p>
          </Card>
        </div>
      ) : null}

      {canUpdateClub && club.status !== "archived" ? (
        <Card>
          <CardHeader>
            <CardTitle>Club Profile Settings</CardTitle>
            <CardDescription>Update club description and membership policy.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleUpdateClub} className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="edit-club-name" className="block text-sm font-medium">
                  Club Name
                </label>
                <Input
                  id="edit-club-name"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  disabled={busy}
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="edit-club-policy" className="block text-sm font-medium">
                  Membership Policy
                </label>
                <select
                  id="edit-club-policy"
                  value={editPolicy}
                  onChange={(e) => setEditPolicy(e.target.value)}
                  disabled={busy}
                  className="flex h-10 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                >
                  <option value="approval_required">Approval required</option>
                  <option value="open">Open join</option>
                  <option value="invite_only">Invite only</option>
                </select>
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <label htmlFor="edit-club-desc" className="block text-sm font-medium">
                  Description
                </label>
                <Input
                  id="edit-club-desc"
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  disabled={busy}
                />
              </div>
              <div className="sm:col-span-2">
                <Button type="submit" size="sm" disabled={busy}>
                  {busy ? "Saving..." : "Save Club Profile"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {canManageMembers ? (
        <Card>
          <CardHeader>
            <CardTitle>Club Team Roles & Handover</CardTitle>
            <CardDescription>
              Assign officer roles or record a leadership handover to an active member.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleAssignRole} className="grid gap-3 sm:grid-cols-3">
              <div className="space-y-1">
                <label htmlFor="role-member" className="block text-xs font-medium">
                  Active Member
                </label>
                <select
                  id="role-member"
                  required
                  value={roleUserId}
                  onChange={(e) => setRoleUserId(e.target.value)}
                  disabled={busy}
                  className="flex h-10 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                >
                  <option value="">Select member...</option>
                  {activeMembers.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.displayName}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="role-key" className="block text-xs font-medium">
                  Club Role
                </label>
                <select
                  id="role-key"
                  value={roleKey}
                  onChange={(e) =>
                    setRoleKey(
                      e.target.value as "president" | "vice_president" | "officer" | "coordinator"
                    )
                  }
                  disabled={busy}
                  className="flex h-10 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                >
                  <option value="officer">Officer</option>
                  <option value="vice_president">Vice President</option>
                  <option value="coordinator">Coordinator</option>
                  {canHandoverPresident ? <option value="president">President</option> : null}
                </select>
              </div>
              <div className="flex items-end gap-3">
                {roleKey === "president" && canHandoverPresident ? (
                  <label className="flex items-center gap-2 pb-2 text-xs text-foreground">
                    <input
                      type="checkbox"
                      checked={handover}
                      onChange={(e) => setHandover(e.target.checked)}
                    />
                    Handover term
                  </label>
                ) : null}
                <Button type="submit" size="sm" disabled={busy || !roleUserId}>
                  Assign Role
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Members</CardTitle>
            <CardDescription>
              {canManageMembers ? "Active and pending members" : "Active club roster"}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {members.length === 0 ? (
              <StatusState
                status="empty"
                title="No members yet"
                description="Club members will appear here once approved."
              />
            ) : (
              <ul className="space-y-2">
                {members.map((member) => (
                  <li
                    key={member.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-muted px-3 py-2 text-sm"
                  >
                    <div>
                      <p className="font-medium text-foreground">{member.displayName}</p>
                      <div className="mt-0.5 flex flex-wrap gap-1">
                        <Badge tone={member.status === "active" ? "success" : "warning"}>
                          {member.status}
                        </Badge>
                        {member.roles.map((r) => (
                          <Badge key={r} tone="primary">
                            {r}
                          </Badge>
                        ))}
                      </div>
                    </div>
                    {canManageMembers && member.status === "pending" ? (
                      <div className="flex gap-1.5">
                        <Button
                          size="sm"
                          disabled={busy}
                          onClick={() => handleMemberDecision(member, "approve")}
                        >
                          Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy}
                          onClick={() => handleMemberDecision(member, "reject")}
                        >
                          Reject
                        </Button>
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Leadership History</CardTitle>
            <CardDescription>Recorded leadership terms for this organization.</CardDescription>
          </CardHeader>
          <CardContent>
            {history.length === 0 ? (
              <StatusState
                status="empty"
                title="No leadership history recorded"
                description="Leadership records are created upon club approval and handover."
              />
            ) : (
              <ul className="space-y-2">
                {history.map((term) => (
                  <li
                    key={term.id}
                    className="flex items-center justify-between rounded-lg border border-border bg-surface-muted px-3 py-2 text-sm"
                  >
                    <div>
                      <p className="font-medium text-foreground">{term.displayName}</p>
                      <p className="text-xs text-muted-foreground">{term.title}</p>
                    </div>
                    <span className="font-mono text-xs text-muted-foreground">
                      {term.startsOn} – {term.endsOn ?? "Present"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
