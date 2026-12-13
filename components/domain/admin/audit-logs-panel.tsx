"use client";

import * as React from "react";
import { StatusState } from "@/components/feedback/status-state";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { AuditLogRecord } from "@/modules/tenancy/admin-service";

export interface AuditLogsPanelProps {
  initialLogs: AuditLogRecord[];
  initialNextCursor: string | null;
}

export function AuditLogsPanel({
  initialLogs,
  initialNextCursor,
}: AuditLogsPanelProps): React.JSX.Element {
  const [logs, setLogs] = React.useState(initialLogs);
  const [nextCursor, setNextCursor] = React.useState(initialNextCursor);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);

  async function handleLoadMore() {
    if (!nextCursor) return;
    setLoadingMore(true);
    setErrorMessage(null);

    try {
      const response = await fetch(
        `/api/v1/admin/audit-logs?cursor=${encodeURIComponent(nextCursor)}`
      );
      const body = (await response.json()) as {
        data?: { items: AuditLogRecord[]; nextCursor: string | null };
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setErrorMessage(body.error?.message ?? "Unable to load older audit events.");
        return;
      }
      setLogs((prev) => [...prev, ...body.data!.items]);
      setNextCursor(body.data.nextCursor);
    } catch {
      setErrorMessage("Network error while loading audit logs.");
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>College Audit Trail</CardTitle>
        <CardDescription>
          Immutable log of administrative and security events in this college.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {errorMessage ? (
          <Alert tone="danger" title="Audit log error" description={errorMessage} />
        ) : null}

        {logs.length === 0 ? (
          <StatusState
            status="empty"
            title="No audit events yet"
            description="Privileged administrative actions will appear here once recorded."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border text-xs uppercase text-muted-foreground">
                  <th className="py-2.5 pr-4 font-medium">Timestamp (UTC)</th>
                  <th className="py-2.5 pr-4 font-medium">Action</th>
                  <th className="py-2.5 pr-4 font-medium">Target</th>
                  <th className="py-2.5 font-medium">Request ID</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {logs.map((entry) => (
                  <tr key={entry.id}>
                    <td className="py-3 pr-4 font-mono text-xs text-muted-foreground">
                      {entry.createdAt}
                    </td>
                    <td className="py-3 pr-4">
                      <Badge tone="primary">{entry.action}</Badge>
                    </td>
                    <td className="py-3 pr-4 text-xs text-foreground">
                      {entry.targetType}: <span className="font-mono">{entry.targetId}</span>
                    </td>
                    <td className="py-3 font-mono text-xs text-muted-foreground">
                      {entry.requestId ?? "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {nextCursor ? (
          <Button variant="outline" size="sm" disabled={loadingMore} onClick={handleLoadMore}>
            {loadingMore ? "Loading..." : "Load Older Events"}
          </Button>
        ) : null}
      </CardContent>
    </Card>
  );
}
