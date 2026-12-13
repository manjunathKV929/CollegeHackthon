import * as React from "react";
import { AlertCircle, CheckCircle2, Info, ShieldAlert } from "lucide-react";
import { cn } from "@/lib/utils/cn";

export type AlertTone = "info" | "success" | "warning" | "danger";

export interface AlertProps extends React.HTMLAttributes<HTMLDivElement> {
  tone?: AlertTone;
  title: string;
  description?: string;
}

const toneStyles: Record<AlertTone, string> = {
  info: "border-border bg-surface text-foreground",
  success: "border-success/25 bg-success-surface text-foreground",
  warning: "border-warning/25 bg-warning-surface text-foreground",
  danger: "border-danger/25 bg-danger-surface text-foreground",
};

const toneIconMap: Record<AlertTone, React.ComponentType<{ className?: string }>> = {
  info: Info,
  success: CheckCircle2,
  warning: AlertCircle,
  danger: ShieldAlert,
};

export function Alert({
  tone = "info",
  title,
  description,
  className,
  children,
  ...props
}: AlertProps): React.JSX.Element {
  const Icon = toneIconMap[tone];
  const role = tone === "danger" || tone === "warning" ? "alert" : "status";

  return (
    <div
      role={role}
      className={cn("flex items-start gap-3 rounded-xl border p-4", toneStyles[tone], className)}
      {...props}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-current" />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-sm font-medium leading-snug">{title}</p>
        {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
        {children}
      </div>
    </div>
  );
}
