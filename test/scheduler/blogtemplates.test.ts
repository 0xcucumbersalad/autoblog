import { describe, expect, it } from "vitest";
import { blogPageKey } from "../../server/blog";
import { renderPreviewHtml, previewPosts, type PreviewInput } from "../../server/blog/preview";
import { renderIndex, renderNotFound, renderPost, templateOf, type BlogContext } from "../../server/blog/render";
import { themeHash } from "../../server/blog/theme-css";
import { DEFAULT_THEME, resolveTheme } from "../../server/theme";
import type { BlogTemplate, BlogTheme } from "../../shared/theme";

type Style = BlogTheme["style"];
const theme = (t: Partial<BlogTheme> = {}, s: Partial<Style> = {}, header: Partial<Style["header"]> = {}): BlogTheme => ({
  ...DEFAULT_THEME,
  logoText: "Acme",
  nav: [{ label: "Pricing", href: "https://acme.com/pricing" }],
  ...t,
  style: { ...DEFAULT_THEME.style, ...s, header: { ...DEFAULT_THEME.style.header, ...header } },
});
const ctx = (t: BlogTheme, extra: Partial<BlogContext> = {}): BlogContext => ({
  siteSlug: "acme",
  blogTitle: "Acme Blog",
  siteDomain: "acme.com",
  description: "Notes from Acme",
  canonicalBase: "https://acme.com/blog",
  prefix: "/blog",
  showBadge: false,
  theme: t,
  ...extra,
});
const posts = Array.from({ length: 8 }, (_, i) => ({
  slug: `p${i + 1}`,
  title: `Post ${i + 1}`,
  description: `About post ${i + 1}`,
  publishedAt: new Date(Date.UTC(2026, 11, 10 - i)),
  readingMinutes: 4,
}));
const post = { ...posts[0]!, slug: "hello", title: "Hello", html: '<p>Body</p><p><img src="https://acme.com/a.png" alt=""></p>', faq: [{ q: "Why?", a: "Because." }] };
const tpl = (template: BlogTemplate, s: Partial<Style> = {}, header: Partial<Style["header"]> = {}) => ctx(theme({ template }, s, header));
const styleOf = (html: string) => /<style>([\s\S]*?)<\/style>/.exec(html)![1]!;
const headerTag = (html: string) => /<header class="site[^"]*">/.exec(html)![0];

describe("templates: index pages", () => {
  it("minimal: centred column with a clean list", () => {
    const html = renderIndex(tpl("minimal"), posts, 1, false);
    expect(html).toContain('<body class="tpl-minimal">');
    expect(html).toContain('<div class="col">');
    expect(html).toContain('<ul class="posts">');
    expect(html).toContain('<a class="title-link" href="/blog/p1">Post 1</a>');
    expect(html).not.toContain('class="sidebar"');
    expect(html).not.toContain("mag-featured");
  });
  it("magazine: featured latest, 2-column grid, compact list of older posts", () => {
    const html = renderIndex(tpl("magazine"), posts, 1, true);
    expect(html).toContain('<section class="mag-featured" aria-labelledby="latest-h"><h2 id="latest-h" class="section-h">Latest</h2>');
    const featured = /<article class="featured">([\s\S]*?)<\/article>/.exec(html)![1]!;
    expect(featured).toContain("Post 1");
    expect(featured).toContain("About post 1");
    expect(html).toContain('<ul class="mag-grid">');
    const grid = /<ul class="mag-grid">([\s\S]*?)<\/ul>/.exec(html)![1]!;
    expect(grid.match(/<li>/g)).toHaveLength(4);
    expect(grid).toContain("Post 2");
    expect(grid).not.toContain("Post 1<");
    const older = /<ul class="mag-list">([\s\S]*?)<\/ul>/.exec(html)![1]!;
    expect(older).toContain("Post 6");
    expect(older).toContain("Post 8");
    expect(html).toContain('href="/blog/page/2"');
    // Page 2 has no featured block.
    expect(renderIndex(tpl("magazine"), posts, 2, false)).not.toContain("mag-featured");
  });
  it("cards: auto-fill card grid with accent strip and line clamp", () => {
    const html = renderIndex(tpl("cards"), posts, 1, false);
    expect(html).toContain('<ul class="grid cards">');
    expect(html).toContain('<a class="card" href="/blog/p1"><span class="strip" aria-hidden="true"></span>');
    const css = styleOf(html);
    expect(css).toContain("minmax(min(260px,100%),1fr)");
    expect(css).toContain("-webkit-line-clamp:3");
    expect(css).toContain(".card:hover{border-color:var(--ab-accent)}");
  });
  it("sidebar: main list + aside with about, CTA, nav, RSS", () => {
    const html = renderIndex(tpl("sidebar", { buttonVariant: "outline" }), posts, 1, false);
    expect(html).toContain('<div class="page with-sidebar"><div class="main-col">');
    const aside = /<aside class="sidebar" aria-label="About Acme">([\s\S]*?)<\/aside>/.exec(html)![1]!;
    expect(aside).toContain("<h2>About Acme</h2><p>Notes from Acme</p>");
    expect(aside).toContain('<a class="btn btn-outline" href="https://acme.com/">Visit acme.com</a>');
    expect(aside).toContain('<a href="https://acme.com/pricing">Pricing</a>');
    expect(aside).toContain('<a href="/blog/rss.xml">RSS feed</a>');
    expect(styleOf(html)).toContain("@media (min-width:960px){.with-sidebar{grid-template-columns:minmax(0,1fr) 300px");
    // Sidebar comes after the main column in source order (mobile: sidebar after content).
    expect(html.indexOf('class="main-col"')).toBeLessThan(html.indexOf('class="sidebar"'));
  });
  it("empty blog renders for every template", () => {
    for (const t of ["minimal", "magazine", "cards", "sidebar"] as const) {
      expect(renderIndex(tpl(t), [], 1, false)).toContain("No posts yet");
    }
  });
  it("unknown template falls back safely", () => {
    expect(templateOf(theme({ template: `x"><script>` as never }))).toBe("minimal");
    expect(templateOf(theme({ template: undefined as never, layout: "grid" }))).toBe("cards");
  });
});

describe("templates: post pages", () => {
  it("minimal: big title, meta, FAQ, more posts list, CTA", () => {
    const html = renderPost(tpl("minimal"), post, posts);
    expect(html).toContain('<header class="post-head"><h1>Hello</h1>');
    expect(html).toContain("Frequently asked questions");
    expect(html).toContain('<h2 id="more-h">More posts</h2><ul class="posts compact">');
    expect(html).toContain('<aside class="cta"');
  });
  it("magazine: hero with description and 3-card 'More stories' row", () => {
    const html = renderPost(tpl("magazine"), post, posts);
    expect(html).toContain('<header class="post-hero"><h1>Hello</h1>');
    expect(html).toContain('<p class="lede">About post 1</p>');
    expect(html).toContain('<h2 id="more-h">More stories</h2><ul class="row3">');
    expect(/<ul class="row3">([\s\S]*?)<\/ul>/.exec(html)![1]!.match(/class="card"/g)).toHaveLength(3);
  });
  it("cards: related card grid", () => {
    const html = renderPost(tpl("cards"), post, posts);
    expect(html).toContain('<h2 id="more-h">Related</h2><ul class="grid cards">');
  });
  it("sidebar: article + same sidebar, no duplicate CTA", () => {
    const html = renderPost(tpl("sidebar"), post, posts);
    expect(html).toContain('<div class="page with-sidebar"><div class="main-col"><article>');
    expect(html).toContain('<aside class="sidebar"');
    expect(html).not.toContain('<aside class="cta"');
  });
});

describe("header variants + style application", () => {
  it("tone and logo position classes", () => {
    expect(headerTag(renderIndex(tpl("minimal", {}, { tone: "light", logoPosition: "left" }), [], 1, false))).toBe('<header class="site hdr-light logo-left">');
    expect(headerTag(renderIndex(tpl("minimal", {}, { tone: "dark", logoPosition: "center" }), [], 1, false))).toBe('<header class="site hdr-dark logo-center">');
    expect(headerTag(renderIndex(tpl("cards", {}, { tone: "brand" }), [], 1, false))).toContain("hdr-brand");
    expect(headerTag(renderIndex(tpl("cards", {}, { tone: "evil" as never, logoPosition: "x" as never }), [], 1, false))).toBe('<header class="site hdr-light logo-left">');
    const css = styleOf(renderIndex(tpl("minimal"), [], 1, false));
    expect(css).toContain("background:var(--ab-header-bg, var(--ab-bg))");
    expect(css).toContain("color:var(--ab-header-text, var(--ab-text))");
    expect(css).toContain(".logo-center .hdr-inner{flex-direction:column");
    expect(css).toContain("header.site.hdr-light{border-bottom:1px solid var(--ab-line)}");
  });
  it("mobile nav collapses into <details>", () => {
    expect(renderIndex(tpl("magazine"), [], 1, false)).toContain('<details class="nav menu"><summary aria-label="Menu">Menu</summary>');
  });
  it("CTA button variants", () => {
    for (const v of ["filled", "outline", "pill"] as const) {
      const html = renderPost(tpl("minimal", { buttonVariant: v }), post, []);
      expect(html).toContain(`<a class="btn btn-${v}" href="https://acme.com/">Visit Acme</a>`);
    }
    expect(renderPost(tpl("minimal", { buttonVariant: `x" onclick="` as never }), post, [])).toContain('class="btn btn-filled"');
    const css = styleOf(renderPost(tpl("minimal"), post, []));
    expect(css).toContain(".btn-outline{background:transparent;color:var(--ab-link)}");
    expect(css).toContain("border-radius:var(--ab-button-radius, 999px)");
  });
  it("heading, spacing, width and image vars are used", () => {
    const css = styleOf(renderPost(tpl("minimal"), post, []));
    for (const v of ["--ab-heading-weight", "--ab-heading-transform", "--ab-heading-tracking", "--ab-content-width", "--ab-page-width", "--ab-image-radius", "--ab-image-shadow"]) {
      expect(css).toContain(`var(${v}`);
    }
    expect(css).toContain("calc(44px * var(--ab-space, 1))");
  });
});

describe("escaping with malicious values across templates", () => {
  const evil = `"><script>alert(1)</script>`;
  const badTheme = (template: BlogTemplate) =>
    theme(
      {
        template,
        logoText: evil,
        nav: [{ label: evil, href: `https://a.com/${evil}` }, { label: "x", href: "javascript:alert(1)" }],
        footer: [{ label: evil, href: evil }],
      },
      { buttonVariant: evil as never, headingWeight: evil as never, contentWidthPx: evil as never, pageWidthPx: evil as never },
      { tone: evil as never, logoPosition: evil as never, bg: evil, text: evil },
    );
  for (const t of ["minimal", "magazine", "cards", "sidebar"] as const) {
    it(`${t}: no injection`, () => {
      const c = ctx(badTheme(t), { blogTitle: evil, description: evil, siteDomain: `acme.com/${evil}` });
      const p = { ...post, title: evil, description: evil, faq: [{ q: evil, a: evil }] };
      const list = posts.map((x) => ({ ...x, title: evil, description: evil }));
      for (const html of [renderIndex(c, list, 1, true), renderPost(c, p, list), renderNotFound(c)]) {
        expect(html).not.toContain("<script>alert");
        expect(html).not.toContain("javascript:");
        expect(html.match(/<\/style>/g)).toHaveLength(1);
        expect(styleOf(html)).not.toMatch(/[<>]/);
      }
    });
  }
});

describe("cache key", () => {
  it("changes with template and style", () => {
    const base = theme({ template: "minimal" });
    const k = (t: BlogTheme) => blogPageKey("s1", t, "acme.com", "/blog/");
    expect(k(base)).not.toBe(k(theme({ template: "magazine" })));
    expect(k(base)).not.toBe(k(theme({ template: "minimal" }, { buttonVariant: "pill" })));
    expect(k(base)).not.toBe(k(theme({ template: "minimal" }, {}, { logoPosition: "center" })));
    expect(themeHash(base)).toBe(themeHash(theme({ template: "minimal" })));
  });
});

describe("preview", () => {
  const input = (t: Partial<PreviewInput> = {}): PreviewInput => ({
    theme: resolveTheme(null, "Acme"),
    blogTitle: "Acme Blog",
    siteDomain: "acme.com",
    siteSlug: "acme",
    showBadge: true,
    posts: [{ slug: "real", title: "Our real post", description: "Real", publishedAt: "2026-12-01T00:00:00Z", readingMinutes: 3 }],
    page: "index",
    ...t,
  });
  it("fills up to 6 posts, real ones first", () => {
    const list = previewPosts(input());
    expect(list).toHaveLength(6);
    expect(list[0]!.title).toBe("Our real post");
    expect(list.map((p) => p.title)).toContain("How we work");
    const many = Array.from({ length: 9 }, (_, i) => ({ slug: `s${i}`, title: `T${i}`, description: "", publishedAt: null, readingMinutes: 2 }));
    expect(previewPosts({ posts: many })).toHaveLength(6);
  });
  it("is a full document without scripts, using the real templates, and links are inert or open new tabs", () => {
    for (const template of ["minimal", "magazine", "cards", "sidebar"] as const) {
      for (const page of ["index", "post"] as const) {
        const html = renderPreviewHtml(input({ theme: { ...resolveTheme(null, "Acme"), template }, page }));
        expect(html.startsWith("<!doctype html>")).toBe(true);
        expect(html).not.toMatch(/<script/i);
        expect(html).toContain(`<body class="tpl-${template}">`);
        // In-blog links are "#", everything else opens in a new tab.
        const hrefs = [...html.matchAll(/<a ([^>]*)>/g)].map((m) => m[1]!);
        for (const a of hrefs) {
          if (/href="#/.test(a)) continue;
          expect(a).toContain('target="_blank" rel="noopener"');
        }
      }
    }
  });
  it("post page renders a sample article for typography", () => {
    const html = renderPreviewHtml(input({ page: "post" }));
    expect(html).toContain("<h1>Our real post</h1>");
    expect(html).toContain("<blockquote>");
    expect(html).toContain("<table>");
    expect(html).toContain("<ul>");
    expect(html).toContain("Frequently asked questions");
  });
  it("escapes malicious input", () => {
    const evil = `"><script>alert(1)</script>`;
    const html = renderPreviewHtml(
      input({ blogTitle: evil, siteDomain: evil, siteSlug: evil, posts: [{ slug: evil, title: evil, description: evil, publishedAt: evil, readingMinutes: NaN }], page: "post" }),
    );
    expect(html).not.toMatch(/<script/i);
    expect(html).toContain("&lt;script&gt;");
    expect(renderPreviewHtml(input({ blogTitle: evil, posts: [] }))).not.toMatch(/<script/i);
  });
});
