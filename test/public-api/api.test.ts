import { beforeEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import { publicApi, etagMatches, parseIntParam } from "../../server/public-api";
import {
  apiKeyCacheKey,
  extractApiKey,
  hashApiKey,
  isValidApiKeyFormat,
  originAllowed,
  parseAllowedOrigins,
  touchApiKey,
  _resetTouchMemo,
} from "../../server/public-api/keys";
import { serializePost, serializePostSummary } from "../../server/public-api/serialize";
import { KEY, KEY2, PAUSED, RESTRICTED, REVOKED, ctx, setup } from "./helpers";

const app = new Hono().basePath("/api").route("/v1", publicApi);

type T = Awaited<ReturnType<typeof setup>>;
let t: T;

async function get(path: string, headers: Record<string, string> = {}, method = "GET") {
  const c = ctx();
  const res = await app.request(`/api/v1${path}`, { method, headers }, t.env, c as unknown as ExecutionContext);
  await c.flush();
  return res;
}
const auth = (k = KEY) => ({ Authorization: `Bearer ${k}` });

beforeEach(async () => {
  t = await setup();
  _resetTouchMemo();
});

describe("key parsing", () => {
  it("validates format", () => {
    expect(isValidApiKeyFormat(KEY)).toBe(true);
    expect(isValidApiKeyFormat("ab_pk_short")).toBe(false);
    expect(isValidApiKeyFormat(KEY + "x")).toBe(false);
    expect(isValidApiKeyFormat("ab_sk_" + "a".repeat(32))).toBe(false);
    expect(isValidApiKeyFormat("ab_pk_" + "a".repeat(31) + "-")).toBe(false);
  });
  it("extracts from header or query, distinguishing missing vs malformed", () => {
    expect(extractApiKey(`Bearer ${KEY}`, null)).toBe(KEY);
    expect(extractApiKey(`bearer ${KEY}`, null)).toBe(KEY);
    expect(extractApiKey(null, KEY)).toBe(KEY);
    expect(extractApiKey(`Bearer ${KEY}`, "garbage")).toBe(KEY); // header wins
    expect(extractApiKey(null, null)).toBeNull();
    expect(extractApiKey("", "")).toBeNull();
    expect(extractApiKey("Basic abc", null)).toBe("");
    expect(extractApiKey(null, "ab_pk_nope")).toBe("");
  });
  it("cache key + hash", async () => {
    const h = await hashApiKey(KEY);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(apiKeyCacheKey(h)).toBe(`apikey:${h}`);
  });
  it("parses origin lists and applies the origin rule", () => {
    expect(parseAllowedOrigins(null)).toEqual([]);
    expect(parseAllowedOrigins("https://A.com/, http://localhost:3000 ,bad")).toEqual(["https://a.com", "http://localhost:3000"]);
    expect(parseAllowedOrigins("https://a.com,*")).toEqual([]);
    expect(originAllowed(undefined, ["https://a.com"])).toBe(true); // server-to-server
    expect(originAllowed("https://evil.com", [])).toBe(true);
    expect(originAllowed("https://a.com", ["https://a.com"])).toBe(true);
    expect(originAllowed("https://evil.com", ["https://a.com"])).toBe(false);
    expect(originAllowed("null", ["https://a.com"])).toBe(false);
  });
  it("parseIntParam bounds", () => {
    expect(parseIntParam(undefined, 10, 1, 50)).toBe(10);
    expect(parseIntParam("50", 10, 1, 50)).toBe(50);
    expect(parseIntParam("0", 10, 1, 50)).toBeNull();
    expect(parseIntParam("51", 10, 1, 50)).toBeNull();
    expect(parseIntParam("-1", 10, 1, 50)).toBeNull();
    expect(parseIntParam("1.5", 10, 1, 50)).toBeNull();
    expect(parseIntParam("abc", 10, 1, 50)).toBeNull();
  });
  it("etagMatches", () => {
    expect(etagMatches('"abc"', '"abc"')).toBe(true);
    expect(etagMatches('W/"abc"', '"abc"')).toBe(true);
    expect(etagMatches('"x", "abc"', '"abc"')).toBe(true);
    expect(etagMatches("*", '"abc"')).toBe(true);
    expect(etagMatches('"x"', '"abc"')).toBe(false);
    expect(etagMatches(undefined, '"abc"')).toBe(false);
  });
});

describe("auth", () => {
  const expectErr = async (res: Response, status: number, code: string) => {
    expect(res.status).toBe(status);
    const body = (await res.json()) as { error: { code: string; message: string } };
    expect(body.error.code).toBe(code);
    expect(typeof body.error.message).toBe("string");
  };
  it("missing key -> 401", async () => expectErr(await get("/site"), 401, "unauthorized"));
  it("malformed key -> 401", async () => expectErr(await get("/site", { Authorization: "Bearer nope" }), 401, "unauthorized"));
  it("unknown key -> 401", async () => expectErr(await get("/site", auth("ab_pk_" + "q".repeat(32))), 401, "unauthorized"));
  it("revoked key -> 401", async () => expectErr(await get("/site", auth(REVOKED)), 401, "unauthorized"));
  it("paused site -> 401", async () => expectErr(await get("/site", auth(PAUSED)), 401, "unauthorized"));
  it("accepts ?key=", async () => {
    const res = await get(`/site?key=${KEY}`);
    expect(res.status).toBe(200);
  });
  it("caches the lookup in KV for 60s and honours deletion on revoke", async () => {
    const h = await hashApiKey(KEY);
    expect((await get("/site", auth())).status).toBe(200);
    const cached = JSON.parse(t.kv.store.get(apiKeyCacheKey(h))!);
    expect(cached).toMatchObject({ keyId: "k1", siteId: "s1", allowedOrigins: [] });
    // Revoke in DB: cached entry still serves until the integrations agent deletes it.
    t.sqlite.exec(`UPDATE api_keys SET revoked_at=1 WHERE id='k1'`);
    expect((await get("/site", auth())).status).toBe(200);
    await t.env.CACHE.delete(apiKeyCacheKey(h));
    expect((await get("/site", auth())).status).toBe(401);
  });
  it("never caches failures and never stores the raw key", async () => {
    await get("/site", auth(REVOKED));
    expect(t.kv.store.size).toBe(0);
    await get("/site", auth());
    expect([...t.kv.store.keys(), ...t.kv.store.values()].join()).not.toContain(KEY);
  });
  it("rate limits per key with Retry-After", async () => {
    t = await setup({ limit: 2 });
    expect((await get("/site", auth())).status).toBe(200);
    expect((await get("/site", auth())).status).toBe(200);
    const res = await get("/site", auth());
    await expectErr(res, 429, "rate_limited");
    expect(res.headers.get("Retry-After")).toBe("60");
    expect((await get("/site", auth(KEY2))).status).toBe(200); // other key unaffected
    expect(t.limiter.counts.get("k1")).toBe(3);
  });
  it("updates lastUsedAt at most once per 10 minutes", async () => {
    await get("/site", auth());
    const first = (t.sqlite.prepare(`SELECT last_used_at v FROM api_keys WHERE id='k1'`).get() as { v: number }).v;
    expect(first).toBeGreaterThan(0);
    t.sqlite.exec(`UPDATE api_keys SET last_used_at=5 WHERE id='k1'`);
    await get("/site", auth()); // cached + memo: no write
    expect((t.sqlite.prepare(`SELECT last_used_at v FROM api_keys WHERE id='k1'`).get() as { v: number }).v).toBe(5);
    // Fresh isolate, stale lastUsedAt -> write
    _resetTouchMemo();
    const c = ctx();
    expect(touchApiKey(t.env, c, { keyId: "k1", siteId: "s1", allowedOrigins: [], lastUsedAt: Date.now() - 11 * 60_000 })).toBe(true);
    expect(touchApiKey(t.env, c, { keyId: "k1", siteId: "s1", allowedOrigins: [], lastUsedAt: Date.now() - 11 * 60_000 })).toBe(false);
    expect(touchApiKey(t.env, c, { keyId: "k2", siteId: "s2", allowedOrigins: [], lastUsedAt: Date.now() - 60_000 })).toBe(false);
    await c.flush();
  });
});

describe("CORS / origins", () => {
  it("echoes Origin when the key has no list", async () => {
    const res = await get("/site", { ...auth(), Origin: "https://anywhere.dev" });
    expect(res.status).toBe(200);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://anywhere.dev");
    expect(res.headers.get("Vary")).toContain("Origin");
  });
  it("restricted key: listed origin ok, other origin forbidden, no origin ok", async () => {
    const ok = await get("/site", { ...auth(RESTRICTED), Origin: "https://www.acme.com" });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("Access-Control-Allow-Origin")).toBe("https://www.acme.com");
    const bad = await get("/site", { ...auth(RESTRICTED), Origin: "https://evil.com" });
    expect(bad.status).toBe(403);
    expect(((await bad.json()) as { error: { code: string } }).error.code).toBe("forbidden_origin");
    expect(bad.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect((await get("/site", auth(RESTRICTED))).status).toBe(200);
  });
  it("preflight", async () => {
    const res = await get("/posts", { Origin: "https://x.dev", "Access-Control-Request-Method": "GET" }, "OPTIONS");
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://x.dev");
    expect(res.headers.get("Access-Control-Allow-Methods")).toBe("GET, OPTIONS");
    expect(res.headers.get("Access-Control-Allow-Headers")).toBe("Authorization, Content-Type");
    // With ?key= of a restricted key, a non-listed origin gets no ACAO.
    const r2 = await get(`/posts?key=${RESTRICTED}`, { Origin: "https://evil.com" }, "OPTIONS");
    expect(r2.status).toBe(204);
    expect(r2.headers.get("Access-Control-Allow-Origin")).toBeNull();
    const r3 = await get(`/posts?key=${RESTRICTED}`, { Origin: "https://acme.com" }, "OPTIONS");
    expect(r3.headers.get("Access-Control-Allow-Origin")).toBe("https://acme.com");
  });
  it("401 still carries CORS so browsers can read the error", async () => {
    const res = await get("/site", { Origin: "https://x.dev" });
    expect(res.status).toBe(401);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("https://x.dev");
  });
});

describe("endpoints", () => {
  it("GET /site", async () => {
    const res = await get("/site", auth());
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=60");
    expect(await res.json()).toEqual({
      data: { id: "s1", name: "Acme Blog", domain: "acme.com", blogUrl: "https://blog.acme.com", description: "Acme: articles on rockets", language: "en" },
    });
    const beta = (await (await get("/site", auth(KEY2))).json()) as { data: { blogUrl: string; description: string } };
    expect(beta.data.blogUrl).toBe("https://beta.autoblog.app");
    expect(beta.data.description).toBe("");
  });

  it("GET /posts: newest first, published only, own site only, pagination", async () => {
    const res = await get("/posts", auth());
    const body = (await res.json()) as { data: { slug: string }[]; page: number; limit: number; total: number; hasMore: boolean };
    expect(body.page).toBe(1);
    expect(body.limit).toBe(10);
    expect(body.total).toBe(12);
    expect(body.hasMore).toBe(true);
    expect(body.data.map((p) => p.slug)).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3].map((i) => `post-${i}`));
    const p2 = (await (await get("/posts?page=2", auth())).json()) as typeof body;
    expect(p2.data.map((p) => p.slug)).toEqual(["post-2", "post-1"]);
    expect(p2.hasMore).toBe(false);
    const p3 = (await (await get("/posts?page=3&limit=50", auth())).json()) as typeof body;
    expect(p3.data).toEqual([]);
    const l5 = (await (await get("/posts?limit=5&page=3", auth())).json()) as typeof body;
    expect(l5.data.map((p) => p.slug)).toEqual(["post-2", "post-1"]);
    const other = (await (await get("/posts", auth(KEY2))).json()) as typeof body;
    expect(other.data.map((p) => p.slug)).toEqual(["other-post"]);
  });

  it("GET /posts: invalid pagination -> 400", async () => {
    for (const q of ["limit=0", "limit=51", "limit=x", "page=0", "page=-1", "page=1.5"]) {
      const res = await get(`/posts?${q}`, auth());
      expect(res.status, q).toBe(400);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe("invalid_request");
    }
  });

  it("summary shape matches the contract exactly", async () => {
    const body = (await (await get("/posts?limit=50", auth())).json()) as { data: Record<string, unknown>[] };
    const keys = ["id", "slug", "title", "description", "url", "publishedAt", "updatedAt", "readingMinutes", "keyword", "type"];
    for (const p of body.data) expect(Object.keys(p).sort()).toEqual([...keys].sort());
    const p12 = body.data[0]!;
    expect(p12).toEqual({
      id: "p12",
      slug: "post-12",
      title: "Post 12",
      description: "desc 12",
      url: "https://blog.acme.com/post-12",
      publishedAt: new Date(Date.UTC(2026, 0, 13)).toISOString(),
      updatedAt: new Date(Date.UTC(2026, 0, 13) + 1000).toISOString(),
      readingMinutes: Math.max(1, Math.round((5 * 300 * 12) / 6 / 220)),
      keyword: "kw12",
      type: "how-to",
    });
    const p1 = body.data.at(-1)!;
    expect(p1.keyword).toBeNull();
    expect(p1.type).toBeNull();
  });

  it("GET /posts/:slug full shape; drafts/other sites/bad slugs 404", async () => {
    const res = await get("/posts/post-3", auth());
    expect(res.status).toBe(200);
    const { data } = (await res.json()) as { data: Record<string, unknown> };
    expect(Object.keys(data).sort()).toEqual(
      ["id", "slug", "title", "description", "url", "publishedAt", "updatedAt", "readingMinutes", "keyword", "type", "html", "markdown", "faq"].sort(),
    );
    expect(data.html).toBe("<p>Post 3</p>");
    expect(data.faq).toEqual([{ q: "Q3?", a: "A3" }]);
    expect(typeof data.markdown).toBe("string");
    for (const path of ["/posts/draft-post", "/posts/other-post", "/posts/Bad%20Slug", "/posts/nope"]) {
      const r = await get(path, auth());
      expect(r.status, path).toBe(404);
      expect(((await r.json()) as { error: { code: string } }).error.code).toBe("not_found");
    }
  });

  it("unknown routes -> 404 in contract format", async () => {
    for (const path of ["/nope", "/posts/a/b", "/"]) {
      const r = await get(path, auth());
      expect(r.status, path).toBe(404);
      expect(await r.json()).toEqual({ error: { code: "not_found", message: "Not found." } });
    }
  });

  it("ETag + 304", async () => {
    const res = await get("/posts/post-3", auth());
    const etag = res.headers.get("ETag")!;
    expect(etag).toMatch(/^"[0-9a-f]{32}"$/);
    const again = await get("/posts/post-3", { ...auth(), "If-None-Match": etag, Origin: "https://x.dev" });
    expect(again.status).toBe(304);
    expect(await again.text()).toBe("");
    expect(again.headers.get("ETag")).toBe(etag);
    expect(again.headers.get("Cache-Control")).toBe("public, max-age=60");
    expect(again.headers.get("Access-Control-Allow-Origin")).toBe("https://x.dev");
    expect((await get("/posts/post-3", { ...auth(), "If-None-Match": '"other"' })).status).toBe(200);
    // Content change -> new ETag.
    t.sqlite.exec(`UPDATE posts SET title='Changed' WHERE id='p3'`);
    const changed = await get("/posts/post-3", { ...auth(), "If-None-Match": etag });
    expect(changed.status).toBe(200);
    expect(changed.headers.get("ETag")).not.toBe(etag);
  });

  it("DB failure -> 500 internal in contract format", async () => {
    const broken = { ...t.env, DB: { prepare: () => { throw new Error("boom " + KEY); } } } as unknown as Env;
    await t.env.CACHE.put(apiKeyCacheKey(await hashApiKey(KEY)), JSON.stringify({ keyId: "k1", siteId: "s1", allowedOrigins: [], lastUsedAt: Date.now() }));
    const res = await app.request("/api/v1/site", { headers: auth() }, broken, ctx() as unknown as ExecutionContext);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: { code: "internal", message: "Internal error." } });
  });
});

describe("serializers", () => {
  it("fall back sensibly on missing dates / bad faq", () => {
    const row = {
      id: "x", slug: "s", title: "T", description: "", keyword: null, blogType: null,
      publishedAt: null, updatedAt: new Date(1000), createdAt: new Date(500), chars: 0,
    };
    const s = serializePostSummary(row, "https://b.example");
    expect(s.publishedAt).toBe(new Date(500).toISOString());
    expect(s.readingMinutes).toBe(1);
    const full = serializePost({ ...row, html: "<p/>", markdown: "", faq: [{ q: 1 }, { q: "a", a: "b" }, "x"] }, "https://b.example");
    expect(full.faq).toEqual([{ q: "a", a: "b" }]);
  });
});
