"use client";

import * as React from "react";
import { StatusState } from "@/components/feedback/status-state";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { DepartmentRecord } from "@/modules/departments/service";
import type { AdminMemberRecord } from "@/modules/tenancy/admin-service";

export interface DepartmentsPanelProps {
  initialDepartments: DepartmentRecord[];
  activeMembers: AdminMemberRecord[];
  canManageDepartments: boolean;
}

export function DepartmentsPanel({
  initialDepartments,
  activeMembers,
  canManageDepartments,
}: DepartmentsPanelProps): React.JSX.Element {
  const [departments, setDepartments] = React.useState(initialDepartments);
  const [name, setName] = React.useState("");
  const [slug, setSlug] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [headUserId, setHeadUserId] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    tone: "success" | "danger";
    text: string;
  } | null>(null);

  const memberNameById = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const m of activeMembers) {
      map.set(m.userId, m.displayName);
    }
    return map;
  }, [activeMembers]);

  async function handleCreate(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);

    try {
      const response = await fetch("/api/v1/departments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          slug,
          description,
          headUserId: headUserId || null,
        }),
      });
      const body = (await response.json()) as {
        data?: DepartmentRecord;
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setFeedback({
          tone: "danger",
          text: body.error?.message ?? "Unable to create department.",
        });
        return;
      }

      setDepartments((prev) => [body.data!, ...prev]);
      setName("");
      setSlug("");
      setDescription("");
      setHeadUserId("");
      setFeedback({ tone: "success", text: "Department created and audited." });
    } catch {
      setFeedback({ tone: "danger", text: "Network error while creating department." });
    } finally {
      setBusy(false);
    }
  }

  async function handleArchiveToggle(dept: DepartmentRecord) {
    setBusy(true);
    setFeedback(null);
    const nextStatus = dept.status === "active" ? "archived" : "active";

    try {
      const response = await fetch(`/api/v1/departments/${dept.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const body = (await response.json()) as {
        data?: DepartmentRecord;
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setFeedback({
          tone: "danger",
          text: body.error?.message ?? "Unable to update department.",
        });
        return;
      }
      setDepartments((prev) => prev.map((d) => (d.id === dept.id ? body.data! : d)));
      setFeedback({
        tone: "success",
        text: `Department ${nextStatus === "archived" ? "archived" : "reactivated"}.`,
      });
    } catch {
      setFeedback({ tone: "danger", text: "Network error while updating department." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {feedback ? (
        <Alert
          tone={feedback.tone}
          title={feedback.tone === "success" ? "Department updated" : "Operation failed"}
          description={feedback.text}
        />
      ) : null}

      {canManageDepartments ? (
        <Card>
          <CardHeader>
            <CardTitle>Create Department</CardTitle>
            <CardDescription>
              Add an academic or administrative department and optionally assign a department head.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreate} className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="dept-name" className="block text-sm font-medium">
                  Department Name
                </label>
                <Input
                  id="dept-name"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  disabled={busy}
                  placeholder="Computer Science & Engineering"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="dept-slug" className="block text-sm font-medium">
                  Slug
                </label>
                <Input
                  id="dept-slug"
                  required
                  value={slug}
                  onChange={(e) => setSlug(e.target.value)}
                  disabled={busy}
                  placeholder="cse"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="dept-head" className="block text-sm font-medium">
                  Department Head (Optional)
                </label>
                <select
                  id="dept-head"
                  value={headUserId}
                  onChange={(e) => setHeadUserId(e.target.value)}
                  disabled={busy}
                  className="flex h-10 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <option value="">Unassigned</option>
                  {activeMembers.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.displayName} ({m.membershipType})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="dept-desc" className="block text-sm font-medium">
                  Description
                </label>
                <Input
                  id="dept-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  disabled={busy}
                  placeholder="Academic focus and scope"
                />
              </div>

              <div className="sm:col-span-2">
                <Button type="submit" disabled={busy}>
                  {busy ? "Creating..." : "Create Department"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Departments Directory</CardTitle>
          <CardDescription>All departments scoped to this college.</CardDescription>
        </CardHeader>
        <CardContent>
          {departments.length === 0 ? (
            <StatusState
              status="empty"
              title="No departments yet"
              description="Create your first academic department above."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-xs uppercase text-muted-foreground">
                    <th className="py-2.5 pr-4 font-medium">Name</th>
                    <th className="py-2.5 pr-4 font-medium">Slug</th>
                    <th className="py-2.5 pr-4 font-medium">Head</th>
                    <th className="py-2.5 pr-4 font-medium">Status</th>
                    {canManageDepartments ? (
                      <th className="py-2.5 text-right font-medium">Actions</th>
                    ) : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {departments.map((dept) => (
                    <tr key={dept.id}>
                      <td className="py-3 pr-4 font-medium text-foreground">{dept.name}</td>
                      <td className="py-3 pr-4 font-mono text-xs text-muted-foreground">
                        {dept.slug}
                      </td>
                      <td className="py-3 pr-4 text-muted-foreground">
                        {dept.headUserId
                          ? (memberNameById.get(dept.headUserId) ?? dept.headUserId.slice(0, 8))
                          : "Unassigned"}
                      </td>
                      <td className="py-3 pr-4">
                        <Badge tone={dept.status === "active" ? "success" : "neutral"}>
                          {dept.status}
                        </Badge>
                      </td>
                      {canManageDepartments ? (
                        <td className="py-3 text-right">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            onClick={() => handleArchiveToggle(dept)}
                          >
                            {dept.status === "active" ? "Archive" : "Restore"}
                          </Button>
                        </td>
                      ) : null}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
