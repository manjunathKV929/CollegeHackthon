"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type AuthMode = "login" | "signup";

export interface AuthFormProps {
  supabaseConfigured: boolean;
}

export function AuthForm({ supabaseConfigured }: AuthFormProps): React.JSX.Element {
  const router = useRouter();
  const [mode, setMode] = React.useState<AuthMode>("login");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [displayName, setDisplayName] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [successMessage, setSuccessMessage] = React.useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    setLoading(true);

    try {
      const endpoint = mode === "login" ? "/api/v1/auth/login" : "/api/v1/auth/signup";
      const payload = mode === "login" ? { email, password } : { email, password, displayName };

      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const body = (await response.json()) as {
        data?: { sessionActive?: boolean };
        error?: { message?: string };
      };

      if (!response.ok) {
        setErrorMessage(body.error?.message ?? "Authentication request failed.");
        return;
      }

      if (mode === "signup" && body.data?.sessionActive === false) {
        setSuccessMessage(
          "Account created. Please check your institutional inbox to confirm your email before signing in."
        );
        return;
      }

      router.push("/home");
      router.refresh();
    } catch {
      setErrorMessage("Network error while contacting authentication service.");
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
          description="Copy .env.example to .env.local and add your local or project Supabase URL and keys to enable authentication."
        />
      ) : null}

      <div role="tablist" aria-label="Authentication mode" className="grid grid-cols-2 gap-2">
        <Button
          type="button"
          role="tab"
          aria-selected={mode === "login"}
          variant={mode === "login" ? "primary" : "outline"}
          onClick={() => {
            setMode("login");
            setErrorMessage(null);
            setSuccessMessage(null);
          }}
        >
          Sign In
        </Button>
        <Button
          type="button"
          role="tab"
          aria-selected={mode === "signup"}
          variant={mode === "signup" ? "primary" : "outline"}
          onClick={() => {
            setMode("signup");
            setErrorMessage(null);
            setSuccessMessage(null);
          }}
        >
          Create Account
        </Button>
      </div>

      {errorMessage ? (
        <Alert tone="danger" title="Unable to continue" description={errorMessage} />
      ) : null}
      {successMessage ? (
        <Alert tone="success" title="Account created" description={successMessage} />
      ) : null}

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {mode === "signup" ? (
          <div className="space-y-1.5">
            <label
              htmlFor="auth-display-name"
              className="block text-sm font-medium text-foreground"
            >
              Full Name
            </label>
            <Input
              id="auth-display-name"
              name="displayName"
              type="text"
              autoComplete="name"
              required
              minLength={2}
              maxLength={120}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              disabled={loading || !supabaseConfigured}
              placeholder="Aarav Sharma"
            />
          </div>
        ) : null}

        <div className="space-y-1.5">
          <label htmlFor="auth-email" className="block text-sm font-medium text-foreground">
            Institutional Email
          </label>
          <Input
            id="auth-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={loading || !supabaseConfigured}
            placeholder="student@college.edu"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="auth-password" className="block text-sm font-medium text-foreground">
            Password
          </label>
          <Input
            id="auth-password"
            name="password"
            type="password"
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            required
            minLength={mode === "signup" ? 10 : 1}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={loading || !supabaseConfigured}
            placeholder={mode === "signup" ? "At least 10 characters" : "Enter your password"}
          />
        </div>

        <Button
          type="submit"
          variant="primary"
          size="md"
          className="w-full"
          disabled={loading || !supabaseConfigured}
        >
          {loading
            ? "Please wait..."
            : mode === "login"
              ? "Sign In to Campus"
              : "Create Institutional Account"}
        </Button>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
        <Link href="/invite" className="font-medium text-primary hover:underline">
          Have an invitation token?
        </Link>
        <Link href="/onboarding" className="font-medium text-primary hover:underline">
          Campus onboarding
        </Link>
      </div>
    </div>
  );
}
