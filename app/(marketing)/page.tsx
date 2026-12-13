import Link from "next/link";
import { ArrowRight, Building2, Calendar, ShieldCheck, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const PILLARS = [
  {
    icon: ShieldCheck,
    title: "Tenant-Isolated by Design",
    description:
      "Every campus operates inside an isolated tenant boundary backed by server-verified membership and database Row Level Security.",
  },
  {
    icon: Users,
    title: "Clubs & Student Life",
    description:
      "Structured club proposals, officer permissions, leadership history, and a campus-only student feed.",
  },
  {
    icon: Calendar,
    title: "Events & Verified Attendance",
    description:
      "Approval workflows, capacity controls, waitlists, and single-use QR check-in validated server-side.",
  },
  {
    icon: Building2,
    title: "Departments & Faculty",
    description:
      "Department-scoped governance alongside verified announcements and external opportunities.",
  },
] as const;

export default function MarketingPage(): React.JSX.Element {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
              C
            </span>
            <span className="text-base font-semibold tracking-tight">CAMPUSLY</span>
          </Link>

          <nav aria-label="Public navigation" className="flex items-center gap-2">
            <Link href="/home" className={buttonVariants({ variant: "ghost", size: "sm" })}>
              Workspace Shell
            </Link>
            <Link href="/login" className={buttonVariants({ variant: "primary", size: "sm" })}>
              Sign In
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:py-16">
        <section className="max-w-3xl space-y-5">
          <Badge tone="primary">Phase 0 Foundation</Badge>
          <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-5xl">
            One private digital campus for administration, clubs, faculty, and students.
          </h1>
          <p className="text-base leading-relaxed text-muted-foreground sm:text-lg">
            CAMPUSLY brings institutional governance, student organizations, campus events, and
            verified opportunities together in a calm, college-scoped platform.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Link href="/home" className={buttonVariants({ variant: "primary", size: "lg" })}>
              Open Campus Shell
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link href="/login" className={buttonVariants({ variant: "outline", size: "lg" })}>
              Member Sign In
            </Link>
          </div>
        </section>

        <section aria-labelledby="pillars-heading" className="mt-14">
          <h2 id="pillars-heading" className="text-xl font-semibold tracking-tight text-foreground">
            Core Architecture Principles
          </h2>
          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            {PILLARS.map((pillar) => {
              const Icon = pillar.icon;
              return (
                <Card key={pillar.title} variant="standard">
                  <CardHeader>
                    <div className="mb-2 flex h-9 w-9 items-center justify-center rounded-lg bg-surface-muted text-primary">
                      <Icon className="h-5 w-5" />
                    </div>
                    <CardTitle>{pillar.title}</CardTitle>
                    <CardDescription>{pillar.description}</CardDescription>
                  </CardHeader>
                  <CardContent />
                </Card>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
}
