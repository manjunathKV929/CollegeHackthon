import { ExternalLink } from "lucide-react";
import { StatusState } from "@/components/feedback/status-state";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { AnnouncementRecord, OpportunityRecord } from "@/modules/opportunities/service";

export function OpportunitiesBoard({
  opportunities,
  announcements,
}: {
  opportunities: OpportunityRecord[];
  announcements: AnnouncementRecord[];
}): React.JSX.Element {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="space-y-4">
        <h2 className="text-lg font-semibold text-foreground">Verified External Opportunities</h2>
        {opportunities.length === 0 ? (
          <StatusState
            status="empty"
            title="No active opportunities"
            description="Verified hackathons, internships, and scholarships shared by your faculty will appear here."
          />
        ) : (
          <div className="space-y-4">
            {opportunities.map((opp) => (
              <Card key={opp.id}>
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-base">{opp.title}</CardTitle>
                      <CardDescription>
                        {opp.organizer} · {opp.opportunityType} ({opp.locationMode})
                      </CardDescription>
                    </div>
                    <Badge tone="success">{opp.verificationState}</Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <p className="text-foreground">{opp.description || "No summary provided."}</p>
                  {opp.deadlineAt ? (
                    <p className="text-xs text-muted-foreground">Deadline: {opp.deadlineAt}</p>
                  ) : null}
                  <div className="flex flex-wrap gap-3 text-xs">
                    <a
                      href={opp.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                    >
                      Official Source <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                    {opp.registrationUrl ? (
                      <a
                        href={opp.registrationUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
                      >
                        External Registration <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-4">
        <h2 className="text-lg font-semibold text-foreground">Campus Announcements</h2>
        {announcements.length === 0 ? (
          <StatusState
            status="empty"
            title="No announcements yet"
            description="College and department notices targeted to your audience will appear here."
          />
        ) : (
          <div className="space-y-4">
            {announcements.map((ann) => (
              <Card key={ann.id}>
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="text-base">{ann.title}</CardTitle>
                    <Badge tone="neutral">{ann.audienceScope.replace("_", " ")}</Badge>
                  </div>
                  <CardDescription>{ann.publishedAt ?? ann.createdAt}</CardDescription>
                </CardHeader>
                <CardContent>
                  <p className="whitespace-pre-wrap text-sm text-foreground">{ann.body}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
