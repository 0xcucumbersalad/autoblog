import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import type { Route } from "./+types/forgot-password";
import { authClient } from "../lib/auth-client";
import { AuthShell, FormNote, Spinner } from "../components/dashboard/AuthForm";
import { Button } from "~/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";

export const meta: Route.MetaFunction = () => [{ title: "Reset your password · AutoBlog" }, { name: "robots", content: "noindex" }];

export default function ForgotPassword() {
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = String(new FormData(e.currentTarget).get("email") ?? "").trim();
    setBusy(true);
    setError(null);
    const res = await authClient.requestPasswordReset({ email, redirectTo: "/reset-password" });
    setBusy(false);
    // Same message whether or not the account exists, so the form can't be used to probe emails.
    if (res.error && res.error.status !== 404) setError("We couldn't send the email. Try again in a minute.");
    else setSent(true);
  }

  return (
    <AuthShell
      title="Reset your password"
      description="We'll email you a link to choose a new one"
      footer={
        <Link to="/login" className="font-medium text-foreground underline underline-offset-4">
          Back to sign in
        </Link>
      }
    >
      {sent ? (
        <FormNote>If an account exists for that address, a reset link is on its way. It expires in 1 hour.</FormNote>
      ) : (
        <form onSubmit={onSubmit}>
          <FieldGroup className="gap-4">
            <Field>
              <FieldLabel htmlFor="forgot-email">Email</FieldLabel>
              <Input id="forgot-email" name="email" type="email" autoComplete="email" required maxLength={254} />
            </Field>
            {error ? <FormNote kind="error">{error}</FormNote> : null}
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? <Spinner /> : null}
              Send reset link
            </Button>
          </FieldGroup>
        </form>
      )}
    </AuthShell>
  );
}
