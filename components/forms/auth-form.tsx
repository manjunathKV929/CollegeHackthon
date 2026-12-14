"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type AuthMode = "login" | "signup" | "forgot";

export interface AuthFormProps {
  supabaseConfigured: boolean;
  initialError?: string | null;
}

async function parseSafeJson(response: Response): Promise<{
  data?: { sessionActive?: boolean; verificationRequired?: boolean; message?: string };
  error?: { message?: string; fields?: Record<string, string[]> };
}> {
  const rawText = await response.text();
  if (!rawText) return {};
  try {
    return JSON.parse(rawText) as {
      data?: { sessionActive?: boolean; verificationRequired?: boolean; message?: string };
      error?: { message?: string; fields?: Record<string, string[]> };
    };
  } catch {
    return {};
  }
}

export function AuthForm({
  supabaseConfigured,
  initialError = null,
}: AuthFormProps): React.JSX.Element {
  const router = useRouter();
  const [mode, setMode] = React.useState<AuthMode>("login");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [displayName, setDisplayName] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [resending, setResending] = React.useState(false);
  const [canResendVerification, setCanResendVerification] = React.useState(false);
  const [errorMessage, setErrorMessage] = React.useState<string | null>(initialError);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>({});
  const [successMessage, setSuccessMessage] = React.useState<string | null>(null);

  function switchMode(nextMode: AuthMode) {
    setMode(nextMode);
    setErrorMessage(null);
    setSuccessMessage(null);
    setFieldErrors({});
  }

  function validateClientFields(): boolean {
    const errors: Record<string, string> = {};
    const trimmedEmail = email.trim();

    if (!trimmedEmail || !trimmedEmail.includes("@")) {
      errors.email = "Enter a valid institutional email address.";
    }
    if (mode === "signup" && displayName.trim().length < 2) {
      errors.displayName = "Full name must be at least 2 characters.";
    }
    if (mode === "login" && password.length < 1) {
      errors.password = "Password is required.";
    }
    if (mode === "signup" && password.length < 10) {
      errors.password = "Password must be at least 10 characters.";
    }

    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      setErrorMessage("Please review the highlighted fields before continuing.");
      return false;
    }
    return true;
  }

  async function handleResendVerification() {
    if (!email.trim() || !email.includes("@")) {
      setFieldErrors({ email: "Enter your institutional email address to resend verification." });
      setErrorMessage("Enter your institutional email address first.");
      return;
    }
    setResending(true);
    setErrorMessage(null);

    try {
      const response = await fetch("/api/v1/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const body = await parseSafeJson(response);
      if (!response.ok) {
        setErrorMessage(body.error?.message ?? "Unable to resend verification email.");
        return;
      }
      setSuccessMessage(
        body.data?.message ??
          "If an unverified account exists for that email, a confirmation link has been sent."
      );
    } catch {
      setErrorMessage("Network error while requesting verification email.");
    } finally {
      setResending(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setSuccessMessage(null);
    setCanResendVerification(false);

    if (!validateClientFields()) {
      return;
    }

    setLoading(true);

    try {
      if (mode === "forgot") {
        const response = await fetch("/api/v1/auth/forgot-password", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: email.trim() }),
        });
        const body = await parseSafeJson(response);
        if (!response.ok) {
          setErrorMessage(body.error?.message ?? "Unable to start password reset.");
          return;
        }
        setSuccessMessage(
          body.data?.message ??
            "If an account exists for that email, password reset instructions have been sent."
        );
        return;
      }

      const endpoint = mode === "login" ? "/api/v1/auth/login" : "/api/v1/auth/signup";
      const payload =
        mode === "login"
          ? { email: email.trim(), password }
          : { email: email.trim(), password, displayName: displayName.trim() };

      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const body = await parseSafeJson(response);

      if (!response.ok) {
        setErrorMessage(body.error?.message ?? "Authentication request failed.");
        return;
      }

      if (mode === "signup" && body.data?.sessionActive === false) {
        setCanResendVerification(true);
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
          description="Add your Supabase URL and keys in .env.local to enable authentication."
        />
      ) : null}

      <div
        role="tablist"
        aria-label="Authentication mode"
        className="grid grid-cols-2 gap-2"
        onKeyDown={(e) => {
          if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
            e.preventDefault();
            switchMode(mode === "login" ? "signup" : "login");
          }
        }}
      >
        <Button
          type="button"
          role="tab"
          id="auth-tab-login"
          aria-selected={mode === "login"}
          aria-controls="auth-panel"
          variant={mode === "login" ? "primary" : "outline"}
          onClick={() => switchMode("login")}
        >
          Sign In
        </Button>
        <Button
          type="button"
          role="tab"
          id="auth-tab-signup"
          aria-selected={mode === "signup"}
          aria-controls="auth-panel"
          variant={mode === "signup" ? "primary" : "outline"}
          onClick={() => switchMode("signup")}
        >
          Create Account
        </Button>
      </div>

      {errorMessage ? (
        <Alert tone="danger" title="Unable to continue" description={errorMessage} />
      ) : null}
      {successMessage ? (
        <Alert
          tone="success"
          title={mode === "forgot" ? "Check your inbox" : "Email confirmation required"}
          description={successMessage}
        />
      ) : null}

      <form
        id="auth-panel"
        role="tabpanel"
        aria-labelledby={mode === "signup" ? "auth-tab-signup" : "auth-tab-login"}
        onSubmit={handleSubmit}
        className="space-y-4"
        noValidate
      >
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
              hasError={Boolean(fieldErrors.displayName)}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              disabled={loading || !supabaseConfigured}
              placeholder="Aarav Sharma"
            />
            {fieldErrors.displayName ? (
              <p className="text-xs text-danger">{fieldErrors.displayName}</p>
            ) : null}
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
            hasError={Boolean(fieldErrors.email)}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            disabled={loading || !supabaseConfigured}
            placeholder="student@college.edu"
          />
          {fieldErrors.email ? <p className="text-xs text-danger">{fieldErrors.email}</p> : null}
        </div>

        {mode !== "forgot" ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="auth-password" className="block text-sm font-medium text-foreground">
                Password
              </label>
              {mode === "login" ? (
                <button
                  type="button"
                  onClick={() => switchMode("forgot")}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Forgot password?
                </button>
              ) : null}
            </div>
            <Input
              id="auth-password"
              name="password"
              type="password"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              required
              minLength={mode === "signup" ? 10 : 1}
              hasError={Boolean(fieldErrors.password)}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={loading || !supabaseConfigured}
              placeholder={mode === "signup" ? "At least 10 characters" : "Enter your password"}
            />
            {fieldErrors.password ? (
              <p className="text-xs text-danger">{fieldErrors.password}</p>
            ) : null}
          </div>
        ) : null}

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
              : mode === "signup"
                ? "Create Institutional Account"
                : "Send Password Reset Link"}
        </Button>

        {canResendVerification || mode === "login" ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            {canResendVerification ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={resending || !supabaseConfigured}
                onClick={() => void handleResendVerification()}
              >
                {resending ? "Sending..." : "Resend verification email"}
              </Button>
            ) : (
              <button
                type="button"
                disabled={resending || !supabaseConfigured}
                onClick={() => void handleResendVerification()}
                className="text-xs font-medium text-muted-foreground hover:text-foreground hover:underline"
              >
                {resending ? "Sending..." : "Need a new verification link?"}
              </button>
            )}
          </div>
        ) : null}

        {mode === "forgot" ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="w-full"
            onClick={() => switchMode("login")}
          >
            Back to Sign In
          </Button>
        ) : null}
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
