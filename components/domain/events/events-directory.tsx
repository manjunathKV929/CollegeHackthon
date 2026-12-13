"use client";

import * as React from "react";
import Link from "next/link";
import { Calendar, MapPin } from "lucide-react";
import { StatusState } from "@/components/feedback/status-state";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { ClubRecord } from "@/modules/clubs/service";
import { EVENT_CATEGORIES } from "@/modules/events/schemas";
import type { EventRecord } from "@/modules/events/service";

export interface EventsDirectoryProps {
  initialEvents: EventRecord[];
  myEvents: EventRecord[];
  approvedClubs: ClubRecord[];
  canCreateEvent: boolean;
}

function formatEventTime(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function EventsDirectory({
  initialEvents,
  myEvents,
  approvedClubs,
  canCreateEvent,
}: EventsDirectoryProps): React.JSX.Element {
  const [events] = React.useState(initialEvents);
  const [drafts, setDrafts] = React.useState(myEvents);
  const [categoryFilter, setCategoryFilter] = React.useState<string>("all");

  // Create draft form
  const [title, setTitle] = React.useState("");
  const [category, setCategory] = React.useState<(typeof EVENT_CATEGORIES)[number]>("workshop");
  const [clubId, setClubId] = React.useState("");
  const [startsAt, setStartsAt] = React.useState("");
  const [endsAt, setEndsAt] = React.useState("");
  const [venue, setVenue] = React.useState("");
  const [capacity, setCapacity] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    tone: "success" | "danger";
    text: string;
  } | null>(null);

  const visibleEvents =
    categoryFilter === "all" ? events : events.filter((e) => e.category === categoryFilter);

  async function handleCreateDraft(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);

    try {
      const response = await fetch("/api/v1/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          category,
          clubId: clubId || null,
          startsAt: new Date(startsAt).toISOString(),
          endsAt: new Date(endsAt).toISOString(),
          timezone: "Asia/Kolkata",
          venue: venue.trim() || null,
          capacity: capacity.trim() ? Number(capacity) : null,
          description,
        }),
      });
      const body = (await response.json()) as {
        data?: EventRecord;
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setFeedback({
          tone: "danger",
          text: body.error?.message ?? "Unable to create event draft.",
        });
        return;
      }

      setDrafts((prev) => [body.data!, ...prev]);
      setTitle("");
      setVenue("");
      setCapacity("");
      setDescription("");
      setFeedback({ tone: "success", text: "Event draft created. Submit it for review below." });
    } catch {
      setFeedback({ tone: "danger", text: "Network error while creating event draft." });
    } finally {
      setBusy(false);
    }
  }

  async function handleLifecycleAction(eventId: string, action: "submit" | "publish") {
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch(`/api/v1/events/${eventId}/${action}`, { method: "POST" });
      const body = (await response.json()) as {
        data?: EventRecord;
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setFeedback({
          tone: "danger",
          text: body.error?.message ?? `Unable to ${action} event.`,
        });
        return;
      }
      setDrafts((prev) => prev.map((ev) => (ev.id === eventId ? body.data! : ev)));
      setFeedback({
        tone: "success",
        text: `Event updated to ${body.data.status}.`,
      });
    } catch {
      setFeedback({ tone: "danger", text: `Network error during ${action}.` });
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

      {canCreateEvent ? (
        <Card>
          <CardHeader>
            <CardTitle>Create Event Draft</CardTitle>
            <CardDescription>
              Schedule a campus or club event with capacity and timezone metadata.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateDraft} className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="ev-title" className="block text-sm font-medium">
                  Event Title
                </label>
                <Input
                  id="ev-title"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  disabled={busy}
                  placeholder="Campus Hackathon Orientation"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="ev-category" className="block text-sm font-medium">
                  Category
                </label>
                <select
                  id="ev-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as (typeof EVENT_CATEGORIES)[number])}
                  disabled={busy}
                  className="flex h-10 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                >
                  {EVENT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat.replace("_", " ")}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="ev-start" className="block text-sm font-medium">
                  Starts At
                </label>
                <Input
                  id="ev-start"
                  type="datetime-local"
                  required
                  value={startsAt}
                  onChange={(e) => setStartsAt(e.target.value)}
                  disabled={busy}
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="ev-end" className="block text-sm font-medium">
                  Ends At
                </label>
                <Input
                  id="ev-end"
                  type="datetime-local"
                  required
                  value={endsAt}
                  onChange={(e) => setEndsAt(e.target.value)}
                  disabled={busy}
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="ev-club" className="block text-sm font-medium">
                  Organizing Club (Optional)
                </label>
                <select
                  id="ev-club"
                  value={clubId}
                  onChange={(e) => setClubId(e.target.value)}
                  disabled={busy}
                  className="flex h-10 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground"
                >
                  <option value="">College / Department-wide</option>
                  {approvedClubs.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1.5">
                  <label htmlFor="ev-venue" className="block text-sm font-medium">
                    Venue
                  </label>
                  <Input
                    id="ev-venue"
                    value={venue}
                    onChange={(e) => setVenue(e.target.value)}
                    disabled={busy}
                    placeholder="Main Auditorium"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="ev-cap" className="block text-sm font-medium">
                    Capacity
                  </label>
                  <Input
                    id="ev-cap"
                    type="number"
                    min={1}
                    value={capacity}
                    onChange={(e) => setCapacity(e.target.value)}
                    disabled={busy}
                    placeholder="120"
                  />
                </div>
              </div>

              <div className="space-y-1.5 sm:col-span-2">
                <label htmlFor="ev-desc" className="block text-sm font-medium">
                  Description
                </label>
                <Input
                  id="ev-desc"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  disabled={busy}
                  placeholder="Schedule, prerequisites, and speaker details"
                />
              </div>

              <div className="sm:col-span-2">
                <Button type="submit" disabled={busy}>
                  {busy ? "Creating..." : "Save Event Draft"}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {drafts.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Your Managed Events</CardTitle>
            <CardDescription>Submit drafts for review and publish approved events.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {drafts.map((ev) => (
              <div
                key={ev.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-muted px-4 py-3 text-sm"
              >
                <div>
                  <p className="font-medium text-foreground">{ev.title}</p>
                  <p className="text-xs text-muted-foreground">
                    {formatEventTime(ev.startsAt, ev.timezone)} ({ev.timezone})
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={ev.status === "published" ? "success" : "warning"}>
                    {ev.status}
                  </Badge>
                  {ev.status === "draft" || ev.status === "changes_requested" ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => handleLifecycleAction(ev.id, "submit")}
                    >
                      Submit
                    </Button>
                  ) : null}
                  {ev.status === "approved" ? (
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() => handleLifecycleAction(ev.id, "publish")}
                    >
                      Publish
                    </Button>
                  ) : null}
                  <Link
                    href={`/events/${ev.id}`}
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
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-foreground">Published Campus Events</h2>
          <select
            aria-label="Filter events by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-9 rounded-lg border border-border bg-surface px-3 text-sm text-foreground"
          >
            <option value="all">All categories</option>
            {EVENT_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat.replace("_", " ")}
              </option>
            ))}
          </select>
        </div>

        {visibleEvents.length === 0 ? (
          <StatusState
            status="empty"
            title="No published events"
            description="Approved and published campus events will appear here."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {visibleEvents.map((ev) => (
              <Card key={ev.id} variant="interactive">
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle>{ev.title}</CardTitle>
                    <Badge tone="primary">{ev.category.replace("_", " ")}</Badge>
                  </div>
                  <CardDescription className="mt-1">
                    {ev.description || "No description provided."}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="space-y-1 text-xs text-muted-foreground">
                    <p className="flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5" />
                      {formatEventTime(ev.startsAt, ev.timezone)} ({ev.timezone})
                    </p>
                    {ev.venue ? (
                      <p className="flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5" />
                        {ev.venue}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground">
                      {ev.capacity ? `Capacity: ${ev.capacity}` : "Open capacity"}
                    </span>
                    <Link
                      href={`/events/${ev.id}`}
                      className={buttonVariants({ variant: "outline", size: "sm" })}
                    >
                      View & Register
                    </Link>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
