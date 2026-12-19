// Pure URL helpers for the crawler (no Workers APIs, unit-tested in node).
import { assertPublicHttpUrl } from "../security/ssrf";

export class CrawlError extends Error {
  readonly code: "invalid_url" | "fetch_failed" | "too_little_content";
  constructor(code: CrawlError["code"], message: string) {
    super(message);
    this.name = "CrawlError";
    this.code = code;
  }
}

/** Turns "Example.com/", "www.example.com", "http://example.com/path" into a homepage URL + domain label. */
export function normalizeSiteUrl(raw: string): { url: URL; domain: string } {
  let s = raw.trim();
  if (!s || s.length > 300 || /\s/.test(s)) throw new CrawlError("invalid_url", "Invalid URL");
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `https://${s}`;
  let url: URL;
  try {
    url = new URL(s);
  } catch {
    throw new CrawlError("invalid_url", "Invalid URL");
  }
  url = assertPublicHttpUrl(url); // throws SsrfError
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host.includes(".")) throw new CrawlError("invalid_url", "Invalid URL");
  const home = new URL(`${url.protocol}//${url.host}/`);
  return { url: home, domain: stripWww(host) };
}

export function stripWww(host: string): string {
  return host.toLowerCase().replace(/^www\./, "");
}

export function sameSite(a: URL, b: URL): boolean {
  return stripWww(a.hostname) === stripWww(b.hostname);
}

const SKIP_EXT = /\.(jpe?g|png|gif|webp|avif|svg|ico|pdf|zip|gz|rar|mp4|mp3|webm|mov|css|js|json|xml|txt|rss|atom|woff2?|ttf|eot|csv|xlsx?|docx?|pptx?)$/i;
const SKIP_PATH =
  /(^|\/)(wp-admin|wp-login|wp-json|admin|login|log-in|signin|sign-in|signup|sign-up|register|account|my-account|cart|basket|checkout|logout|search|feed|cdn-cgi|tag|tags|author|page\/\d+|privacy|terms|cookie|legal)(\/|$)/i;

/** Resolves an href against `base`, keeps it only if same-site http(s) HTML-ish page. Returns canonical URL string. */
export function canonicalPageUrl(href: string, base: URL): string | null {
  const h = href.trim();
  if (!h || h.startsWith("#") || /^(mailto|tel|javascript|data|sms|whatsapp):/i.test(h)) return null;
  let u: URL;
  try {
    u = new URL(h, base);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (!sameSite(u, base)) return null;
  if (SKIP_EXT.test(u.pathname) || SKIP_PATH.test(u.pathname)) return null;
  u.hash = "";
  u.search = "";
  // Always fetch from the homepage origin (handles www vs apex, http vs https).
  const out = new URL(u.pathname.replace(/\/{2,}/g, "/"), base.origin);
  if (out.pathname.length > 1 && out.pathname.endsWith("/")) out.pathname = out.pathname.slice(0, -1);
  return out.toString();
}

const PRIORITY = ["about", "pricing", "services", "products", "shop", "blog", "features", "solutions", "product", "service", "store", "menu", "collections", "who-we-are", "our-story", "plans", "how-it-works"];

/** Lower is better. Priority slugs first, then short shallow paths. */
export function scorePath(pathname: string): number {
  const segs = pathname.split("/").filter(Boolean);
  const first = (segs[0] ?? "").toLowerCase();
  const idx = PRIORITY.findIndex((p) => first === p || first.startsWith(`${p}-`) || first.endsWith(`-${p}`));
  const prio = idx === -1 ? 100 : idx;
  return prio * 1000 + segs.length * 100 + Math.min(pathname.length, 99);
}

/** Picks up to `max` pages, best score first, at most one per first path segment (variety over depth). */
export function pickPages(candidates: Iterable<string>, homepage: URL, max = 5): string[] {
  const seen = new Set<string>();
  const list: { url: string; path: string; score: number }[] = [];
  for (const c of candidates) {
    const canon = canonicalPageUrl(c, homepage);
    if (!canon || seen.has(canon)) continue;
    seen.add(canon);
    const path = new URL(canon).pathname;
    if (path === "/" || path === "") continue;
    list.push({ url: canon, path, score: scorePath(path) });
  }
  list.sort((a, b) => a.score - b.score);
  const out: string[] = [];
  const usedFirst = new Set<string>();
  for (const item of list) {
    const first = item.path.split("/").filter(Boolean)[0] ?? "";
    if (usedFirst.has(first)) continue;
    usedFirst.add(first);
    out.push(item.url);
    if (out.length >= max) return out;
  }
  // Not enough variety: fill with remaining best-scored pages.
  for (const item of list) {
    if (out.length >= max) break;
    if (!out.includes(item.url)) out.push(item.url);
  }
  return out;
}

/** Extracts <loc> URLs from a sitemap or sitemap index. */
export function parseSitemap(xml: string): { isIndex: boolean; locs: string[] } {
  const isIndex = /<sitemapindex[\s>]/i.test(xml);
  const locs: string[] = [];
  const re = /<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(xml)) && locs.length < 2000) locs.push(decodeEntities(m[1]));
  return { isIndex, locs };
}

/** "Sitemap:" lines from robots.txt. */
export function parseRobotsSitemaps(robots: string): string[] {
  return robots
    .split(/\r?\n/)
    .map((l) => l.match(/^\s*sitemap\s*:\s*(\S+)/i)?.[1])
    .filter((x): x is string => !!x)
    .slice(0, 5);
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", copy: "©", reg: "®", trade: "™" };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, ent: string) => {
    if (ent[0] === "#") {
      const code = ent[1] === "x" || ent[1] === "X" ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : all;
    }
    return ENTITIES[ent.toLowerCase()] ?? all;
  });
}

export function collapseWs(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}
