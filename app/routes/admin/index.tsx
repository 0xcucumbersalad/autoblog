// Owner: admin agent. Overview KPIs, recent failures feed, orgs table with search/filter (search params).
import { Form, Link, useNavigation } from "react-router";
import { env } from "cloudflare:workers";
import type { Route } from "./+types/index";
import { requireAdmin } from "../../../server/admin/guard";
import { PLAN_IDS, isPlanId, parsePage } from "../../../server/admin/helpers";
import { getOverview, listOrgs, listRecentFailures } from "../../../server/admin/queries";
import { getDb } from "../../../server/db";
import { PLANS } from "../../../shared/plans";
import { useState } from "react";
import { PageHeader, Section, Stat } from "~/components/app/primitives";
import { Button } from "~/components/ui/button";
import { Card, CardContent } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "~/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { EmptyRow, fmtDate, fmtDateTime, fmtNum, fmtUsd } from "../../components/admin/ui";

export const meta: Route.MetaFunction = () => [{ title: "Overview · Admin · AutoBlog" }, { name: "robots", content: "noindex, nofollow" }];

export async function loader({ request }: Route.LoaderArgs) {
  await requireAdmin(request, env);
  const url = new URL(request.url);
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 200);
  const planParam = url.searchParams.get("plan");
  const plan = isPlanId(planParam) ? planParam : "";
  const db = getDb(env);
  const [overview, failures, orgs] = await Promise.all([
    getOverview(db),
    listRecentFailures(db, { limit: 25 }),
    listOrgs(db, { q, plan, page: parsePage(url.searchParams.get("page")) }),
  ]);
  return { overview, failures, orgs, q, plan };
}

function pageHref(q: string, plan: string, page: number) {
  const sp = new URLSearchParams();
  if (q) sp.set("q", q);
  if (plan) sp.set("plan", plan);
  if (page > 1) sp.set("page", String(page));
  const s = sp.toString();
  return s ? `/admin?${s}` : "/admin";
}

function StatCard({ label, value, note }: { label: string; value: React.ReactNode; note?: React.ReactNode }) {
  return (
    <Card size="sm">
      <CardContent>
        <Stat label={label} value={value} note={note} />
      </CardContent>
    </Card>
  );
}

const ALL = "all";

function OrgFilters({ q, plan, searching }: { q: string; plan: string; searching: boolean }) {
  const [planValue, setPlanValue] = useState(plan || ALL);
  return (
    <Form method="get" role="search" className="flex flex-wrap items-center gap-2">
      <label className="sr-only" htmlFor="admin-q">
        Search orgs
      </label>
      <Input id="admin-q" type="search" name="q" defaultValue={q} placeholder="Org name or member email" maxLength={200} className="w-64" />
      <Button type="submit" variant="outline">
        {searching ? "Searching…" : "Search"}
      </Button>
      {q || plan ? (
        <Button variant="ghost" asChild>
          <Link to="/admin">Clear</Link>
        </Button>
      ) : null}
    </Form>
  );
}

export default function AdminIndex({ loaderData }: Route.ComponentProps) {
  const { overview: o, failures, orgs, q, plan } = loaderData;
  const nav = useNavigation();
  const searching = nav.state === "loading" && nav.location?.pathname === "/admin";
  const failedOrMissed = o.failedSlots7 + o.missedSlots7;

  return (
    <>
      <PageHeader title="Overview" description="All orgs on the platform" className="pb-0" />

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4 xl:grid-cols-6">
        <StatCard label="Users" value={fmtNum(o.users)} note={`+${o.signups7} 7d · +${o.signups30} 30d`} />
        <StatCard label="Orgs" value={fmtNum(o.orgs)} />
        <StatCard label="Sites" value={fmtNum(o.sitesActive)} note={`Active · ${o.sitesPaused} paused`} />
        <StatCard label="Posts published" value={fmtNum(o.posts7)} note={`Last 7d · ${fmtNum(o.posts30)} in 30d`} />
        <StatCard label="Blog views" value={fmtNum(o.views7)} note="Last 7 days" />
        <StatCard
          label="Failed / missed"
          value={
            <span className={failedOrMissed > 0 ? "text-destructive" : undefined}>
              {o.failedSlots7} / {o.missedSlots7}
            </span>
          }
          note="Slots, last 7 days"
        />
      </div>

      <Section title="Recent failures" description="Failed slots, last 7 days, all orgs">
        <Card size="sm" className="py-0">
          {failures.length === 0 ? (
            <EmptyRow>No failed slots in the last 7 days.</EmptyRow>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Publish at</TableHead>
                  <TableHead>Org</TableHead>
                  <TableHead>Site</TableHead>
                  <TableHead className="pr-4">Error</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {failures.map((f) => (
                  <TableRow key={f.slotId}>
                    <TableCell className="pl-4 tabular-nums text-muted-foreground">{fmtDateTime(f.publishAt)}</TableCell>
                    <TableCell>
                      <Link className="font-medium hover:underline underline-offset-4" to={`/admin/orgs/${f.orgId}`}>
                        {f.orgName}
                      </Link>
                    </TableCell>
                    <TableCell>{f.domain}</TableCell>
                    <TableCell className="pr-4 whitespace-normal">
                      <p className="line-clamp-2 max-w-xl break-words text-destructive" title={f.error ?? undefined}>
                        {f.error ?? "No reason recorded"}
                      </p>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>
      </Section>

      <Section
        title={
          <>
            Orgs <span className="font-normal tabular-nums text-muted-foreground">{fmtNum(orgs.total)}</span>
          </>
        }
        actions={<OrgFilters key={`${q}|${plan}`} q={q} plan={plan} searching={searching} />}
      >
        <Card size="sm" className="py-0">
          {orgs.rows.length === 0 ? (
            <EmptyRow>No orgs match.</EmptyRow>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Org</TableHead>
                  <TableHead>Owner</TableHead>
                  <TableHead className="text-right">Sites</TableHead>
                  <TableHead className="text-right">Posts used</TableHead>
                  <TableHead className="pr-4">Created</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {orgs.rows.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="pl-4">
                      <Link className="font-medium hover:underline underline-offset-4" to={`/admin/orgs/${r.id}`}>
                        {r.name}
                      </Link>
                    </TableCell>
                    <TableCell className="text-muted-foreground">{r.ownerEmail ?? "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.sites}</TableCell>
                    <TableCell className={r.postsUsed >= r.postsLimit ? "text-right font-medium tabular-nums text-destructive" : "text-right tabular-nums"}>
                      {r.postsUsed} / {r.postsLimit}
                    </TableCell>
                    <TableCell className="pr-4 tabular-nums text-muted-foreground">{fmtDate(r.createdAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Card>
        <div className="flex items-center justify-between gap-4">
          <span className="text-sm tabular-nums text-muted-foreground">
            Page {orgs.page} of {orgs.pages}
          </span>
          <div className="flex items-center gap-2">
            {orgs.page > 1 ? (
              <Button variant="outline" size="sm" asChild>
                <Link to={pageHref(q, plan, orgs.page - 1)}>Previous</Link>
              </Button>
            ) : (
              <Button variant="outline" size="sm" disabled>
                Previous
              </Button>
            )}
            {orgs.page < orgs.pages ? (
              <Button variant="outline" size="sm" asChild>
                <Link to={pageHref(q, plan, orgs.page + 1)}>Next</Link>
              </Button>
            ) : (
              <Button variant="outline" size="sm" disabled>
                Next
              </Button>
            )}
          </div>
        </div>
      </Section>
    </>
  );
}
