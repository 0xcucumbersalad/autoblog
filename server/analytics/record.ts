// Owner: analytics agent. CONTRACT: the blog renderer calls this for every successful
// HTML page response (not RSS/sitemap/robots). Must never throw or delay the response.
import { sql } from "drizzle-orm";
import { getDb } from "../db";
import { countriesDaily, pageViewsDaily, referrersDaily } from "../db/schema";
import { SITE_TOTAL_POST_ID, countryOf, dayKey, referrerSource, shouldSkip, siteHostsFor } from "./classify";

const SALT_TTL = 48 * 3600;
const VISITOR_TTL = 26 * 3600;

let saltCache: { day: string; salt: string } | null = null;

async function dailySalt(kv: KVNamespace, day: string): Promise<string> {
  if (saltCache?.day === day) return saltCache.salt;
  const key = `analytics-salt:${day}`;
  let salt = await kv.get(key);
  if (!salt) {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    salt = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    await kv.put(key, salt, { expirationTtl: SALT_TTL });
  }
  saltCache = { day, salt };
  return salt;
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** True the first time this KV key is seen (and marks it). */
async function firstSeen(kv: KVNamespace, key: string): Promise<boolean> {
  if ((await kv.get(key)) !== null) return false;
  await kv.put(key, "1", { expirationTtl: VISITOR_TTL });
  return true;
}

async function track(env: Env, input: { siteId: string; postId: string | null; request: Request }): Promise<void> {
  const { siteId, request } = input;
  if (shouldSkip(request)) return;
  const postId = input.postId ?? "";
  const day = dayKey();

  // Cookieless daily uniques: salted hash lives only in KV, expires in ~a day, never reaches D1.
  let newSiteVisitor = false;
  let newPageVisitor = false;
  try {
    const salt = await dailySalt(env.CACHE, day);
    const ip = request.headers.get("cf-connecting-ip") ?? "";
    const ua = request.headers.get("user-agent") ?? "";
    const hash = await sha256Hex(`${salt}${ip}${ua}${siteId}`);
    const base = `v:${siteId}:${day}:${hash}`;
    [newSiteVisitor, newPageVisitor] = await Promise.all([firstSeen(env.CACHE, base), firstSeen(env.CACHE, `${base}:p:${postId}`)]);
  } catch (e) {
    console.error("[analytics] visitor check failed", e);
  }

  const db = getDb(env);
  const source = referrerSource(request.headers.get("referer"), siteHostsFor(request));
  const country = countryOf(request);

  const pageRow = db
    .insert(pageViewsDaily)
    .values({ siteId, postId, day, views: 1, visitors: newPageVisitor ? 1 : 0 })
    .onConflictDoUpdate({
      target: [pageViewsDaily.siteId, pageViewsDaily.postId, pageViewsDaily.day],
      set: { views: sql`${pageViewsDaily.views} + 1`, visitors: sql`${pageViewsDaily.visitors} + excluded.visitors` },
    });
  const countryRow = db
    .insert(countriesDaily)
    .values({ siteId, day, country, views: 1 })
    .onConflictDoUpdate({
      target: [countriesDaily.siteId, countriesDaily.day, countriesDaily.country],
      set: { views: sql`${countriesDaily.views} + 1` },
    });
  const siteRow = db
    .insert(pageViewsDaily)
    .values({ siteId, postId: SITE_TOTAL_POST_ID, day, views: 0, visitors: 1 })
    .onConflictDoUpdate({
      target: [pageViewsDaily.siteId, pageViewsDaily.postId, pageViewsDaily.day],
      set: { visitors: sql`${pageViewsDaily.visitors} + 1` },
    });
  const refRow =
    source === null
      ? null
      : db
          .insert(referrersDaily)
          .values({ siteId, day, source, views: 1 })
          .onConflictDoUpdate({
            target: [referrersDaily.siteId, referrersDaily.day, referrersDaily.source],
            set: { views: sql`${referrersDaily.views} + 1` },
          });

  if (newSiteVisitor && refRow) await db.batch([pageRow, countryRow, siteRow, refRow]);
  else if (newSiteVisitor) await db.batch([pageRow, countryRow, siteRow]);
  else if (refRow) await db.batch([pageRow, countryRow, refRow]);
  else await db.batch([pageRow, countryRow]);
}

export function recordView(
  env: Env,
  ctx: ExecutionContext,
  input: { siteId: string; postId: string | null; request: Request },
): void {
  try {
    ctx.waitUntil(
      track(env, input).catch((e) => {
        console.error("[analytics] recordView failed", e);
      }),
    );
  } catch (e) {
    console.error("[analytics] recordView could not schedule", e);
  }
}
