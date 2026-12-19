import { describe, expect, it, vi } from "vitest";
import {
  EMBED_SNIPPET,
  buildEmbedScript,
  embedApiBase,
  handleEmbedScript,
  safeOrigin,
} from "../../server/embed/index";
import { WIDGET_SOURCE } from "../../server/embed/widget.js";
import { FakeDocument, FakeNode } from "./fake-dom";

const KEY = "ab_pk_" + "A1b2C3d4".repeat(4);
const BASE = "https://app.test/api/v1";

type FetchFn = (url: string, init?: { headers?: Record<string, string> }) => Promise<unknown>;

function json(status: number, body: unknown) {
  return Promise.resolve({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) });
}

function post(i: number, extra: Record<string, unknown> = {}) {
  return {
    id: "p" + i,
    slug: "post-" + i,
    title: "Post " + i,
    description: "Desc " + i,
    url: "https://blog.example.com/post-" + i,
    publishedAt: "2026-03-0" + ((i % 9) + 1) + "T10:00:00.000Z",
    updatedAt: "2026-03-01T10:00:00.000Z",
    readingMinutes: 4,
    keyword: null,
    type: null,
    ...extra,
  };
}

function setup(attrs: Record<string, string>, fetchImpl?: FetchFn, opts: { readyState?: string } = {}) {
  const document = new FakeDocument(opts.readyState);
  const host = new FakeNode("div");
  host.setAttribute("data-autoblog", "");
  for (const [k, v] of Object.entries(attrs)) host.setAttribute(k, v);
  document.body.appendChild(host);
  const window: Record<string, any> = {};
  const fetch = vi.fn(fetchImpl ?? (() => json(200, { data: [post(1)] })));
  const console = { warn: vi.fn() };
  const run = () =>
    new Function("window", "document", "fetch", "console", buildEmbedScript(BASE))(window, document, fetch, console);
  run();
  return { document, host, window, fetch, console, run };
}

const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};

const box = (host: FakeNode) => host.shadowRoot!.children.find((c) => c.tagName === "DIV")!;
const items = (host: FakeNode) => box(host).querySelectorAll("li");

describe("widget source", () => {
  it("is small and has a single placeholder", () => {
    expect(new TextEncoder().encode(WIDGET_SOURCE).length).toBeLessThan(8192);
    expect(WIDGET_SOURCE.split("__API_BASE__").length).toBe(2);
  });
  it("never uses innerHTML / insertAdjacentHTML / eval", () => {
    expect(WIDGET_SOURCE).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/);
  });
});

describe("attribute parsing", () => {
  it("uses defaults: limit 6, list layout, inherit theme, Bearer header", async () => {
    const { host, fetch } = setup({ "data-key": KEY });
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as [string, any];
    expect(url).toBe(BASE + "/posts?limit=6");
    expect(init.headers.Authorization).toBe("Bearer " + KEY);
    expect(box(host).getAttribute("class")).toBe("ab ab-list ab-inherit");
    await flush();
  });

  it("clamps limit to 1..24 and falls back to 6 on garbage", () => {
    expect(setup({ "data-key": KEY, "data-limit": "100" }).fetch.mock.calls[0][0]).toBe(BASE + "/posts?limit=24");
    expect(setup({ "data-key": KEY, "data-limit": "0" }).fetch.mock.calls[0][0]).toBe(BASE + "/posts?limit=1");
    expect(setup({ "data-key": KEY, "data-limit": "abc" }).fetch.mock.calls[0][0]).toBe(BASE + "/posts?limit=6");
    expect(setup({ "data-key": KEY, "data-limit": "3" }).fetch.mock.calls[0][0]).toBe(BASE + "/posts?limit=3");
  });

  it("accepts grid layout and light/dark themes, ignores unknown values", () => {
    expect(box(setup({ "data-key": KEY, "data-layout": "grid", "data-theme": "dark" }).host).getAttribute("class")).toBe(
      "ab ab-grid ab-dark",
    );
    expect(box(setup({ "data-key": KEY, "data-theme": "light" }).host).getAttribute("class")).toBe("ab ab-list ab-light");
    expect(box(setup({ "data-key": KEY, "data-layout": "x", "data-theme": "<b>" }).host).getAttribute("class")).toBe(
      "ab ab-list ab-inherit",
    );
  });

  it("rejects invalid keys without calling the API", () => {
    for (const key of ["", "ab_pk_short", "ab_sk_" + "a".repeat(32), KEY + "x", "ab_pk_" + "a".repeat(31) + "!"]) {
      const { host, fetch, console } = setup({ "data-key": key });
      expect(fetch).not.toHaveBeenCalled();
      expect(box(host).textContent).toBe("Posts couldn't load.");
      expect(console.warn.mock.calls[0][0]).toContain("invalid_key");
    }
  });

  it("honours data-api (http/https only)", () => {
    expect(setup({ "data-key": KEY, "data-api": "http://localhost:8787/api/v1/" }).fetch.mock.calls[0][0]).toBe(
      "http://localhost:8787/api/v1/posts?limit=6",
    );
    for (const api of ["javascript:alert(1)", "data:text/plain,x", "not a url"]) {
      const { fetch, console } = setup({ "data-key": KEY, "data-api": api });
      expect(fetch).not.toHaveBeenCalled();
      expect(console.warn.mock.calls[0][0]).toContain("invalid_api");
    }
  });

  it("data-show limits the metadata", async () => {
    const { host } = setup({ "data-key": KEY, "data-show": "readingTime" });
    await flush();
    const li = items(host)[0];
    expect(li.querySelector("p")).toBeNull();
    expect(li.querySelector("time")).toBeNull();
    expect(li.querySelector("span")!.textContent).toBe("4 min read");
  });
});

describe("rendering", () => {
  it("shows a skeleton, then renders N posts with link, description, date and reading time", async () => {
    const data = Array.from({ length: 4 }, (_, i) => post(i + 1));
    const { host } = setup({ "data-key": KEY, "data-limit": "4" }, () => json(200, { data, total: 4 }));
    expect(box(host).getAttribute("aria-busy")).toBe("true");
    expect(box(host).querySelectorAll("li").every((l) => l.getAttribute("class") === "sk")).toBe(true);
    await flush();
    expect(box(host).getAttribute("aria-busy")).toBeNull();
    const lis = items(host);
    expect(lis).toHaveLength(4);
    const a = lis[0].querySelector("a")!;
    expect(a.textContent).toBe("Post 1");
    expect(a.getAttribute("href")).toBe("https://blog.example.com/post-1");
    expect(a.getAttribute("rel")).toBe("noopener");
    expect(lis[0].querySelector("p")!.textContent).toBe("Desc 1");
    const time = lis[0].querySelector("time")!;
    expect(time.getAttribute("datetime")).toBe(data[0].publishedAt);
    expect(time.textContent).toBe(
      new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" }).format(
        new Date(data[0].publishedAt),
      ),
    );
    expect(lis[0].querySelector("span")!.textContent).toBe("4 min read");
    expect(box(host).querySelector("ul")!.getAttribute("role")).toBe("list");
  });

  it("never renders more than the limit even if the API returns more", async () => {
    const data = Array.from({ length: 10 }, (_, i) => post(i));
    const { host } = setup({ "data-key": KEY, "data-limit": "2" }, () => json(200, { data }));
    await flush();
    expect(items(host)).toHaveLength(2);
  });

  it("treats HTML in titles/descriptions as text (no element injection)", async () => {
    const evil = '<img src=x onerror="alert(1)"><script>alert(2)</script>';
    const { host } = setup({ "data-key": KEY }, () => json(200, { data: [post(1, { title: evil, description: evil })] }));
    await flush();
    const li = items(host)[0];
    expect(li.querySelector("a")!.textContent).toBe(evil);
    expect(li.querySelector("a")!.children).toHaveLength(0);
    expect(li.querySelector("p")!.textContent).toBe(evil);
    expect(box(host).querySelectorAll("img")).toHaveLength(0);
    expect(box(host).querySelectorAll("script")).toHaveLength(0);
  });

  it("does not link non-https URLs", async () => {
    const urls = ["javascript:alert(1)", "http://blog.example.com/x", "data:text/html,<b>", "//evil.com", " https://x.com", 42];
    const data = urls.map((url, i) => post(i, { url }));
    const { host } = setup({ "data-key": KEY, "data-limit": "24" }, () => json(200, { data }));
    await flush();
    const lis = items(host);
    expect(lis).toHaveLength(urls.length);
    for (const li of lis) {
      expect(li.querySelector("a")).toBeNull();
      expect(li.querySelector("span")!.getAttribute("class")).toBe("t");
    }
  });

  it("skips invalid dates and non-positive reading times", async () => {
    const { host } = setup({ "data-key": KEY }, () =>
      json(200, { data: [post(1, { publishedAt: "nope", readingMinutes: 0 })] }),
    );
    await flush();
    const li = items(host)[0];
    expect(li.querySelector("time")).toBeNull();
    expect(li.querySelector("div")).toBeNull();
  });

  it("shows the empty state", async () => {
    const { host } = setup({ "data-key": KEY }, () => json(200, { data: [], total: 0 }));
    await flush();
    expect(box(host).textContent).toBe("No posts yet.");
  });

  it("shows the error state and warns with the API error code", async () => {
    const { host, console } = setup({ "data-key": KEY }, () =>
      json(401, { error: { code: "unauthorized", message: "bad key" } }),
    );
    await flush();
    expect(box(host).textContent).toBe("Posts couldn't load.");
    expect(box(host).querySelector("p")!.getAttribute("class")).toBe("msg");
    expect(console.warn.mock.calls[0][0]).toContain("unauthorized");
  });

  it("handles network failures and non-JSON responses", async () => {
    const a = setup({ "data-key": KEY }, () => Promise.reject(new TypeError("Failed to fetch")));
    const b = setup({ "data-key": KEY }, () =>
      Promise.resolve({ ok: false, status: 502, json: () => Promise.reject(new SyntaxError("x")) }),
    );
    await flush();
    expect(box(a.host).textContent).toBe("Posts couldn't load.");
    expect(a.console.warn.mock.calls[0][0]).toContain("network_error");
    expect(box(b.host).textContent).toBe("Posts couldn't load.");
    expect(b.console.warn.mock.calls[0][0]).toContain("http_502");
  });
});

describe("lifecycle", () => {
  it("is idempotent and AutoBlog.render() picks up new nodes", async () => {
    const { document, window, fetch, run } = setup({ "data-key": KEY });
    expect(typeof window.AutoBlog.render).toBe("function");
    window.AutoBlog.render();
    run(); // script included twice
    expect(fetch).toHaveBeenCalledTimes(1);
    const extra = new FakeNode("section");
    extra.setAttribute("data-autoblog", "");
    extra.setAttribute("data-key", KEY);
    document.body.appendChild(extra);
    window.AutoBlog.render();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(extra.getAttribute("data-autoblog-ready")).toBe("");
    await flush();
  });

  it("render(root) scans only within root, including root itself", () => {
    const { document, window, fetch } = setup({ "data-key": KEY });
    const a = new FakeNode("div");
    a.setAttribute("data-autoblog", "");
    a.setAttribute("data-key", KEY);
    const b = new FakeNode("div");
    b.setAttribute("data-autoblog", "");
    b.setAttribute("data-key", KEY);
    document.body.appendChild(a);
    document.body.appendChild(b);
    window.AutoBlog.render(a);
    expect(a.shadowRoot).not.toBeNull();
    expect(b.shadowRoot).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("also runs on DOMContentLoaded while loading", () => {
    const { document, window, fetch } = setup({ "data-key": KEY }, undefined, { readyState: "loading" });
    expect(document.listeners.DOMContentLoaded).toHaveLength(1);
    const late = new FakeNode("div");
    late.setAttribute("data-autoblog", "");
    late.setAttribute("data-key", KEY);
    document.body.appendChild(late);
    document.fire("DOMContentLoaded");
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(window.AutoBlog).toBeDefined();
  });

  it("styles live in the shadow root and make no external requests", () => {
    const { host } = setup({ "data-key": KEY });
    const style = host.shadowRoot!.children[0];
    expect(style.tagName).toBe("STYLE");
    expect(style.textContent).toContain("font:inherit");
    expect(style.textContent).toContain("minmax(220px,1fr)");
    expect(style.textContent).not.toMatch(/url\(|@import/);
  });
});

describe("handler", () => {
  const env = (APP_URL: string) => ({ APP_URL }) as unknown as Env;
  const req = new Request("https://edge.test/embed.js");

  it("serves the script with the required headers", async () => {
    const res = handleEmbedScript(req, env("https://autoblog.app"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/javascript; charset=utf-8");
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=300, s-maxage=3600");
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(res.headers.get("X-Content-Type-Options")).toBe("nosniff");
    const body = await res.text();
    expect(body).toContain('var BASE="https://autoblog.app/api/v1"');
    expect(body).not.toContain("__API_BASE__");
    expect(() => new Function(body)).not.toThrow();
  });

  it("uses only the origin of APP_URL", () => {
    expect(embedApiBase("https://autoblog.app/some/path?q=1#h", req.url)).toBe("https://autoblog.app/api/v1");
    expect(embedApiBase("http://localhost:5173/", req.url)).toBe("http://localhost:5173/api/v1");
  });

  it("falls back to the request origin when APP_URL is unsafe", () => {
    for (const bad of [
      'javascript:alert(1)//"',
      "ftp://x.com",
      'https://a";alert(1);"',
      "https://a'+alert(1)+'.com",
      "https://user:pw@x.com",
      "",
      "not a url",
    ]) {
      expect(safeOrigin(bad)).toBeNull();
      expect(embedApiBase(bad, req.url)).toBe("https://edge.test/api/v1");
    }
  });

  it("a malicious base cannot break out of the string literal", () => {
    const payload = 'x";globalThis.pwned=1;"</script><script>alert(1)</script>\u2028';
    const src = buildEmbedScript(payload);
    expect(src).not.toContain("</script>");
    const m = /var BASE=("(?:[^"\\]|\\.)*"),KEY=/.exec(src)!;
    expect(JSON.parse(m[1])).toBe(payload);
    const g = globalThis as { pwned?: number };
    const document = new FakeDocument();
    new Function("window", "document", "fetch", "console", src)({}, document, vi.fn(), { warn() {} });
    expect(g.pwned).toBeUndefined();
  });
});

describe("EMBED_SNIPPET", () => {
  it("returns the two-line snippet", () => {
    expect(EMBED_SNIPPET(KEY, "https://autoblog.app/")).toBe(
      `<div data-autoblog data-key="${KEY}" data-limit="6" data-layout="list"></div>\n` +
        `<script src="https://autoblog.app/embed.js" async></script>`,
    );
  });
  it("escapes attribute values", () => {
    const s = EMBED_SNIPPET('"><script>', "javascript:alert(1)");
    expect(s).not.toContain("<script>\"");
    expect(s).toContain('data-key="&quot;&gt;&lt;script&gt;"');
    expect(s).toContain('src="https://autoblog.app/embed.js"');
  });
});
