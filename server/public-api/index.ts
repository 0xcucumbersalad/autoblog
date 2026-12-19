// Owner: public-api agent. Public read-only Content API mounted at /api/v1 (contract: docs-api-contract.md).
import { Hono, type Context } from "hono";
import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../api/types";
import { getDb } from "../db";
import { extractApiKey, hashApiKey, originAllowed, resolveApiKey, sha256Hex, touchApiKey, type ResolvedKey } from "./keys";
import { SLUG_RE, getPublishedPost, listPublishedPosts, loadSiteRecord, serializePost, serializePostSummary, serializeSite } from "./serialize";

export { apiKeyCacheKey, hashApiKey, isValidApiKeyFormat, parseAllowedOrigins } from "./keys";
export { serializePost, serializePostSummary, serializeSite } from "./serialize";

export type PublicApiEnv = {
  Bindings: Env;
  Variables: AppEnv["Variables"] & { apiKey: ResolvedKey };
};
type C = Context<PublicApiEnv>;

export type ApiErrorCode = "invalid_request" | "unauthorized" | "forbidden_origin" | "not_found" | "rate_limited" | "internal";
const STATUS: Record<ApiErrorCode, 400 | 401 | 403 | 404 | 429 | 500> = {
  invalid_request: 400,
  unauthorized: 401,
  forbidden_origin: 403,
  not_found: 404,
  rate_limited: 429,
  internal: 500,
};

export const CORS_METHODS = "GET, OPTIONS";
export const CORS_HEADERS = "Authorization, Content-Type";
export const CACHE_CONTROL = "public, max-age=60";
export const DEFAULT_LIMIT = 10;
export const MAX_LIMIT = 50;
const MAX_PAGE = 10_000;

/** executionCtx throws when absent (tests, some callers). */
function ctxOf(c: C): { waitUntil(p: Promise<unknown>): void } | null {
  try {
    return c.executionCtx;
  } catch {
    return null;
  }
}

/** Adds CORS headers when the request has an Origin the key (if known) allows. */
function applyCors(headers: Headers, origin: string | undefined, allowed: string[] | null): void {
  headers.append("Vary", "Origin");
  if (!origin) return;
  if (allowed && !originAllowed(origin, allowed)) return;
  headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Access-Control-Expose-Headers", "ETag, Retry-After");
}

function errorResponse(c: C, code: ApiErrorCode, message: string, extra?: Record<string, string>): Response {
  const headers = new Headers({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extra });
  // forbidden_origin: no ACAO (the origin is exactly what's not allowed).
  if (code !== "forbidden_origin") applyCors(headers, c.req.header("Origin"), c.get("apiKey")?.allowedOrigins ?? null);
  return new Response(JSON.stringify({ error: { code, message } }), { status: STATUS[code], headers });
}

/** `If-None-Match` matches the ETag (handles lists, weak prefix and `*`). */
export function etagMatches(ifNoneMatch: string | undefined | null, etag: string): boolean {
  if (!ifNoneMatch) return false;
  const bare = etag.replace(/^W\//, "");
  return ifNoneMatch.split(",").some((t) => {
    const v = t.trim();
    return v === "*" || v.replace(/^W\//, "") === bare;
  });
}

export async function etagFor(body: string): Promise<string> {
  return `"${(await sha256Hex(body)).slice(0, 32)}"`;
}

/** JSON 200 with ETag + Cache-Control + CORS; 304 when If-None-Match matches. */
async function ok(c: C, payload: unknown): Promise<Response> {
  const body = JSON.stringify(payload);
  const etag = await etagFor(body);
  const headers = new Headers({ ETag: etag, "Cache-Control": CACHE_CONTROL });
  applyCors(headers, c.req.header("Origin"), c.get("apiKey")?.allowedOrigins ?? null);
  if (etagMatches(c.req.header("If-None-Match"), etag)) return new Response(null, { status: 304, headers });
  headers.set("Content-Type", "application/json; charset=utf-8");
  return new Response(c.req.method === "HEAD" ? null : body, { status: 200, headers });
}

/**
 * Preflight. Browsers don't send Authorization on OPTIONS, so the origin list can only be checked when the
 * key is in the query string; otherwise we echo the Origin and enforce on the real request.
 */
const preflight = createMiddleware<PublicApiEnv>(async (c, next) => {
  if (c.req.method !== "OPTIONS") return next();
  const origin = c.req.header("Origin");
  let allowed: string[] | null = null;
  const qk = extractApiKey(null, c.req.query("key"));
  if (qk) {
    try {
      const k = await resolveApiKey(c.env, ctxOf(c), await hashApiKey(qk));
      if (k) allowed = k.allowedOrigins;
    } catch {
      // lookup failure: fall back to echo; the GET is still enforced
    }
  }
  const headers = new Headers({ "Access-Control-Allow-Methods": CORS_METHODS, "Access-Control-Allow-Headers": CORS_HEADERS, "Access-Control-Max-Age": "600" });
  applyCors(headers, origin, allowed);
  return new Response(null, { status: 204, headers });
});

/** Key auth -> origin rule -> per-key rate limit. */
const requireApiKey = createMiddleware<PublicApiEnv>(async (c, next) => {
  const raw = extractApiKey(c.req.header("Authorization"), c.req.query("key"));
  if (raw === null) return errorResponse(c, "unauthorized", "Missing API key. Send Authorization: Bearer ab_pk_... or ?key=ab_pk_...");
  if (raw === "") return errorResponse(c, "unauthorized", "Invalid API key.");
  const key = await resolveApiKey(c.env, ctxOf(c), await hashApiKey(raw));
  if (!key) return errorResponse(c, "unauthorized", "Invalid or revoked API key.");
  c.set("apiKey", key);

  if (!originAllowed(c.req.header("Origin"), key.allowedOrigins)) {
    return errorResponse(c, "forbidden_origin", "This API key is not allowed from this origin.");
  }

  try {
    const { success } = await c.env.API_LIMITER.limit({ key: key.keyId });
    if (!success) return errorResponse(c, "rate_limited", "Rate limit exceeded (120 requests/minute per key).", { "Retry-After": "60" });
  } catch (e) {
    console.error("public-api: rate limiter unavailable", e instanceof Error ? e.message : "error"); // fail open
  }

  touchApiKey(c.env, ctxOf(c), key);
  return next();
});

/** Strict positive integer parse; undefined/"" -> fallback; anything else invalid -> null. */
export function parseIntParam(v: string | undefined, fallback: number, min: number, max: number): number | null {
  if (v === undefined || v === "") return fallback;
  if (!/^\d{1,6}$/.test(v)) return null;
  const n = Number(v);
  return n >= min && n <= max ? n : null;
}

export const publicApi = new Hono<PublicApiEnv>()
  .use(preflight)
  .get("/site", requireApiKey, async (c) => {
    const site = await loadSiteRecord(getDb(c.env), c.env, c.get("apiKey").siteId);
    if (!site) return errorResponse(c, "not_found", "Site not found.");
    return ok(c, { data: serializeSite(site) });
  })
  .get("/posts", requireApiKey, async (c) => {
    const page = parseIntParam(c.req.query("page"), 1, 1, MAX_PAGE);
    if (page === null) return errorResponse(c, "invalid_request", `page must be an integer between 1 and ${MAX_PAGE}.`);
    const limit = parseIntParam(c.req.query("limit"), DEFAULT_LIMIT, 1, MAX_LIMIT);
    if (limit === null) return errorResponse(c, "invalid_request", `limit must be an integer between 1 and ${MAX_LIMIT}.`);
    const db = getDb(c.env);
    const siteId = c.get("apiKey").siteId;
    const [site, { rows, total }] = await Promise.all([loadSiteRecord(db, c.env, siteId), listPublishedPosts(db, siteId, page, limit)]);
    if (!site) return errorResponse(c, "not_found", "Site not found.");
    return ok(c, { data: rows.map((r) => serializePostSummary(r, site.blogUrl)), page, limit, total, hasMore: page * limit < total });
  })
  .get("/posts/:slug", requireApiKey, async (c) => {
    const slug = c.req.param("slug");
    if (!SLUG_RE.test(slug)) return errorResponse(c, "not_found", "Post not found.");
    const db = getDb(c.env);
    const siteId = c.get("apiKey").siteId;
    const [site, post] = await Promise.all([loadSiteRecord(db, c.env, siteId), getPublishedPost(db, siteId, slug)]);
    if (!site || !post) return errorResponse(c, "not_found", "Post not found.");
    return ok(c, { data: serializePost(post, site.blogUrl) });
  })
  .all("*", (c) => errorResponse(c, "not_found", "Not found."));

publicApi.onError((err, c) => {
  console.error("public-api error", err instanceof Error ? err.message : "error");
  return errorResponse(c as C, "internal", "Internal error.");
});
