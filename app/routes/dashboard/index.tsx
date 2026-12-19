import { Link } from "react-router";
import { env } from "cloudflare:workers";
import { GlobeIcon } from "lucide-react";
import type { Route } from "./+types/index";
import { requireAuth } from "../../../server/auth";
import { getDb } from "../../../server/db";
import { getLlmSummary, getOrg, listSites, planFor } from "../../../server/sites";
import { PageHeader, Stat, StatusText } from "~/components/app/primitives";
import { Notice } from "~/components/app/shell/notice";
import { formatDateTime } from "~/components/app/shell/format";
import { Button } from "~/components/ui/button";
import { Card, CardContent } from "~/components/ui/card";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "~/components/ui/empty";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request, env);
  const db = getDb(env);
  const [org, sites, llm] = await Promise.all([getOrg(db, auth.orgId), listSites(db, auth.orgId), getLlmSummary(env, db, auth.orgId)]);
  const plan = planFor(org);
  return {
    sites,
    canAddSite: sites.length < plan.sites,
    missingModel: plan.requiresOwnModel && !llm,
    blogRootDomain: env.BLOG_ROOT_DOMAIN,
  };
}

export default function DashboardIndex({ loaderData }: Route.ComponentProps) {
  const { sites, canAddSite, missingModel, blogRootDomain } = loaderData;
  const addSite = canAddSite ? (
    <Button asChild>
      <Link to="/onboarding">Add site</Link>
    </Button>
  ) : (
    <Button asChild variant="outline">
      <Link to="/dashboard/billing">Upgrade to add sites</Link>
    </Button>
  );

  const published = sites.reduce((n, s) => n + s.published, 0);
  const awaiting = sites.reduce((n, s) => n + s.awaitingApproval, 0);
  const next = sites
    .filter((s) => s.status !== "paused" && s.nextPublishAt)
    .sort((a, b) => (a.nextPublishAt ?? 0) - (b.nextPublishAt ?? 0))[0];

  return (
    <div className="grid gap-8">
      <PageHeader title="Your blogs" actions={sites.length ? addSite : null} className="pb-0" />

      {missingModel ? (
        <Notice>
          Posts on the free plan are written with your own AI model.{" "}
          <Link to="/dashboard/settings" className="font-medium underline underline-offset-4">
            Connect it in Settings
          </Link>{" "}
          or{" "}
          <Link to="/dashboard/billing" className="font-medium underline underline-offset-4">
            upgrade
          </Link>{" "}
          to use ours.
        </Notice>
      ) : null}

      {sites.length === 0 ? (
        <Empty className="border border-border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <GlobeIcon strokeWidth={1.5} />
            </EmptyMedia>
            <EmptyTitle>No sites yet</EmptyTitle>
            <EmptyDescription>Paste your website and we'll plan topics, write posts and publish them on a schedule.</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button asChild>
              <Link to="/onboarding">Add your first site</Link>
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <>
          <Card>
            <CardContent className="grid grid-cols-2 gap-6 md:grid-cols-4">
              <Stat label="Sites" value={sites.length} />
              <Stat label="Published" value={published} />
              <Stat label="Needs approval" value={awaiting} />
              <div className="grid content-start gap-1">
                <span className="text-sm text-muted-foreground">Next post</span>
                <span className="text-base font-medium text-foreground">{next ? formatDateTime(next.nextPublishAt, next.timezone) : "—"}</span>
                {next ? <span className="truncate text-sm text-muted-foreground">{next.domain}</span> : null}
              </div>
            </CardContent>
          </Card>

          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Blog</TableHead>
                  <TableHead>Mode</TableHead>
                  <TableHead className="text-right">Published</TableHead>
                  <TableHead className="text-right">Needs approval</TableHead>
                  <TableHead className="pr-4">Next post</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sites.map((s) => (
                  <TableRow key={s.id} className="relative">
                    <TableCell className="max-w-[320px] py-3 pl-4">
                      <Link to={`/dashboard/sites/${s.id}`} className="grid gap-0.5 after:absolute after:inset-0">
                        <span className="truncate font-medium text-foreground">{s.blogTitle}</span>
                        <span className="truncate text-muted-foreground">
                          {s.domain} · {s.slug}.{blogRootDomain}
                        </span>
                      </Link>
                    </TableCell>
                    <TableCell>
                      <StatusText>{s.status === "paused" ? "Paused" : s.mode === "autopilot" ? "Autopilot" : "Approval"}</StatusText>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{s.published}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {s.awaitingApproval ? <StatusText tone="attention">{s.awaitingApproval}</StatusText> : <StatusText>0</StatusText>}
                    </TableCell>
                    <TableCell className="pr-4 text-muted-foreground">{s.nextPublishAt ? formatDateTime(s.nextPublishAt, s.timezone) : "—"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </>
      )}
    </div>
  );
}
