"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function ResetPasswordForm({ hasSession }: { hasSession: boolean }): React.JSX.Element {
  const router = useRouter();
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [successMessage, setSuccessMessage] = React.useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);

    if (password.length < 10) {
      setErrorMessage("Password must be at least 10 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setErrorMessage("Passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      const response = await fetch("/api/v1/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });

      const raw = await response.text();
      let body: { error?: { message?: string } } = {};
      if (raw) {
        try {
          body = JSON.parse(raw) as { error?: { message?: string } };
        } catch {
          body = {};
        }
      }

      if (!response.ok) {
        setErrorMessage(body.error?.message ?? "Unable to update password.");
        return;
      }

      setSuccessMessage("Your password has been updated. Redirecting to workspace...");
      setTimeout(() => {
        router.push("/home");
        router.refresh();
      }, 1200);
    } catch {
      setErrorMessage("Network error while updating password.");
    } finally {
      setBusy(false);
    }
  }

  if (!hasSession) {
    return (
      <Alert
        tone="warning"
        title="Recovery session required"
        description="Open the password reset link sent to your email or request a fresh link from Sign In."
      />
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4" noValidate>
      {errorMessage ? <Alert tone="danger" title="Error" description={errorMessage} /> : null}
      {successMessage ? (
        <Alert tone="success" title="Password Updated" description={successMessage} />
      ) : null}

      <div className="space-y-1.5">
        <label htmlFor="new-password" className="block text-sm font-medium text-foreground">
          New Password
        </label>
        <Input
          id="new-password"
          type="password"
          autoComplete="new-password"
          minLength={10}
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={busy}
          placeholder="At least 10 characters"
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor="confirm-password" className="block text-sm font-medium text-foreground">
          Confirm New Password
        </label>
        <Input
          id="confirm-password"
          type="password"
          autoComplete="new-password"
          minLength={10}
          required
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          disabled={busy}
          placeholder="Re-enter your new password"
        />
      </div>

      <Button type="submit" className="w-full" disabled={busy}>
        {busy ? "Updating..." : "Update Password"}
      </Button>
    </form>
  );
}
