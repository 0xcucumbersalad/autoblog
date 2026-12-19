// Owner: blog-templates agent. Pure HTML/XML templates for customer blogs.
// Four templates (minimal, magazine, cards, sidebar) share one renderer: same <head>, header, footer and
// post pieces; each template arranges them differently. Every interpolated string is escaped; theme values
// reach CSS only through `themeToCssVars` (sanitized) and allowlisted class names; URLs only after
// validation + `escapeHtml`. No scripts besides JSON-LD (CSP `script-src 'none'`).
import { BRAND } from "../../shared/plans";
import type { BlogTemplate, BlogTheme, BrandLink, ButtonVariant, HeaderTone } from "../../shared/theme";
import { DEFAULT_THEME } from "../theme";
import { safeGoogleFontsUrl, safeHttpsUrl, safeImageUrl, themeToCssVars } from "./theme-css";

export interface BlogContext {
  siteSlug: string;
  blogTitle: string;
  /** Customer's main site, e.g. "example.com" (no scheme). */
  siteDomain: string;
  description: string;
  /** Absolute public base URL of the blog, no trailing slash (canonical). */
  canonicalBase: string;
  /** Path prefix the request came with ("", "/blog" or "/_blog/<slug>"), used for in-page links. */
  prefix: string;
  showBadge: boolean;
  /** Resolved appearance (server/theme resolveTheme). */
  theme: BlogTheme;
  lang?: string;
  /** Dashboard preview (iframe srcdoc): in-blog links become `#`, external links open in a new tab. */
  preview?: boolean;
}

export interface PostSummary {
  slug: string;
  title: string;
  description: string;
  publishedAt: Date | null;
  updatedAt?: Date | null;
  readingMinutes: number;
}

export interface PostFull extends PostSummary {
  html: string;
  faq: { q: string; a: string }[];
  keyword?: string | null;
}

export const MAX_NAV_LINKS = 6;
export const MAX_FOOTER_LINKS = 8;

export const TEMPLATES: readonly BlogTemplate[] = ["minimal", "magazine", "cards", "sidebar"];
const TONES: readonly HeaderTone[] = ["light", "dark", "brand"];
const BUTTONS: readonly ButtonVariant[] = ["filled", "outline", "pill"];

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (c) => ESC[c]!);
}

/** JSON safe to embed inside <script type="application/ld+json">. */
export function jsonLd(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function readingMinutes(markdown: string): number {
  const words = markdown.replace(/[#>*_`\[\]()!-]/g, " ").split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 220));
}

function fmtDate(d: Date | null | undefined, lang = "en"): string {
  if (!d || Number.isNaN(d.getTime())) return "";
  try {
    return new Intl.DateTimeFormat(lang, { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }).format(d);
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

const iso = (d: Date | null | undefined) => (d && !Number.isNaN(d.getTime()) ? d.toISOString() : "");

/** Template from the theme (allowlisted). Older themes without `template` map legacy layout grid -> cards. */
export function templateOf(theme: BlogTheme): BlogTemplate {
  const t = (theme as Partial<BlogTheme>)?.template;
  if (t && TEMPLATES.includes(t)) return t;
  return theme?.layout === "grid" ? "cards" : "minimal";
}

/** Class-name-safe style choices (allowlisted; numeric style values reach CSS only via themeToCssVars). */
export function styleClasses(theme: BlogTheme): { tone: HeaderTone; logo: "left" | "center"; button: ButtonVariant } {
  const s = (theme as Partial<BlogTheme>)?.style;
  const tone = s?.header?.tone && TONES.includes(s.header.tone) ? s.header.tone : "light";
  const logo = s?.header?.logoPosition === "center" ? "center" : "left";
  const button = s?.buttonVariant && BUTTONS.includes(s.buttonVariant) ? s.buttonVariant : "filled";
  return { tone, logo, button };
}

/** In-page href: prefix + path (path segments come from slug regex or constants). `#` in previews. */
const link = (ctx: BlogContext, path: string) => (ctx.preview ? "#" : `${ctx.prefix}${path}` || "/");
/** `href="..."` for an internal link. */
const ihref = (ctx: BlogContext, path: string) => `href="${escapeHtml(link(ctx, path))}"`;
/** `href="..."` for an already-validated external URL; previews open it in a new tab. */
const xhref = (ctx: BlogContext, url: string) =>
  `href="${escapeHtml(url)}"${ctx.preview ? ' target="_blank" rel="noopener"' : ""}`;

const brandName = (ctx: BlogContext) => ctx.theme.logoText || ctx.blogTitle || ctx.siteDomain;
const homeUrl = (ctx: BlogContext) => `https://${ctx.siteDomain}/`;

/** Theme links -> validated, deduped, capped. Labels are trimmed; escaping happens at output. */
export function cleanLinks(links: BrandLink[] | null | undefined, max: number): BrandLink[] {
  const out: BrandLink[] = [];
  const seen = new Set<string>();
  for (const l of Array.isArray(links) ? links : []) {
    if (out.length >= max) break;
    const label = typeof l?.label === "string" ? l.label.replace(/\s+/g, " ").trim().slice(0, 40) : "";
    const href = safeHttpsUrl(l?.href);
    if (!label || !href || seen.has(href)) continue;
    seen.add(href);
    out.push({ label, href });
  }
  return out;
}

// Spacing helper: N px scaled by the theme density multiplier.
const sp = (n: number) => `calc(${n}px * var(--ab-space, 1))`;

const CSS = `*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--ab-bg);color:var(--ab-text);font:18px/1.7 var(--ab-font-body);overflow-wrap:break-word}
a{color:var(--ab-link)}a:focus-visible,summary:focus-visible{outline:2px solid var(--ab-accent);outline-offset:2px}
h1,h2,h3,h4,.brand{font-family:var(--ab-font-heading)}
h1,h2,h3,h4{font-weight:var(--ab-heading-weight, 700);text-transform:var(--ab-heading-transform, none);letter-spacing:var(--ab-heading-tracking, -0.01em)}
.skip{position:absolute;left:-9999px}.skip:focus{left:16px;top:8px;background:var(--ab-surface);color:var(--ab-text);padding:6px 10px;z-index:9}
.page{max-width:var(--ab-page-width, 1120px);margin:0 auto;padding:0 20px}
.col{max-width:calc(var(--ab-content-width, 720px) + 40px);margin:0 auto;padding:0 20px}
.page .col{padding:0;margin:0}
header.site{background:var(--ab-header-bg, var(--ab-bg));color:var(--ab-header-text, var(--ab-text))}
header.site.hdr-light{border-bottom:1px solid var(--ab-line)}
header.site.hdr-dark{background:var(--ab-header-bg, var(--ab-text));color:var(--ab-header-text, var(--ab-bg))}
header.site.hdr-brand{background:var(--ab-header-bg, var(--ab-accent));color:var(--ab-header-text, var(--ab-on-accent))}
.hdr-inner{display:flex;justify-content:space-between;align-items:center;gap:${sp(12)} 16px;min-height:68px;padding-top:10px;padding-bottom:10px}
.logo-center .hdr-inner{flex-direction:column;justify-content:center;padding-top:${sp(18)};padding-bottom:${sp(14)}}
.logo-center .nav ul{justify-content:center}
.brand{display:inline-flex;align-items:center;font-weight:700;font-size:1.2rem;text-decoration:none;color:inherit}
.brand img{display:block;height:32px;max-height:40px;width:auto;max-width:200px}
.nav ul{list-style:none;margin:0;padding:0;display:flex;gap:4px 22px;flex-wrap:wrap;align-items:center}
header.site .nav a{color:inherit;text-decoration:none;font-size:.95rem}header.site .nav a:hover{text-decoration:underline;text-underline-offset:6px}
header.site .nav a[aria-current=page]{font-weight:600;text-decoration:underline;text-underline-offset:6px}
.hdr-light .nav a:hover,.hdr-light .nav a[aria-current=page]{color:var(--ab-link)}
.menu{display:none;position:relative}.menu summary{cursor:pointer;list-style:none;padding:6px 12px;border:1px solid currentColor;border-radius:var(--ab-radius);font-size:.95rem}
.menu summary::-webkit-details-marker{display:none}
.menu ul{position:absolute;right:0;top:calc(100% + 8px);flex-direction:column;align-items:stretch;gap:0;min-width:200px;background:var(--ab-surface);border:1px solid var(--ab-line);border-radius:var(--ab-radius);padding:6px;z-index:5}
.logo-center .menu ul{right:auto;left:50%;transform:translateX(-50%)}
header.site .menu ul a{display:block;padding:8px 10px;color:var(--ab-text)}
@media (max-width:720px){.nav-wide{display:none}.menu{display:block}}
main{padding:${sp(44)} 0 ${sp(60)}}
h1{font-size:clamp(1.9rem,5vw,2.6rem);line-height:1.15;letter-spacing:var(--ab-heading-tracking, -0.02em);margin:0 0 ${sp(12)}}
h2{font-size:1.5rem;line-height:1.3;margin:2em 0 .6em}h3{font-size:1.2rem;line-height:1.35;margin:1.6em 0 .5em}h4{font-size:1.05rem;margin:1.4em 0 .4em}
.lede{color:var(--ab-muted);margin:0 0 ${sp(32)};font-size:1.05rem}.meta{color:var(--ab-muted);font-size:.88rem;margin:0}
.intro{margin-bottom:${sp(28)}}.intro .lede{margin-bottom:0}
.section-h{font-family:var(--ab-font-body);font-size:.95rem;font-weight:600;color:var(--ab-muted);margin:0 0 ${sp(16)};padding-bottom:8px;border-bottom:1px solid var(--ab-line)}
.title-link{color:var(--ab-text);text-decoration:none}.title-link:hover{text-decoration:underline;text-underline-offset:4px}
ul.posts{list-style:none;padding:0;margin:0}ul.posts li{padding:${sp(24)} 0;border-top:1px solid var(--ab-line)}ul.posts li:last-child{border-bottom:1px solid var(--ab-line)}
ul.posts .meta{margin:0 0 6px}ul.posts h2,ul.posts h3{font-size:1.3rem;margin:0 0 6px}ul.posts p{margin:0;color:var(--ab-muted)}
ul.posts.compact li{padding:${sp(14)} 0}ul.posts.compact h3{font-size:1.05rem;margin:0}
.featured{padding:${sp(8)} 0 ${sp(36)}}
.featured h3{font-size:clamp(1.8rem,4.6vw,3rem);line-height:1.1;margin:${sp(6)} 0 ${sp(14)};max-width:22ch}
.featured p.desc{font-size:1.15rem;color:var(--ab-muted);margin:0 0 ${sp(16)};max-width:60ch}
.read{font-weight:600;text-decoration:none}.read:hover{text-decoration:underline}
ul.mag-grid{list-style:none;padding:0;margin:0 0 ${sp(40)};display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:${sp(28)} ${sp(36)}}
ul.mag-grid li{border-top:2px solid var(--ab-text);padding-top:${sp(16)}}ul.mag-grid h3{font-size:1.35rem;margin:${sp(6)} 0 ${sp(8)}}ul.mag-grid p{margin:0;color:var(--ab-muted);font-size:.98rem}
ul.mag-list{list-style:none;padding:0;margin:0}ul.mag-list li{display:flex;justify-content:space-between;align-items:baseline;gap:8px 20px;padding:${sp(12)} 0;border-top:1px solid var(--ab-line);flex-wrap:wrap}
ul.mag-list h3{font-size:1.02rem;margin:0}ul.mag-list .meta{white-space:nowrap}
ul.cards,ul.row3{list-style:none;padding:0;margin:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(260px,100%),1fr));gap:${sp(24)}}
ul.row3{grid-template-columns:repeat(3,minmax(0,1fr))}
ul.cards li,ul.row3 li{display:flex}
.card{display:flex;flex-direction:column;width:100%;background:var(--ab-surface);border:1px solid var(--ab-line);border-radius:var(--ab-radius);overflow:hidden;text-decoration:none;color:var(--ab-text);transition:border-color .15s}
.card:hover{border-color:var(--ab-accent)}
.card .strip{display:block;height:${sp(10)};background:var(--ab-line);background:color-mix(in srgb,var(--ab-accent) 22%,var(--ab-surface))}
.card .body{display:flex;flex-direction:column;flex:1;padding:${sp(22)}}
.card h2,.card h3{font-size:1.2rem;margin:0 0 ${sp(8)};line-height:1.3}
.card p{margin:0 0 ${sp(14)};color:var(--ab-muted);font-size:.95rem;line-height:1.55;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.card .meta{margin:auto 0 0;font-size:.84rem}
.with-sidebar{display:grid;grid-template-columns:minmax(0,1fr);gap:${sp(48)}}
.main-col{min-width:0;max-width:var(--ab-content-width, 720px)}
.sidebar{font-size:.95rem}.sidebar section{padding:${sp(20)} 0;border-top:1px solid var(--ab-line)}.sidebar section:first-child{border-top:0;padding-top:0}
.sidebar h2{font-size:1.05rem;margin:0 0 ${sp(8)}}.sidebar p{margin:0 0 ${sp(14)};color:var(--ab-muted)}
.sidebar ul{list-style:none;margin:0;padding:0}.sidebar li a{display:block;padding:4px 0;text-decoration:none}.sidebar li a:hover{text-decoration:underline}
@media (min-width:960px){.with-sidebar{grid-template-columns:minmax(0,1fr) 300px;gap:${sp(64)}}.sidebar{position:sticky;top:24px;align-self:start;padding:${sp(24)};background:var(--ab-surface);border:1px solid var(--ab-line);border-radius:var(--ab-radius)}}
@media (max-width:720px){ul.mag-grid,ul.row3{grid-template-columns:minmax(0,1fr)}}
.post-hero{max-width:900px;margin:0 0 ${sp(36)};padding-bottom:${sp(28)};border-bottom:1px solid var(--ab-line)}
.post-hero h1{font-size:clamp(2.1rem,6vw,3.4rem);line-height:1.08;margin-bottom:${sp(16)}}.post-hero .lede{font-size:1.2rem;margin:0 0 ${sp(16)}}
.post-head{margin-bottom:${sp(28)}}.post-head .meta{margin-top:${sp(8)}}
.t-minimal .post-head h1{font-size:clamp(2.1rem,6vw,3.2rem);line-height:1.1}
article{min-width:0}
article img{max-width:100%;height:auto;border-radius:var(--ab-image-radius, var(--ab-radius));box-shadow:var(--ab-image-shadow, none)}
article pre{background:var(--ab-surface);border:1px solid var(--ab-line);padding:14px;overflow-x:auto;border-radius:var(--ab-radius);font-size:.9rem}
article code{font-size:.92em;background:var(--ab-surface);border:1px solid var(--ab-line);border-radius:4px;padding:.05em .3em}article pre code{background:none;border:0;padding:0}
article blockquote{margin:1.5em 0;padding:.2em 1.2em;border-left:3px solid var(--ab-accent);color:var(--ab-muted)}
article table{border-collapse:collapse;width:100%;display:block;overflow-x:auto}article th,article td{border:1px solid var(--ab-line);padding:8px 10px;text-align:left}
article th{background:var(--ab-surface)}
article hr{border:0;border-top:1px solid var(--ab-line);margin:2.5em 0}
.faq{margin-top:${sp(48)};border-top:1px solid var(--ab-line);padding-top:8px}.faq dt{font-weight:600;margin-top:1.2em}.faq dd{margin:.3em 0 0}
.cta{margin:${sp(48)} 0 0;padding:${sp(24)};border-radius:var(--ab-radius);background:var(--ab-surface);border:1px solid var(--ab-line);display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap}
.cta p{margin:0;font-family:var(--ab-font-heading);font-weight:600}
.btn{display:inline-block;padding:10px 18px;border:2px solid var(--ab-accent);border-radius:var(--ab-button-radius, var(--ab-radius));text-decoration:none;font-weight:600;line-height:1.3;text-align:center}
.btn-filled,.btn-pill{background:var(--ab-accent);color:var(--ab-on-accent)}
.btn-pill{border-radius:var(--ab-button-radius, 999px);padding-left:22px;padding-right:22px}
.btn-outline{background:transparent;color:var(--ab-link)}
.btn:hover{filter:brightness(1.08)}.btn-outline:hover{background:var(--ab-surface);filter:none}
.more{margin-top:${sp(56)}}.more h2{font-size:1.25rem;margin:0 0 ${sp(16)}}
nav.pager{display:flex;justify-content:space-between;margin-top:${sp(32)};font-weight:600}
footer.site{border-top:1px solid var(--ab-line);color:var(--ab-muted);font-size:.88rem}
footer.site .page{padding-top:24px;padding-bottom:32px;display:flex;justify-content:space-between;gap:12px 24px;flex-wrap:wrap;align-items:center}
footer.site ul{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:6px 18px}
footer.site a{color:var(--ab-muted)}footer.site a:hover{color:var(--ab-link)}`;

/** `:root{...}` block: sanitized theme vars + color-scheme from the customer's site. */
export function themeStyle(theme: BlogTheme): string {
  return `:root{${themeToCssVars(theme)};color-scheme:${theme.isDark ? "dark" : "light"}}`;
}

interface HeadOpts {
  title: string;
  description: string;
  canonical: string;
  type: "website" | "article";
  jsonLd?: unknown[];
  noindex?: boolean;
  publishedAt?: Date | null;
}

function fontLinks(theme: BlogTheme): string {
  const url = safeGoogleFontsUrl(theme.fonts?.googleFontsUrl);
  if (!url) return "";
  return `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link rel="stylesheet" href="${escapeHtml(url)}">`;
}

function headerHtml(ctx: BlogContext): string {
  const t = ctx.theme;
  const { tone, logo: logoPos } = styleClasses(t);
  const name = brandName(ctx);
  const logo = safeImageUrl(t.logoUrl);
  const brand = logo ? `<img src="${escapeHtml(logo)}" alt="${escapeHtml(name)}" height="32">` : escapeHtml(name);
  const items = cleanLinks(t.nav, MAX_NAV_LINKS)
    .filter((l) => l.label.toLowerCase() !== "blog")
    .map((l) => `<li><a ${xhref(ctx, l.href)}>${escapeHtml(l.label)}</a></li>`);
  items.push(`<li><a ${ihref(ctx, "/")} aria-current="page">Blog</a></li>`);
  const list = `<ul>${items.join("")}</ul>`;
  return `<header class="site hdr-${tone} logo-${logoPos}"><div class="page hdr-inner">
<a class="brand" ${xhref(ctx, homeUrl(ctx))}>${brand}</a>
<nav class="nav nav-wide" aria-label="Main">${list}</nav>
<details class="nav menu"><summary aria-label="Menu">Menu</summary><nav aria-label="Main (compact)">${list}</nav></details>
</div></header>`;
}

function footerHtml(ctx: BlogContext): string {
  const name = brandName(ctx);
  const links = cleanLinks(ctx.theme.footer, MAX_FOOTER_LINKS)
    .map((l) => `<li><a ${xhref(ctx, l.href)}>${escapeHtml(l.label)}</a></li>`)
    .join("");
  const badge = ctx.showBadge
    ? `<a class="badge" ${xhref(ctx, `${BRAND.url}/?ref=${encodeURIComponent(ctx.siteSlug)}`)}>Made with ${escapeHtml(BRAND.name)}</a>`
    : "";
  return `<footer class="site"><div class="page">
<span>&copy; ${new Date().getUTCFullYear()} <a ${xhref(ctx, homeUrl(ctx))}>${escapeHtml(name)}</a> &middot; <a ${ihref(ctx, "/rss.xml")}>RSS</a></span>
${links ? `<nav aria-label="Footer"><ul>${links}</ul></nav>` : ""}
${badge}
</div></footer>`;
}

function layout(ctx: BlogContext, head: HeadOpts, body: string): string {
  const ld = (head.jsonLd ?? []).map((j) => `<script type="application/ld+json">${jsonLd(j)}</script>`).join("");
  const favicon = safeImageUrl(ctx.theme.faviconUrl);
  const tpl = templateOf(ctx.theme);
  return `<!doctype html>
<html lang="${escapeHtml(ctx.lang ?? "en")}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(head.title)}</title>
<meta name="description" content="${escapeHtml(head.description)}">
<link rel="canonical" href="${escapeHtml(head.canonical)}">
${head.noindex ? '<meta name="robots" content="noindex">' : ""}
${favicon ? `<link rel="icon" href="${escapeHtml(favicon)}">` : ""}
<link rel="alternate" type="application/rss+xml" title="${escapeHtml(ctx.blogTitle)}" href="${escapeHtml(`${ctx.canonicalBase}/rss.xml`)}">
<meta property="og:type" content="${head.type}">
<meta property="og:title" content="${escapeHtml(head.title)}">
<meta property="og:description" content="${escapeHtml(head.description)}">
<meta property="og:url" content="${escapeHtml(head.canonical)}">
<meta property="og:site_name" content="${escapeHtml(ctx.blogTitle)}">
${head.publishedAt ? `<meta property="article:published_time" content="${iso(head.publishedAt)}">` : ""}
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="${escapeHtml(head.title)}">
<meta name="twitter:description" content="${escapeHtml(head.description)}">
<meta name="theme-color" content="${escapeHtml(/^#[0-9a-f]{6}$/i.test(ctx.theme.colors.bg) ? ctx.theme.colors.bg : DEFAULT_THEME.colors.bg)}">
${fontLinks(ctx.theme)}
<style>${themeStyle(ctx.theme)}
${CSS}</style>
${ld}
</head>
<body class="tpl-${tpl}">
<a class="skip" href="#main">Skip to content</a>
${headerHtml(ctx)}
<main id="main" class="t-${tpl}">
${body}
</main>
${footerHtml(ctx)}
</body>
</html>`;
}

// ---------------------------------------------------------------------------------------------------------
// Shared pieces

const metaLine = (ctx: BlogContext, p: PostSummary) => {
  const date = fmtDate(p.publishedAt, ctx.lang);
  const mins = `${Math.min(Math.max(Math.round(Number(p.readingMinutes)) || 1, 1), 999)} min read`;
  return date ? `<time datetime="${iso(p.publishedAt)}">${escapeHtml(date)}</time> &middot; ${mins}` : mins;
};

type H = "h2" | "h3";

const postHref = (ctx: BlogContext, p: PostSummary) => ihref(ctx, `/${p.slug}`);

/** Clean list: meta, title, description, thin separators (minimal + sidebar). */
function rowList(ctx: BlogContext, list: PostSummary[], h: H = "h2", compact = false): string {
  return `<ul class="posts${compact ? " compact" : ""}">${list
    .map(
      (p) => `<li>
${compact ? "" : `<div class="meta">${metaLine(ctx, p)}</div>\n`}<${h}><a class="title-link" ${postHref(ctx, p)}>${escapeHtml(p.title)}</a></${h}>
${!compact && p.description ? `<p>${escapeHtml(p.description)}</p>` : ""}
</li>`,
    )
    .join("\n")}</ul>`;
}

/** Card grid (cards template, related posts). `cls` picks the grid: auto-fill cards or a fixed 3-column row. */
function cardList(ctx: BlogContext, list: PostSummary[], h: H = "h2", cls: "grid cards" | "row3" = "grid cards"): string {
  return `<ul class="${cls}">${list
    .map(
      (p) => `<li><a class="card" ${postHref(ctx, p)}><span class="strip" aria-hidden="true"></span><div class="body">
<${h}>${escapeHtml(p.title)}</${h}>
${p.description ? `<p>${escapeHtml(p.description)}</p>` : ""}
<div class="meta">${metaLine(ctx, p)}</div>
</div></a></li>`,
    )
    .join("\n")}</ul>`;
}

function intro(ctx: BlogContext): string {
  return `<div class="intro"><h1>${escapeHtml(ctx.blogTitle)}</h1>
${ctx.description ? `<p class="lede">${escapeHtml(ctx.description)}</p>` : ""}</div>`;
}

function pager(ctx: BlogContext, page: number, hasNext: boolean): string {
  if (page <= 1 && !hasNext) return "";
  const prev = page > 1 ? `<a ${ihref(ctx, page === 2 ? "/" : `/page/${page - 1}`)} rel="prev">&larr; Newer</a>` : "<span></span>";
  const next = hasNext ? `<a ${ihref(ctx, `/page/${page + 1}`)} rel="next">Older &rarr;</a>` : "<span></span>";
  return `<nav class="pager" aria-label="Pagination">${prev}${next}</nav>`;
}

const EMPTY = `<p class="lede">No posts yet. Check back soon.</p>`;

function btn(ctx: BlogContext, href: string, label: string): string {
  return `<a class="btn btn-${styleClasses(ctx.theme).button}" ${xhref(ctx, href)}>${escapeHtml(label)}</a>`;
}

/** Sidebar template: about, visit CTA, site nav, RSS. */
function sidebarHtml(ctx: BlogContext): string {
  const name = brandName(ctx);
  const about = ctx.description || `Articles from ${ctx.siteDomain}.`;
  const nav = cleanLinks(ctx.theme.nav, MAX_NAV_LINKS).filter((l) => l.label.toLowerCase() !== "blog");
  return `<aside class="sidebar" aria-label="About ${escapeHtml(name)}">
<section><h2>About ${escapeHtml(name)}</h2><p>${escapeHtml(about)}</p>${btn(ctx, homeUrl(ctx), `Visit ${ctx.siteDomain}`)}</section>
${nav.length ? `<section><h2>Explore</h2><nav aria-label="Site"><ul>${nav.map((l) => `<li><a ${xhref(ctx, l.href)}>${escapeHtml(l.label)}</a></li>`).join("")}</ul></nav></section>` : ""}
<section><h2>Follow</h2><ul><li><a ${ihref(ctx, "/rss.xml")}>RSS feed</a></li></ul></section>
</aside>`;
}

// ---------------------------------------------------------------------------------------------------------
// Index templates

function indexBody(ctx: BlogContext, list: PostSummary[], page: number, hasNext: boolean): string {
  const tpl = templateOf(ctx.theme);
  const pg = pager(ctx, page, hasNext);
  switch (tpl) {
    case "magazine": {
      if (!list.length) return `<div class="page">${intro(ctx)}${EMPTY}${pg}</div>`;
      const [first, ...rest] = list;
      const featured =
        page === 1 && first
          ? `<section class="mag-featured" aria-labelledby="latest-h"><h2 id="latest-h" class="section-h">Latest</h2>
<article class="featured"><div class="meta">${metaLine(ctx, first)}</div>
<h3><a class="title-link" ${postHref(ctx, first)}>${escapeHtml(first.title)}</a></h3>
${first.description ? `<p class="desc">${escapeHtml(first.description)}</p>` : ""}
<a class="read" ${postHref(ctx, first)} aria-label="Read ${escapeHtml(first.title)}">Read article &rarr;</a></article></section>`
          : "";
      const pool = page === 1 ? rest : list;
      const grid = pool.slice(0, 4);
      const older = pool.slice(4);
      const gridHtml = grid.length
        ? `<section aria-label="More stories"><ul class="mag-grid">${grid
            .map(
              (p) => `<li><div class="meta">${metaLine(ctx, p)}</div>
<h3><a class="title-link" ${postHref(ctx, p)}>${escapeHtml(p.title)}</a></h3>
${p.description ? `<p>${escapeHtml(p.description)}</p>` : ""}</li>`,
            )
            .join("\n")}</ul></section>`
        : "";
      const olderHtml = older.length
        ? `<section aria-labelledby="older-h"><h2 id="older-h" class="section-h">Earlier</h2><ul class="mag-list">${older
            .map(
              (p) =>
                `<li><h3><a class="title-link" ${postHref(ctx, p)}>${escapeHtml(p.title)}</a></h3><span class="meta">${escapeHtml(fmtDate(p.publishedAt, ctx.lang))}</span></li>`,
            )
            .join("\n")}</ul></section>`
        : "";
      return `<div class="page">${intro(ctx)}
${featured}
${gridHtml}
${olderHtml}
${pg}</div>`;
    }
    case "cards":
      return `<div class="page">${intro(ctx)}
${list.length ? cardList(ctx, list) : EMPTY}
${pg}</div>`;
    case "sidebar":
      return `<div class="page with-sidebar"><div class="main-col">${intro(ctx)}
${list.length ? rowList(ctx, list) : EMPTY}
${pg}</div>
${sidebarHtml(ctx)}</div>`;
    default:
      return `<div class="col">${intro(ctx)}
${list.length ? rowList(ctx, list) : EMPTY}
${pg}</div>`;
  }
}

export function renderIndex(ctx: BlogContext, list: PostSummary[], page: number, hasNext: boolean): string {
  const canonical = page > 1 ? `${ctx.canonicalBase}/page/${page}` : `${ctx.canonicalBase}/`;
  return layout(
    ctx,
    {
      title: page > 1 ? `${ctx.blogTitle} (page ${page})` : ctx.blogTitle,
      description: ctx.description || `Articles from ${ctx.siteDomain}`,
      canonical,
      type: "website",
      jsonLd: [{ "@context": "https://schema.org", "@type": "Blog", name: ctx.blogTitle, url: `${ctx.canonicalBase}/` }],
    },
    indexBody(ctx, list, page, hasNext),
  );
}

// ---------------------------------------------------------------------------------------------------------
// Post templates

/** `related`: up to 3 other recent posts. */
export function renderPost(ctx: BlogContext, post: PostFull, related: PostSummary[] = []): string {
  const tpl = templateOf(ctx.theme);
  const canonical = `${ctx.canonicalBase}/${post.slug}`;
  const name = brandName(ctx);
  const faq = (Array.isArray(post.faq) ? post.faq : []).filter((f) => f?.q && f?.a);
  const ld: unknown[] = [
    {
      "@context": "https://schema.org",
      "@type": "Article",
      headline: post.title,
      description: post.description,
      datePublished: iso(post.publishedAt) || undefined,
      dateModified: iso(post.updatedAt ?? post.publishedAt) || undefined,
      mainEntityOfPage: canonical,
      url: canonical,
      author: { "@type": "Organization", name, url: homeUrl(ctx) },
      publisher: { "@type": "Organization", name, url: homeUrl(ctx) },
      ...(post.keyword ? { keywords: post.keyword } : {}),
    },
  ];
  if (faq.length) {
    ld.push({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
    });
  }
  const faqHtml = faq.length
    ? `<section class="faq" aria-labelledby="faq-h"><h2 id="faq-h">Frequently asked questions</h2><dl>${faq
        .map((f) => `<dt>${escapeHtml(f.q)}</dt><dd>${escapeHtml(f.a)}</dd>`)
        .join("")}</dl></section>`
    : "";
  const cta =
    tpl === "sidebar"
      ? ""
      : `<aside class="cta" aria-label="${escapeHtml(name)}"><p>${escapeHtml(name)}</p>${btn(ctx, homeUrl(ctx), `Visit ${name}`)}</aside>`;
  const more = related.filter((r) => r.slug !== post.slug).slice(0, 3);
  const moreSection = (title: string, inner: string) =>
    more.length ? `<section class="more" aria-labelledby="more-h"><h2 id="more-h">${title}</h2>${inner}</section>` : "";
  const back = `<nav class="pager" aria-label="Back"><a ${ihref(ctx, "/")}>&larr; All posts</a><span></span></nav>`;
  const meta = `<p class="meta">${metaLine(ctx, post)}</p>`;
  const simpleHead = `<header class="post-head"><h1>${escapeHtml(post.title)}</h1>${meta}</header>`;

  let body: string;
  switch (tpl) {
    case "magazine":
      body = `<div class="page"><article>
<header class="post-hero"><h1>${escapeHtml(post.title)}</h1>
${post.description ? `<p class="lede">${escapeHtml(post.description)}</p>` : ""}${meta}</header>
<div class="col">
${post.html}
${faqHtml}
${cta}
</div></article>
${moreSection("More stories", cardList(ctx, more, "h3", "row3"))}
${back}</div>`;
      break;
    case "cards":
      body = `<div class="col"><article>
${simpleHead}
${post.html}
${faqHtml}
${cta}
</article></div>
<div class="page">${moreSection("Related", cardList(ctx, more, "h3"))}
${back}</div>`;
      break;
    case "sidebar":
      body = `<div class="page with-sidebar"><div class="main-col"><article>
${simpleHead}
${post.html}
${faqHtml}
</article>
${moreSection("More posts", rowList(ctx, more, "h3", true))}
${back}</div>
${sidebarHtml(ctx)}</div>`;
      break;
    default:
      body = `<div class="col"><article>
${simpleHead}
${post.html}
${faqHtml}
${cta}
</article>
${moreSection("More posts", rowList(ctx, more, "h3", true))}
${back}</div>`;
  }
  return layout(
    ctx,
    { title: `${post.title} | ${ctx.blogTitle}`, description: post.description, canonical, type: "article", jsonLd: ld, publishedAt: post.publishedAt },
    body,
  );
}

/** Names the dashboard appearance preview imports. */
export const renderIndexPage = (ctx: BlogContext, list: PostSummary[], page = 1, hasNext = false) => renderIndex(ctx, list, page, hasNext);
export const renderPostPage = (ctx: BlogContext, post: PostFull, related: PostSummary[] = []) => renderPost(ctx, post, related);

/** Build a BlogContext for previews (dashboard) without a request. */
export function previewContext(input: {
  siteSlug: string;
  blogTitle: string;
  siteDomain: string;
  theme: BlogTheme;
  showBadge: boolean;
  description?: string;
  preview?: boolean;
}): BlogContext {
  return {
    siteSlug: input.siteSlug,
    blogTitle: input.blogTitle,
    siteDomain: input.siteDomain,
    description: input.description ?? "",
    canonicalBase: `https://${input.siteDomain}/blog`,
    prefix: "",
    showBadge: input.showBadge,
    theme: input.theme,
    preview: input.preview,
  };
}

export function renderNotFound(ctx: BlogContext | null): string {
  if (!ctx) {
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Blog not found</title><style>${themeStyle(DEFAULT_THEME)}
${CSS}</style></head><body><main><div class="col"><h1>Blog not found</h1><p class="lede">There is no blog at this address.</p></div></main></body></html>`;
  }
  return layout(
    ctx,
    { title: `Page not found | ${ctx.blogTitle}`, description: "Page not found", canonical: `${ctx.canonicalBase}/`, type: "website", noindex: true },
    `<div class="col"><h1>Page not found</h1><p class="lede">This page doesn't exist or is no longer available.</p><p><a ${ihref(ctx, "/")}>&larr; Back to all posts</a></p></div>`,
  );
}

const xml = (s: unknown) => escapeHtml(s);

export function renderRss(ctx: BlogContext, list: PostSummary[]): string {
  const items = list
    .map(
      (p) => `<item><title>${xml(p.title)}</title><link>${xml(`${ctx.canonicalBase}/${p.slug}`)}</link><guid isPermaLink="true">${xml(
        `${ctx.canonicalBase}/${p.slug}`,
      )}</guid>${p.publishedAt ? `<pubDate>${p.publishedAt.toUTCString()}</pubDate>` : ""}<description>${xml(p.description)}</description></item>`,
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${xml(ctx.blogTitle)}</title><link>${xml(`${ctx.canonicalBase}/`)}</link><description>${xml(
    ctx.description || `Articles from ${ctx.siteDomain}`,
  )}</description><atom:link href="${xml(`${ctx.canonicalBase}/rss.xml`)}" rel="self" type="application/rss+xml"/>${items}</channel></rss>`;
}

export function renderSitemap(ctx: BlogContext, list: PostSummary[]): string {
  const urls = [`<url><loc>${xml(`${ctx.canonicalBase}/`)}</loc></url>`]
    .concat(
      list.map(
        (p) =>
          `<url><loc>${xml(`${ctx.canonicalBase}/${p.slug}`)}</loc>${p.updatedAt || p.publishedAt ? `<lastmod>${iso(p.updatedAt ?? p.publishedAt)}</lastmod>` : ""}</url>`,
      ),
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`;
}

export function renderRobots(ctx: BlogContext): string {
  return `User-agent: *\nAllow: /\n\nSitemap: ${ctx.canonicalBase}/sitemap.xml\n`;
}
