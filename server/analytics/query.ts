// Owner: analytics agent. Read side for the dashboard analytics page, API, dashboard home and admin.
import { and, between, desc, eq, gte, lte, notInArray, sql } from "drizzle-orm";
import type { Db } from "../db";
import { countriesDaily, pageViewsDaily, posts, referrersDaily, sites } from "../db/schema";
import { SITE_TOTAL_POST_ID, addDays, dayKey } from "./classify";

export type AnalyticsDays = 7 | 30 | 90;
export const ANALYTICS_DAYS: AnalyticsDays[] = [7, 30, 90];

export function parseDays(v: string | null | undefined): AnalyticsDays {
  const n = Number(v);
  return n === 7 || n === 90 ? n : 30;
}

export interface PeriodTotals {
  views: number;
  /** Sum of per-day unique visitors (a person visiting on 3 days counts 3). */
  dailyVisitors: number;
  postsPublished: number;
  /** Post-page views divided by the number of posts that got at least one view. */
  avgViewsPerPost: number;
}

export interface SiteAnalytics {
  days: AnalyticsDays;
  range: { start: string; end: string; prevStart: string; prevEnd: string };
  totals: PeriodTotals;
  previous: PeriodTotals;
  series: { day: string; views: number; dailyVisitors: number }[];
  topPosts: { postId: string; title: string; slug: string; status: string; publishedAt: number | null; views: number; visitors: number }[];
  /** Views on the blog index / list pages (not tied to a post). */
  indexViews: number;
  sources: { source: string; views: number }[];
  countries: { country: string; views: number }[];
  hasData: boolean;
}

export function periodRange(days: number, today = dayKey()) {
  const start = addDays(today, -(days - 1));
  const prevEnd = addDays(start, -1);
  const prevStart = addDays(prevEnd, -(days - 1));
  return { start, end: today, prevStart, prevEnd };
}

const dayStartMs = (day: string) => Date.parse(`${day}T00:00:00Z`);
const dayEndMs = (day: string) => dayStartMs(day) + 86_400_000 - 1;
const num = (v: unknown) => Number(v ?? 0) || 0;

export async function getSiteAnalytics(db: Db, siteId: string, opts: { days: AnalyticsDays; today?: string }): Promise<SiteAnalytics> {
  const days = opts.days;
  const range = periodRange(days, opts.today);
  const isSiteRow = sql`${pageViewsDaily.postId} = ${SITE_TOTAL_POST_ID}`;
  const isPostRow = sql`${pageViewsDaily.postId} NOT IN ('', ${SITE_TOTAL_POST_ID})`;

  const inWindow = (col: typeof pageViewsDaily.day | typeof referrersDaily.day | typeof countriesDaily.day) =>
    between(col, range.start, range.end);

  const [daily, postAgg, topPostRows, sources, countries, published] = await Promise.all([
    // Both periods in one pass: views exclude the visitor-only site row; visitors come only from it.
    db
      .select({
        day: pageViewsDaily.day,
        views: sql<number>`sum(case when ${isSiteRow} then 0 else ${pageViewsDaily.views} end)`,
        visitors: sql<number>`sum(case when ${isSiteRow} then ${pageViewsDaily.visitors} else 0 end)`,
        postViews: sql<number>`sum(case when ${isPostRow} then ${pageViewsDaily.views} else 0 end)`,
        indexViews: sql<number>`sum(case when ${pageViewsDaily.postId} = '' then ${pageViewsDaily.views} else 0 end)`,
      })
      .from(pageViewsDaily)
      .where(and(eq(pageViewsDaily.siteId, siteId), between(pageViewsDaily.day, range.prevStart, range.end)))
      .groupBy(pageViewsDaily.day),
    // Distinct posts viewed, per period (for avg views per post).
    db
      .select({
        cur: sql<number>`count(distinct case when ${pageViewsDaily.day} >= ${range.start} then ${pageViewsDaily.postId} end)`,
        prev: sql<number>`count(distinct case when ${pageViewsDaily.day} <= ${range.prevEnd} then ${pageViewsDaily.postId} end)`,
      })
      .from(pageViewsDaily)
      .where(
        and(
          eq(pageViewsDaily.siteId, siteId),
          between(pageViewsDaily.day, range.prevStart, range.end),
          notInArray(pageViewsDaily.postId, ["", SITE_TOTAL_POST_ID]),
          sql`${pageViewsDaily.views} > 0`,
        ),
      ),
    db
      .select({
        postId: pageViewsDaily.postId,
        views: sql<number>`sum(${pageViewsDaily.views})`,
        visitors: sql<number>`sum(${pageViewsDaily.visitors})`,
        title: posts.title,
        slug: posts.slug,
        status: posts.status,
        publishedAt: posts.publishedAt,
      })
      .from(pageViewsDaily)
      .innerJoin(posts, and(eq(posts.id, pageViewsDaily.postId), eq(posts.siteId, siteId)))
      .where(and(eq(pageViewsDaily.siteId, siteId), inWindow(pageViewsDaily.day)))
      .groupBy(pageViewsDaily.postId)
      .orderBy(desc(sql`sum(${pageViewsDaily.views})`))
      .limit(10),
    db
      .select({ source: referrersDaily.source, views: sql<number>`sum(${referrersDaily.views})` })
      .from(referrersDaily)
      .where(and(eq(referrersDaily.siteId, siteId), inWindow(referrersDaily.day)))
      .groupBy(referrersDaily.source)
      .orderBy(desc(sql`sum(${referrersDaily.views})`))
      .limit(10),
    db
      .select({ country: countriesDaily.country, views: sql<number>`sum(${countriesDaily.views})` })
      .from(countriesDaily)
      .where(and(eq(countriesDaily.siteId, siteId), inWindow(countriesDaily.day)))
      .groupBy(countriesDaily.country)
      .orderBy(desc(sql`sum(${countriesDaily.views})`))
      .limit(10),
    db
      .select({
        cur: sql<number>`sum(case when ${posts.publishedAt} >= ${dayStartMs(range.start)} then 1 else 0 end)`,
        prev: sql<number>`sum(case when ${posts.publishedAt} <= ${dayEndMs(range.prevEnd)} then 1 else 0 end)`,
      })
      .from(posts)
      .where(
        and(
          eq(posts.siteId, siteId),
          eq(posts.status, "published"),
          gte(posts.publishedAt, new Date(dayStartMs(range.prevStart))),
          lte(posts.publishedAt, new Date(dayEndMs(range.end))),
        ),
      ),
  ]);

  const byDay = new Map(daily.map((r) => [r.day, r]));
  const series: SiteAnalytics["series"] = [];
  for (let i = 0; i < days; i++) {
    const day = addDays(range.start, i);
    const r = byDay.get(day);
    series.push({ day, views: num(r?.views), dailyVisitors: num(r?.visitors) });
  }

  const sum = (from: string, to: string, pick: (r: (typeof daily)[number]) => unknown) =>
    daily.filter((r) => r.day >= from && r.day <= to).reduce((acc, r) => acc + num(pick(r)), 0);

  const curPostViews = sum(range.start, range.end, (r) => r.postViews);
  const prevPostViews = sum(range.prevStart, range.prevEnd, (r) => r.postViews);
  const curViewed = num(postAgg[0]?.cur);
  const prevViewed = num(postAgg[0]?.prev);

  const totals: PeriodTotals = {
    views: sum(range.start, range.end, (r) => r.views),
    dailyVisitors: sum(range.start, range.end, (r) => r.visitors),
    postsPublished: num(published[0]?.cur),
    avgViewsPerPost: curViewed ? curPostViews / curViewed : 0,
  };
  const previous: PeriodTotals = {
    views: sum(range.prevStart, range.prevEnd, (r) => r.views),
    dailyVisitors: sum(range.prevStart, range.prevEnd, (r) => r.visitors),
    postsPublished: num(published[0]?.prev),
    avgViewsPerPost: prevViewed ? prevPostViews / prevViewed : 0,
  };

  return {
    days,
    range,
    totals,
    previous,
    series,
    topPosts: topPostRows.map((r) => ({
      postId: r.postId,
      title: r.title,
      slug: r.slug,
      status: r.status,
      publishedAt: r.publishedAt ? r.publishedAt.getTime() : null,
      views: num(r.views),
      visitors: num(r.visitors),
    })),
    indexViews: sum(range.start, range.end, (r) => r.indexViews),
    sources: sources.map((r) => ({ source: r.source, views: num(r.views) })),
    countries: countries.map((r) => ({ country: r.country, views: num(r.views) })),
    hasData: totals.views > 0 || previous.views > 0,
  };
}

export interface OrgAnalyticsSummary {
  days: number;
  totalViews: number;
  sites: { siteId: string; domain: string; slug: string; views: number }[];
}

/** Views over the last `days` days across all of an org's sites, plus per site (sites with no traffic included, sorted by views). */
export async function getOrgAnalyticsSummary(db: Db, orgId: string, days: number, today = dayKey()): Promise<OrgAnalyticsSummary> {
  const n = Math.max(1, Math.min(366, Math.floor(days) || 30));
  const { start, end } = periodRange(n, today);
  const rows = await db
    .select({
      siteId: sites.id,
      domain: sites.domain,
      slug: sites.slug,
      views: sql<number>`coalesce(sum(${pageViewsDaily.views}), 0)`,
    })
    .from(sites)
    .leftJoin(pageViewsDaily, and(eq(pageViewsDaily.siteId, sites.id), between(pageViewsDaily.day, start, end)))
    .where(eq(sites.orgId, orgId))
    .groupBy(sites.id)
    .orderBy(desc(sql`coalesce(sum(${pageViewsDaily.views}), 0)`));
  const list = rows.map((r) => ({ ...r, views: num(r.views) }));
  return { days: n, totalViews: list.reduce((a, r) => a + r.views, 0), sites: list };
}

/** Site owned by the org, or null. Use before any per-site analytics read. */
export async function getAnalyticsSite(db: Db, orgId: string, siteId: string) {
  const row = await db
    .select({ id: sites.id, domain: sites.domain, slug: sites.slug, blogTitle: sites.blogTitle })
    .from(sites)
    .where(and(eq(sites.id, siteId), eq(sites.orgId, orgId)))
    .limit(1);
  return row[0] ?? null;
}
