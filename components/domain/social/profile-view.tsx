"use client";

import * as React from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { CampusProfileView } from "@/modules/social/service";

export function ProfileView({
  initialProfile,
  isSelf,
}: {
  initialProfile: CampusProfileView;
  isSelf: boolean;
}): React.JSX.Element {
  const [profile, setProfile] = React.useState(initialProfile);
  const [displayName, setDisplayName] = React.useState(initialProfile.displayName);
  const [bio, setBio] = React.useState(initialProfile.bio);
  const [skillsText, setSkillsText] = React.useState(initialProfile.skills.join(", "));
  const [portfolioUrl, setPortfolioUrl] = React.useState(initialProfile.portfolioUrl ?? "");

  const [visibility, setVisibility] = React.useState(initialProfile.profileVisibility);
  const [requireApproval, setRequireApproval] = React.useState(
    initialProfile.requireFollowApproval
  );
  const [showAcademic, setShowAcademic] = React.useState(initialProfile.showAcademicInfo);
  const [showClubs, setShowClubs] = React.useState(initialProfile.showClubsAndEvents);

  const [busy, setBusy] = React.useState(false);
  const [feedback, setFeedback] = React.useState<{
    tone: "success" | "danger";
    text: string;
  } | null>(null);

  async function handleSaveProfile(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const skills = skillsText
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const response = await fetch("/api/v1/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          displayName,
          bio,
          skills,
          portfolioUrl: portfolioUrl.trim() || null,
        }),
      });
      if (!response.ok) {
        setFeedback({ tone: "danger", text: "Unable to save profile details." });
        return;
      }
      setProfile((prev) => ({ ...prev, displayName, bio, skills }));
      setFeedback({ tone: "success", text: "Profile updated." });
    } finally {
      setBusy(false);
    }
  }

  async function handleSavePrivacy(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/v1/profile/privacy", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          profileVisibility: visibility,
          requireFollowApproval: requireApproval,
          showAcademicInfo: showAcademic,
          showClubsAndEvents: showClubs,
        }),
      });
      if (!response.ok) {
        setFeedback({ tone: "danger", text: "Unable to update privacy preferences." });
        return;
      }
      setFeedback({ tone: "success", text: "Privacy controls saved." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {feedback ? (
        <Alert
          tone={feedback.tone}
          title={feedback.tone === "success" ? "Saved" : "Error"}
          description={feedback.text}
        />
      ) : null}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>{profile.displayName}</CardTitle>
              <CardDescription>{profile.bio || "No bio provided."}</CardDescription>
            </div>
            <Badge tone="neutral">{profile.profileVisibility.replace("_", " ")}</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {profile.skills.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {profile.skills.map((s) => (
                <Badge key={s} tone="primary">
                  {s}
                </Badge>
              ))}
            </div>
          ) : null}
          {profile.academicInfo ? (
            <p className="text-xs text-muted-foreground">
              Program: {profile.academicInfo.program ?? "Not specified"} · Year:{" "}
              {profile.academicInfo.academicYear ?? "Not specified"}
            </p>
          ) : null}
          {profile.clubs.length > 0 ? (
            <p className="text-xs text-muted-foreground">
              Clubs: {profile.clubs.map((c) => c.name).join(", ")}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {isSelf ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Edit Profile</CardTitle>
              <CardDescription>Update your student profile visible to your campus.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveProfile} className="space-y-3">
                <div className="space-y-1">
                  <label htmlFor="prof-name" className="block text-sm font-medium">
                    Display Name
                  </label>
                  <Input
                    id="prof-name"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    disabled={busy}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="prof-bio" className="block text-sm font-medium">
                    Bio
                  </label>
                  <Input
                    id="prof-bio"
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    disabled={busy}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="prof-skills" className="block text-sm font-medium">
                    Skills (comma-separated)
                  </label>
                  <Input
                    id="prof-skills"
                    value={skillsText}
                    onChange={(e) => setSkillsText(e.target.value)}
                    disabled={busy}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="prof-portfolio" className="block text-sm font-medium">
                    Portfolio URL (HTTPS)
                  </label>
                  <Input
                    id="prof-portfolio"
                    type="url"
                    value={portfolioUrl}
                    onChange={(e) => setPortfolioUrl(e.target.value)}
                    disabled={busy}
                    placeholder="https://portfolio.example.com"
                  />
                </div>
                <Button type="submit" size="sm" disabled={busy}>
                  Save Profile
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Privacy Controls</CardTitle>
              <CardDescription>Control who in your college can view your profile.</CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSavePrivacy} className="space-y-3 text-sm">
                <div className="space-y-1">
                  <label htmlFor="priv-vis" className="block font-medium">
                    Profile Visibility
                  </label>
                  <select
                    id="priv-vis"
                    value={visibility}
                    onChange={(e) =>
                      setVisibility(e.target.value as "campus" | "followers_only" | "private")
                    }
                    disabled={busy}
                    className="flex h-10 w-full rounded-lg border border-border bg-surface px-3 text-sm"
                  >
                    <option value="campus">Active college members</option>
                    <option value="followers_only">Accepted followers only</option>
                    <option value="private">Private (only me)</option>
                  </select>
                </div>

                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={requireApproval}
                    onChange={(e) => setRequireApproval(e.target.checked)}
                    disabled={busy}
                  />
                  Require follow approval
                </label>

                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={showAcademic}
                    onChange={(e) => setShowAcademic(e.target.checked)}
                    disabled={busy}
                  />
                  Show program and academic year
                </label>

                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={showClubs}
                    onChange={(e) => setShowClubs(e.target.checked)}
                    disabled={busy}
                  />
                  Show club memberships
                </label>

                <Button type="submit" size="sm" disabled={busy}>
                  Save Privacy Settings
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
