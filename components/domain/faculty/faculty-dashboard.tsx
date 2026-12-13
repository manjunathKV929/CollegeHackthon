"use client";

import * as React from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { DepartmentRecord } from "@/modules/departments/service";
import { OPPORTUNITY_TYPES } from "@/modules/opportunities/schemas";
import type { AnnouncementRecord, OpportunityRecord } from "@/modules/opportunities/service";

export interface FacultyDashboardProps {
  initialOpportunities: OpportunityRecord[];
  initialAnnouncements: AnnouncementRecord[];
  departments: DepartmentRecord[];
  canCreateOpportunity: boolean;
  canCreateAnnouncement: boolean;
}

export function FacultyDashboard({
  initialOpportunities,
  initialAnnouncements,
  departments,
  canCreateOpportunity,
  canCreateAnnouncement,
}: FacultyDashboardProps): React.JSX.Element {
  const [opportunities, setOpportunities] = React.useState(initialOpportunities);
  const [announcements, setAnnouncements] = React.useState(initialAnnouncements);
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    tone: "success" | "danger";
    text: string;
  } | null>(null);

  // Opportunity form
  const [oppTitle, setOppTitle] = React.useState("");
  const [oppType, setOppType] = React.useState<(typeof OPPORTUNITY_TYPES)[number]>("hackathon");
  const [organizer, setOrganizer] = React.useState("");
  const [sourceUrl, setSourceUrl] = React.useState("");
  const [deadlineAt, setDeadlineAt] = React.useState("");
  const [oppDesc, setOppDesc] = React.useState("");

  // Announcement form
  const [annTitle, setAnnTitle] = React.useState("");
  const [annBody, setAnnBody] = React.useState("");
  const [audienceScope, setAudienceScope] = React.useState<
    "college" | "department" | "students_only" | "faculty_only"
  >("college");
  const [departmentId, setDepartmentId] = React.useState("");

  async function handleCreateOpportunity(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/v1/opportunities", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: oppTitle,
          opportunityType: oppType,
          organizer,
          sourceUrl,
          deadlineAt: deadlineAt ? new Date(deadlineAt).toISOString() : null,
          description: oppDesc,
        }),
      });
      const body = (await response.json()) as {
        data?: OpportunityRecord;
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setFeedback({
          tone: "danger",
          text: body.error?.message ?? "Unable to create opportunity draft.",
        });
        return;
      }
      setOpportunities((prev) => [body.data!, ...prev]);
      setOppTitle("");
      setOrganizer("");
      setSourceUrl("");
      setDeadlineAt("");
      setOppDesc("");
      setFeedback({ tone: "success", text: "Opportunity draft saved. Submit it for review." });
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitOpportunity(id: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch(`/api/v1/opportunities/${id}/submit`, { method: "POST" });
      const body = (await response.json()) as {
        data?: OpportunityRecord;
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setFeedback({ tone: "danger", text: body.error?.message ?? "Submit failed." });
        return;
      }
      setOpportunities((prev) => prev.map((o) => (o.id === id ? body.data! : o)));
      setFeedback({ tone: "success", text: "Submitted for verification and approval." });
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateAnnouncement(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/v1/announcements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: annTitle,
          body: annBody,
          audienceScope,
          departmentId: audienceScope === "department" && departmentId ? departmentId : null,
        }),
      });
      const body = (await response.json()) as {
        data?: AnnouncementRecord;
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setFeedback({
          tone: "danger",
          text: body.error?.message ?? "Unable to save announcement.",
        });
        return;
      }
      setAnnouncements((prev) => [body.data!, ...prev]);
      setAnnTitle("");
      setAnnBody("");
      setFeedback({ tone: "success", text: "Announcement draft saved." });
    } finally {
      setBusy(false);
    }
  }

  async function handlePublishAnnouncement(id: string) {
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch(`/api/v1/announcements/${id}/publish`, { method: "POST" });
      const body = (await response.json()) as {
        data?: AnnouncementRecord;
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setFeedback({ tone: "danger", text: body.error?.message ?? "Publish failed." });
        return;
      }
      setAnnouncements((prev) => prev.map((a) => (a.id === id ? body.data! : a)));
      setFeedback({
        tone: "success",
        text: "Announcement published and notifications dispatched to intended audience.",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {feedback ? (
        <Alert
          tone={feedback.tone}
          title={feedback.tone === "success" ? "Updated" : "Error"}
          description={feedback.text}
        />
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        {canCreateOpportunity ? (
          <Card>
            <CardHeader>
              <CardTitle>Share External Opportunity</CardTitle>
              <CardDescription>
                Shared inside your own college only; external organizers never receive tenant
                access.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={handleCreateOpportunity} className="space-y-3">
                <div className="space-y-1">
                  <label htmlFor="opp-title" className="block text-sm font-medium">
                    Opportunity Title
                  </label>
                  <Input
                    id="opp-title"
                    required
                    value={oppTitle}
                    onChange={(e) => setOppTitle(e.target.value)}
                    disabled={busy}
                    placeholder="National Smart India Hackathon"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label htmlFor="opp-type" className="block text-xs font-medium">
                      Type
                    </label>
                    <select
                      id="opp-type"
                      value={oppType}
                      onChange={(e) =>
                        setOppType(e.target.value as (typeof OPPORTUNITY_TYPES)[number])
                      }
                      disabled={busy}
                      className="flex h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm"
                    >
                      {OPPORTUNITY_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="opp-org" className="block text-xs font-medium">
                      Organizer
                    </label>
                    <Input
                      id="opp-org"
                      required
                      value={organizer}
                      onChange={(e) => setOrganizer(e.target.value)}
                      disabled={busy}
                      placeholder="Ministry of Education"
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <label htmlFor="opp-url" className="block text-sm font-medium">
                    Official Source URL (HTTPS)
                  </label>
                  <Input
                    id="opp-url"
                    type="url"
                    required
                    value={sourceUrl}
                    onChange={(e) => setSourceUrl(e.target.value)}
                    disabled={busy}
                    placeholder="https://example.org/hackathon"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="opp-deadline" className="block text-sm font-medium">
                    Deadline (Optional)
                  </label>
                  <Input
                    id="opp-deadline"
                    type="datetime-local"
                    value={deadlineAt}
                    onChange={(e) => setDeadlineAt(e.target.value)}
                    disabled={busy}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="opp-desc" className="block text-sm font-medium">
                    Summary
                  </label>
                  <Input
                    id="opp-desc"
                    value={oppDesc}
                    onChange={(e) => setOppDesc(e.target.value)}
                    disabled={busy}
                  />
                </div>
                <Button type="submit" size="sm" disabled={busy}>
                  Save Opportunity Draft
                </Button>
              </form>

              {opportunities.length > 0 ? (
                <div className="space-y-2 border-t border-border pt-3">
                  {opportunities.map((opp) => (
                    <div
                      key={opp.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface-muted px-3 py-2 text-xs"
                    >
                      <div>
                        <p className="font-medium text-foreground">{opp.title}</p>
                        <p className="text-muted-foreground">{opp.organizer}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge tone={opp.status === "published" ? "success" : "warning"}>
                          {opp.status}
                        </Badge>
                        {opp.status === "draft" ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            onClick={() => handleSubmitOpportunity(opp.id)}
                          >
                            Submit
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </CardContent>
          </Card>
        ) : null}

        {canCreateAnnouncement ? (
          <Card>
            <CardHeader>
              <CardTitle>Campus & Department Announcements</CardTitle>
              <CardDescription>
                Publish verified notices restricted to the intended college audience.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={handleCreateAnnouncement} className="space-y-3">
                <div className="space-y-1">
                  <label htmlFor="ann-title" className="block text-sm font-medium">
                    Title
                  </label>
                  <Input
                    id="ann-title"
                    required
                    value={annTitle}
                    onChange={(e) => setAnnTitle(e.target.value)}
                    disabled={busy}
                    placeholder="End-Semester Project Viva Schedule"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label htmlFor="ann-scope" className="block text-xs font-medium">
                      Audience Scope
                    </label>
                    <select
                      id="ann-scope"
                      value={audienceScope}
                      onChange={(e) =>
                        setAudienceScope(
                          e.target.value as
                            "college" | "department" | "students_only" | "faculty_only"
                        )
                      }
                      disabled={busy}
                      className="flex h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm"
                    >
                      <option value="college">Entire college</option>
                      <option value="students_only">Students only</option>
                      <option value="faculty_only">Faculty only</option>
                      <option value="department">Specific department</option>
                    </select>
                  </div>
                  {audienceScope === "department" ? (
                    <div className="space-y-1">
                      <label htmlFor="ann-dept" className="block text-xs font-medium">
                        Department
                      </label>
                      <select
                        id="ann-dept"
                        required
                        value={departmentId}
                        onChange={(e) => setDepartmentId(e.target.value)}
                        disabled={busy}
                        className="flex h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm"
                      >
                        <option value="">Select department...</option>
                        {departments.map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : null}
                </div>
                <div className="space-y-1">
                  <label htmlFor="ann-body" className="block text-sm font-medium">
                    Announcement Body
                  </label>
                  <textarea
                    id="ann-body"
                    required
                    rows={3}
                    value={annBody}
                    onChange={(e) => setAnnBody(e.target.value)}
                    disabled={busy}
                    className="w-full rounded-lg border border-border bg-surface p-3 text-sm"
                  />
                </div>
                <Button type="submit" size="sm" disabled={busy}>
                  Save Announcement Draft
                </Button>
              </form>

              {announcements.length > 0 ? (
                <div className="space-y-2 border-t border-border pt-3">
                  {announcements.map((ann) => (
                    <div
                      key={ann.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border bg-surface-muted px-3 py-2 text-xs"
                    >
                      <div>
                        <p className="font-medium text-foreground">{ann.title}</p>
                        <p className="text-muted-foreground">{ann.audienceScope}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge tone={ann.status === "published" ? "success" : "warning"}>
                          {ann.status}
                        </Badge>
                        {ann.status === "draft" ? (
                          <Button
                            size="sm"
                            disabled={busy}
                            onClick={() => handlePublishAnnouncement(ann.id)}
                          >
                            Publish
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
