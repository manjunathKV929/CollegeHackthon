"use client";

import * as React from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { AcademicTermRecord } from "@/modules/departments/service";
import type { CollegeSettingsRecord } from "@/modules/tenancy/admin-service";

export interface CollegeSettingsPanelProps {
  initialCollege: CollegeSettingsRecord;
  initialTerms: AcademicTermRecord[];
  canUpdateCollege: boolean;
  canManageDomains: boolean;
}

export function CollegeSettingsPanel({
  initialCollege,
  initialTerms,
  canUpdateCollege,
  canManageDomains,
}: CollegeSettingsPanelProps): React.JSX.Element {
  const [college, setCollege] = React.useState(initialCollege);
  const [name, setName] = React.useState(initialCollege.name);
  const [officialWebsite, setOfficialWebsite] = React.useState(
    initialCollege.officialWebsite ?? ""
  );
  const [address, setAddress] = React.useState(initialCollege.address ?? "");
  const [timezone, setTimezone] = React.useState(initialCollege.timezone);
  const [signupPolicy, setSignupPolicy] = React.useState(initialCollege.signupPolicy);

  const [savingSettings, setSavingSettings] = React.useState(false);
  const [settingsFeedback, setSettingsFeedback] = React.useState<{
    tone: "success" | "danger";
    text: string;
  } | null>(null);

  // Domain challenge state
  const [domainInput, setDomainInput] = React.useState("");
  const [challengeOutput, setChallengeOutput] = React.useState<string | null>(null);
  const [verifyTokenInput, setVerifyTokenInput] = React.useState("");
  const [domainBusy, setDomainBusy] = React.useState(false);
  const [domainFeedback, setDomainFeedback] = React.useState<{
    tone: "success" | "danger";
    text: string;
  } | null>(null);

  // Academic terms state
  const [terms, setTerms] = React.useState(initialTerms);
  const [termName, setTermName] = React.useState("");
  const [startsOn, setStartsOn] = React.useState("");
  const [endsOn, setEndsOn] = React.useState("");
  const [termBusy, setTermBusy] = React.useState(false);
  const [termFeedback, setTermFeedback] = React.useState<{
    tone: "success" | "danger";
    text: string;
  } | null>(null);

  async function handleSaveSettings(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSavingSettings(true);
    setSettingsFeedback(null);

    try {
      const response = await fetch("/api/v1/college", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          officialWebsite: officialWebsite.trim() ? officialWebsite.trim() : null,
          address: address.trim() ? address.trim() : null,
          timezone,
          signupPolicy,
        }),
      });
      const body = (await response.json()) as {
        data?: CollegeSettingsRecord;
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setSettingsFeedback({
          tone: "danger",
          text: body.error?.message ?? "Unable to save college settings.",
        });
        return;
      }
      setCollege(body.data);
      setSettingsFeedback({ tone: "success", text: "College settings updated and audited." });
    } catch {
      setSettingsFeedback({ tone: "danger", text: "Network error while saving settings." });
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleDomainAction(action: "issue_challenge" | "confirm_verification") {
    setDomainBusy(true);
    setDomainFeedback(null);

    try {
      const response = await fetch("/api/v1/college-domains/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          domain: domainInput,
          action,
          ...(action === "confirm_verification" && verifyTokenInput.trim()
            ? { challengeToken: verifyTokenInput.trim() }
            : {}),
        }),
      });
      const body = (await response.json()) as {
        data?: {
          domain: string;
          status: string;
          challengeToken?: string;
          dnsRecordHost?: string;
          dnsRecordValue?: string;
        };
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setDomainFeedback({
          tone: "danger",
          text: body.error?.message ?? "Domain verification action failed.",
        });
        return;
      }
      if (body.data.dnsRecordHost && body.data.dnsRecordValue) {
        setChallengeOutput(
          `Host: ${body.data.dnsRecordHost} | TXT Value: ${body.data.dnsRecordValue}`
        );
        setVerifyTokenInput(body.data.challengeToken ?? "");
        setDomainFeedback({
          tone: "success",
          text: "DNS verification challenge generated. Publish the TXT record below, then click Confirm Verification.",
        });
      } else {
        setDomainFeedback({
          tone: "success",
          text: `Domain ${body.data.domain} is now verified via DNS.`,
        });
        setChallengeOutput(null);
      }
    } catch {
      setDomainFeedback({ tone: "danger", text: "Network error during domain operation." });
    } finally {
      setDomainBusy(false);
    }
  }

  async function handleCreateTerm(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setTermBusy(true);
    setTermFeedback(null);

    try {
      const response = await fetch("/api/v1/academic-terms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: termName,
          startsOn,
          endsOn,
          status: "upcoming",
        }),
      });
      const body = (await response.json()) as {
        data?: AcademicTermRecord;
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setTermFeedback({
          tone: "danger",
          text: body.error?.message ?? "Unable to create academic term.",
        });
        return;
      }
      setTerms((prev) => [body.data!, ...prev]);
      setTermName("");
      setStartsOn("");
      setEndsOn("");
      setTermFeedback({ tone: "success", text: "Academic term created." });
    } catch {
      setTermFeedback({ tone: "danger", text: "Network error while creating term." });
    } finally {
      setTermBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Institution Profile & Signup Policy</CardTitle>
              <CardDescription>
                Slug: <span className="font-mono text-xs">{college.slug}</span>
              </CardDescription>
            </div>
            <Badge tone={college.status === "verified" ? "success" : "warning"}>
              {college.status}
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          {settingsFeedback ? (
            <Alert
              tone={settingsFeedback.tone}
              title={settingsFeedback.tone === "success" ? "Saved" : "Update failed"}
              description={settingsFeedback.text}
              className="mb-4"
            />
          ) : null}

          <form onSubmit={handleSaveSettings} className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <label htmlFor="college-name" className="block text-sm font-medium">
                Institution Name
              </label>
              <Input
                id="college-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={!canUpdateCollege || savingSettings}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="college-website" className="block text-sm font-medium">
                Official Website (HTTPS)
              </label>
              <Input
                id="college-website"
                type="url"
                value={officialWebsite}
                onChange={(e) => setOfficialWebsite(e.target.value)}
                disabled={!canUpdateCollege || savingSettings}
                placeholder="https://college.edu"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="college-timezone" className="block text-sm font-medium">
                Default Timezone
              </label>
              <Input
                id="college-timezone"
                required
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                disabled={!canUpdateCollege || savingSettings}
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="college-policy" className="block text-sm font-medium">
                Signup Policy
              </label>
              <select
                id="college-policy"
                value={signupPolicy}
                onChange={(e) => setSignupPolicy(e.target.value)}
                disabled={!canUpdateCollege || savingSettings}
                className="flex h-10 w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-foreground focus-visible:outline-2 focus-visible:outline-primary"
              >
                <option value="invitation_only">Invitation only</option>
                <option value="verified_domain">Verified institutional email</option>
                <option value="both">Both invitation and verified email</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="college-address" className="block text-sm font-medium">
                Campus Address
              </label>
              <Input
                id="college-address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                disabled={!canUpdateCollege || savingSettings}
              />
            </div>

            {canUpdateCollege ? (
              <div className="sm:col-span-2">
                <Button type="submit" disabled={savingSettings}>
                  {savingSettings ? "Saving..." : "Save College Settings"}
                </Button>
              </div>
            ) : null}
          </form>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Institutional Email Domains</CardTitle>
            <CardDescription>Verified domains configured for this college.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {college.domains.length > 0 ? (
              <ul className="space-y-2">
                {college.domains.map((d) => (
                  <li
                    key={d.id}
                    className="flex items-center justify-between rounded-lg border border-border bg-surface-muted px-3 py-2 text-sm"
                  >
                    <span className="font-mono text-xs">{d.domain}</span>
                    <Badge tone={d.status === "verified" ? "success" : "warning"}>{d.status}</Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No domains configured yet.</p>
            )}

            {canManageDomains ? (
              <div className="space-y-3 border-t border-border pt-3">
                {domainFeedback ? (
                  <Alert
                    tone={domainFeedback.tone}
                    title={domainFeedback.tone === "success" ? "Domain update" : "Domain error"}
                    description={domainFeedback.text}
                  />
                ) : null}
                <div className="space-y-1.5">
                  <label htmlFor="domain-name" className="block text-sm font-medium">
                    Add or Verify Domain
                  </label>
                  <Input
                    id="domain-name"
                    value={domainInput}
                    onChange={(e) => setDomainInput(e.target.value)}
                    placeholder="campus.edu"
                    disabled={domainBusy}
                  />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={domainBusy || !domainInput.trim()}
                    onClick={() => handleDomainAction("issue_challenge")}
                  >
                    Issue Challenge
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={domainBusy || !domainInput.trim()}
                    onClick={() => handleDomainAction("confirm_verification")}
                  >
                    Confirm DNS Verification
                  </Button>
                </div>
                {challengeOutput ? (
                  <p className="rounded-md bg-surface-muted p-2 font-mono text-xs break-all">
                    {challengeOutput}
                  </p>
                ) : null}
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Academic Terms</CardTitle>
            <CardDescription>Semesters or academic cycles for this college.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {termFeedback ? (
              <Alert
                tone={termFeedback.tone}
                title={termFeedback.tone === "success" ? "Term created" : "Term error"}
                description={termFeedback.text}
              />
            ) : null}

            {terms.length > 0 ? (
              <ul className="space-y-2">
                {terms.map((term) => (
                  <li
                    key={term.id}
                    className="flex items-center justify-between rounded-lg border border-border bg-surface-muted px-3 py-2 text-sm"
                  >
                    <div>
                      <p className="font-medium text-foreground">{term.name}</p>
                      <p className="text-xs text-muted-foreground">
                        {term.startsOn} to {term.endsOn}
                      </p>
                    </div>
                    <Badge tone={term.status === "active" ? "success" : "neutral"}>
                      {term.status}
                    </Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">No academic terms created yet.</p>
            )}

            {canUpdateCollege ? (
              <form onSubmit={handleCreateTerm} className="space-y-3 border-t border-border pt-3">
                <div className="space-y-1.5">
                  <label htmlFor="term-name" className="block text-sm font-medium">
                    New Term Name
                  </label>
                  <Input
                    id="term-name"
                    required
                    value={termName}
                    onChange={(e) => setTermName(e.target.value)}
                    placeholder="Spring 2027"
                    disabled={termBusy}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label htmlFor="term-start" className="block text-xs font-medium">
                      Start Date
                    </label>
                    <Input
                      id="term-start"
                      type="date"
                      required
                      value={startsOn}
                      onChange={(e) => setStartsOn(e.target.value)}
                      disabled={termBusy}
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="term-end" className="block text-xs font-medium">
                      End Date
                    </label>
                    <Input
                      id="term-end"
                      type="date"
                      required
                      value={endsOn}
                      onChange={(e) => setEndsOn(e.target.value)}
                      disabled={termBusy}
                    />
                  </div>
                </div>
                <Button type="submit" size="sm" disabled={termBusy}>
                  {termBusy ? "Creating..." : "Create Term"}
                </Button>
              </form>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
