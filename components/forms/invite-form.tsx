"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export interface InviteFormProps {
  initialToken?: string;
  supabaseConfigured: boolean;
}

export function InviteForm({
  initialToken = "",
  supabaseConfigured,
}: InviteFormProps): React.JSX.Element {
  const router = useRouter();
  const [token, setToken] = React.useState(initialToken);
  const [loading, setLoading] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [successMessage, setSuccessMessage] = React.useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    setLoading(true);

    try {
      const response = await fetch("/api/v1/auth/accept-invitation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });

      const body = (await response.json()) as {
        error?: { code?: string; message?: string };
      };

      if (!response.ok) {
        setErrorMessage(
          body.error?.code === "UNAUTHORIZED"
            ? "Please sign in with your invited email first, then accept your invitation."
            : (body.error?.message ?? "Unable to accept invitation.")
        );
        return;
      }

      setSuccessMessage("Membership activated. Redirecting to your campus workspace...");
      router.push("/home");
      router.refresh();
    } catch {
      setErrorMessage("Network error while verifying invitation.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {!supabaseConfigured ? (
        <Alert
          tone="warning"
          title="Supabase environment not configured"
          description="Configure .env.local with Supabase credentials before accepting invitations."
        />
      ) : null}

      {errorMessage ? (
        <Alert tone="danger" title="Invitation error" description={errorMessage} />
      ) : null}
      {successMessage ? (
        <Alert tone="success" title="Invitation accepted" description={successMessage} />
      ) : null}

      <div className="space-y-1.5">
        <label htmlFor="invite-token" className="block text-sm font-medium text-foreground">
          Invitation Token
        </label>
        <Input
          id="invite-token"
          name="token"
          type="text"
          required
          minLength={16}
          value={token}
          onChange={(e) => setToken(e.target.value)}
          disabled={loading || !supabaseConfigured}
          placeholder="Paste your invitation token"
        />
      </div>

      <Button
        type="submit"
        variant="primary"
        className="w-full"
        disabled={loading || !supabaseConfigured}
      >
        {loading ? "Verifying..." : "Accept Campus Invitation"}
      </Button>

      <div className="flex justify-between text-xs text-muted-foreground">
        <Link href="/login" className="font-medium text-primary hover:underline">
          Sign in first
        </Link>
        <Link href="/onboarding" className="font-medium text-primary hover:underline">
          Request membership instead
        </Link>
      </div>
    </form>
  );
}
