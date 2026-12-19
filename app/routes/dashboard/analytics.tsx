// Owner: analytics agent. /dashboard/sites/:siteId/analytics
import { useState } from "react";
import { Link, data, useNavigate, useNavigation } from "react-router";
import { ChartLine } from "lucide-react";
import { env } from "cloudflare:workers";
import type { Route } from "./+types/analytics";
import { requireAuth } from "../../../server/auth";
import { getDb } from "../../../server/db";
import { ANALYTICS_DAYS, getAnalyticsSite, getSiteAnalytics, parseDays } from "../../../server/analytics/query";
import { PageHeader, Stat } from "~/components/app/primitives";
import { Button } from "~/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "~/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "~/components/ui/tooltip";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "~/components/ui/empty";
import { cn } from "~/lib/utils";
import { ViewsChart } from "../../components/analytics/ViewsChart";
import { BarList } from "../../components/analytics/BarList";
import { countryFlag, countryName, describeSource, formatAvg, formatCount, formatDay, formatDayLong, pctChange } from "../../components/analytics/format";

export const meta: Route.MetaFunction = ({ loaderData }) => [{ title: `Analytics · ${loaderData?.site.domain ?? "Site"} · AutoBlog` }];

export async function loader({ request, params }: Route.LoaderArgs) {
  const { orgId } = await requireAuth(request, env);
  const db = getDb(env);
  const site = await getAnalyticsSite(db, orgId, params.siteId);
  if (!site) throw data("Site not found", { status: 404 });
  const days = parseDays(new URL(request.url).searchParams.get("days"));
  const analytics = await getSiteAnalytics(db, site.id, { days });
  return {
    site: { id: site.id, domain: site.domain.replace(/^https?:\/\//, "").replace(/\/.*$/, ""), slug: site.slug, title: site.blogTitle },
    blogUrl: `https://${site.slug}.${env.BLOG_ROOT_DOMAIN}`,
    analytics,
  };
}

/** Change vs the previous period, as one muted line. */
function changeNote(cur: number, prev: number, days: number): string {
  const pct = pctChange(cur, prev);
  if (pct === null) return cur > 0 ? `New vs previous ${days} days` : `No data for previous ${days} days`;
  const rounded = Math.round(pct);
  if (rounded === 0) return `No change vs previous ${days} days`;
  return `${rounded > 0 ? "+" : "−"}${Math.abs(rounded)}% vs previous ${days} days`;
}

function Kpi({ label, value, cur, prev, days, hint }: { label: string; value: string; cur: number; prev: number; days: number; hint?: string }) {
  return (
    <Card size="sm">
      <CardContent>
        <Stat
          label={
            hint ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span tabIndex={0} className="cursor-help underline decoration-dotted decoration-muted-foreground/50 underline-offset-4">
                    {label}
                  </span>
                </TooltipTrigger>
                <TooltipContent className="max-w-64">{hint}</TooltipContent>
              </Tooltip>
            ) : (
              label
            )
          }
          value={value}
          note={changeNote(cur, prev, days)}
        />
      </CardContent>
    </Card>
  );
}

function PeriodSwitcher({ days }: { days: number }) {
  const navigate = useNavigate();
  return (
    <ToggleGroup
      type="single"
      variant="outline"
      value={String(days)}
      onValueChange={(v) => {
        if (v) navigate(`?days=${v}`, { preventScrollReset: true });
      }}
      aria-label="Time period"
    >
      {ANALYTICS_DAYS.map((d) => (
        <ToggleGroupItem key={d} value={String(d)} className="px-3">
          {d} days
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

export default function Analytics({ loaderData }: Route.ComponentProps) {
  const { site, blogUrl, analytics: a } = loaderData;
  const navigation = useNavigation();
  const [showTable, setShowTable] = useState(false);
  const loading = navigation.state === "loading" && navigation.location?.pathname.endsWith("/analytics");
  const days = a.days;
  const sourceTotal = a.sources.reduce((s, r) => s + r.views, 0);
  const countryTotal = a.countries.reduce((s, r) => s + r.views, 0);

  return (
    <TooltipProvider>
      <PageHeader
        title="Analytics"
        description={
          <>
            <Link to={`/dashboard/sites/${site.id}`} className="text-foreground underline-offset-4 hover:underline">
              {site.domain}
            </Link>{" "}
            · {formatDay(a.range.start)} to {formatDay(a.range.end)}, UTC. Visitors are counted per day without cookies.
          </>
        }
        actions={<PeriodSwitcher days={days} />}
      />

      <div className={cn("grid gap-4 transition-opacity", loading && "opacity-60")} aria-busy={loading || undefined}>
        {!a.hasData ? (
          <Empty className="border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <ChartLine className="size-4 text-muted-foreground" strokeWidth={1.5} />
              </EmptyMedia>
              <EmptyTitle>No visits yet</EmptyTitle>
              <EmptyDescription>Traffic shows up here within a minute of your first visitor.</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button asChild>
                <a href={blogUrl} target="_blank" rel="noreferrer">
                  Open your blog
                </a>
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <>
            <section aria-label="Key numbers" className="grid grid-cols-1 gap-4 min-[400px]:grid-cols-2 lg:grid-cols-4">
              <Kpi label="Views" value={formatCount(a.totals.views)} cur={a.totals.views} prev={a.previous.views} days={days} />
              <Kpi
                label="Daily visitors"
                value={formatCount(a.totals.dailyVisitors)}
                cur={a.totals.dailyVisitors}
                prev={a.previous.dailyVisitors}
                days={days}
                hint="Unique visitors per day, added up. Someone who comes back on three days counts three times."
              />
              <Kpi label="Posts published" value={formatCount(a.totals.postsPublished)} cur={a.totals.postsPublished} prev={a.previous.postsPublished} days={days} />
              <Kpi
                label="Avg views per post"
                value={formatAvg(a.totals.avgViewsPerPost)}
                cur={a.totals.avgViewsPerPost}
                prev={a.previous.avgViewsPerPost}
                days={days}
                hint="Views on post pages divided by the number of posts that were read in this period."
              />
            </section>

            <Card aria-labelledby="chart-title">
              <CardHeader>
                <CardTitle id="chart-title">Views</CardTitle>
                <CardDescription>Daily views, last {days} days. Hover or use arrow keys for details.</CardDescription>
                <CardAction>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setShowTable((v) => !v)} aria-expanded={showTable}>
                    {showTable ? "Hide table" : "Show as table"}
                  </Button>
                </CardAction>
              </CardHeader>
              <CardContent className="grid gap-4">
                <ViewsChart data={a.series} label={`Daily views, last ${days} days`} />
                {showTable ? (
                  <div className="max-h-72 overflow-auto rounded-lg border">
                    <Table>
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead className="px-3 text-muted-foreground">Day</TableHead>
                          <TableHead className="px-3 text-right text-muted-foreground">Views</TableHead>
                          <TableHead className="px-3 text-right text-muted-foreground">Visitors</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody className="tabular-nums">
                        {[...a.series].reverse().map((d) => (
                          <TableRow key={d.day}>
                            <TableCell className="px-3">{formatDayLong(d.day)}</TableCell>
                            <TableCell className="px-3 text-right">{formatCount(d.views)}</TableCell>
                            <TableCell className="px-3 text-right">{formatCount(d.dailyVisitors)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                ) : null}
              </CardContent>
            </Card>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Card aria-labelledby="posts-title" className="lg:row-span-2">
                <CardHeader>
                  <CardTitle id="posts-title">Top posts</CardTitle>
                  {a.indexViews > 0 ? <CardDescription>Blog home and list pages: {formatCount(a.indexViews)} views</CardDescription> : null}
                </CardHeader>
                <CardContent>
                  {a.topPosts.length ? (
                    <Table className="min-w-[360px]">
                      <TableHeader>
                        <TableRow className="hover:bg-transparent">
                          <TableHead className="pl-0 text-muted-foreground">Post</TableHead>
                          <TableHead className="text-right text-muted-foreground">Views</TableHead>
                          <TableHead className="pr-0 text-right text-muted-foreground">Visitors</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody className="tabular-nums">
                        {a.topPosts.map((p) => (
                          <TableRow key={p.postId} className="hover:bg-transparent">
                            <TableCell className="py-3 pl-0 align-top whitespace-normal">
                              <Link to={`/dashboard/sites/${site.id}/posts/${p.postId}`} className="font-medium underline-offset-4 hover:underline">
                                {p.title}
                              </Link>
                              <div className="mt-1 flex flex-wrap gap-x-3 text-muted-foreground">
                                {p.publishedAt ? <span>Published {formatDay(new Date(p.publishedAt).toISOString().slice(0, 10))}</span> : null}
                                {p.status === "published" ? (
                                  <a href={`${blogUrl}/${p.slug}`} target="_blank" rel="noreferrer" className="underline-offset-4 hover:text-foreground hover:underline">
                                    View live
                                  </a>
                                ) : (
                                  <span>Not live</span>
                                )}
                                <Link to={`/dashboard/sites/${site.id}/posts/${p.postId}`} className="underline-offset-4 hover:text-foreground hover:underline">
                                  Edit
                                </Link>
                              </div>
                            </TableCell>
                            <TableCell className="py-3 text-right align-top font-medium">{formatCount(p.views)}</TableCell>
                            <TableCell className="py-3 pr-0 text-right align-top text-muted-foreground">{formatCount(p.visitors)}</TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  ) : (
                    <p className="text-sm text-muted-foreground">No post views in this period.</p>
                  )}
                </CardContent>
              </Card>

              <Card aria-labelledby="sources-title">
                <CardHeader>
                  <CardTitle id="sources-title">Where readers come from</CardTitle>
                </CardHeader>
                <CardContent>
                  <BarList
                    total={sourceTotal}
                    empty="No outside referrals in this period."
                    items={a.sources.map((s) => {
                      const d = describeSource(s.source);
                      return { key: s.source, label: d.name, sub: d.kind ?? undefined, value: s.views };
                    })}
                  />
                </CardContent>
              </Card>

              <Card aria-labelledby="countries-title">
                <CardHeader>
                  <CardTitle id="countries-title">Countries</CardTitle>
                </CardHeader>
                <CardContent>
                  <BarList
                    total={countryTotal}
                    empty="No country data in this period."
                    items={a.countries.map((c) => {
                      const flag = countryFlag(c.country);
                      return {
                        key: c.country,
                        label: (
                          <>
                            {flag ? (
                              <span aria-hidden="true" className="mr-2">
                                {flag}
                              </span>
                            ) : null}
                            {countryName(c.country)}
                          </>
                        ),
                        value: c.views,
                      };
                    })}
                  />
                </CardContent>
              </Card>
            </div>
          </>
        )}
      </div>
    </TooltipProvider>
  );
}
