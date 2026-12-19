// Owner: public-api agent. API key parsing, hashing, lookup (KV-cached) and origin rules for /api/v1.
import { and, eq, isNull, lt, or } from "drizzle-orm";
import { getDb } from "../db";
import { apiKeys, sites } from "../db/schema";

/** `ab_pk_` + 32 base62 chars (docs-api-contract.md). */
export const API_KEY_RE = /^ab_pk_[A-Za-z0-9]{32}$/;
export const API_KEY_CACHE_TTL_SECONDS = 60;
export const LAST_USED_INTERVAL_MS = 10 * 60 * 1000;

/** KV key holding the cached hash -> key lookup. The integrations agent deletes it on revoke. */
export const apiKeyCacheKey = (hash: string) => `apikey:${hash}`;

export function isValidApiKeyFormat(key: unknown): key is string {
  return typeof key === "string" && API_KEY_RE.test(key);
}

/**
 * Pulls the key from `Authorization: Bearer ...` (preferred) or `?key=`. Returns null when neither is
 * present, "" when something is present but malformed (so callers can tell missing from invalid).
 */
export function extractApiKey(authorization: string | undefined | null, queryKey: string | undefined | null): string | null {
  if (authorization != null && authorization !== "") {
    const m = /^Bearer\s+(\S+)\s*$/i.exec(authorization);
    return m && isValidApiKeyFormat(m[1]) ? m[1] : "";
  }
  if (queryKey != null && queryKey !== "") return isValidApiKeyFormat(queryKey) ? queryKey : "";
  return null;
}

export async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Hash stored in api_keys.key_hash (SHA-256 hex of the full key). */
export const hashApiKey = (key: string) => sha256Hex(key);

/** Normalizes an origin for comparison: lowercase scheme://host[:port], no path / trailing slash. */
export function normalizeOrigin(value: string): string | null {
  const v = value.trim();
  if (!v) return null;
  if (v === "*") return "*";
  try {
    const u = new URL(v);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.origin.toLowerCase();
  } catch {
    return null;
  }
}

/** api_keys.allowed_origins (comma-separated) -> normalized list. Empty list = any origin. */
export function parseAllowedOrigins(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const out = new Set<string>();
  for (const part of raw.split(/[,\s]+/)) {
    const o = normalizeOrigin(part);
    if (o) out.add(o);
  }
  return out.has("*") ? [] : [...out];
}

/**
 * Origin rule: no Origin header (server-to-server) is always allowed; otherwise allowed when the key has
 * no list or the origin is in it.
 */
export function originAllowed(origin: string | null | undefined, allowed: string[]): boolean {
  if (!origin) return true;
  if (allowed.length === 0) return true;
  const o = normalizeOrigin(origin);
  return o !== null && o !== "*" && allowed.includes(o);
}

export interface ResolvedKey {
  keyId: string;
  siteId: string;
  allowedOrigins: string[];
  /** ms epoch of lastUsedAt as of the DB read (null = never). Used to throttle lastUsedAt writes. */
  lastUsedAt: number | null;
}

type Ctx = { waitUntil(p: Promise<unknown>): void };

/** Looks up a (format-valid) key by hash: KV (60s) then D1. Null when unknown, revoked, or the site is not active. */
export async function resolveApiKey(env: Env, ctx: Ctx | null, hash: string): Promise<ResolvedKey | null> {
  const cacheKey = apiKeyCacheKey(hash);
  try {
    const hit = await env.CACHE.get(cacheKey);
    if (hit) {
      const v = JSON.parse(hit) as ResolvedKey;
      if (v && typeof v.keyId === "string" && typeof v.siteId === "string" && Array.isArray(v.allowedOrigins)) return v;
    }
  } catch {
    // cache miss / bad entry: fall through to D1
  }
  const [row] = await getDb(env)
    .select({ keyId: apiKeys.id, siteId: apiKeys.siteId, allowedOrigins: apiKeys.allowedOrigins, lastUsedAt: apiKeys.lastUsedAt })
    .from(apiKeys)
    .innerJoin(sites, eq(sites.id, apiKeys.siteId))
    .where(and(eq(apiKeys.keyHash, hash), isNull(apiKeys.revokedAt), eq(sites.status, "active")))
    .limit(1);
  if (!row) return null;
  const v: ResolvedKey = {
    keyId: row.keyId,
    siteId: row.siteId,
    allowedOrigins: parseAllowedOrigins(row.allowedOrigins),
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.getTime() : null,
  };
  const put = env.CACHE.put(cacheKey, JSON.stringify(v), { expirationTtl: API_KEY_CACHE_TTL_SECONDS }).catch(() => {});
  if (ctx) ctx.waitUntil(put);
  else await put;
  return v;
}

/** Per-isolate memo so a cached lookup doesn't trigger a write on every request. */
const lastTouched = new Map<string, number>();

/** Updates api_keys.last_used_at at most once per 10 minutes per key (conditional UPDATE, in waitUntil). */
export function touchApiKey(env: Env, ctx: Ctx | null, key: ResolvedKey, now = Date.now()): boolean {
  const cutoff = now - LAST_USED_INTERVAL_MS;
  if (key.lastUsedAt !== null && key.lastUsedAt > cutoff) return false;
  const memo = lastTouched.get(key.keyId);
  if (memo !== undefined && memo > cutoff) return false;
  lastTouched.set(key.keyId, now);
  if (lastTouched.size > 5000) lastTouched.clear();
  const p = getDb(env)
    .update(apiKeys)
    .set({ lastUsedAt: new Date(now) })
    .where(and(eq(apiKeys.id, key.keyId), or(isNull(apiKeys.lastUsedAt), lt(apiKeys.lastUsedAt, new Date(cutoff)))))
    .run()
    .catch(() => {});
  if (ctx) ctx.waitUntil(p);
  else void p;
  return true;
}

/** Test hook. */
export function _resetTouchMemo(): void {
  lastTouched.clear();
}
