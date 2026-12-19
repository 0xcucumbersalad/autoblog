// Owner: scheduler-blog agent. Serves customer blogs by Host header.
import { and, desc, eq, ne, sql } from "drizzle-orm";
import { PLANS } from "../../shared/plans";
import { recordView } from "../analytics/record";
import { getDb, type Db } from "../db";
import { domains, orgs, posts, sites } from "../db/schema";
import { resolveTheme } from "../theme";
import type { BlogTheme } from "../../shared/theme";
import { HOST_MISS, HOST_MISS_TTL_SECONDS, HOST_TTL_SECONDS, PAGE_TTL_SECONDS, hostKey, pageKey, type PageMeta } from "./cache";
import {
  renderIndex,
  renderNotFound,
  renderPost,
  renderRobots,
  renderRss,
  renderSitemap,
  type BlogContext,
  type PostSummary,
} from "./render";
import { themeHash } from "./theme-css";

const PAGE_SIZE = 10;
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,98}[a-z0-9])?$/;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1", "0.0.0.0"]);

function appHost(env: Env): string {
  try {
    return new URL(env.APP_URL).hostname.toLowerCase();
  } catch {
    return "";
  }
}

const isLocalOrWorkersDev = (host: string) => LOCAL_HOSTS.has(host) || host.endsWith(".workers.dev");

/** Single-label subdomain of BLOG_ROOT_DOMAIN (or of `localhost` in dev), excluding www/app. */
function blogSubdomain(host: string, env: Env): string | null {
  const roots = [env.BLOG_ROOT_DOMAIN.toLowerCase(), "localhost"];
  for (const root of roots) {
    if (host.endsWith(`.${root}`)) {
      const sub = host.slice(0, -(root.length + 1));
      if (!sub || sub.includes(".") || sub === "www" || sub === "app") return null;
      return sub;
    }
  }
  return null;
}

/** True when the request is for a customer blog (<slug>.BLOG_ROOT_DOMAIN, a custom hostname, or /_blog/<slug>/ in dev). */
export function isBlogHost(url: URL, env: Env): boolean {
  const host = url.hostname.toLowerCase();
  const root = env.BLOG_ROOT_DOMAIN.toLowerCase();
  const app = appHost(env);
  if (host.endsWith(`.${root}`)) return blogSubdomain(host, env) !== null;
  if (host.endsWith(".localhost")) return blogSubdomain(host, env) !== null;
  if (isLocalOrWorkersDev(host)) return url.pathname.startsWith("/_blog/");
  if (host === app || host === root) return false;
  return true; // custom hostname (Cloudflare for SaaS) pointed at this Worker
}

type Target =
  | { kind: "slug"; slug: string; prefix: string; rest: string }
  | { kind: "host"; host: string; prefix: string; rest: string };

/** Split a request into how the site is identified + the path prefix links must keep + the in-blog path. */
export function parseBlogRequest(url: URL, env: Env): Target | null {
  const host = url.hostname.toLowerCase();
  let path = url.pathname;
  let prefix = "";
  let target: Target;
  const sub = blogSubdomain(host, env);
  if (sub) {
    target = { kind: "slug", slug: sub, prefix, rest: path };
  } else if (isLocalOrWorkersDev(host) || host === appHost(env)) {
    const m = /^\/_blog\/([^/]+)(\/.*)?$/.exec(path);
    if (!m) return null;
    prefix = `/_blog/${m[1]}`;
    path = m[2] ?? "/";
    target = { kind: "slug", slug: decodeURIComponent(m[1]!).toLowerCase(), prefix, rest: path };
  } else {
    target = { kind: "host", host, prefix, rest: path };
  }
  // Path mode: the customer's proxy forwards /blog/* unchanged.
  if (target.rest === "/blog" || target.rest.startsWith("/blog/")) {
    target.prefix += "/blog";
    target.rest = target.rest.slice(5) || "/";
  }
  if (!target.rest) target.rest = "/";
  return target;
}

type Route =
  | { type: "index"; page: number }
  | { type: "post"; slug: string }
  | { type: "rss" }
  | { type: "sitemap" }
  | { type: "robots" }
  | { type: "redirect"; to: string }
  | { type: "notfound" };

export function matchRoute(rest: string): Route {
  if (rest === "/" || rest === "") return { type: "index", page: 1 };
  if (rest === "/rss.xml" || rest === "/feed" || rest === "/feed.xml") return { type: "rss" };
  if (rest === "/sitemap.xml") return { type: "sitemap" };
  if (rest === "/robots.txt") return { type: "robots" };
  const page = /^\/page\/(\d{1,5})\/?$/.exec(rest);
  if (page) {
    const n = Number(page[1]);
    if (n <= 1) return { type: "redirect", to: "/" };
    return { type: "index", page: n };
  }
  const post = /^\/([^/]+)\/?$/.exec(rest);
  if (post && SLUG_RE.test(post[1]!)) return { type: "post", slug: post[1]! };
  return { type: "notfound" };
}

interface SiteRow {
  id: string;
  slug: string;
  domain: string;
  blogTitle: string;
  description: string;
  plan: keyof typeof PLANS;
  theme: BlogTheme;
}

async function loadSite(db: Db, where: { id: string } | { slug: string }): Promise<SiteRow | null> {
  const [row] = await db
    .select({ id: sites.id, slug: sites.slug, domain: sites.domain, blogTitle: sites.blogTitle, analysis: sites.analysisJson, themeJson: sites.themeJson, plan: orgs.plan })
    .from(sites)
    .innerJoin(orgs, eq(orgs.id, sites.orgId))
    .where("id" in where ? eq(sites.id, where.id) : eq(sites.slug, where.slug))
    .limit(1);
  if (!row) return null;
  const a = row.analysis;
  const description = a ? `${a.brand || row.blogTitle}: articles on ${a.niche}`.slice(0, 200) : "";
  const domain = normalizeDomain(row.domain);
  let theme: BlogTheme;
  try {
    theme = resolveTheme(row.themeJson ?? null, a?.brand || row.blogTitle || domain);
  } catch {
    theme = resolveTheme(null, a?.brand || row.blogTitle || domain);
  }
  return { id: row.id, slug: row.slug, domain, blogTitle: row.blogTitle, description, plan: row.plan, theme };
}

export function normalizeDomain(d: string): string {
  return d
    .trim()
    .replace(/^[a-z]+:\/\//i, "")
    .replace(/[/?#].*$/, "")
    .toLowerCase();
}

async function siteIdForHost(env: Env, db: Db, host: string, ctx: ExecutionContext): Promise<string | null> {
  const key = hostKey(host);
  const cached = await env.CACHE.get(key);
  if (cached) return cached === HOST_MISS ? null : cached;
  const [row] = await db
    .select({ siteId: domains.siteId })
    .from(domains)
    .where(and(eq(domains.hostname, host), eq(domains.status, "active")))
    .limit(1);
  ctx.waitUntil(
    env.CACHE.put(key, row?.siteId ?? HOST_MISS, { expirationTtl: row ? HOST_TTL_SECONDS : HOST_MISS_TTL_SECONDS }).catch(() => {}),
  );
  return row?.siteId ?? null;
}

export interface DomainRow {
  hostname: string;
  mode: "subdomain" | "path";
}

/** Public base URL search engines should index (no trailing slash). */
export function canonicalBaseFor(
  env: Pick<Env, "BLOG_ROOT_DOMAIN">,
  site: { slug: string },
  activeDomains: DomainRow[],
  requestHost: string | null,
): string {
  if (requestHost) {
    const row = activeDomains.find((d) => d.hostname === requestHost);
    if (row) return row.mode === "path" ? `https://${row.hostname}/blog` : `https://${row.hostname}`;
  }
  const path = activeDomains.find((d) => d.mode === "path");
  if (path) return `https://${path.hostname}/blog`;
  const custom = activeDomains.find((d) => d.mode === "subdomain");
  if (custom) return `https://${custom.hostname}`;
  return `https://${site.slug}.${env.BLOG_ROOT_DOMAIN}`;
}

const minutesFromChars = (chars: number) => Math.max(1, Math.round(chars / 6 / 220));

export const BLOG_CSP =
  "default-src 'none'; img-src https: data:; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";

export const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Content-Security-Policy": BLOG_CSP,
};

/** Bump when templates change so cached HTML from an older renderer is not served. */
const RENDER_VERSION = "t2";

/** KV page key: theme hash in the key, so a theme change can never serve stale HTML (purgeSiteCache still matches the prefix). */
export function blogPageKey(siteId: string, theme: BlogTheme, hostname: string, pathname: string): string {
  return pageKey(siteId, `${RENDER_VERSION}.${themeHash(theme)}:${hostname.toLowerCase()}${pathname}`);
}

function respond(body: string, status: number, contentType: string, method: string, cache = true): Response {
  return new Response(method === "HEAD" ? null : body, {
    status,
    headers: {
      "Content-Type": contentType,
      "Cache-Control": cache ? "public, max-age=300, s-maxage=3600" : "public, max-age=60",
      ...SECURITY_HEADERS,
    },
  });
}

const HTML = "text/html; charset=utf-8";

export async function handleBlogRequest(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const method = request.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    return new Response("Method not allowed", { status: 405, headers: { Allow: "GET, HEAD" } });
  }
  const url = new URL(request.url);
  const target = parseBlogRequest(url, env);
  if (!target) return respond(renderNotFound(null), 404, HTML, method, false);

  const db = getDb(env);
  let site: SiteRow | null = null;
  if (target.kind === "slug") {
    if (SLUG_RE.test(target.slug)) site = await loadSite(db, { slug: target.slug });
  } else {
    const siteId = await siteIdForHost(env, db, target.host, ctx);
    if (siteId) site = await loadSite(db, { id: siteId });
  }
  if (!site) return respond(renderNotFound(null), 404, HTML, method, false);

  const route = matchRoute(target.rest);
  if (route.type === "redirect") {
    return new Response(null, { status: 301, headers: { Location: `${target.prefix}${route.to}` || "/" } });
  }

  // KV page cache (keyed by host + full path: link prefix and canonical depend on both).
  const key = blogPageKey(site.id, site.theme, url.hostname, url.pathname);
  if (route.type !== "notfound") {
    const hit = await env.CACHE.getWithMetadata<PageMeta>(key).catch(() => null);
    if (hit?.value != null && hit.metadata) {
      if (hit.metadata.ct === HTML && method === "GET") recordView(env, ctx, { siteId: site.id, postId: hit.metadata.postId, request });
      return respond(hit.value, 200, hit.metadata.ct, method);
    }
  }

  const activeDomains = await db
    .select({ hostname: domains.hostname, mode: domains.mode })
    .from(domains)
    .where(and(eq(domains.siteId, site.id), eq(domains.status, "active")));
  const blogCtx: BlogContext = {
    siteSlug: site.slug,
    blogTitle: site.blogTitle,
    siteDomain: site.domain,
    description: site.description,
    canonicalBase: canonicalBaseFor(env, site, activeDomains, target.kind === "host" ? target.host : null),
    prefix: target.prefix,
    showBadge: PLANS[site.plan]?.showBadge ?? true,
    theme: site.theme,
  };

  let body: string;
  let ct = HTML;
  let postId: string | null = null;
  const summaryCols = {
    slug: posts.slug,
    title: posts.title,
    description: posts.description,
    publishedAt: posts.publishedAt,
    updatedAt: posts.updatedAt,
    chars: sql<number>`length(${posts.markdown})`,
  };
  const published = and(eq(posts.siteId, site.id), eq(posts.status, "published"));
  const toSummary = (r: { slug: string; title: string; description: string; publishedAt: Date | null; updatedAt: Date | null; chars: number }): PostSummary => ({
    slug: r.slug,
    title: r.title,
    description: r.description,
    publishedAt: r.publishedAt,
    updatedAt: r.updatedAt,
    readingMinutes: minutesFromChars(Number(r.chars) || 0),
  });

  switch (route.type) {
    case "index": {
      const rows = await db
        .select(summaryCols)
        .from(posts)
        .where(published)
        .orderBy(desc(posts.publishedAt))
        .limit(PAGE_SIZE + 1)
        .offset((route.page - 1) * PAGE_SIZE);
      if (route.page > 1 && rows.length === 0) return respond(renderNotFound(blogCtx), 404, HTML, method, false);
      body = renderIndex(blogCtx, rows.slice(0, PAGE_SIZE).map(toSummary), route.page, rows.length > PAGE_SIZE);
      break;
    }
    case "post": {
      const [p] = await db
        .select({
          id: posts.id,
          slug: posts.slug,
          title: posts.title,
          description: posts.description,
          publishedAt: posts.publishedAt,
          updatedAt: posts.updatedAt,
          markdown: posts.markdown,
          html: posts.html,
          faq: posts.faqJson,
          keyword: posts.keyword,
        })
        .from(posts)
        .where(and(published, eq(posts.slug, route.slug)))
        .limit(1);
      if (!p) return respond(renderNotFound(blogCtx), 404, HTML, method, false);
      postId = p.id;
      const related = await db
        .select(summaryCols)
        .from(posts)
        .where(and(published, ne(posts.id, p.id)))
        .orderBy(desc(posts.publishedAt))
        .limit(3);
      body = renderPost(blogCtx, {
        slug: p.slug,
        title: p.title,
        description: p.description,
        publishedAt: p.publishedAt,
        updatedAt: p.updatedAt,
        readingMinutes: minutesFromChars(p.markdown.length),
        html: p.html,
        faq: Array.isArray(p.faq) ? p.faq : [],
        keyword: p.keyword,
      }, related.map(toSummary));
      break;
    }
    case "rss": {
      const rows = await db.select(summaryCols).from(posts).where(published).orderBy(desc(posts.publishedAt)).limit(20);
      body = renderRss(blogCtx, rows.map(toSummary));
      ct = "application/rss+xml; charset=utf-8";
      break;
    }
    case "sitemap": {
      const rows = await db.select(summaryCols).from(posts).where(published).orderBy(desc(posts.publishedAt)).limit(5000);
      body = renderSitemap(blogCtx, rows.map(toSummary));
      ct = "application/xml; charset=utf-8";
      break;
    }
    case "robots":
      body = renderRobots(blogCtx);
      ct = "text/plain; charset=utf-8";
      break;
    default:
      return respond(renderNotFound(blogCtx), 404, HTML, method, false);
  }

  const meta: PageMeta = { ct, postId };
  ctx.waitUntil(env.CACHE.put(key, body, { expirationTtl: PAGE_TTL_SECONDS, metadata: meta }).catch(() => {}));
  if (ct === HTML && method === "GET") recordView(env, ctx, { siteId: site.id, postId, request });
  return respond(body, 200, ct, method);
}
