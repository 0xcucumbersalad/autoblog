import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import type { Route } from "./+types/reset-password";
import { authClient } from "../lib/auth-client";
import { AuthShell, FormNote, Spinner } from "../components/dashboard/AuthForm";
import { Button } from "~/components/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";

export const meta: Route.MetaFunction = () => [{ title: "Choose a new password · AutoBlog" }, { name: "robots", content: "noindex" }];

const MIN_PASSWORD = 10;

export default function ResetPassword() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const token = params.get("token");
  const invalid = params.get("error") === "INVALID_TOKEN" || !token;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const newPassword = String(form.get("password") ?? "");
    if (newPassword !== String(form.get("confirm") ?? "")) return setError("The two passwords don't match.");
    setBusy(true);
    setError(null);
    const res = await authClient.resetPassword({ newPassword, token: token! });
    setBusy(false);
    if (res.error) setError("This link has expired or was already used. Request a new one.");
    else navigate("/login?reset=1", { replace: true });
  }

  return (
    <AuthShell title="Choose a new password">
      {invalid ? (
        <>
          <FormNote kind="error">This reset link is invalid or has expired.</FormNote>
          <Button asChild className="w-full">
            <Link to="/forgot-password">Request a new link</Link>
          </Button>
        </>
      ) : (
        <form onSubmit={onSubmit}>
          <FieldGroup className="gap-4">
            <Field>
              <FieldLabel htmlFor="reset-password">New password</FieldLabel>
              <Input id="reset-password" name="password" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD} maxLength={128} />
              <FieldDescription>At least {MIN_PASSWORD} characters</FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="reset-confirm">Repeat it</FieldLabel>
              <Input id="reset-confirm" name="confirm" type="password" autoComplete="new-password" required minLength={MIN_PASSWORD} maxLength={128} />
            </Field>
            {error ? <FormNote kind="error">{error}</FormNote> : null}
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? <Spinner /> : null}
              Save new password
            </Button>
          </FieldGroup>
        </form>
      )}
    </AuthShell>
  );
}
