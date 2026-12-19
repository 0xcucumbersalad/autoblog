// Owner: analyze-ai agent. Site crawler: homepage + sitemap + up to 5 more same-site pages.
import type { SitePage } from "../ai";
import type { DetectedBrand } from "../../shared/theme";
import { BRAND_BUDGET_MS, detectBrand, type RenderedBrandSnapshot } from "./brand";
import { isSsrfError, safeFetchDetailed } from "../security/ssrf";
import { composePageText, contentLength, extractFromHtml, type ExtractedPage } from "./extract";
import { renderPage } from "./render";
import { CrawlError, canonicalPageUrl, collapseWs, normalizeSiteUrl, parseRobotsSitemaps, parseSitemap, pickPages, sameSite } from "./urls";

export { CrawlError, normalizeSiteUrl } from "./urls";

const USER_AGENT = "Mozilla/5.0 (compatible; AutoBlogBot/1.0; +https://autoblog.app/bot)";
const TOTAL_BUDGET_MS = 20_000;
const SPA_THRESHOLD = 400;
const MAX_EXTRA_PAGES = 5;
const PAGE_TEXT_CHARS = 4000;

export interface CrawlResult {
  domain: string;
  pages: SitePage[];
  /** Brand detected from the homepage; null when detection failed or timed out (never fails the crawl). */
  brand: DetectedBrand | null;
}

/** Crawls a site for analysis. Throws SsrfError (blocked address) or CrawlError (bad input / unreachable). */
export async function crawlSite(env: Env, rawUrl: string): Promise<CrawlResult> {
  const deadline = Date.now() + TOTAL_BUDGET_MS;
  const remaining = () => deadline - Date.now();
  const { url: start, domain } = normalizeSiteUrl(rawUrl);

  // 1. Homepage (plain fetch, then browser if it's an SPA shell or blocks us).
  let home: URL = start;
  let extracted: ExtractedPage | null = null;
  let status = 0;
  let unresolvable = false;
  let homeHtml: string | null = null;
  let renderedBrand: RenderedBrandSnapshot | null = null;
  try {
    const r = await fetchHtml(start, Math.min(10_000, remaining()), true);
    home = new URL("/", r.url);
    status = r.status;
    extracted = r.page;
    homeHtml = r.status < 400 ? r.html : null;
  } catch (e) {
    if (isSsrfError(e) && e.code !== "dns_failed" && e.code !== "too_large") throw e;
    unresolvable = isSsrfError(e) && e.code === "dns_failed";
  }

  let homepage: SitePage | null = null;
  let homeLinks: string[] = extracted?.links ?? [];
  if (extracted && status < 400 && contentLength(extracted) >= SPA_THRESHOLD) {
    homepage = toSitePage("/", extracted);
  } else if (!unresolvable && remaining() > 8_000) {
    try {
      const rendered = await renderPage(env, home.toString(), Math.min(15_000, remaining() - 3_000));
      const text = collapseLines(rendered.text);
      if (text.length >= 80) {
        homepage = {
          path: "/",
          title: collapseWs(rendered.title) || domain,
          text: composePageText({ description: collapseWs(rendered.description), headings: [], blocks: [text] }, PAGE_TEXT_CHARS),
        };
        homeLinks = homeLinks.concat(rendered.links);
      }
      renderedBrand = rendered.brand;
    } catch (e) {
      if (isSsrfError(e) && e.code !== "dns_failed") throw e;
      console.warn("crawl: browser render failed", e instanceof Error ? e.message : String(e));
    }
  }
  if (!homepage && extracted && status < 400 && contentLength(extracted) > 0) homepage = toSitePage("/", extracted);
  if (!homepage) throw new CrawlError("fetch_failed", "Could not fetch the homepage");

  // Brand detection runs alongside steps 2–3 with its own budget; it never throws or fails the crawl.
  const brandPromise = withTimeout(
    detectBrand(env, home, homeHtml, renderedBrand).catch(() => null),
    Math.min(BRAND_BUDGET_MS + 500, Math.max(0, remaining())),
  );

  // 2. Candidate URLs: homepage links + sitemap(s).
  const candidates = new Set<string>();
  for (const href of homeLinks) {
    const c = canonicalPageUrl(href, home);
    if (c) candidates.add(c);
  }
  if (remaining() > 6_000) {
    for (const loc of await sitemapUrls(home, Math.min(5_000, remaining() - 4_000))) candidates.add(loc);
  }

  // 3. Up to 5 more pages, fetched in parallel within the remaining budget.
  const picks = pickPages(candidates, home, MAX_EXTRA_PAGES);
  const pages: SitePage[] = [homepage];
  if (picks.length && remaining() > 2_000) {
    const perPage = Math.min(8_000, remaining() - 500);
    const results = await Promise.allSettled(picks.map((p) => fetchHtml(new URL(p), perPage)));
    const seenPaths = new Set(["/"]);
    results.forEach((r) => {
      if (r.status !== "fulfilled" || r.value.status >= 400) return;
      const finalUrl = r.value.url;
      if (!sameSite(finalUrl, home)) return;
      const path = finalUrl.pathname.replace(/\/$/, "") || "/";
      if (seenPaths.has(path) || contentLength(r.value.page) < 80) return;
      seenPaths.add(path);
      pages.push(toSitePage(path, r.value.page));
    });
  }

  return { domain, pages, brand: await brandPromise };
}

function withTimeout<T>(p: Promise<T | null>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const t = new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), ms)));
  return Promise.race([p, t]).finally(() => clearTimeout(timer));
}

async function fetchHtml(url: URL, timeoutMs: number, keepHtml = false): Promise<{ url: URL; status: number; page: ExtractedPage; html: string | null }> {
  if (timeoutMs <= 0) throw new CrawlError("fetch_failed", "Crawl budget exhausted");
  const { response, url: finalUrl } = await safeFetchDetailed(url, {
    timeoutMs,
    maxBytes: 2 * 1024 * 1024,
    onLimit: "truncate",
    headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5" },
  });
  const type = response.headers.get("content-type") ?? "";
  if (type && !/html|xml/i.test(type)) {
    await response.body?.cancel();
    return { url: finalUrl, status: response.status, page: { title: "", description: "", headings: [], blocks: [], links: [] }, html: null };
  }
  if (!keepHtml) return { url: finalUrl, status: response.status, page: await extractFromHtml(response), html: null };
  // Homepage: keep the HTML string (already capped at maxBytes by safeFetch) for brand detection.
  const html = await response.text();
  const page = await extractFromHtml(new Response(html, { headers: { "content-type": "text/html; charset=utf-8" } }));
  return { url: finalUrl, status: response.status, page, html };
}

async function fetchText(url: URL, timeoutMs: number, maxBytes: number): Promise<string | null> {
  try {
    const { response, url: finalUrl } = await safeFetchDetailed(url, { timeoutMs, maxBytes, onLimit: "truncate", headers: { "user-agent": USER_AGENT } });
    if (!response.ok || !sameSite(finalUrl, url)) return null;
    return await response.text();
  } catch {
    return null;
  }
}

/** Same-site page URLs from robots.txt Sitemap: lines and /sitemap.xml (one level of sitemap index). */
async function sitemapUrls(home: URL, budgetMs: number): Promise<string[]> {
  const stop = Date.now() + budgetMs;
  const left = () => Math.max(0, stop - Date.now());
  const robots = await fetchText(new URL("/robots.txt", home), Math.min(3_000, left()), 256 * 1024);
  const sitemaps = new Set<string>();
  for (const s of robots ? parseRobotsSitemaps(robots) : []) {
    try {
      const u = new URL(s, home);
      if (sameSite(u, home)) sitemaps.add(u.toString());
    } catch {
      /* ignore */
    }
  }
  sitemaps.add(new URL("/sitemap.xml", home).toString());

  const pages: string[] = [];
  const queue = [...sitemaps].slice(0, 3);
  let fetched = 0;
  while (queue.length && fetched < 4 && left() > 500) {
    const xml = await fetchText(new URL(queue.shift()!), Math.min(3_000, left()), 1024 * 1024);
    fetched++;
    if (!xml) continue;
    const { isIndex, locs } = parseSitemap(xml);
    if (isIndex) {
      // Prefer page/product sitemaps over post/tag/image ones.
      const ranked = locs.sort((a, b) => rankChildSitemap(a) - rankChildSitemap(b));
      queue.push(...ranked.slice(0, 2));
    } else {
      pages.push(...locs.slice(0, 500));
      if (pages.length >= 200) break;
    }
  }
  return pages;
}

function rankChildSitemap(u: string): number {
  if (/page/i.test(u)) return 0;
  if (/product|service|collection/i.test(u)) return 1;
  if (/post|blog|article/i.test(u)) return 2;
  if (/tag|category|author|image|video/i.test(u)) return 9;
  return 5;
}

function toSitePage(path: string, p: ExtractedPage): SitePage {
  return { path, title: p.title || p.headings[0] || path, text: composePageText(p, PAGE_TEXT_CHARS) };
}

function collapseLines(s: string): string {
  return s
    .split(/\n+/)
    .map((l) => collapseWs(l))
    .filter(Boolean)
    .join("\n");
}
