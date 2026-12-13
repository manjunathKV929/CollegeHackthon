import * as React from "react";
import { AlertTriangle, Inbox, Lock } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";

export type ViewStatus = "loading" | "empty" | "error" | "permission-denied";

export interface StatusStateProps {
  status: ViewStatus;
  title?: string;
  description?: string;
  action?: React.ReactNode;
}

export function StatusState({
  status,
  title,
  description,
  action,
}: StatusStateProps): React.JSX.Element {
  if (status === "loading") {
    return (
      <div className="space-y-3" aria-busy="true" aria-label={title ?? "Loading content"}>
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-24 w-full" />
      </div>
    );
  }

  if (status === "error") {
    return (
      <Alert
        tone="danger"
        title={title ?? "Unable to load this section"}
        description={description ?? "Something unexpected happened. Please try again in a moment."}
      >
        {action ? <div className="mt-3">{action}</div> : null}
      </Alert>
    );
  }

  if (status === "permission-denied") {
    return (
      <EmptyState
        icon={<Lock className="h-5 w-5" />}
        title={title ?? "Access restricted"}
        description={
          description ??
          "Your current college membership or role does not grant access to this resource."
        }
        action={action}
      />
    );
  }

  return (
    <EmptyState
      icon={
        status === "empty" ? <Inbox className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />
      }
      title={title ?? "Nothing here yet"}
      description={
        description ?? "Records will appear here once created in your college workspace."
      }
      action={action}
    />
  );
}
