// Owner: public-api agent. CONTRACT: called after a post is published/updated/unpublished. Never throws.
// Payload/headers/signature per docs-api-contract.md "Webhooks".
import { and, eq } from "drizzle-orm";
import { decryptSecret } from "../crypto";
import { getDb, type Db } from "../db";
import { webhooks, type WebhookEvent } from "../db/schema";
import { safeFetchDetailed, type SafeFetchOptions } from "../security/ssrf";
import {
  getLatestPublishedPost,
  getPostById,
  loadSiteRecord,
  postUrl,
  serializePost,
  type ApiPost,
  type SiteRecord,
} from "./serialize";

type Ctx = { waitUntil(p: Promise<unknown>): void };

export const WEBHOOK_USER_AGENT = "AutoBlog-Webhooks/1.0";
export const WEBHOOK_TIMEOUT_MS = 10_000;
export const WEBHOOK_MAX_RESPONSE_BYTES = 16 * 1024;
/** Delay before attempt 1, 2, 3 (immediately, +30s, +2min). */
export const WEBHOOK_RETRY_DELAYS_MS = [0, 30_000, 120_000] as const;
export const DEFAULT_TOLERANCE_SEC = 300;

export type UnpublishedData = Pick<ApiPost, "id" | "slug" | "url">;

export interface WebhookPayload {
  id: string;
  event: WebhookEvent;
  createdAt: string;
  site: { id: string; domain: string; blogUrl: string };
  data: ApiPost | UnpublishedData;
  /** Only on dashboard "Send test event" deliveries. */
  test?: true;
}

// ---------------------------------------------------------------------------
// Signing
// ---------------------------------------------------------------------------

const enc = new TextEncoder();

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * `AutoBlog-Signature` header value: `t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<body>")>`.
 * The HMAC key is the full secret string (including the `whsec_` prefix), UTF-8 encoded.
 */
export async function signWebhookPayload(secret: string, body: string, t: number = Math.floor(Date.now() / 1000)): Promise<string> {
  const ts = Math.floor(t);
  return `t=${ts},v1=${await hmacHex(secret, `${ts}.${body}`)}`;
}

/** Verifies an `AutoBlog-Signature` header against the raw body. `now` is unix seconds (defaults to the clock). */
export async function verifyWebhookSignature(
  secret: string,
  header: string | null | undefined,
  body: string,
  toleranceSec: number = DEFAULT_TOLERANCE_SEC,
  now: number = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  if (!header || !secret) return false;
  let t: number | null = null;
  const sigs: string[] = [];
  for (const part of header.split(",")) {
    const i = part.indexOf("=");
    if (i === -1) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k === "t" && /^\d{1,12}$/.test(v)) t = Number(v);
    else if (k === "v1" && /^[0-9a-f]{64}$/i.test(v)) sigs.push(v.toLowerCase());
  }
  if (t === null || sigs.length === 0) return false;
  if (Math.abs(now - t) > toleranceSec) return false;
  const expected = await hmacHex(secret, `${t}.${body}`);
  let ok = false;
  for (const s of sigs) ok = timingSafeEqualStr(s, expected) || ok;
  return ok;
}

// ---------------------------------------------------------------------------
// Payload
// ---------------------------------------------------------------------------

export function buildWebhookPayload(input: {
  event: WebhookEvent;
  site: Pick<SiteRecord, "id" | "domain" | "blogUrl">;
  post: ApiPost | UnpublishedData;
  deliveryId?: string;
  createdAt?: Date;
  test?: boolean;
}): WebhookPayload {
  const data: ApiPost | UnpublishedData =
    input.event === "post.unpublished" ? { id: input.post.id, slug: input.post.slug, url: input.post.url } : input.post;
  const payload: WebhookPayload = {
    id: input.deliveryId ?? `whd_${crypto.randomUUID().replace(/-/g, "")}`,
    event: input.event,
    createdAt: (input.createdAt ?? new Date()).toISOString(),
    site: { id: input.site.id, domain: input.site.domain, blogUrl: input.site.blogUrl },
    data,
  };
  if (input.test) payload.test = true;
  return payload;
}

// ---------------------------------------------------------------------------
// Delivery
// ---------------------------------------------------------------------------

export interface DeliveryOptions {
  /** Test hooks. Production uses defaults (global fetch via safeFetch with DNS checks, real timers). */
  fetchImpl?: typeof fetch;
  resolveDns?: boolean;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  retryDelaysMs?: readonly number[];
}

export interface AttemptResult {
  ok: boolean;
  status: number | null;
  error: string | null;
  /** True when retrying cannot help (URL refused by policy). */
  permanent?: boolean;
}

const PERMANENT_SSRF = new Set(["invalid_url", "bad_scheme", "credentials", "bad_port", "blocked_host", "blocked_ip", "too_many_redirects"]);

const sleepReal = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function describeError(e: unknown): string {
  if (e && typeof e === "object" && "name" in e && (e as { name: string }).name === "TimeoutError") return "Timed out after 10s";
  if (e && typeof e === "object" && "code" in e && typeof (e as { code: unknown }).code === "string") {
    const code = (e as { code: string }).code;
    if (code === "too_many_redirects") return "Redirects are not followed";
    return `Blocked URL (${code})`;
  }
  return (e instanceof Error ? e.message : "Delivery failed").slice(0, 300);
}

/** One signed POST through safeFetch. Never throws. */
export async function deliverOnce(url: string, secret: string, payload: WebhookPayload, opts: DeliveryOptions = {}): Promise<AttemptResult> {
  try {
    if (!/^https:\/\//i.test(url)) return { ok: false, status: null, error: "Webhook URL must use https", permanent: true };
    const body = JSON.stringify(payload);
    const t = Math.floor((opts.now?.() ?? Date.now()) / 1000);
    const init: SafeFetchOptions = {
      method: "POST",
      body,
      headers: {
        "Content-Type": "application/json",
        "User-Agent": WEBHOOK_USER_AGENT,
        "AutoBlog-Event": payload.event,
        "AutoBlog-Delivery": payload.id,
        "AutoBlog-Signature": await signWebhookPayload(secret, body, t),
      },
      timeoutMs: WEBHOOK_TIMEOUT_MS,
      maxBytes: WEBHOOK_MAX_RESPONSE_BYTES,
      onLimit: "truncate",
      maxRedirects: 0,
      resolveDns: opts.resolveDns ?? true,
    };
    if (opts.fetchImpl) init.fetchImpl = opts.fetchImpl;
    const { response } = await safeFetchDetailed(url, init);
    await response.body?.cancel().catch(() => {});
    const ok = response.status >= 200 && response.status < 300;
    return { ok, status: response.status, error: ok ? null : `HTTP ${response.status}` };
  } catch (e) {
    const code = e && typeof e === "object" && "code" in e ? (e as { code: unknown }).code : null;
    return { ok: false, status: null, error: describeError(e), permanent: typeof code === "string" && PERMANENT_SSRF.has(code) };
  }
}

async function recordAttempt(db: Db, webhookId: string, r: AttemptResult, at: Date): Promise<void> {
  await db
    .update(webhooks)
    .set({ lastStatus: r.status ?? 0, lastError: r.error, lastDeliveredAt: at })
    .where(eq(webhooks.id, webhookId))
    .run()
    .catch(() => {});
}

interface WebhookRow {
  id: string;
  url: string;
  secretCiphertext: string;
  secretIv: string;
}

/** Up to 3 attempts (immediately, +30s, +2min); records the outcome of each attempt. */
async function deliverWithRetries(env: Env, db: Db, hook: WebhookRow, payload: WebhookPayload, opts: DeliveryOptions): Promise<AttemptResult> {
  let secret: string;
  try {
    secret = await decryptSecret(env, hook.secretCiphertext, hook.secretIv);
  } catch {
    const r = { ok: false, status: null, error: "Could not decrypt webhook secret" };
    await recordAttempt(db, hook.id, r, new Date(opts.now?.() ?? Date.now()));
    return r;
  }
  const delays = opts.retryDelaysMs ?? WEBHOOK_RETRY_DELAYS_MS;
  const sleep = opts.sleep ?? sleepReal;
  let last: AttemptResult = { ok: false, status: null, error: "Not attempted" };
  for (const delay of delays) {
    if (delay > 0) await sleep(delay);
    last = await deliverOnce(hook.url, secret, payload, opts);
    await recordAttempt(db, hook.id, last, new Date(opts.now?.() ?? Date.now()));
    if (last.ok) break;
    if (last.permanent) break;
  }
  return last;
}

export interface DispatchResult {
  webhookId: string;
  result: AttemptResult;
}

/**
 * Awaitable version of dispatchWebhooks: loads the site's active webhooks subscribed to `event`, builds one
 * payload and delivers to each (with retries). Use this from a Workflow step, where waiting minutes is fine.
 */
export async function deliverWebhooks(
  env: Env,
  siteId: string,
  event: WebhookEvent,
  postId: string,
  opts: DeliveryOptions = {},
): Promise<DispatchResult[]> {
  const db = getDb(env);
  const hooks = (
    await db
      .select({ id: webhooks.id, url: webhooks.url, secretCiphertext: webhooks.secretCiphertext, secretIv: webhooks.secretIv, events: webhooks.events })
      .from(webhooks)
      .where(and(eq(webhooks.siteId, siteId), eq(webhooks.active, true)))
  ).filter((h) => Array.isArray(h.events) && h.events.includes(event));
  if (hooks.length === 0) return [];

  const [site, post] = await Promise.all([loadSiteRecord(db, env, siteId), getPostById(db, siteId, postId)]);
  if (!site || !post) return [];
  // published/updated carry the full post, so only send them for posts that are actually public.
  if (event !== "post.unpublished" && post.status !== "published") return [];

  const data: ApiPost | UnpublishedData =
    event === "post.unpublished" ? { id: post.id, slug: post.slug, url: postUrl(site.blogUrl, post.slug) } : serializePost(post, site.blogUrl);
  const payload = buildWebhookPayload({ event, site, post: data, createdAt: new Date(opts.now?.() ?? Date.now()) });
  return Promise.all(hooks.map(async (h) => ({ webhookId: h.id, result: await deliverWithRetries(env, db, h, payload, opts) })));
}

/**
 * Fire-and-forget dispatch. Runs inside ctx.waitUntil when ctx is given, otherwise as a detached promise.
 * NOTE: Workers cap waitUntil at ~30s after the response, so the +30s/+2min retries may be cut off from a
 * request handler. From a Workflow, prefer `await deliverWebhooks(...)` inside a step.
 */
export function dispatchWebhooks(env: Env, ctx: Ctx | null, siteId: string, event: WebhookEvent, postId: string): void {
  try {
    const p = deliverWebhooks(env, siteId, event, postId).catch((e) => {
      console.error("webhooks: dispatch failed", e instanceof Error ? e.message : "error");
    });
    if (ctx) ctx.waitUntil(p);
    else void p;
  } catch (e) {
    console.error("webhooks: dispatch failed", e instanceof Error ? e.message : "error");
  }
}

function samplePost(site: SiteRecord, now: Date): ApiPost {
  const slug = "sample-post";
  return {
    id: "sample",
    slug,
    title: "Sample post",
    description: "This is a test event from AutoBlog.",
    url: postUrl(site.blogUrl, slug),
    publishedAt: now.toISOString(),
    updatedAt: now.toISOString(),
    readingMinutes: 1,
    keyword: null,
    type: null,
    html: "<p>This is a test event from AutoBlog.</p>",
    markdown: "This is a test event from AutoBlog.",
    faq: [],
  };
}

/**
 * Dashboard "Send test event": one `post.published` delivery (no retries) with the latest published post,
 * or a sample post, marked `"test": true`. Works for inactive webhooks too.
 * The CALLER must check that webhookId belongs to the session's org before calling.
 */
export async function sendTestWebhook(env: Env, webhookId: string, opts: DeliveryOptions = {}): Promise<AttemptResult> {
  try {
    const db = getDb(env);
    const [hook] = await db
      .select({ id: webhooks.id, siteId: webhooks.siteId, url: webhooks.url, secretCiphertext: webhooks.secretCiphertext, secretIv: webhooks.secretIv })
      .from(webhooks)
      .where(eq(webhooks.id, webhookId))
      .limit(1);
    if (!hook) return { ok: false, status: null, error: "Webhook not found" };
    const site = await loadSiteRecord(db, env, hook.siteId);
    if (!site) return { ok: false, status: null, error: "Site not found" };
    const now = new Date(opts.now?.() ?? Date.now());
    const latest = await getLatestPublishedPost(db, site.id);
    const post = latest ? serializePost(latest, site.blogUrl) : samplePost(site, now);
    const payload = buildWebhookPayload({ event: "post.published", site, post, createdAt: now, test: true });
    return await deliverWithRetries(env, db, hook, payload, { ...opts, retryDelaysMs: [0] });
  } catch (e) {
    return { ok: false, status: null, error: e instanceof Error ? e.message.slice(0, 300) : "Test delivery failed" };
  }
}
