import { beforeEach, describe, expect, it } from "vitest";
import { drizzle } from "drizzle-orm/d1";
import { recordView } from "../../server/analytics/record";
import { getOrgAnalyticsSummary, getSiteAnalytics } from "../../server/analytics/query";
import { dayKey } from "../../server/analytics/classify";
import * as schema from "../../server/db/schema";
import { makeD1, makeKV } from "./d1-shim";

const CHROME = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function setup() {
  const { d1, sqlite } = makeD1();
  const kv = makeKV();
  const env = { DB: d1, CACHE: kv } as unknown as Env;
  sqlite.exec(`INSERT INTO orgs (id, name) VALUES ('o1','Org'), ('o2','Other')`);
  sqlite.exec(`INSERT INTO sites (id, org_id, domain, slug, blog_title) VALUES ('s1','o1','acme.com','acme','Acme'), ('s2','o1','beta.com','beta','Beta')`);
  const now = Date.now();
  sqlite.exec(`INSERT INTO posts (id, site_id, title, slug, markdown, html, status, published_at) VALUES ('p1','s1','Hello','hello','x','x','published',${now}), ('p2','s1','Second','second','x','x','published',${now})`);
  return { env, kv, sqlite, db: drizzle(d1, { schema }) };
}

async function view(env: Env, postId: string | null, opts: { ip?: string; ua?: string; referer?: string; method?: string; headers?: Record<string, string> } = {}) {
  const pending: Promise<unknown>[] = [];
  const ctx = { waitUntil: (p: Promise<unknown>) => pending.push(p), passThroughOnException() {} } as unknown as ExecutionContext;
  const headers: Record<string, string> = { "user-agent": opts.ua ?? CHROME, "cf-connecting-ip": opts.ip ?? "1.1.1.1", ...opts.headers };
  if (opts.referer) headers.referer = opts.referer;
  recordView(env, ctx, { siteId: "s1", postId, request: new Request("https://acme.autoblog.app/x", { method: opts.method ?? "GET", headers }) });
  await Promise.all(pending);
}

describe("recordView + query (sqlite)", () => {
  let t: ReturnType<typeof setup>;
  beforeEach(() => {
    t = setup();
  });

  it("counts views, daily uniques, sources and countries", async () => {
    await view(t.env, "p1", { referer: "https://www.google.com/" });
    await view(t.env, "p1", { referer: "https://acme.autoblog.app/" }); // same visitor, same-site referrer
    await view(t.env, "p2", { ip: "2.2.2.2", referer: "https://t.co/x" });
    await view(t.env, null, { ip: "2.2.2.2" });
    await view(t.env, "p1", { ua: "Googlebot/2.1 (+http://www.google.com/bot.html)" }); // bot
    await view(t.env, "p1", { headers: { "sec-purpose": "prefetch" } }); // prefetch

    const a = await getSiteAnalytics(t.db, "s1", { days: 7 });
    expect(a.totals.views).toBe(4);
    expect(a.totals.dailyVisitors).toBe(2);
    expect(a.totals.postsPublished).toBe(2);
    expect(a.totals.avgViewsPerPost).toBe(1.5);
    expect(a.indexViews).toBe(1);
    expect(a.series).toHaveLength(7);
    expect(a.series[6]).toEqual({ day: dayKey(), views: 4, dailyVisitors: 2 });
    expect(a.series[0]!.views).toBe(0);
    expect(a.topPosts.map((p) => [p.slug, p.views, p.visitors])).toEqual([["hello", 2, 1], ["second", 1, 1]]);
    expect(Object.fromEntries(a.sources.map((s) => [s.source, s.views]))).toEqual({ "search:google": 1, "social:x": 1, direct: 1 });
    expect(a.countries).toEqual([{ country: "XX", views: 4 }]);
    expect(a.hasData).toBe(true);
    // Nothing identifying stored in D1.
    const dump = JSON.stringify(t.sqlite.prepare("SELECT * FROM page_views_daily").all());
    expect(dump).not.toContain("1.1.1.1");
  });

  it("previous period comparison and org summary", async () => {
    const old = new Date(Date.now() - 9 * 86_400_000).toISOString().slice(0, 10);
    t.sqlite.exec(`INSERT INTO page_views_daily (site_id, post_id, day, views, visitors) VALUES ('s1','p1','${old}',5,3), ('s1','~site','${old}',0,3), ('s2','','${dayKey()}',7,2)`);
    await view(t.env, "p1");
    const a = await getSiteAnalytics(t.db, "s1", { days: 7 });
    expect(a.previous.views).toBe(5);
    expect(a.previous.dailyVisitors).toBe(3);
    expect(a.totals.views).toBe(1);
    const sum = await getOrgAnalyticsSummary(t.db, "o1", 7);
    expect(sum.totalViews).toBe(8);
    expect(sum.sites.map((s) => [s.siteId, s.views])).toEqual([["s2", 7], ["s1", 1]]);
    expect((await getOrgAnalyticsSummary(t.db, "o2", 7)).sites).toEqual([]);
  });

  it("never throws, even with a broken DB", async () => {
    const env = { DB: {} as D1Database, CACHE: makeKV() } as unknown as Env;
    await expect(view(env, "p1")).resolves.toBeUndefined();
    expect(() => recordView(env, {} as ExecutionContext, { siteId: "s1", postId: null, request: new Request("https://a/") })).not.toThrow();
  });
});
