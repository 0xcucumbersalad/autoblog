// Owner: integrations-ui agent. /dashboard/sites/:siteId/integrations — API keys, embed, webhooks, Content API.
import { useState } from "react";
import { Link, data } from "react-router";
import { env } from "cloudflare:workers";
import type { Route } from "./+types/integrations";
import { requireAuth } from "../../../server/auth";
import { getDb } from "../../../server/db";
import { getOwnedSite, rethrowAsResponse } from "../../../server/sites";
import { listKeys } from "../../../server/integrations/keys";
import { listWebhooks } from "../../../server/integrations/webhooks";
import { handleIntegrationIntent } from "../../../server/integrations/actions";
import { PageHeader } from "~/components/app/primitives";
import { Button } from "~/components/ui/button";
import { Separator } from "~/components/ui/separator";
import { TooltipProvider } from "~/components/ui/tooltip";
import { ApiKeysSection } from "~/components/integrations/api-keys";
import { EmbedSection, KEY_PLACEHOLDER } from "~/components/integrations/embed";
import { WebhooksSection } from "~/components/integrations/webhooks";
import { ContentApiSection } from "~/components/integrations/content-api";

export const meta: Route.MetaFunction = () => [{ title: "Integrations · AutoBlog" }];

export async function loader({ request, params }: Route.LoaderArgs) {
  const { orgId } = await requireAuth(request, env);
  const db = getDb(env);
  try {
    const site = await getOwnedSite(db, orgId, params.siteId);
    const [keys, webhooks] = await Promise.all([listKeys(db, orgId, site.id), listWebhooks(db, orgId, site.id)]);
    return {
      site: { id: site.id, title: site.blogTitle },
      appUrl: String(env.APP_URL).replace(/\/+$/, ""),
      keys,
      webhooks,
    };
  } catch (e) {
    rethrowAsResponse(e);
  }
}

export async function action({ request, params }: Route.ActionArgs) {
  const { orgId, user } = await requireAuth(request, env);
  const form = await request.formData();
  const result = await handleIntegrationIntent(env, getDb(env), { orgId, userId: user.id }, params.siteId, form);
  return result.ok ? result : data(result, { status: result.status });
}

export default function Integrations({ loaderData }: Route.ComponentProps) {
  const { appUrl, keys, webhooks } = loaderData;
  // Full keys created during this visit (never sent by the loader: only hashes are stored).
  const [freshKeys, setFreshKeys] = useState<Record<string, string>>({});
  const sampleId = keys.find((k) => freshKeys[k.id])?.id;
  const sampleKey = sampleId ? freshKeys[sampleId] : KEY_PLACEHOLDER;

  return (
    <TooltipProvider>
      <PageHeader
        title="Integrations"
        description="Show your posts on your own site, or sync them into your CMS."
        actions={
          <Button asChild variant="outline">
            <Link to="/docs">API docs</Link>
          </Button>
        }
      />
      <div className="grid gap-10">
        <ApiKeysSection keys={keys} onKeyCreated={(id, key) => setFreshKeys((m) => ({ ...m, [id]: key }))} />
        <Separator />
        <EmbedSection appUrl={appUrl} keys={keys} freshKeys={freshKeys} />
        <Separator />
        <WebhooksSection webhooks={webhooks} />
        <Separator />
        <ContentApiSection appUrl={appUrl} sampleKey={sampleKey} />
      </div>
    </TooltipProvider>
  );
}
