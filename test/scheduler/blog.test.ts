import { describe, expect, it } from "vitest";
import { canonicalBaseFor, isBlogHost, matchRoute, parseBlogRequest } from "../../server/blog";
import { DEFAULT_THEME } from "../../server/theme";
import { escapeHtml, jsonLd, renderIndex, renderNotFound, renderPost, renderRss, renderSitemap, type BlogContext } from "../../server/blog/render";

type E = Parameters<typeof isBlogHost>[1];
const env = { BLOG_ROOT_DOMAIN: "autoblog.app", APP_URL: "https://app.autoblog.app" } as unknown as E;
const devEnv = { BLOG_ROOT_DOMAIN: "autoblog.app", APP_URL: "http://localhost:5173" } as unknown as E;
const u = (s: string) => new URL(s);

describe("isBlogHost", () => {
  it("matches slug subdomains of the root domain", () => {
    expect(isBlogHost(u("https://acme.autoblog.app/"), env)).toBe(true);
    expect(isBlogHost(u("https://acme.autoblog.app/blog/post"), env)).toBe(true);
  });
  it("excludes www, app, apex and nested subdomains", () => {
    expect(isBlogHost(u("https://www.autoblog.app/"), env)).toBe(false);
    expect(isBlogHost(u("https://app.autoblog.app/dashboard"), env)).toBe(false);
    expect(isBlogHost(u("https://autoblog.app/"), env)).toBe(false);
    expect(isBlogHost(u("https://a.b.autoblog.app/"), env)).toBe(false);
  });
  it("treats unknown hostnames as custom blog domains", () => {
    expect(isBlogHost(u("https://blog.customer.com/"), env)).toBe(true);
  });
  it("does not treat local/workers.dev/app hosts as blogs unless /_blog/", () => {
    expect(isBlogHost(u("http://localhost:5173/"), devEnv)).toBe(false);
    expect(isBlogHost(u("http://127.0.0.1:5173/api/x"), devEnv)).toBe(false);
    expect(isBlogHost(u("https://auto-blog.me.workers.dev/"), env)).toBe(false);
    expect(isBlogHost(u("http://localhost:5173/_blog/acme/"), devEnv)).toBe(true);
    expect(isBlogHost(u("http://acme.localhost:5173/"), devEnv)).toBe(true);
  });
});

describe("parseBlogRequest / matchRoute", () => {
  it("parses subdomain + /blog prefix", () => {
    expect(parseBlogRequest(u("https://acme.autoblog.app/blog/my-post"), env)).toEqual({ kind: "slug", slug: "acme", prefix: "/blog", rest: "/my-post" });
    expect(parseBlogRequest(u("https://acme.autoblog.app/blog"), env)).toEqual({ kind: "slug", slug: "acme", prefix: "/blog", rest: "/" });
    expect(parseBlogRequest(u("https://acme.autoblog.app/"), env)).toEqual({ kind: "slug", slug: "acme", prefix: "", rest: "/" });
  });
  it("parses dev path prefix", () => {
    expect(parseBlogRequest(u("http://localhost:5173/_blog/acme/page/2"), devEnv)).toEqual({ kind: "slug", slug: "acme", prefix: "/_blog/acme", rest: "/page/2" });
  });
  it("parses custom hosts", () => {
    expect(parseBlogRequest(u("https://blog.customer.com/rss.xml"), env)).toEqual({ kind: "host", host: "blog.customer.com", prefix: "", rest: "/rss.xml" });
  });
  it("routes", () => {
    expect(matchRoute("/")).toEqual({ type: "index", page: 1 });
    expect(matchRoute("/page/3")).toEqual({ type: "index", page: 3 });
    expect(matchRoute("/page/1")).toEqual({ type: "redirect", to: "/" });
    expect(matchRoute("/rss.xml")).toEqual({ type: "rss" });
    expect(matchRoute("/sitemap.xml")).toEqual({ type: "sitemap" });
    expect(matchRoute("/robots.txt")).toEqual({ type: "robots" });
    expect(matchRoute("/hello-world")).toEqual({ type: "post", slug: "hello-world" });
    expect(matchRoute("/hello-world/")).toEqual({ type: "post", slug: "hello-world" });
    expect(matchRoute("/a/b")).toEqual({ type: "notfound" });
    expect(matchRoute("/<script>")).toEqual({ type: "notfound" });
  });
  it("canonical base", () => {
    const site = { slug: "acme" };
    expect(canonicalBaseFor(env, site, [], null)).toBe("https://acme.autoblog.app");
    expect(canonicalBaseFor(env, site, [{ hostname: "acme.com", mode: "path" }], null)).toBe("https://acme.com/blog");
    expect(canonicalBaseFor(env, site, [{ hostname: "blog.acme.com", mode: "subdomain" }], null)).toBe("https://blog.acme.com");
    expect(canonicalBaseFor(env, site, [{ hostname: "blog.acme.com", mode: "subdomain" }], "blog.acme.com")).toBe("https://blog.acme.com");
  });
});

const evil = `"><script>alert(1)</script>`;
const ctx: BlogContext = {
  siteSlug: "acme",
  blogTitle: `Acme ${evil}`,
  siteDomain: "acme.com",
  description: `desc ${evil}`,
  canonicalBase: "https://acme.autoblog.app",
  prefix: "/blog",
  showBadge: true,
  theme: { ...DEFAULT_THEME, logoText: "Acme" },
};
const post = {
  slug: "hello",
  title: `Hello ${evil}`,
  description: `About ${evil}`,
  publishedAt: new Date("2026-12-01T10:00:00Z"),
  readingMinutes: 3,
  html: "<p>Safe body</p>",
  faq: [{ q: `Q ${evil}`, a: `A </script><script>alert(2)</script>` }],
};

describe("renderer escaping", () => {
  it("escapeHtml", () => {
    expect(escapeHtml(`<a href="x">'&`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;");
  });
  it("jsonLd cannot close the script tag", () => {
    expect(jsonLd({ a: "</script><script>x" })).not.toContain("</script>");
  });
  it("index page escapes all strings and uses the request prefix", () => {
    const html = renderIndex(ctx, [post], 1, true);
    expect(html).not.toContain("<script>alert(1)");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain('href="/blog/hello"');
    expect(html).toContain('href="/blog/page/2"');
    expect(html).toContain('<link rel="canonical" href="https://acme.autoblog.app/">');
    expect(html).toContain('type="application/rss+xml"');
  });
  it("post page escapes title/FAQ and JSON-LD", () => {
    const html = renderPost(ctx, post);
    expect(html).not.toContain("<script>alert(");
    expect(html).toContain("<p>Safe body</p>");
    expect(html).toContain('"@type":"Article"');
    expect(html).toContain('"@type":"FAQPage"');
    expect(html).toContain('<link rel="canonical" href="https://acme.autoblog.app/hello">');
    expect(html).toContain('property="og:title"');
    // Only the two JSON-LD script tags exist.
    expect(html.match(/<script/g)?.length).toBe(2);
  });
  it("badge only on plans that show it", () => {
    expect(renderPost(ctx, post)).toContain('href="https://autoblog.app/?ref=acme">Made with AutoBlog</a>');
    expect(renderPost({ ...ctx, showBadge: false }, post)).not.toContain("Made with");
    expect(renderPost(ctx, post)).not.toMatch(/nofollow/);
  });
  it("rss/sitemap escape and use canonical URLs", () => {
    const rss = renderRss(ctx, [post]);
    expect(rss).not.toContain("<script>");
    expect(rss).toContain("<link>https://acme.autoblog.app/hello</link>");
    const sm = renderSitemap(ctx, [post]);
    expect(sm).toContain("<loc>https://acme.autoblog.app/hello</loc>");
  });
  it("404 page", () => {
    expect(renderNotFound(null)).toContain("Blog not found");
    expect(renderNotFound(ctx)).toContain("noindex");
  });
});
