// Owner: appearance-ui agent. Blog appearance persistence + brand re-detection.
// Every function takes orgId from the caller's session and checks the site belongs to that org.
import { and, desc, eq, sql } from "drizzle-orm";
import type { BlogTheme, DetectedBrand, SiteTheme, ThemeOverrides } from "../../shared/theme";
import { purgeSiteCache } from "../blog/cache";
import { renderPreviewHtml, type PreviewInput } from "../blog/preview";
import { detectBrand } from "../crawl/brand";
import { schema, type Db } from "../db";
import { safeFetch } from "../security/ssrf";
import { HttpError, getOrg, getOwnedSite, planFor, type Site } from "../sites";
import { friendlyThemeError, resolveTheme, validateOverrides } from "./engine";

export const REDETECT_COOLDOWN_SECONDS = 120;
export const redetectKey = (siteId: string) => `redetect:${siteId}`;
const FETCH_TIMEOUT_MS = 10_000;
const FETCH_MAX_BYTES = 2 * 1024 * 1024;

/** Stored JSON -> well-formed SiteTheme (themeJson may be null on older sites). */
export function normalizeSiteTheme(raw: unknown): SiteTheme {
  if (!raw || typeof raw !== "object") return { detected: null, overrides: {} };
  const r = raw as Partial<SiteTheme>;
  return {
    detected: r.detected && typeof r.detected === "object" ? r.detected : null,
    overrides: r.overrides && typeof r.overrides === "object" ? r.overrides : {},
  };
}

/** "https://www.acme.com/x" | "acme.com" -> "www.acme.com". */
export function hostOf(domain: string): string {
  return domain
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/[/?#].*$/, "")
    .toLowerCase();
}

export function homeUrlFor(site: Pick<Site, "domain">): URL {
  return new URL(`https://${hostOf(site.domain)}/`);
}

export interface SiteThemeView {
  site: Site;
  theme: SiteTheme;
  resolved: BlogTheme;
}

export async function getSiteTheme(db: Db, orgId: string, siteId: string): Promise<SiteThemeView> {
  const site = await getOwnedSite(db, orgId, siteId);
  const theme = normalizeSiteTheme(site.themeJson);
  return { site, theme, resolved: resolveTheme(theme, site.blogTitle) };
}

async function writeTheme(env: Env, db: Db, siteId: string, theme: SiteTheme): Promise<void> {
  await db.update(schema.sites).set({ themeJson: theme }).where(eq(schema.sites.id, siteId));
  await purgeSiteCache(env, siteId);
}

/** Validates and stores owner overrides (replaces the previous overrides), keeping the detected brand. */
export async function saveOverrides(env: Env, db: Db, orgId: string, siteId: string, input: unknown): Promise<SiteThemeView> {
  const site = await getOwnedSite(db, orgId, siteId);
  const result = validateOverrides(input);
  if (!result.ok) throw new HttpError(422, friendlyThemeError(result.error));
  const theme: SiteTheme = { detected: normalizeSiteTheme(site.themeJson).detected, overrides: result.value };
  await writeTheme(env, db, site.id, theme);
  return { site: { ...site, themeJson: theme }, theme, resolved: resolveTheme(theme, site.blogTitle) };
}

export async function resetOverrides(env: Env, db: Db, orgId: string, siteId: string): Promise<SiteThemeView> {
  const site = await getOwnedSite(db, orgId, siteId);
  const theme: SiteTheme = { detected: normalizeSiteTheme(site.themeJson).detected, overrides: {} };
  await writeTheme(env, db, site.id, theme);
  return { site: { ...site, themeJson: theme }, theme, resolved: resolveTheme(theme, site.blogTitle) };
}

export interface RedetectDeps {
  /** Fetches the homepage HTML; null when it can't be read. Defaults to safeFetch (SSRF-guarded). */
  fetchHtml?: (url: URL) => Promise<string | null>;
  detect?: (env: Env, homeUrl: URL, html: string | null) => Promise<DetectedBrand | null>;
  now?: () => number;
}

export async function fetchHomepageHtml(url: URL): Promise<string | null> {
  try {
    const res = await safeFetch(url, {
      timeoutMs: FETCH_TIMEOUT_MS,
      maxBytes: FETCH_MAX_BYTES,
      headers: { accept: "text/html,application/xhtml+xml" },
    });
    if (!res.ok) return null;
    const ct = res.headers.get("content-type") ?? "";
    if (ct && !/html|xml/i.test(ct)) return null;
    return await res.text();
  } catch {
    return null;
  }
}

/** Seconds left before the site can be re-detected again (0 when allowed). */
export function cooldownLeft(lastMs: number | null, now: number, cooldownSeconds = REDETECT_COOLDOWN_SECONDS): number {
  if (lastMs == null || !Number.isFinite(lastMs)) return 0;
  return Math.max(0, Math.ceil((lastMs + cooldownSeconds * 1000 - now) / 1000));
}

/** Re-reads the homepage and refreshes `detected` (overrides kept). Throttled to once per 2 minutes per site. */
export async function redetectBrand(env: Env, db: Db, orgId: string, siteId: string, deps: RedetectDeps = {}): Promise<SiteThemeView> {
  const site = await getOwnedSite(db, orgId, siteId);
  const now = (deps.now ?? Date.now)();
  const key = redetectKey(site.id);
  const last = await env.CACHE.get(key);
  const wait = cooldownLeft(last ? Number(last) : null, now);
  if (wait > 0) throw new HttpError(409, `You just checked your site. Try again in ${wait} seconds.`);
  await env.CACHE.put(key, String(now), { expirationTtl: REDETECT_COOLDOWN_SECONDS });

  const homeUrl = homeUrlFor(site);
  const html = await (deps.fetchHtml ?? fetchHomepageHtml)(homeUrl);
  const detected = await (deps.detect ?? detectBrand)(env, homeUrl, html);
  if (!detected) {
    throw new HttpError(
      502,
      html == null ? `We couldn't load ${homeUrl.hostname}. Check that the site is online and try again.` : "We couldn't find a logo, colors or fonts on your homepage.",
    );
  }
  const theme: SiteTheme = { detected, overrides: normalizeSiteTheme(site.themeJson).overrides };
  await writeTheme(env, db, site.id, theme);
  return { site: { ...site, themeJson: theme }, theme, resolved: resolveTheme(theme, site.blogTitle) };
}

/** Titles + excerpts of the site's latest published posts, for the preview. */
export async function latestPublishedPosts(db: Db, siteId: string, limit = 2): Promise<Array<{ title: string; description: string }>> {
  return db
    .select({ title: schema.posts.title, description: schema.posts.description })
    .from(schema.posts)
    .where(and(eq(schema.posts.siteId, siteId), eq(schema.posts.status, "published")))
    .orderBy(desc(schema.posts.publishedAt))
    .limit(limit);
}

export type PreviewPage = PreviewInput["page"];
export const PREVIEW_POST_LIMIT = 6;

export function parsePreviewPage(v: unknown): PreviewPage {
  return v === "post" ? "post" : "index";
}

const minutesFromChars = (chars: number) => Math.max(1, Math.round(chars / 6 / 220));

/** Latest published posts in the shape the blog preview renders. */
export async function previewPosts(db: Db, siteId: string, limit = PREVIEW_POST_LIMIT): Promise<PreviewInput["posts"]> {
  const rows = await db
    .select({
      slug: schema.posts.slug,
      title: schema.posts.title,
      description: schema.posts.description,
      publishedAt: schema.posts.publishedAt,
      chars: sql<number>`length(${schema.posts.markdown})`,
    })
    .from(schema.posts)
    .where(and(eq(schema.posts.siteId, siteId), eq(schema.posts.status, "published")))
    .orderBy(desc(schema.posts.publishedAt))
    .limit(limit);
  return rows.map((r) => ({
    slug: r.slug,
    title: r.title,
    description: r.description,
    publishedAt: r.publishedAt ? new Date(r.publishedAt).toISOString() : null,
    readingMinutes: minutesFromChars(Number(r.chars) || 0),
  }));
}

/**
 * Renders the real blog (home or a post page) with unsaved overrides, for the dashboard preview iframe.
 * Ownership enforced; invalid overrides -> 422 with a friendly message. Nothing is saved.
 */
export async function previewHtml(env: Env, db: Db, orgId: string, siteId: string, overridesInput: unknown, page: unknown): Promise<string> {
  void env;
  const site = await getOwnedSite(db, orgId, siteId);
  const result = validateOverrides(overridesInput);
  if (!result.ok) throw new HttpError(422, friendlyThemeError(result.error));
  const theme: SiteTheme = { detected: normalizeSiteTheme(site.themeJson).detected, overrides: result.value };
  const [posts, org] = await Promise.all([previewPosts(db, site.id), getOrg(db, orgId)]);
  return renderPreviewHtml({
    theme: resolveTheme(theme, site.blogTitle),
    blogTitle: site.blogTitle,
    siteDomain: site.domain,
    siteSlug: site.slug,
    showBadge: planFor(org).showBadge,
    posts,
    page: parsePreviewPage(page),
  });
}

/** Public blog URL: an active custom domain if there is one, else the default subdomain. */
export async function blogUrlFor(env: Env, db: Db, site: Pick<Site, "id" | "slug">): Promise<string> {
  const active = await db
    .select({ hostname: schema.domains.hostname, mode: schema.domains.mode })
    .from(schema.domains)
    .where(and(eq(schema.domains.siteId, site.id), eq(schema.domains.status, "active")))
    .limit(1);
  const d = active[0];
  if (d) return `https://${d.hostname}${d.mode === "path" ? "/blog" : ""}`;
  return `https://${site.slug}.${env.BLOG_ROOT_DOMAIN}`;
}

export type { ThemeOverrides };
