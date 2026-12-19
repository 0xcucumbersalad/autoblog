// Owner: team-account agent. Public invite landing: look up by token hash, accept when signed in.
import { useState, type ReactNode } from "react";
import { Form, Link, redirect, useNavigation } from "react-router";
import { env } from "cloudflare:workers";
import type { Route } from "./+types/invite";
import { getAuth, requireAuth } from "../../server/auth";
import { getDb } from "../../server/db";
import { runAction } from "../../server/team/action";
import { activeOrgCookie } from "../../server/team/active-org";
import { acceptInvite, lookupInvite } from "../../server/team/service";
import { AuthShell, FormNote, Spinner } from "../components/dashboard/AuthForm";
import { Button } from "~/components/ui/button";
import { authClient } from "../lib/auth-client";

export const meta: Route.MetaFunction = () => [{ title: "Join a workspace · AutoBlog" }, { name: "robots", content: "noindex" }, { name: "referrer", content: "no-referrer" }];

export async function loader({ request, params }: Route.LoaderArgs) {
  const [found, auth] = await Promise.all([lookupInvite(getDb(env), params.token), getAuth(request, env)]);
  const next = `/invite/${params.token}`;
  const inv = found.state === "valid" ? found.invite : undefined;
  return {
    state: found.state,
    orgName: found.invite?.orgName ?? null,
    inviterName: inv?.inviterName ?? null,
    role: inv?.role ?? null,
    // Only reveal the invited address to the token holder while it's still usable.
    email: inv?.email ?? null,
    signedInAs: auth?.user.email ?? null,
    emailMatches: Boolean(auth && inv && auth.user.email.trim().toLowerCase() === inv.email.toLowerCase()),
    loginHref: `/login?next=${encodeURIComponent(next)}`,
    signupHref: `/signup?next=${encodeURIComponent(next)}`,
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const auth = await requireAuth(request, env);
  const res = await runAction("accept", () => acceptInvite(getDb(env), params.token, auth.user));
  if (!res.ok) return res;
  throw redirect("/dashboard", { headers: { "Set-Cookie": activeOrgCookie(res.orgId, env.APP_URL) } });
}

function Shell({ title, description, children }: { title: ReactNode; description?: ReactNode; children: ReactNode }) {
  return (
    <AuthShell title={title} description={description} footer="AutoBlog plans, writes and publishes blog posts for your site">
      {children}
    </AuthShell>
  );
}

function Dead({ title, body }: { title: string; body: string }) {
  return (
    <Shell title={title} description={body}>
      <Button asChild variant="outline" className="self-start">
        <Link to="/">Go to AutoBlog</Link>
      </Button>
    </Shell>
  );
}

export default function Invite({ loaderData: d, actionData }: Route.ComponentProps) {
  const nav = useNavigation();
  const [switching, setSwitching] = useState(false);
  const busy = nav.state !== "idle";

  if (d.state === "invalid") return <Dead title="Link not valid" body="This invite link is incomplete or was replaced by a newer one. Ask the person who invited you to send it again." />;
  if (d.state === "expired") return <Dead title="Invite expired" body={`Invites last 7 days. Ask the owner of ${d.orgName ?? "the workspace"} to resend it.`} />;
  if (d.state === "accepted") return <Dead title="Already used" body="This invite has been accepted. If that was you, sign in to get to the workspace." />;

  async function switchAccount() {
    setSwitching(true);
    await authClient.signOut();
    window.location.assign(d.loginHref);
  }

  return (
    <Shell
      title={<>Join {d.orgName}</>}
      description={
        <>
          {d.inviterName ? `${d.inviterName} invited you` : "You've been invited"} to work on this workspace as {d.role === "owner" ? "an owner" : "a member"}. The invite is for{" "}
          <span className="font-medium break-all text-foreground">{d.email}</span>.
        </>
      }
    >
      {!d.signedInAs ? (
        <div className="flex flex-col gap-3">
          <p className="text-sm font-medium text-foreground">Sign in or create an account to join</p>
          <Button asChild className="w-full">
            <Link to={d.signupHref}>Create an account</Link>
          </Button>
          <Button asChild variant="outline" className="w-full">
            <Link to={d.loginHref}>I already have an account</Link>
          </Button>
          <p className="text-sm text-muted-foreground">Use {d.email} so we can match you to the invite.</p>
        </div>
      ) : d.emailMatches ? (
        <Form method="post" className="flex flex-col gap-3">
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? <Spinner /> : null}
            Accept and join
          </Button>
          <p className="text-center text-sm text-muted-foreground">Signed in as {d.signedInAs}</p>
        </Form>
      ) : (
        <div className="flex flex-col gap-3">
          <FormNote kind="error">
            You're signed in as <span className="font-medium break-all">{d.signedInAs}</span>, but this invite is for <span className="font-medium break-all">{d.email}</span>.
          </FormNote>
          <Button type="button" className="w-full" onClick={switchAccount} disabled={switching}>
            {switching ? <Spinner /> : null}
            Sign in with a different account
          </Button>
        </div>
      )}

      {actionData && !actionData.ok ? <FormNote kind="error">{actionData.error}</FormNote> : null}
    </Shell>
  );
}
