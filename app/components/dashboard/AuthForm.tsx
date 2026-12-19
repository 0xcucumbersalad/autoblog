// Owner: auth-dashboard agent. Email/password + Google form used by /login and /signup.
// Also exports the shared auth-page shell (wordmark + centered card column) used by the other auth routes.
import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { Loader2Icon } from "lucide-react";
import { authClient } from "../../lib/auth-client";
import { cn } from "~/lib/utils";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldSeparator } from "~/components/ui/field";
import { Input } from "~/components/ui/input";

const MIN_PASSWORD = 10;

/** Only same-origin paths are allowed as post-auth destinations. */
export { safeNext } from "../../lib/safe-next";

/** Text wordmark: a small primary square and the product name. */
export function Wordmark({ to = "/", className }: { to?: string; className?: string }) {
  return (
    <Link to={to} className={cn("inline-flex items-center gap-2 text-base font-semibold text-foreground", className)}>
      <span aria-hidden="true" className="size-3 rounded-sm bg-primary" />
      AutoBlog
    </Link>
  );
}

/** Inline spinner for pending buttons. */
export function Spinner({ className }: { className?: string }) {
  return <Loader2Icon aria-hidden="true" strokeWidth={1.5} className={cn("size-4 animate-spin", className)} />;
}

/** Centered auth page: wordmark above, a card, optional footer line below. */
export function AuthShell({ title, description, children, footer }: { title: ReactNode; description?: ReactNode; children: ReactNode; footer?: ReactNode }) {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center bg-background px-4 py-12">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <Wordmark className="self-center" />
        <Card>
          <CardHeader>
            <CardTitle className="text-xl font-semibold">{title}</CardTitle>
            {description ? <CardDescription>{description}</CardDescription> : null}
          </CardHeader>
          <CardContent className="flex flex-col gap-4">{children}</CardContent>
        </Card>
        {footer ? <div className="text-center text-sm text-muted-foreground">{footer}</div> : null}
      </div>
    </main>
  );
}

/** Notice inside a form: errors in destructive, everything else neutral. */
export function FormNote({ kind = "info", children }: { kind?: "info" | "error"; children: ReactNode }) {
  return (
    <Alert variant={kind === "error" ? "destructive" : "default"}>
      <AlertDescription className={kind === "error" ? undefined : "text-foreground"}>{children}</AlertDescription>
    </Alert>
  );
}

export function AuthForm({ kind, next, google, claim }: { kind: "login" | "signup"; next: string; google: boolean; claim?: string | null }) {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"email" | "google" | null>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    if (kind === "signup" && password.length < MIN_PASSWORD) {
      setError(`Use at least ${MIN_PASSWORD} characters for your password.`);
      return;
    }
    setBusy("email");
    try {
      const res =
        kind === "signup"
          ? await authClient.signUp.email({ email, password, name: String(form.get("name") ?? "").trim() || email.split("@")[0]! })
          : await authClient.signIn.email({ email, password });
      if (res.error) {
        setError(res.error.message || (kind === "signup" ? "Couldn't create your account." : "Wrong email or password."));
        setBusy(null);
        return;
      }
      navigate(next, { replace: true });
    } catch {
      setError("Network error. Check your connection and try again.");
      setBusy(null);
    }
  }

  async function onGoogle() {
    setError(null);
    setBusy("google");
    const res = await authClient.signIn.social({ provider: "google", callbackURL: next, newUserCallbackURL: next });
    if (res?.error) {
      setError(res.error.message || "Couldn't start Google sign-in.");
      setBusy(null);
    }
  }

  const otherHref = kind === "login" ? `/signup${claim ? `?claim=${encodeURIComponent(claim)}` : ""}` : `/login${next !== "/dashboard" ? `?next=${encodeURIComponent(next)}` : ""}`;

  return (
    <AuthShell
      title={kind === "login" ? "Welcome back" : "Create your account"}
      description={kind === "login" ? "Sign in to manage your blog" : claim ? "Your scan is saved. Sign up to start publishing it" : "Start with a free plan. No card needed"}
      footer={
        <>
          {kind === "login" ? "New here? " : "Already have an account? "}
          <Link to={otherHref} className="font-medium text-foreground underline underline-offset-4">
            {kind === "login" ? "Create an account" : "Sign in"}
          </Link>
        </>
      }
    >
      {google ? (
        <>
          <Button type="button" variant="outline" className="w-full" onClick={onGoogle} disabled={busy !== null}>
            {busy === "google" ? <Spinner /> : null}
            Continue with Google
          </Button>
          <FieldSeparator className="*:data-[slot=field-separator-content]:bg-card">or with email</FieldSeparator>
        </>
      ) : null}

      <form onSubmit={onSubmit} noValidate={false}>
        <FieldGroup className="gap-4">
          {kind === "signup" ? (
            <Field>
              <FieldLabel htmlFor="auth-name">Name</FieldLabel>
              <Input id="auth-name" name="name" autoComplete="name" maxLength={80} />
            </Field>
          ) : null}
          <Field>
            <FieldLabel htmlFor="auth-email">Email</FieldLabel>
            <Input id="auth-email" name="email" type="email" autoComplete="email" required maxLength={254} />
          </Field>
          <Field>
            <div className="flex items-center justify-between gap-2">
              <FieldLabel htmlFor="auth-password">Password</FieldLabel>
              {kind === "login" ? (
                <Link to="/forgot-password" className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
                  Forgot password?
                </Link>
              ) : null}
            </div>
            <Input
              id="auth-password"
              name="password"
              type="password"
              autoComplete={kind === "signup" ? "new-password" : "current-password"}
              required
              minLength={kind === "signup" ? MIN_PASSWORD : undefined}
              maxLength={128}
            />
            {kind === "signup" ? <FieldDescription>At least {MIN_PASSWORD} characters</FieldDescription> : null}
          </Field>
          {error ? <FormNote kind="error">{error}</FormNote> : null}
          <Button type="submit" className="w-full" disabled={busy !== null}>
            {busy === "email" ? <Spinner /> : null}
            {kind === "login" ? "Sign in" : "Create account"}
          </Button>
        </FieldGroup>
      </form>
    </AuthShell>
  );
}
