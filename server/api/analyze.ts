// Owner: analyze-ai agent. POST /api/analyze — public site scan (anonymous funnel).
import { APICallError, NoObjectGeneratedError, RetryError } from "ai";
import { Hono } from "hono";
import { analyzeRequestSchema, type AnalyzeResponse } from "../../shared/analysis";
import { analyzeSite, getPlatformModel } from "../ai";
import { CrawlError, crawlSite, normalizeSiteUrl } from "../crawl";
import { isSsrfError } from "../security/ssrf";
import type { AppEnv } from "./types";

const DAY = 86_400;

type CachedAnalysis = Omit<AnalyzeResponse, "claimToken">;

const MSG = {
  badRequest: "Enter a website address, like example.com.",
  blocked: "That address can't be scanned.",
  unreachable: "We couldn't reach that site. Check the address and try again.",
  thin: "We couldn't read enough content on that site to analyze it.",
  rateLimited: "Too many scans from your network. Wait a minute and try again.",
  turnstile: "Verification failed. Refresh the page and try again.",
  model: "Our AI is busy right now. Try again in a minute.",
  unknown: "Something went wrong. Try again in a minute.",
} as const;

export const analyzeRoutes = new Hono<AppEnv>().post("/", async (c) => {
  const env = c.env;
  const body = await c.req.json().catch(() => null);
  const parsed = analyzeRequestSchema.safeParse(body);
  if (!parsed.success) return c.json({ error: MSG.badRequest }, 400);

  const ip = c.req.header("cf-connecting-ip") ?? "unknown";
  const { success } = await env.ANALYZE_LIMITER.limit({ key: `analyze:${ip}` });
  if (!success) return c.json({ error: MSG.rateLimited }, 429);

  // Turnstile is required whenever a secret is configured (rate limiting stays as a second gate).
  if (env.TURNSTILE_SECRET_KEY) {
    const token = parsed.data.turnstileToken;
    if (!token || !(await verifyTurnstile(env.TURNSTILE_SECRET_KEY, token, ip))) return c.json({ error: MSG.turnstile }, 403);
  }

  let domain: string;
  try {
    domain = normalizeSiteUrl(parsed.data.url).domain;
  } catch (e) {
    return isSsrfError(e) || e instanceof CrawlError ? c.json({ error: MSG.blocked }, 400) : c.json({ error: MSG.unknown }, 500);
  }

  try {
    const cacheKey = `analysis:${domain}`;
    let result = await env.CACHE.get<CachedAnalysis>(cacheKey, "json");
    if (!result) {
      const crawl = await crawlSite(env, parsed.data.url);
      const textChars = crawl.pages.reduce((n, p) => n + p.text.length, 0);
      if (textChars < 200) return c.json({ error: MSG.thin }, 422);
      const analysis = await analyzeSite(getPlatformModel(env), crawl);
      result = { domain: crawl.domain, pagesRead: crawl.pages.map((p) => p.path), analysis, brand: crawl.brand ?? null };
      await env.CACHE.put(cacheKey, JSON.stringify(result), { expirationTtl: DAY });
    }
    const claimToken = crypto.randomUUID();
    const response: AnalyzeResponse = { ...result, claimToken };
    await env.CACHE.put(`claim:${claimToken}`, JSON.stringify(response), { expirationTtl: DAY });
    return c.json(response);
  } catch (e) {
    const { status, error } = mapError(e);
    console.error("analyze failed", { domain, status, error: e instanceof Error ? `${e.name}: ${e.message}` : String(e) });
    return c.json({ error }, status);
  }
});

function mapError(e: unknown): { status: 400 | 422 | 500 | 502; error: string } {
  if (isSsrfError(e)) {
    if (e.code === "dns_failed" || e.code === "too_large") return { status: 422, error: MSG.unreachable };
    return { status: 400, error: MSG.blocked };
  }
  if (e instanceof CrawlError) {
    if (e.code === "invalid_url") return { status: 400, error: MSG.blocked };
    if (e.code === "too_little_content") return { status: 422, error: MSG.thin };
    return { status: 422, error: MSG.unreachable };
  }
  if (APICallError.isInstance(e) || NoObjectGeneratedError.isInstance(e) || RetryError.isInstance(e)) return { status: 502, error: MSG.model };
  if (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError")) return { status: 502, error: MSG.model };
  if (e instanceof Error && e.name === "ZodError") return { status: 502, error: MSG.model };
  return { status: 500, error: MSG.unknown };
}

async function verifyTurnstile(secret: string, token: string, ip: string): Promise<boolean> {
  try {
    const form = new FormData();
    form.append("secret", secret);
    form.append("response", token);
    if (ip !== "unknown") form.append("remoteip", ip);
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form, signal: AbortSignal.timeout(5000) });
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch {
    return false;
  }
}
