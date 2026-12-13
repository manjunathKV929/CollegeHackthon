"use client";

import * as React from "react";
import { StatusState } from "@/components/feedback/status-state";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { AdminMemberRecord } from "@/modules/tenancy/admin-service";

export interface MembersPanelProps {
  initialMembers: AdminMemberRecord[];
  initialNextCursor: string | null;
  canDecideMembership: boolean;
  canInvite: boolean;
}

export function MembersPanel({
  initialMembers,
  initialNextCursor,
  canDecideMembership,
  canInvite,
}: MembersPanelProps): React.JSX.Element {
  const [members, setMembers] = React.useState(initialMembers);
  const [nextCursor, setNextCursor] = React.useState(initialNextCursor);
  const [statusFilter, setStatusFilter] = React.useState<string>("all");
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    tone: "success" | "danger";
    text: string;
  } | null>(null);

  // Invitation form state
  const [inviteEmail, setInviteEmail] = React.useState("");
  const [inviteType, setInviteType] = React.useState<"student" | "faculty" | "staff" | "admin">(
    "student"
  );
  const [inviteRole, setInviteRole] = React.useState<"student" | "faculty" | "college_admin">(
    "student"
  );
  const [issuedToken, setIssuedToken] = React.useState<string | null>(null);

  async function reloadMembers(status: string, cursor?: string | null) {
    setBusy(true);
    try {
      const qs = new URLSearchParams();
      if (status !== "all") qs.set("status", status);
      if (cursor) qs.set("cursor", cursor);
      const response = await fetch(`/api/v1/admin/members?${qs.toString()}`);
      const body = (await response.json()) as {
        data?: { items: AdminMemberRecord[]; nextCursor: string | null };
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setFeedback({ tone: "danger", text: body.error?.message ?? "Unable to load members." });
        return;
      }
      setMembers((prev) => (cursor ? [...prev, ...body.data!.items] : body.data!.items));
      setNextCursor(body.data.nextCursor);
    } catch {
      setFeedback({ tone: "danger", text: "Network error while loading members." });
    } finally {
      setBusy(false);
    }
  }

  async function handleMemberDecision(
    member: AdminMemberRecord,
    decision: "approve" | "reject" | "suspend" | "reactivate" | "revoke"
  ) {
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch(`/api/v1/admin/members/${member.id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      const body = (await response.json()) as {
        data?: { id: string; status: string };
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setFeedback({
          tone: "danger",
          text: body.error?.message ?? "Unable to update membership status.",
        });
        return;
      }

      setMembers((prev) =>
        prev.map((m) => (m.id === member.id ? { ...m, status: body.data!.status } : m))
      );
      setFeedback({
        tone: "success",
        text: `Updated ${member.displayName}'s membership to ${body.data.status}.`,
      });
    } catch {
      setFeedback({ tone: "danger", text: "Network error while updating member." });
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateInvite(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    setIssuedToken(null);

    try {
      const response = await fetch("/api/v1/invitations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: inviteEmail,
          membershipType: inviteType,
          intendedRole: inviteRole,
          expiresInDays: 7,
        }),
      });
      const body = (await response.json()) as {
        data?: { rawToken: string; expiresAt: string };
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setFeedback({
          tone: "danger",
          text: body.error?.message ?? "Unable to create invitation.",
        });
        return;
      }

      setIssuedToken(body.data.rawToken);
      setInviteEmail("");
      setFeedback({
        tone: "success",
        text: "Single-use invitation created. Share the token securely with the recipient.",
      });
    } catch {
      setFeedback({ tone: "danger", text: "Network error while creating invitation." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {feedback ? (
        <Alert
          tone={feedback.tone}
          title={feedback.tone === "success" ? "Action completed" : "Action failed"}
          description={feedback.text}
        />
      ) : null}

      {canInvite ? (
        <Card>
          <CardHeader>
            <CardTitle>Invite College Member</CardTitle>
            <CardDescription>
              Generate a single-use, expiring invitation scoped to this institution.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={handleCreateInvite} className="grid gap-3 sm:grid-cols-4">
              <div className="space-y-1 sm:col-span-2">
                <label htmlFor="invite-email" className="block text-xs font-medium">
                  Institutional Email
                </label>
                <Input
                  id="invite-email"
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  disabled={busy}
                  placeholder="member@college.edu"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="invite-type" className="block text-xs font-medium">
                  Type
                </label>
                <select
                  id="invite-type"
                  value={inviteType}
                  onChange={(e) =>
                    setInviteType(e.target.value as "student" | "faculty" | "staff" | "admin")
                  }
                  disabled={busy}
                  className="flex h-10 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                >
                  <option value="student">Student</option>
                  <option value="faculty">Faculty</option>
                  <option value="staff">Staff</option>
                  <option value="admin">Admin</option>
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="invite-role" className="block text-xs font-medium">
                  Initial Role
                </label>
                <select
                  id="invite-role"
                  value={inviteRole}
                  onChange={(e) =>
                    setInviteRole(e.target.value as "student" | "faculty" | "college_admin")
                  }
                  disabled={busy}
                  className="flex h-10 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                >
                  <option value="student">Student</option>
                  <option value="faculty">Faculty</option>
                  <option value="college_admin">College Admin</option>
                </select>
              </div>
              <div className="sm:col-span-4">
                <Button type="submit" size="sm" disabled={busy}>
                  {busy ? "Generating..." : "Create Invitation"}
                </Button>
              </div>
            </form>

            {issuedToken ? (
              <div className="rounded-lg border border-border bg-surface-muted p-3 text-xs">
                <p className="font-medium text-foreground">One-time Invitation Token:</p>
                <p className="mt-1 font-mono break-all text-primary">{issuedToken}</p>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>Membership Roster & Queue</CardTitle>
              <CardDescription>Review pending requests and manage member status.</CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="member-status-filter" className="text-xs font-medium">
                Filter:
              </label>
              <select
                id="member-status-filter"
                value={statusFilter}
                onChange={(e) => {
                  const next = e.target.value;
                  setStatusFilter(next);
                  void reloadMembers(next, null);
                }}
                className="h-9 rounded-lg border border-border bg-surface px-2.5 text-sm text-foreground"
              >
                <option value="all">All statuses</option>
                <option value="pending">Pending</option>
                <option value="active">Active</option>
                <option value="suspended">Suspended</option>
                <option value="revoked">Revoked</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {members.length === 0 ? (
            <StatusState
              status="empty"
              title="No matching memberships"
              description="No member records match the selected status filter."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-xs uppercase text-muted-foreground">
                    <th className="py-2.5 pr-4 font-medium">Member</th>
                    <th className="py-2.5 pr-4 font-medium">Type</th>
                    <th className="py-2.5 pr-4 font-medium">Status</th>
                    {canDecideMembership ? (
                      <th className="py-2.5 text-right font-medium">Actions</th>
                    ) : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {members.map((member) => (
                    <tr key={member.id}>
                      <td className="py-3 pr-4">
                        <p className="font-medium text-foreground">{member.displayName}</p>
                        <p className="font-mono text-xs text-muted-foreground">
                          {member.userId.slice(0, 8)}
                        </p>
                      </td>
                      <td className="py-3 pr-4 capitalize text-muted-foreground">
                        {member.membershipType}
                      </td>
                      <td className="py-3 pr-4">
                        <Badge
                          tone={
                            member.status === "active"
                              ? "success"
                              : member.status === "pending"
                                ? "warning"
                                : "danger"
                          }
                        >
                          {member.status}
                        </Badge>
                      </td>
                      {canDecideMembership ? (
                        <td className="py-3 text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            {member.status === "pending" ? (
                              <>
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
                              </>
                            ) : null}
                            {member.status === "active" ? (
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={busy}
                                onClick={() => handleMemberDecision(member, "suspend")}
                              >
                                Suspend
                              </Button>
                            ) : null}
                            {member.status === "suspended" ? (
                              <Button
                                size="sm"
                                variant="secondary"
                                disabled={busy}
                                onClick={() => handleMemberDecision(member, "reactivate")}
                              >
                                Reactivate
                              </Button>
                            ) : null}
                          </div>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {nextCursor ? (
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => reloadMembers(statusFilter, nextCursor)}
            >
              Load More Members
            </Button>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
