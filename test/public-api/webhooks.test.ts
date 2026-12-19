import { beforeEach, describe, expect, it } from "vitest";
import { encryptSecret } from "../../server/crypto";
import {
  buildWebhookPayload,
  deliverWebhooks,
  dispatchWebhooks,
  sendTestWebhook,
  signWebhookPayload,
  verifyWebhookSignature,
  type WebhookPayload,
} from "../../server/public-api/webhooks";
import { ctx, setup } from "./helpers";

const SECRET = "whsec_test_secret_123";

describe("signatures", () => {
  it("roundtrip", async () => {
    const body = JSON.stringify({ hello: "world" });
    const header = await signWebhookPayload(SECRET, body, 1_700_000_000);
    expect(header).toMatch(/^t=1700000000,v1=[0-9a-f]{64}$/);
    expect(await verifyWebhookSignature(SECRET, header, body, 300, 1_700_000_100)).toBe(true);
  });
  it("matches a manual HMAC over t.body", async () => {
    const { createHmac } = await import("node:crypto");
    const body = '{"a":1}';
    const expected = createHmac("sha256", SECRET).update(`123.${body}`).digest("hex");
    expect(await signWebhookPayload(SECRET, body, 123)).toBe(`t=123,v1=${expected}`);
  });
  it("rejects tampering, wrong secret, expired/future timestamps, malformed headers", async () => {
    const body = '{"a":1}';
    const now = 1_700_000_000;
    const header = await signWebhookPayload(SECRET, body, now);
    expect(await verifyWebhookSignature(SECRET, header, '{"a":2}', 300, now)).toBe(false);
    expect(await verifyWebhookSignature("whsec_other", header, body, 300, now)).toBe(false);
    expect(await verifyWebhookSignature(SECRET, header, body, 300, now + 301)).toBe(false);
    expect(await verifyWebhookSignature(SECRET, header, body, 300, now - 301)).toBe(false);
    expect(await verifyWebhookSignature(SECRET, header, body, 300, now + 300)).toBe(true);
    expect(await verifyWebhookSignature(SECRET, header.replace(/t=\d+/, `t=${now + 1}`), body, 300, now)).toBe(false);
    expect(await verifyWebhookSignature(SECRET, "", body, 300, now)).toBe(false);
    expect(await verifyWebhookSignature(SECRET, "garbage", body, 300, now)).toBe(false);
    expect(await verifyWebhookSignature(SECRET, `t=${now}`, body, 300, now)).toBe(false);
    // Extra unknown parts and multiple v1 values are tolerated.
    const v1 = header.split("v1=")[1];
    expect(await verifyWebhookSignature(SECRET, `t=${now},v0=abc,v1=${"0".repeat(64)},v1=${v1}`, body, 300, now)).toBe(true);
  });
});

describe("payload", () => {
  const site = { id: "s1", domain: "acme.com", blogUrl: "https://blog.acme.com" };
  const post = {
    id: "p1", slug: "hello", title: "Hello", description: "", url: "https://blog.acme.com/hello",
    publishedAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", readingMinutes: 1,
    keyword: null, type: null, html: "<p>x</p>", markdown: "x", faq: [],
  };
  it("published carries the full post", () => {
    const p = buildWebhookPayload({ event: "post.published", site, post, deliveryId: "d1", createdAt: new Date(0) });
    expect(p).toEqual({ id: "d1", event: "post.published", createdAt: "1970-01-01T00:00:00.000Z", site, data: post });
  });
  it("unpublished carries id/slug/url only", () => {
    const p = buildWebhookPayload({ event: "post.unpublished", site, post });
    expect(p.data).toEqual({ id: "p1", slug: "hello", url: "https://blog.acme.com/hello" });
    expect(p.id).toMatch(/^whd_[0-9a-f]{32}$/);
    expect(p.test).toBeUndefined();
  });
});

describe("delivery", () => {
  let t: Awaited<ReturnType<typeof setup>>;
  async function addHook(id: string, url: string, events: string[], active = true, siteId = "s1") {
    const { ciphertext, iv } = await encryptSecret(t.env, SECRET);
    t.sqlite
      .prepare(`INSERT INTO webhooks (id, site_id, url, secret_ciphertext, secret_iv, events, active) VALUES (?,?,?,?,?,?,?)`)
      .run(id, siteId, url, ciphertext, iv, JSON.stringify(events), active ? 1 : 0);
  }
  const hookRow = (id: string) =>
    t.sqlite.prepare(`SELECT last_status s, last_error e, last_delivered_at d FROM webhooks WHERE id=?`).get(id) as { s: number | null; e: string | null; d: number | null };

  function fakeFetch(statuses: number[]) {
    const calls: { url: string; headers: Headers; body: string }[] = [];
    const impl = (async (url: string, init: RequestInit) => {
      calls.push({ url, headers: new Headers(init.headers), body: String(init.body) });
      const status = statuses[Math.min(calls.length - 1, statuses.length - 1)]!;
      return new Response(status === 204 ? null : "ok", { status });
    }) as unknown as typeof fetch;
    return { impl, calls };
  }

  beforeEach(async () => {
    t = await setup();
  });

  it("signs, sends contract headers, filters by event/active/site, records status", async () => {
    await addHook("w1", "https://hooks.example.com/a", ["post.published"]);
    await addHook("w2", "https://hooks.example.com/b", ["post.unpublished"]);
    await addHook("w3", "https://hooks.example.com/c", ["post.published"], false);
    await addHook("w4", "https://hooks.example.com/d", ["post.published"], true, "s2");
    const f = fakeFetch([200]);
    const res = await deliverWebhooks(t.env, "s1", "post.published", "p3", { fetchImpl: f.impl, resolveDns: false, sleep: async () => {} });
    expect(res).toHaveLength(1);
    expect(res[0]!.result.ok).toBe(true);
    expect(f.calls).toHaveLength(1);
    const call = f.calls[0]!;
    expect(call.url).toBe("https://hooks.example.com/a");
    expect(call.headers.get("Content-Type")).toBe("application/json");
    expect(call.headers.get("User-Agent")).toBe("AutoBlog-Webhooks/1.0");
    expect(call.headers.get("AutoBlog-Event")).toBe("post.published");
    const payload = JSON.parse(call.body) as WebhookPayload;
    expect(call.headers.get("AutoBlog-Delivery")).toBe(payload.id);
    expect(await verifyWebhookSignature(SECRET, call.headers.get("AutoBlog-Signature"), call.body)).toBe(true);
    expect(payload.site).toEqual({ id: "s1", domain: "acme.com", blogUrl: "https://blog.acme.com" });
    expect(payload.data).toMatchObject({ id: "p3", slug: "post-3", url: "https://blog.acme.com/post-3", html: "<p>Post 3</p>" });
    expect(hookRow("w1")).toMatchObject({ s: 200, e: null });
    expect(hookRow("w1").d).toBeGreaterThan(0);
    expect(hookRow("w3").s).toBeNull();
  });

  it("retries up to 3 times with 30s / 2min delays, same delivery id", async () => {
    await addHook("w1", "https://hooks.example.com/a", ["post.updated"]);
    const f = fakeFetch([500, 502, 503]);
    const sleeps: number[] = [];
    const res = await deliverWebhooks(t.env, "s1", "post.updated", "p3", { fetchImpl: f.impl, resolveDns: false, sleep: async (ms) => void sleeps.push(ms) });
    expect(res[0]!.result).toMatchObject({ ok: false, status: 503 });
    expect(f.calls).toHaveLength(3);
    expect(sleeps).toEqual([30_000, 120_000]);
    expect(new Set(f.calls.map((c) => c.headers.get("AutoBlog-Delivery"))).size).toBe(1);
    expect(hookRow("w1")).toMatchObject({ s: 503, e: "HTTP 503" });
  });

  it("stops retrying on success", async () => {
    await addHook("w1", "https://hooks.example.com/a", ["post.published"]);
    const f = fakeFetch([500, 204]);
    await deliverWebhooks(t.env, "s1", "post.published", "p3", { fetchImpl: f.impl, resolveDns: false, sleep: async () => {} });
    expect(f.calls).toHaveLength(2);
    expect(hookRow("w1")).toMatchObject({ s: 204, e: null });
  });

  it("refuses private/non-https URLs without retrying", async () => {
    await addHook("w1", "https://127.0.0.1/hook", ["post.published"]);
    await addHook("w2", "http://hooks.example.com/a", ["post.published"]);
    const f = fakeFetch([200]);
    const res = await deliverWebhooks(t.env, "s1", "post.published", "p3", { fetchImpl: f.impl, resolveDns: false, sleep: async () => {} });
    expect(f.calls).toHaveLength(0);
    expect(res.every((r) => !r.result.ok)).toBe(true);
    expect(hookRow("w1").e).toContain("Blocked URL");
    expect(hookRow("w2").e).toContain("https");
  });

  it("unpublished sends id/slug/url; published/updated skip non-published posts", async () => {
    await addHook("w1", "https://hooks.example.com/a", ["post.unpublished", "post.published"]);
    const f = fakeFetch([200]);
    const opts = { fetchImpl: f.impl, resolveDns: false, sleep: async () => {} };
    await deliverWebhooks(t.env, "s1", "post.unpublished", "d1", opts);
    expect(JSON.parse(f.calls[0]!.body).data).toEqual({ id: "d1", slug: "draft-post", url: "https://blog.acme.com/draft-post" });
    expect(await deliverWebhooks(t.env, "s1", "post.published", "d1", opts)).toEqual([]);
    // Cross-site post id is ignored.
    expect(await deliverWebhooks(t.env, "s1", "post.unpublished", "o1p", opts)).toEqual([]);
    expect(f.calls).toHaveLength(1);
  });

  it("dispatchWebhooks never throws and uses waitUntil", async () => {
    const c = ctx();
    const broken = { ...t.env, DB: { prepare: () => { throw new Error("boom"); } } } as unknown as Env;
    expect(() => dispatchWebhooks(broken, c, "s1", "post.published", "p1")).not.toThrow();
    expect(c.pending).toHaveLength(1);
    await c.flush();
    expect(() => dispatchWebhooks(broken, null, "s1", "post.published", "p1")).not.toThrow();
  });

  it("sendTestWebhook sends latest published post marked test, single attempt", async () => {
    await addHook("w1", "https://hooks.example.com/a", ["post.updated"], false);
    const f = fakeFetch([500]);
    const r = await sendTestWebhook(t.env, "w1", { fetchImpl: f.impl, resolveDns: false, sleep: async () => {} });
    expect(r).toMatchObject({ ok: false, status: 500 });
    expect(f.calls).toHaveLength(1);
    const p = JSON.parse(f.calls[0]!.body) as WebhookPayload;
    expect(p.test).toBe(true);
    expect(p.event).toBe("post.published");
    expect(p.data).toMatchObject({ slug: "post-12" });
    expect(hookRow("w1").s).toBe(500);
    expect(await sendTestWebhook(t.env, "nope")).toMatchObject({ ok: false, error: "Webhook not found" });
  });

  it("sendTestWebhook falls back to a sample post", async () => {
    await addHook("w9", "https://hooks.example.com/z", ["post.published"], true, "s3");
    const f = fakeFetch([200]);
    const r = await sendTestWebhook(t.env, "w9", { fetchImpl: f.impl, resolveDns: false });
    expect(r.ok).toBe(true);
    const p = JSON.parse(f.calls[0]!.body) as WebhookPayload;
    expect(p.data).toMatchObject({ id: "sample", url: "https://paused.autoblog.app/sample-post" });
  });
});
