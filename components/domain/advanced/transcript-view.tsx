"use client";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import type { CertificateRecord, CoCurricularTranscript } from "@/modules/advanced/service";

export function TranscriptView({
  transcriptEnabled,
  certificatesEnabled,
  calendarEnabled,
  transcript,
  certificates,
}: {
  transcriptEnabled: boolean;
  certificatesEnabled: boolean;
  calendarEnabled: boolean;
  transcript: CoCurricularTranscript | null;
  certificates: CertificateRecord[];
}): React.JSX.Element {
  return (
    <div className="space-y-6">
      {calendarEnabled ? (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <CardTitle>Campus Calendar Export (.ics)</CardTitle>
                <CardDescription>
                  Download an RFC 5545 calendar file of your upcoming registered college events.
                </CardDescription>
              </div>
              <a
                href="/api/v1/calendar/ics"
                download
                className={buttonVariants({ variant: "secondary", size: "sm" })}
              >
                Download My Schedule (.ics)
              </a>
            </div>
          </CardHeader>
        </Card>
      ) : null}

      {!certificatesEnabled ? (
        <Alert
          tone="info"
          title="Event Certificates Disabled"
          description="Verified event certificates are not enabled for this college yet. A College Admin can enable them under Advanced Features."
        />
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Verified Event Certificates</CardTitle>
            <CardDescription>
              Issued strictly from verified event check-in records in your college.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {certificates.length === 0 ? (
              <EmptyState
                title="No certificates issued yet"
                description="Check in to verified campus events to earn participation certificates."
              />
            ) : (
              <div className="space-y-3">
                {certificates.map((cert) => (
                  <div
                    key={cert.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3"
                  >
                    <div>
                      <p className="text-sm font-semibold text-foreground">{cert.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {cert.eventTitle} · Issued {new Date(cert.issuedAt).toLocaleDateString()}
                      </p>
                    </div>
                    <Badge tone="success">{cert.certificateCode}</Badge>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {!transcriptEnabled ? (
        <Alert
          tone="info"
          title="Co-Curricular Transcript Disabled"
          description="Your institution has not enabled Co-Curricular Transcripts yet."
        />
      ) : transcript ? (
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Verified Club Participation</CardTitle>
              <CardDescription>{transcript.college.name}</CardDescription>
            </CardHeader>
            <CardContent>
              {transcript.clubMemberships.length === 0 ? (
                <p className="text-sm text-muted-foreground">No club memberships recorded.</p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {transcript.clubMemberships.map((club) => (
                    <li
                      key={club.clubId}
                      className="flex items-center justify-between rounded-md border border-border px-3 py-2"
                    >
                      <span className="font-medium text-foreground">{club.clubName}</span>
                      <Badge tone={club.status === "active" ? "primary" : "neutral"}>
                        {club.status}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Verified Event Attendance</CardTitle>
              <CardDescription>Checked-in campus participation log</CardDescription>
            </CardHeader>
            <CardContent>
              {transcript.attendedEvents.length === 0 ? (
                <p className="text-sm text-muted-foreground">No checked-in events recorded yet.</p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {transcript.attendedEvents.map((ev) => (
                    <li
                      key={ev.eventId}
                      className="flex items-center justify-between rounded-md border border-border px-3 py-2"
                    >
                      <div>
                        <p className="font-medium text-foreground">{ev.title}</p>
                        <p className="text-xs text-muted-foreground">
                          Checked in {new Date(ev.checkedInAt).toLocaleDateString()}
                        </p>
                      </div>
                      <Badge tone="neutral">{ev.category}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
