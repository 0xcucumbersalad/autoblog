// Owner: analytics agent. Pure helpers for recordView (no bindings, unit-tested in test/analytics).
import { isbot } from "isbot";

/** Reserved page_views_daily.postId holding per-site daily unique visitors (views stays 0 on it). */
export const SITE_TOTAL_POST_ID = "~site";

/** UTC calendar day "YYYY-MM-DD". */
export function dayKey(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

/** Day key `offset` days from `day` (negative = earlier). */
export function addDays(day: string, offset: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + offset);
  return dayKey(d);
}

type CfLike = { botManagement?: { verifiedBot?: boolean } ; country?: string } | undefined;

export function requestCf(request: Request): CfLike {
  return (request as unknown as { cf?: CfLike }).cf;
}

/** Crawlers, previews and monitoring: empty UA, known bot UA, or a verified bot per the edge. */
export function isBotRequest(request: Request): boolean {
  const ua = request.headers.get("user-agent") ?? "";
  if (!ua.trim()) return true;
  if (isbot(ua)) return true;
  return requestCf(request)?.botManagement?.verifiedBot === true;
}

/** Speculative loads that a person may never see. */
export function isPrefetch(request: Request): boolean {
  if (request.method === "HEAD") return true;
  const purpose = `${request.headers.get("sec-purpose") ?? ""} ${request.headers.get("purpose") ?? ""}`.toLowerCase();
  return purpose.includes("prefetch") || purpose.includes("prerender");
}

export function shouldSkip(request: Request): boolean {
  return request.method !== "GET" || isPrefetch(request) || isBotRequest(request);
}

const stripWww = (h: string) => h.replace(/^www\./, "");

function matchesDomain(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

const AI: [string, string][] = [
  ["chatgpt.com", "chatgpt"],
  ["chat.openai.com", "chatgpt"],
  ["perplexity.ai", "perplexity"],
  ["claude.ai", "claude"],
  ["gemini.google.com", "gemini"],
  ["bard.google.com", "gemini"],
  ["copilot.microsoft.com", "copilot"],
  ["copilot.cloud.microsoft", "copilot"],
];

const SOCIAL: [string, string][] = [
  ["t.co", "x"],
  ["x.com", "x"],
  ["twitter.com", "x"],
  ["facebook.com", "facebook"],
  ["fb.com", "facebook"],
  ["fb.me", "facebook"],
  ["linkedin.com", "linkedin"],
  ["lnkd.in", "linkedin"],
  ["reddit.com", "reddit"],
  ["news.ycombinator.com", "hackernews"],
];

/** google.com, google.co.uk, google.com.br ... (but not gemini.google.com, handled earlier). */
function searchEngine(host: string): string | null {
  const labels = host.split(".");
  const engines = ["google", "bing", "duckduckgo", "yahoo", "ecosia", "baidu", "yandex"] as const;
  for (const name of engines) {
    const i = labels.lastIndexOf(name);
    if (i === -1) continue;
    // Everything after the engine label must be a public suffix shaped like a TLD (com, co.uk, com.br, ru).
    const tail = labels.slice(i + 1);
    if (tail.length >= 1 && tail.length <= 2 && tail.every((l) => /^[a-z]{2,3}$/.test(l))) return name;
  }
  return null;
}

/**
 * Bucket a Referer into a traffic source.
 * Returns null for same-site navigation (not counted), "direct" for no/invalid referrer.
 */
export function referrerSource(referer: string | null | undefined, siteHosts: string[]): string | null {
  if (!referer) return "direct";
  let host: string;
  try {
    host = new URL(referer).hostname.toLowerCase();
  } catch {
    return "direct";
  }
  if (!host) return "direct";
  const bare = stripWww(host);
  if (siteHosts.some((h) => h && stripWww(h.toLowerCase()) === bare)) return null;
  for (const [domain, name] of AI) if (matchesDomain(bare, domain)) return `ai:${name}`;
  const engine = searchEngine(bare);
  if (engine) return `search:${engine}`;
  for (const [domain, name] of SOCIAL) if (matchesDomain(bare, domain)) return `social:${name}`;
  return bare.slice(0, 253);
}

/** Hosts that count as "this blog" for same-site referrer detection. */
export function siteHostsFor(request: Request): string[] {
  const hosts = [new URL(request.url).hostname];
  const fwd = request.headers.get("x-forwarded-host");
  if (fwd) hosts.push(fwd.split(",")[0]!.trim().split(":")[0]!);
  return hosts;
}

export function countryOf(request: Request): string {
  const c = requestCf(request)?.country;
  return typeof c === "string" && /^[A-Z0-9]{2}$/.test(c) ? c : "XX";
}
