"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type OnboardingTab = "join" | "apply";

export function OnboardingForm({
  supabaseConfigured,
}: {
  supabaseConfigured: boolean;
}): React.JSX.Element {
  const router = useRouter();
  const [tab, setTab] = React.useState<OnboardingTab>("join");
  const [loading, setLoading] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [successMessage, setSuccessMessage] = React.useState<string | null>(null);

  // Join existing verified college
  const [collegeSlug, setCollegeSlug] = React.useState("");
  const [membershipType, setMembershipType] = React.useState<"student" | "faculty">("student");
  const [studentNumber, setStudentNumber] = React.useState("");

  // Apply to onboard new institution
  const [collegeName, setCollegeName] = React.useState("");
  const [applySlug, setApplySlug] = React.useState("");
  const [officialWebsite, setOfficialWebsite] = React.useState("");
  const [initialDomain, setInitialDomain] = React.useState("");

  async function handleJoinSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const response = await fetch("/api/v1/college-memberships/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          collegeSlug,
          membershipType,
          ...(studentNumber.trim() ? { studentNumber } : {}),
        }),
      });
      const body = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setErrorMessage(body.error?.message ?? "Unable to submit membership request.");
        return;
      }

      setSuccessMessage(
        "Membership request submitted with pending status. A college administrator must approve it before campus access is granted."
      );
      router.refresh();
    } catch {
      setErrorMessage("Network error while submitting membership request.");
    } finally {
      setLoading(false);
    }
  }

  async function handleApplySubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setLoading(true);
    setErrorMessage(null);
    setSuccessMessage(null);

    try {
      const response = await fetch("/api/v1/college-applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: collegeName,
          slug: applySlug,
          ...(officialWebsite.trim() ? { officialWebsite } : {}),
          ...(initialDomain.trim() ? { initialDomain } : {}),
        }),
      });
      const body = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) {
        setErrorMessage(body.error?.message ?? "Unable to submit college application.");
        return;
      }

      setSuccessMessage(
        "Institution application submitted (status: pending). A platform operator will review and verify the college."
      );
      router.refresh();
    } catch {
      setErrorMessage("Network error while submitting college application.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-4">
      {!supabaseConfigured ? (
        <Alert
          tone="warning"
          title="Supabase environment not configured"
          description="Configure .env.local with Supabase credentials to submit onboarding requests."
        />
      ) : null}

      <div role="tablist" aria-label="Onboarding path" className="grid grid-cols-2 gap-2">
        <Button
          type="button"
          role="tab"
          aria-selected={tab === "join"}
          variant={tab === "join" ? "primary" : "outline"}
          onClick={() => {
            setTab("join");
            setErrorMessage(null);
            setSuccessMessage(null);
          }}
        >
          Join a College
        </Button>
        <Button
          type="button"
          role="tab"
          aria-selected={tab === "apply"}
          variant={tab === "apply" ? "primary" : "outline"}
          onClick={() => {
            setTab("apply");
            setErrorMessage(null);
            setSuccessMessage(null);
          }}
        >
          Register Institution
        </Button>
      </div>

      {errorMessage ? (
        <Alert tone="danger" title="Request failed" description={errorMessage} />
      ) : null}
      {successMessage ? (
        <Alert tone="success" title="Submitted" description={successMessage} />
      ) : null}

      {tab === "join" ? (
        <form onSubmit={handleJoinSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="join-slug" className="block text-sm font-medium text-foreground">
              College Identifier (Slug)
            </label>
            <Input
              id="join-slug"
              required
              value={collegeSlug}
              onChange={(e) => setCollegeSlug(e.target.value)}
              disabled={loading || !supabaseConfigured}
              placeholder="alpha-tech-demo"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="join-type" className="block text-sm font-medium text-foreground">
              Membership Type
            </label>
            <select
              id="join-type"
              value={membershipType}
              onChange={(e) => setMembershipType(e.target.value as "student" | "faculty")}
              disabled={loading || !supabaseConfigured}
              className="flex h-10 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-primary"
            >
              <option value="student">Student</option>
              <option value="faculty">Faculty</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="join-id" className="block text-sm font-medium text-foreground">
              Institutional / Student ID (Optional, stored hashed)
            </label>
            <Input
              id="join-id"
              value={studentNumber}
              onChange={(e) => setStudentNumber(e.target.value)}
              disabled={loading || !supabaseConfigured}
              placeholder="CS2026-001"
            />
          </div>

          <Button
            type="submit"
            variant="primary"
            className="w-full"
            disabled={loading || !supabaseConfigured}
          >
            {loading ? "Submitting..." : "Request Campus Access"}
          </Button>
        </form>
      ) : (
        <form onSubmit={handleApplySubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="apply-name" className="block text-sm font-medium text-foreground">
              Institution Name
            </label>
            <Input
              id="apply-name"
              required
              value={collegeName}
              onChange={(e) => setCollegeName(e.target.value)}
              disabled={loading || !supabaseConfigured}
              placeholder="National Institute of Technology"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="apply-slug" className="block text-sm font-medium text-foreground">
              College Slug
            </label>
            <Input
              id="apply-slug"
              required
              value={applySlug}
              onChange={(e) => setApplySlug(e.target.value)}
              disabled={loading || !supabaseConfigured}
              placeholder="nit-campus"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="apply-web" className="block text-sm font-medium text-foreground">
              Official Website (HTTPS)
            </label>
            <Input
              id="apply-web"
              type="url"
              value={officialWebsite}
              onChange={(e) => setOfficialWebsite(e.target.value)}
              disabled={loading || !supabaseConfigured}
              placeholder="https://college.edu"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="apply-domain" className="block text-sm font-medium text-foreground">
              Official Email Domain (Optional)
            </label>
            <Input
              id="apply-domain"
              value={initialDomain}
              onChange={(e) => setInitialDomain(e.target.value)}
              disabled={loading || !supabaseConfigured}
              placeholder="college.edu"
            />
          </div>

          <Button
            type="submit"
            variant="primary"
            className="w-full"
            disabled={loading || !supabaseConfigured}
          >
            {loading ? "Submitting..." : "Submit College Application"}
          </Button>
        </form>
      )}
    </div>
  );
}
