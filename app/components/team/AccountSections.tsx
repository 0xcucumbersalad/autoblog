// Owner: team-account agent. Sections for /dashboard/account.
import { useEffect, useRef, useState } from "react";
import { Link, useFetcher } from "react-router";
import { Download } from "lucide-react";
import type { Profile } from "../../../server/account/service";
import { Section } from "~/components/app/primitives";
import { Alert, AlertDescription } from "~/components/ui/alert";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { Card, CardContent } from "~/components/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { Separator } from "~/components/ui/separator";
import { ErrorText, Spinner, errorOf, formatDate, okOf, type FetcherResult } from "./ui";

const ACTION = "/dashboard/account";
const MIN_PASSWORD = 10;
const ICON = "size-4 text-muted-foreground";

function SavedText({ children }: { children: string }) {
  return (
    <span role="status" className="text-sm text-muted-foreground">
      {children}
    </span>
  );
}

// ---------------------------------------------------------------------------

export function ProfileCard({ profile }: { profile: Profile }) {
  const f = useFetcher<FetcherResult>({ key: "account-name" });
  const busy = f.state !== "idle";
  return (
    <Section title="Profile" description={`Member since ${formatDate(profile.createdAt)}`}>
      <Card>
        <CardContent>
          <f.Form method="post" action={ACTION} className="grid gap-4">
            <input type="hidden" name="intent" value="name" />
            <FieldGroup className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="account-name">Name</FieldLabel>
                <Input id="account-name" name="name" defaultValue={profile.name} maxLength={80} required autoComplete="name" />
              </Field>
              <Field>
                <FieldLabel htmlFor="account-email">Email</FieldLabel>
                <Input id="account-email" value={profile.email} readOnly disabled />
              </Field>
            </FieldGroup>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={busy}>
                {busy ? <Spinner /> : null}
                Save name
              </Button>
              {okOf(f, "name") ? <SavedText>Saved</SavedText> : null}
            </div>
            {errorOf(f) ? <ErrorText>{errorOf(f)}</ErrorText> : null}
          </f.Form>
        </CardContent>
      </Card>
    </Section>
  );
}

// ---------------------------------------------------------------------------

export function PasswordCard({ hasPassword }: { hasPassword: boolean }) {
  const f = useFetcher<FetcherResult>({ key: "account-password" });
  const formRef = useRef<HTMLFormElement>(null);
  const [next, setNext] = useState("");
  const done = okOf(f, "password");
  const busy = f.state !== "idle";
  useEffect(() => {
    if (done) {
      formRef.current?.reset();
      setNext("");
    }
  }, [done]);

  if (!hasPassword) {
    return (
      <Section title="Password">
        <p className="text-sm text-muted-foreground">You sign in with Google, so there's no password to manage here.</p>
      </Section>
    );
  }
  const short = next.length > 0 && next.length < MIN_PASSWORD;
  return (
    <Section title="Change password" description="Other devices will be signed out.">
      <Card>
        <CardContent>
          <f.Form ref={formRef} method="post" action={ACTION} className="grid gap-4">
            <input type="hidden" name="intent" value="password" />
            <FieldGroup className="grid gap-4 sm:grid-cols-3 sm:items-start">
              <Field>
                <FieldLabel htmlFor="current-password">Current password</FieldLabel>
                <Input id="current-password" type="password" name="currentPassword" required autoComplete="current-password" />
              </Field>
              <Field data-invalid={short || undefined}>
                <FieldLabel htmlFor="new-password">New password</FieldLabel>
                <Input
                  id="new-password"
                  type="password"
                  name="newPassword"
                  required
                  minLength={MIN_PASSWORD}
                  maxLength={128}
                  autoComplete="new-password"
                  aria-invalid={short}
                  onChange={(e) => setNext(e.currentTarget.value)}
                />
                <FieldDescription>At least {MIN_PASSWORD} characters</FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="confirm-password">Confirm new password</FieldLabel>
                <Input id="confirm-password" type="password" name="confirmPassword" required minLength={MIN_PASSWORD} maxLength={128} autoComplete="new-password" />
              </Field>
            </FieldGroup>
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={busy}>
                {busy ? <Spinner /> : null}
                Update password
              </Button>
              {done ? <SavedText>Password updated</SavedText> : null}
            </div>
            {errorOf(f) ? <ErrorText>{errorOf(f)}</ErrorText> : null}
          </f.Form>
        </CardContent>
      </Card>
    </Section>
  );
}

// ---------------------------------------------------------------------------

export function DataCard({ sites }: { sites: { id: string; domain: string; blogTitle: string; posts: number }[] }) {
  return (
    <Section title="Your data" description="Everything is yours to take with you, any time.">
      <Card>
        <CardContent className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="grid min-w-0 max-w-xl gap-1">
              <span className="text-sm font-medium text-foreground">Download my data</span>
              <span className="text-sm text-muted-foreground">
                Profile, workspaces you own, sites, analysis, schedules, topics, posts and domains, as one JSON file. API keys and payment details are never included.
              </span>
            </div>
            <Button asChild variant="outline">
              <a href="/api/account/export" download>
                <Download strokeWidth={1.5} className={ICON} />
                Download JSON
              </a>
            </Button>
          </div>
          <Separator />
          <div className="grid gap-3">
            <span className="text-sm font-medium text-foreground">Posts as Markdown</span>
            {sites.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No sites in this workspace yet.{" "}
                <Link to="/onboarding" className="font-medium text-foreground underline underline-offset-4">
                  Add one
                </Link>
              </p>
            ) : (
              <ul className="grid divide-y divide-border">
                {sites.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                    <div className="grid min-w-0">
                      <span className="truncate text-sm text-foreground">{s.domain}</span>
                      <span className="text-sm text-muted-foreground">
                        {s.posts} {s.posts === 1 ? "post" : "posts"} · one .md file
                      </span>
                    </div>
                    {s.posts > 0 ? (
                      <Button asChild variant="outline" size="sm">
                        <a href={`/api/account/export/markdown?siteId=${encodeURIComponent(s.id)}`} download>
                          <Download strokeWidth={1.5} className={ICON} />
                          Download .md
                        </a>
                      </Button>
                    ) : (
                      <span className="text-sm text-muted-foreground">Nothing to export yet</span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </CardContent>
      </Card>
    </Section>
  );
}

// ---------------------------------------------------------------------------

export function DangerZone({ deletion }: { deletion: { blocked: string | null; deletes: string[]; leaves: string[] } }) {
  const f = useFetcher<FetcherResult>({ key: "account-delete" });
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const ready = typed === "DELETE";
  const busy = f.state !== "idle";
  const error = errorOf(f);

  function onOpenChange(next: boolean) {
    if (busy) return;
    setOpen(next);
    if (!next) setTyped("");
  }

  return (
    <Section title="Danger zone">
      <Card className="ring-destructive/30">
        <CardContent className="grid gap-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="grid max-w-xl gap-1">
              <span className="text-sm font-medium text-foreground">Delete account</span>
              <span className="text-sm text-muted-foreground">
                Permanently removes your account and every workspace you alone own, including sites, posts and connected domains. Published blogs go offline. This can't be undone.
              </span>
            </div>
            {deletion.blocked ? null : (
              <AlertDialog open={open} onOpenChange={onOpenChange}>
                <AlertDialogTrigger asChild>
                  <Button variant="destructive">Delete my account</Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <f.Form method="post" action={ACTION} className="grid gap-4">
                    <input type="hidden" name="intent" value="delete" />
                    <AlertDialogHeader>
                      <AlertDialogTitle>Delete your account?</AlertDialogTitle>
                      <AlertDialogDescription>This can't be undone. Want a copy first? Download your data before you continue.</AlertDialogDescription>
                    </AlertDialogHeader>
                    {deletion.deletes.length || deletion.leaves.length ? (
                      <div className="grid gap-1 text-sm">
                        {deletion.deletes.length ? (
                          <p>
                            <span className="font-medium text-foreground">Deleted:</span> <span className="text-muted-foreground">{deletion.deletes.join(", ")}</span>
                          </p>
                        ) : null}
                        {deletion.leaves.length ? (
                          <p>
                            <span className="font-medium text-foreground">You'll leave:</span> <span className="text-muted-foreground">{deletion.leaves.join(", ")}</span>
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                    <Field>
                      <FieldLabel htmlFor="delete-confirm">
                        Type <span className="font-semibold">DELETE</span> to confirm
                      </FieldLabel>
                      <Input id="delete-confirm" name="confirm" autoComplete="off" autoFocus value={typed} onChange={(e) => setTyped(e.currentTarget.value)} />
                    </Field>
                    {error ? <ErrorText>{error}</ErrorText> : null}
                    <AlertDialogFooter>
                      <AlertDialogCancel type="button" disabled={busy}>
                        Cancel
                      </AlertDialogCancel>
                      <Button type="submit" variant="destructive" disabled={!ready || busy}>
                        {busy ? <Spinner /> : null}
                        Permanently delete
                      </Button>
                    </AlertDialogFooter>
                  </f.Form>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </div>
          {deletion.blocked ? (
            <Alert>
              <AlertDescription>
                <p>
                  {deletion.blocked}{" "}
                  {deletion.blocked.includes("Billing") ? (
                    <Link to="/dashboard/billing" className="font-medium text-foreground underline underline-offset-4">
                      Go to billing
                    </Link>
                  ) : (
                    <Link to="/dashboard/team" className="font-medium text-foreground underline underline-offset-4">
                      Go to team
                    </Link>
                  )}
                </p>
              </AlertDescription>
            </Alert>
          ) : null}
          {!open && error ? <ErrorText>{error}</ErrorText> : null}
        </CardContent>
      </Card>
    </Section>
  );
}
