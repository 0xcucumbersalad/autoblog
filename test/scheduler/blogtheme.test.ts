import { describe, expect, it } from "vitest";
import { BLOG_CSP, SECURITY_HEADERS, blogPageKey } from "../../server/blog";
import { cleanLinks, previewContext, renderIndex, renderIndexPage, renderPost, renderPostPage, type BlogContext } from "../../server/blog/render";
import { DEFAULT_THEME, resolveTheme } from "../../server/theme";
import type { BlogTheme } from "../../shared/theme";
import { PLANS } from "../../shared/plans";

const theme = (t: Partial<BlogTheme> = {}): BlogTheme => ({ ...DEFAULT_THEME, logoText: "Acme", ...t });
const ctx = (t: Partial<BlogTheme> = {}, extra: Partial<BlogContext> = {}): BlogContext => ({
  siteSlug: "acme",
  blogTitle: "Acme Blog",
  siteDomain: "acme.com",
  description: "Notes",
  canonicalBase: "https://acme.com/blog",
  prefix: "/blog",
  showBadge: false,
  theme: theme(t),
  ...extra,
});
const post = {
  slug: "hello",
  title: "Hello",
  description: "About hello",
  publishedAt: new Date("2026-12-01T10:00:00Z"),
  readingMinutes: 4,
  html: "<p>Body</p>",
  faq: [{ q: "Why?", a: "Because." }],
};
const others = [1, 2, 3, 4].map((i) => ({ ...post, slug: `p${i}`, title: `Post ${i}` }));
const styleOf = (html: string) => /<style>([\s\S]*?)<\/style>/.exec(html)![1]!;
const headerOf = (html: string) => /<header class="site[^"]*">([\s\S]*?)<\/header>/.exec(html)![1]!;

describe("header", () => {
  it("renders the logo image when set", () => {
    const h = headerOf(renderIndex(ctx({ logoUrl: "https://acme.com/logo.svg" }), [], 1, false));
    expect(h).toContain('<a class="brand" href="https://acme.com/"><img src="https://acme.com/logo.svg" alt="Acme" height="32"></a>');
  });
  it("falls back to logo text, and rejects non-https logo URLs", () => {
    expect(headerOf(renderIndex(ctx(), [], 1, false))).toContain('<a class="brand" href="https://acme.com/">Acme</a>');
    const h = headerOf(renderIndex(ctx({ logoUrl: "javascript:alert(1)" }), [], 1, false));
    expect(h).not.toContain("<img");
    expect(h).not.toContain("javascript:");
  });
  it("nav links are escaped, https-only, capped, and Blog is current", () => {
    const nav = [
      { label: `<b>x</b>"`, href: "https://acme.com/a?x=1&y=2" },
      { label: "Bad", href: "javascript:alert(1)" },
      { label: "Http", href: "http://acme.com/" },
      ...Array.from({ length: 10 }, (_, i) => ({ label: `L${i}`, href: `https://acme.com/${i}` })),
    ];
    const h = headerOf(renderIndex(ctx({ nav }), [], 1, false));
    expect(h).toContain("&lt;b&gt;x&lt;/b&gt;&quot;");
    expect(h).toContain('href="https://acme.com/a?x=1&amp;y=2"');
    expect(h).not.toContain("javascript:");
    expect(h).not.toContain("http://acme.com/");
    expect(h).not.toContain(">L5<"); // capped at 6 incl. first valid
    expect(h).toContain('<a href="/blog/" aria-current="page">Blog</a>');
    expect(h).toContain('<details class="nav menu">');
    expect(cleanLinks(nav, 6)).toHaveLength(6);
  });
});

describe("fonts, favicon, CSS", () => {
  it("adds Google Fonts links only for fonts.googleapis.com", () => {
    const ok = renderIndex(ctx({ fonts: { heading: "Inter", body: "Inter", googleFontsUrl: "https://fonts.googleapis.com/css2?family=Inter&display=swap" } }), [], 1, false);
    expect(ok).toContain('<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>');
    expect(ok).toContain('<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter&amp;display=swap">');
    for (const bad of ["https://evil.com/css?family=Inter", "https://fonts.googleapis.com.evil.com/css", "http://fonts.googleapis.com/css", `https://fonts.googleapis.com/css"><script>`]) {
      const html = renderIndex(ctx({ fonts: { heading: "Inter", body: "Inter", googleFontsUrl: bad } }), [], 1, false);
      expect(html).not.toContain("fonts.gstatic.com");
      expect(html).not.toContain("<script>");
    }
  });
  it("CSS uses theme vars and no hard-coded dark override", () => {
    const css = styleOf(renderIndex(ctx({ colors: { ...DEFAULT_THEME.colors, accent: "#ff0055" } }), [], 1, false));
    expect(css).toMatch(/^:root\{--ab-bg:#[0-9a-f]{6};/);
    expect(css).toContain("--ab-accent:#ff0055");
    expect(css).toContain("color-scheme:light");
    expect(css).not.toContain("prefers-color-scheme");
    expect(styleOf(renderIndex(ctx({ isDark: true }), [], 1, false))).toContain("color-scheme:dark");
  });
  it("malicious theme values cannot break out of <style>", () => {
    const evil = `</style><script>alert(1)</script>`;
    const t = theme({
      logoText: evil,
      logoUrl: `https://x.com/"><script>`,
      faviconUrl: `javascript:${evil}`,
      colors: { bg: evil, surface: "red;}body{x", text: evil, muted: evil, line: evil, accent: evil, onAccent: evil, link: evil },
      fonts: { heading: `Inter"; } ${evil}`, body: evil, googleFontsUrl: evil },
      radiusPx: `9px;}${evil}` as unknown as number,
      nav: [{ label: evil, href: `https://a.com/${evil}` }],
      footer: [{ label: evil, href: evil }],
    });
    const html = renderPost({ ...ctx(), theme: t }, post, others);
    expect(html).not.toContain("<script>alert");
    expect(html.match(/<\/style>/g)).toHaveLength(1);
    expect(html.match(/<script/g)).toHaveLength(2); // JSON-LD only
    const css = styleOf(html);
    expect(css).not.toMatch(/[<>]/);
    expect(html).not.toContain('rel="icon"');
  });
  it("favicon link for https/data URLs only", () => {
    expect(renderIndex(ctx({ faviconUrl: "https://acme.com/f.ico" }), [], 1, false)).toContain('<link rel="icon" href="https://acme.com/f.ico">');
    expect(renderIndex(ctx({ faviconUrl: "data:image/png;base64,AAAA" }), [], 1, false)).toContain('<link rel="icon" href="data:image/png;base64,AAAA">');
    expect(renderIndex(ctx({ faviconUrl: "http://acme.com/f.ico" }), [], 1, false)).not.toContain('rel="icon"');
  });
});

describe("layout + post page", () => {
  it("legacy layout grid vs list markup (no template)", () => {
    const grid = renderIndex(ctx({ layout: "grid", template: undefined as never }), others, 1, false);
    expect(grid).toContain('<ul class="grid cards">');
    expect(grid).toContain('<a class="card" href="/blog/p1">');
    expect(grid).toContain("4 min read");
    expect(grid).not.toContain('<ul class="posts">');
    const list = renderIndex(ctx({ layout: "list", template: undefined as never }), others, 1, false);
    expect(list).toContain('<ul class="posts">');
    expect(list).not.toContain('<ul class="grid');
  });
  it("post page has FAQ, CTA, and 3 more posts (excluding itself)", () => {
    const html = renderPost(ctx({ template: "cards" }), post, [{ ...post }, ...others]);
    expect(html).toContain('<a class="btn btn-filled" href="https://acme.com/">Visit Acme</a>');
    expect(html).toContain("Frequently asked questions");
    expect(html).toContain("Related");
    expect(html).toContain('href="/blog/p3"');
    expect(html).not.toContain('href="/blog/p4"');
    expect(html).not.toContain('class="card" href="/blog/hello"');
  });
  it("footer: links, copyright, RSS, badge when enabled, never on the self-hosted plan", () => {
    const footer = [{ label: "Privacy", href: "https://acme.com/privacy" }];
    const free = renderIndex(ctx({ footer }, { showBadge: true }), [], 1, false);
    expect(free).toContain('<a href="https://acme.com/privacy">Privacy</a>');
    expect(free).toContain(`&copy; ${new Date().getUTCFullYear()} <a href="https://acme.com/">Acme</a>`);
    expect(free).toContain('href="/blog/rss.xml">RSS</a>');
    expect(free).toContain("Made with AutoBlog");
    for (const plan of ["free", "starter", "growth", "agency"] as const) {
      expect(renderIndex(ctx({}, { showBadge: PLANS[plan].showBadge }), [], 1, false)).not.toContain("Made with");
    }
  });
  it("preview exports render", () => {
    const c = previewContext({ siteSlug: "acme", blogTitle: "Acme Blog", siteDomain: "acme.com", theme: resolveTheme(null, "Acme"), showBadge: true });
    expect(renderIndexPage(c, others)).toContain("Post 1");
    expect(renderPostPage(c, post, others)).toContain("Visit Acme");
  });
});

describe("headers + cache", () => {
  it("CSP string", () => {
    expect(BLOG_CSP).toBe(
      "default-src 'none'; img-src https: data:; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'",
    );
    expect(SECURITY_HEADERS["Content-Security-Policy"]).toBe(BLOG_CSP);
    expect(SECURITY_HEADERS["X-Content-Type-Options"]).toBe("nosniff");
  });
  it("page cache key changes with the theme and keeps the site prefix", () => {
    const a = blogPageKey("s1", theme(), "Acme.com", "/blog/");
    const b = blogPageKey("s1", theme({ radiusPx: 2 }), "acme.com", "/blog/");
    expect(a).not.toBe(b);
    expect(a.startsWith("page:s1:")).toBe(true);
    expect(a).toBe(blogPageKey("s1", theme(), "acme.com", "/blog/"));
  });
});
