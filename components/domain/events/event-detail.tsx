"use client";

import * as React from "react";
import Link from "next/link";
import { QrCode } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { EventAttendeeRecord, EventRecord } from "@/modules/events/service";

export interface EventDetailProps {
  initialEvent: EventRecord;
  initialRegisteredCount: number;
  initialWaitlistCount: number;
  initialMyRegistration: {
    id: string;
    status: string;
    checkedInAt: string | null;
    qrToken: string | null;
  } | null;
  initialWaitlistPosition: number | null;
  canScanCheckIn: boolean;
  initialAttendees: EventAttendeeRecord[];
}

export function EventDetail({
  initialEvent,
  initialRegisteredCount,
  initialWaitlistCount,
  initialMyRegistration,
  initialWaitlistPosition,
  canScanCheckIn,
  initialAttendees,
}: EventDetailProps): React.JSX.Element {
  const [event, setEvent] = React.useState(initialEvent);
  const [registeredCount, setRegisteredCount] = React.useState(initialRegisteredCount);
  const [waitlistCount, setWaitlistCount] = React.useState(initialWaitlistCount);
  const [myReg, setMyReg] = React.useState(initialMyRegistration);
  const [waitPos, setWaitPos] = React.useState(initialWaitlistPosition);
  const [attendees, setAttendees] = React.useState(initialAttendees);

  const [scanToken, setScanToken] = React.useState("");
  const [rating, setRating] = React.useState(5);
  const [comment, setComment] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    tone: "success" | "danger";
    text: string;
  } | null>(null);

  async function handleRegister() {
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch(`/api/v1/events/${event.id}/registrations`, {
        method: "POST",
      });
      const body = (await response.json()) as {
        data?: {
          outcome: string;
          registrationId?: string;
          position?: number;
          qrToken?: string;
        };
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setFeedback({
          tone: "danger",
          text: body.error?.message ?? "Unable to register for event.",
        });
        return;
      }

      if (body.data.outcome === "registered" && body.data.registrationId) {
        setMyReg({
          id: body.data.registrationId,
          status: "registered",
          checkedInAt: null,
          qrToken: body.data.qrToken ?? null,
        });
        setRegisteredCount((c) => c + 1);
        setFeedback({ tone: "success", text: "Registration confirmed. Your QR pass is below." });
      } else if (body.data.outcome === "waitlisted") {
        setWaitPos(body.data.position ?? 1);
        setWaitlistCount((c) => c + 1);
        setFeedback({
          tone: "success",
          text: `Event is at capacity. Added to waitlist at position #${body.data.position ?? 1}.`,
        });
      }
    } catch {
      setFeedback({ tone: "danger", text: "Network error while registering." });
    } finally {
      setBusy(false);
    }
  }

  async function handleCancelRegistration() {
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch(`/api/v1/events/${event.id}/registrations/me`, {
        method: "DELETE",
      });
      const body = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setFeedback({
          tone: "danger",
          text: body.error?.message ?? "Unable to cancel registration.",
        });
        return;
      }
      if (myReg) {
        setRegisteredCount((c) => Math.max(0, c - 1));
        setMyReg(null);
      } else if (waitPos !== null) {
        setWaitlistCount((c) => Math.max(0, c - 1));
        setWaitPos(null);
      }
      setFeedback({ tone: "success", text: "Registration cancelled." });
    } catch {
      setFeedback({ tone: "danger", text: "Network error while cancelling." });
    } finally {
      setBusy(false);
    }
  }

  async function handleCheckIn(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch(`/api/v1/events/${event.id}/check-in`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ qrToken: scanToken, method: "qr" }),
      });
      const body = (await response.json()) as {
        data?: { registrationId: string };
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setFeedback({
          tone: "danger",
          text: body.error?.message ?? "QR check-in failed.",
        });
        return;
      }
      setAttendees((prev) =>
        prev.map((a) =>
          a.registrationId === body.data!.registrationId
            ? { ...a, checkedInAt: new Date().toISOString(), checkInMethod: "qr" }
            : a
        )
      );
      setScanToken("");
      setFeedback({ tone: "success", text: "Attendee checked in successfully." });
    } catch {
      setFeedback({ tone: "danger", text: "Network error during check-in." });
    } finally {
      setBusy(false);
    }
  }

  async function handleMarkCompleted() {
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch(`/api/v1/events/${event.id}/complete`, { method: "POST" });
      const body = (await response.json()) as {
        data?: EventRecord;
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setFeedback({
          tone: "danger",
          text: body.error?.message ?? "Unable to mark completed.",
        });
        return;
      }
      setEvent(body.data);
      setFeedback({ tone: "success", text: "Event marked completed." });
    } catch {
      setFeedback({ tone: "danger", text: "Network error while updating event." });
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitFeedback(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch(`/api/v1/events/${event.id}/feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rating, comment }),
      });
      const body = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setFeedback({
          tone: "danger",
          text: body.error?.message ?? "Unable to submit feedback.",
        });
        return;
      }
      setComment("");
      setFeedback({ tone: "success", text: "Thank you for your feedback." });
    } catch {
      setFeedback({ tone: "danger", text: "Network error while submitting feedback." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link href="/events" className={buttonVariants({ variant: "outline", size: "sm" })}>
          Back to Events
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={event.status === "published" ? "success" : "neutral"}>{event.status}</Badge>
          {event.status === "published" && !myReg && waitPos === null ? (
            <Button size="sm" disabled={busy} onClick={handleRegister}>
              {busy ? "Processing..." : "Register"}
            </Button>
          ) : null}
          {event.status === "published" && (myReg || waitPos !== null) ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={handleCancelRegistration}>
              Cancel Registration
            </Button>
          ) : null}
          {canScanCheckIn && event.status === "published" ? (
            <Button size="sm" variant="secondary" disabled={busy} onClick={handleMarkCompleted}>
              Mark Completed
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
          <CardTitle>{event.title}</CardTitle>
          <CardDescription>
            {event.startsAt} – {event.endsAt} ({event.timezone})
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <p className="text-foreground">{event.description || "No description provided."}</p>
          <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
            <span>Venue: {event.venue ?? "TBA"}</span>
            <span>
              Registered: {registeredCount}
              {event.capacity ? ` / ${event.capacity}` : ""}
            </span>
            <span>Waitlist: {waitlistCount}</span>
          </div>
        </CardContent>
      </Card>

      {myReg ? (
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <QrCode className="h-5 w-5 text-primary" />
              <CardTitle>Your Check-In Pass</CardTitle>
            </div>
            <CardDescription>
              Single-use signed QR token valid for server-verified attendance check-in.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {myReg.checkedInAt ? (
              <Alert
                tone="success"
                title="Checked in"
                description={`Attendance recorded at ${myReg.checkedInAt}.`}
              />
            ) : myReg.qrToken ? (
              <div className="rounded-lg border border-border bg-surface-muted p-3">
                <p className="text-xs font-medium text-foreground">Signed QR Check-In Token</p>
                <p className="mt-1 font-mono text-xs break-all text-primary">{myReg.qrToken}</p>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Ticket token unavailable in this environment.
              </p>
            )}
          </CardContent>
        </Card>
      ) : null}

      {waitPos !== null ? (
        <Alert
          tone="info"
          title={`Waitlist Position #${waitPos}`}
          description="You will be automatically promoted if a registered participant cancels."
        />
      ) : null}

      {canScanCheckIn ? (
        <Card>
          <CardHeader>
            <CardTitle>Organizer Check-In & Roster</CardTitle>
            <CardDescription>
              Validate single-use QR ticket tokens and inspect attendance.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form onSubmit={handleCheckIn} className="flex flex-wrap gap-2">
              <Input
                aria-label="Attendee QR Token"
                required
                value={scanToken}
                onChange={(e) => setScanToken(e.target.value)}
                disabled={busy}
                placeholder="Paste signed QR token to check in"
                className="max-w-lg"
              />
              <Button type="submit" disabled={busy}>
                Validate & Check In
              </Button>
            </form>

            {attendees.length === 0 ? (
              <p className="text-sm text-muted-foreground">No confirmed registrations yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-xs uppercase text-muted-foreground">
                      <th className="py-2 pr-4 font-medium">Attendee</th>
                      <th className="py-2 pr-4 font-medium">Registered</th>
                      <th className="py-2 font-medium">Check-In Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {attendees.map((a) => (
                      <tr key={a.registrationId}>
                        <td className="py-2.5 pr-4 font-medium text-foreground">{a.displayName}</td>
                        <td className="py-2.5 pr-4 font-mono text-xs text-muted-foreground">
                          {a.registeredAt}
                        </td>
                        <td className="py-2.5">
                          {a.checkedInAt ? (
                            <Badge tone="success">Checked in ({a.checkInMethod})</Badge>
                          ) : (
                            <Badge tone="neutral">Registered</Badge>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      {event.status === "completed" ? (
        <Card>
          <CardHeader>
            <CardTitle>Post-Event Feedback</CardTitle>
            <CardDescription>Share feedback with the event organizers.</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmitFeedback} className="space-y-3">
              <div className="space-y-1">
                <label htmlFor="fb-rating" className="block text-sm font-medium">
                  Rating (1–5)
                </label>
                <select
                  id="fb-rating"
                  value={rating}
                  onChange={(e) => setRating(Number(e.target.value))}
                  disabled={busy}
                  className="h-10 rounded-lg border border-border bg-surface px-3 text-sm"
                >
                  {[5, 4, 3, 2, 1].map((n) => (
                    <option key={n} value={n}>
                      {n} / 5
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="fb-comment" className="block text-sm font-medium">
                  Comments
                </label>
                <Input
                  id="fb-comment"
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  disabled={busy}
                  placeholder="Optional feedback"
                />
              </div>
              <Button type="submit" size="sm" disabled={busy}>
                Submit Feedback
              </Button>
            </form>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
