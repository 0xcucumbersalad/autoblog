import { Link } from "react-router";
import { env } from "cloudflare:workers";
import type { Route } from "./+types/settings";
import { requireAuth } from "../../../server/auth";
import { getDb } from "../../../server/db";
import { getSettings, handleLlmIntent } from "../../../server/sites";
import { LlmForm } from "../../components/dashboard/LlmForm";
import { Info } from "lucide-react";
import { Field as DetailField, PageHeader, Section, Stat, StatusText } from "~/components/app/primitives";
import { formatDate } from "~/components/team/ui";
import { Alert, AlertDescription, AlertTitle } from "~/components/ui/alert";
import { Button } from "~/components/ui/button";
import { Card, CardContent } from "~/components/ui/card";
import { useEdition } from "~/lib/edition";

export const meta: Route.MetaFunction = () => [{ title: "Settings · AutoBlog" }];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request, env);
  const settings = await getSettings(env, getDb(env), auth.orgId);
  return { user: auth.user, ...settings };
}

export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request, env);
  const res = await handleLlmIntent(env, getDb(env), auth.orgId, await request.formData());
  return res ?? { ok: false as const, intent: "unknown", error: "Unknown action" };
}

export default function Settings({ loaderData }: Route.ComponentProps) {
  const { user, org, llm } = loaderData;
  // Plans and billing only exist in the hosted edition.
  const hosted = useEdition() === "cloud";
  return (
    <div className="flex flex-col gap-8">
      <PageHeader className="pb-0" title="Settings" description={hosted ? "Workspace settings, plan and account details." : "Workspace settings and account details."} />

      <Section
        title="AI model"
        description={
          org.requiresOwnModel
            ? "Your posts are written with this model."
            : hosted
              ? "Optional. Leave empty to use the model included in your plan."
              : "Optional. Leave empty to use the default model configured on this server."
        }
        actions={llm ? <StatusText tone="active">Connected · {llm.model}</StatusText> : <StatusText tone={org.requiresOwnModel ? "attention" : "neutral"}>Not connected</StatusText>}
      >
        {org.requiresOwnModel ? (
          <Alert>
            <Info strokeWidth={1.5} className="text-muted-foreground" />
            <AlertTitle>The {org.planName} plan uses your own AI model</AlertTitle>
            <AlertDescription>
              <p>
                Connect any OpenAI-compatible endpoint to start writing posts, or{" "}
                <Link to="/dashboard/billing" className="font-medium text-foreground underline underline-offset-4">
                  upgrade to a plan with AI included
                </Link>
                .
              </p>
            </AlertDescription>
          </Alert>
        ) : null}
        <Card>
          <CardContent>
            <LlmForm action="/dashboard/settings" current={llm} required={org.requiresOwnModel} allowDelete />
          </CardContent>
        </Card>
      </Section>

      {hosted ? (
        <Section
          title="Plan"
          actions={
            <Button asChild variant="outline">
              <Link to="/dashboard/billing">Manage billing</Link>
            </Button>
          }
        >
          <Card>
            <CardContent className="grid gap-6 sm:grid-cols-3">
              <Stat label="Current plan" value={org.planName} />
              <Stat
                label="Posts this period"
                value={
                  <>
                    {org.postsUsed}
                    <span className="text-muted-foreground"> / {org.postsLimit}</span>
                  </>
                }
                note={org.periodEnd ? `Resets ${formatDate(org.periodEnd)}` : undefined}
              />
              <Stat label={org.sitesLimit === 1 ? "Site included" : "Sites included"} value={org.sitesLimit} />
            </CardContent>
          </Card>
        </Section>
      ) : null}

      <Section title="Account">
        <Card>
          <CardContent className="grid gap-4 sm:grid-cols-3">
            <DetailField label="Name">{user.name || "—"}</DetailField>
            <DetailField label="Email">
              <span className="break-all">{user.email}</span>
            </DetailField>
            <DetailField label="Workspace">{org.name}</DetailField>
          </CardContent>
        </Card>
      </Section>
    </div>
  );
}
