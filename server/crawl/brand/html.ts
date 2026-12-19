// Owner: brand-extract agent. Tolerant single-pass HTML scanner for brand signals (pure; unit-tested in node).
// Not a full HTML parser: it tracks an element stack well enough to know whether a link/image sits in the
// header, a nav, the footer, a "logo" element or the home link.
import { collapseWs, decodeEntities } from "../urls";
import { isHomeHref } from "./links";

export interface ScannedAnchor {
  href: string;
  /** Visible text (collapsed), or aria-label/title when the link has no text. */
  text: string;
  inHeader: boolean;
  inFooter: boolean;
  /** 1-based index of the enclosing <nav> (document order), or 0. */
  navId: number;
  navLabel: string;
  navInHeader: boolean;
  /** Number of <ul>/<ol> ancestors inside the nav (top-level menu items have the smallest depth). */
  listDepth: number;
  /** Inside a dropdown/mega-menu/hidden container (not a top-level menu item). */
  inDropdown: boolean;
}

export interface LogoCandidate {
  kind: "img" | "svg";
  /** img: src attribute (unresolved). svg: raw outer markup. */
  value: string;
  inHeader: boolean;
  logoHint: boolean;
  inHomeLink: boolean;
  /** Seen before the first <main>/<h1> (so not a partner-logo strip in the page body). */
  beforeMain: boolean;
}

export interface ScannedLinkTag {
  rel: string[];
  href: string;
  sizes: string;
  type: string;
  media: string;
  as: string;
}

export interface ScannedDoc {
  title: string;
  /** name/property (lowercased) -> content, first occurrence wins; theme-color keeps the light/no-media one. */
  metas: Map<string, string>;
  linkTags: ScannedLinkTag[];
  /** Contents of <style> blocks. */
  styles: string[];
  /** Synthetic CSS built from style="" attributes on html/body/buttons/links (e.g. `body{background:#fff}`). */
  inlineCss: string[];
  jsonLd: string[];
  anchors: ScannedAnchor[];
  logos: LogoCandidate[];
  /** class tokens on <html> and <body> (utility-CSS sites put colors/fonts there). */
  rootClasses: string[];
  bodyClasses: string[];
  /** The scanned HTML (layout/style detection builds its own element tree from it). */
  source?: string;
  /** class lists of button-like elements (button, .btn, CTA links styled with utility classes). */
  buttonClasses: string[][];
}

interface Ctx {
  inHeader: boolean;
  inFooter: boolean;
  inArticle: boolean;
  navId: number;
  navLabel: string;
  navInHeader: boolean;
  listDepth: number;
  inDropdown: boolean;
  logoHint: boolean;
  homeLink: boolean;
  anchor: ScannedAnchor | null;
}

interface Frame {
  tag: string;
  ctx: Ctx;
}

export const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
export const RAW = new Set(["script", "style", "textarea", "title", "noscript", "template", "iframe", "xmp"]);
// A tag match can never cross a '<' (even inside quotes): every failed attempt stops at the next '<', so a
// scan over hostile input stays linear instead of quadratic.
export const TAG_RE = /<!--[\s\S]*?(?:-->|$)|<!\[CDATA\[[\s\S]*?(?:\]\]>|$)|<![^<>]*>|<\?[^<>]*>|<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)((?:[^<>"']|"[^"<]*"|'[^'<]*')*)>/g;
const ATTR_RE = /([^\s"'>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
const HEADER_TOKEN = /^(site-header|header|masthead|navbar|main-header|top-header|topbar|top-bar|global-header|header-main)$/i;
const FOOTER_TOKEN = /^(site-footer|footer|main-footer|global-footer|page-footer|colophon)$/i;
const DROPDOWN_TOKEN = /(dropdown|drop-down|sub-?menu|subnav|sub-nav|mega|flyout|popover|popup|children|menu-panel|nav-panel|submenu|tooltip)/i;
const MAX_STACK = 400;
const SVG_SCAN_MAX = 64 * 1024;
const SVG_SCAN_TOTAL = 2 * 1024 * 1024;

export function parseAttrs(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of s.matchAll(ATTR_RE)) {
    const name = m[1].toLowerCase();
    if (name in out) continue;
    out[name] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
  }
  return out;
}

const tokens = (a: Record<string, string>) => `${a.class ?? ""} ${a.id ?? ""}`.split(/\s+/).filter(Boolean);

/** Scans an HTML document once and collects everything brand detection needs. Never throws. */
export function scanHtml(html: string, home: URL): ScannedDoc {
  const doc: ScannedDoc = { title: "", metas: new Map(), linkTags: [], styles: [], inlineCss: [], jsonLd: [], anchors: [], logos: [], rootClasses: [], bodyClasses: [], buttonClasses: [], source: html };
  const root: Ctx = { inHeader: false, inFooter: false, inArticle: false, navId: 0, navLabel: "", navInHeader: false, listDepth: 0, inDropdown: false, logoHint: false, homeLink: false, anchor: null };
  const stack: Frame[] = [];
  const top = () => (stack.length ? stack[stack.length - 1].ctx : root);
  let navCount = 0;
  let seenMain = false;
  let themeColorMedia = "";
  const fallbacks = new Map<ScannedAnchor, string>();
  let svgBudget = SVG_SCAN_TOTAL;

  const addText = (raw: string) => {
    const a = top().anchor;
    if (a && a.text.length < 200) a.text += decodeEntities(raw);
  };

  TAG_RE.lastIndex = 0;
  let last = 0;
  let m: RegExpExecArray | null;
  try {
    while ((m = TAG_RE.exec(html))) {
      if (m.index > last) addText(html.slice(last, m.index));
      last = TAG_RE.lastIndex;
      if (!m[2]) continue; // comment / doctype / cdata
      const closing = m[1] === "/";
      const tag = m[2].toLowerCase();

      if (closing) {
        for (let i = stack.length - 1; i >= 0; i--) {
          if (stack[i].tag !== tag) continue;
          stack.splice(i);
          break;
        }
        continue;
      }

      const attrs = parseAttrs(m[3]);
      const parent = top();

      if (RAW.has(tag)) {
        const close = indexOfClose(html, tag, last);
        const content = html.slice(last, close === -1 ? html.length : close);
        last = close === -1 ? html.length : html.indexOf(">", close) + 1 || html.length;
        TAG_RE.lastIndex = last;
        if (tag === "title" && !doc.title) doc.title = collapseWs(decodeEntities(content));
        else if (tag === "style" && doc.styles.length < 50 && !/^\s*print\s*$/i.test(attrs.media ?? "")) doc.styles.push(content);
        else if (tag === "script" && /ld\+json/i.test(attrs.type ?? "") && doc.jsonLd.length < 20) doc.jsonLd.push(content);
        continue;
      }

      if (tag === "svg") {
        const { end, scanned } = indexOfSvgEnd(html, m.index, Math.min(SVG_SCAN_MAX, svgBudget));
        svgBudget = Math.max(0, svgBudget - scanned);
        const raw = html.slice(m.index, end);
        last = end;
        TAG_RE.lastIndex = end;
        const hint = parent.logoHint || tokens(attrs).some((t) => /logo/i.test(t)) || /logo/i.test(attrs["aria-label"] ?? "");
        if ((hint || parent.homeLink) && !parent.inFooter && doc.logos.length < 30) {
          doc.logos.push({ kind: "svg", value: raw, inHeader: parent.inHeader || parent.navId > 0, logoHint: hint, inHomeLink: parent.homeLink, beforeMain: !seenMain });
        }
        // Text inside an svg <title> can label an icon-only link.
        const svgTitle = /<title[^>]*>([^<]{1,60})<\/title>/i.exec(raw);
        if (svgTitle && parent.anchor && !parent.anchor.text.trim()) parent.anchor.text = decodeEntities(svgTitle[1]);
        continue;
      }

      switch (tag) {
        case "meta": {
          const key = (attrs.name ?? attrs.property ?? attrs.itemprop ?? "").toLowerCase();
          const content = attrs.content ?? "";
          if (!key || !content) break;
          if (key === "theme-color") {
            const media = attrs.media ?? "";
            const better = !doc.metas.has(key) || (/dark/i.test(themeColorMedia) && !/dark/i.test(media));
            if (better) {
              doc.metas.set(key, content);
              themeColorMedia = media;
            }
          } else if (!doc.metas.has(key)) doc.metas.set(key, content);
          break;
        }
        case "link":
          if (attrs.href && doc.linkTags.length < 200) {
            doc.linkTags.push({
              rel: (attrs.rel ?? "").toLowerCase().split(/\s+/).filter(Boolean),
              href: attrs.href,
              sizes: attrs.sizes ?? "",
              type: attrs.type ?? "",
              media: attrs.media ?? "",
              as: (attrs.as ?? "").toLowerCase(),
            });
          }
          break;
        case "img": {
          const src = pickImgSrc(attrs);
          const hint = parent.logoHint || tokens(attrs).some((t) => /logo/i.test(t)) || /logo/i.test(attrs.alt ?? "") || /logo/i.test((src ?? "").split("?")[0].split("/").pop() ?? "");
          if (src && (hint || parent.homeLink) && !parent.inFooter && doc.logos.length < 30) {
            doc.logos.push({ kind: "img", value: src, inHeader: parent.inHeader || parent.navId > 0, logoHint: hint, inHomeLink: parent.homeLink, beforeMain: !seenMain });
          }
          if (parent.anchor && !parent.anchor.text.trim() && attrs.alt) parent.anchor.text = attrs.alt;
          break;
        }
        case "main":
          seenMain = true;
          break;
        case "h1":
          if (!parent.inHeader && !parent.logoHint && !parent.homeLink) seenMain = true;
          break;
      }
      if (attrs.role === "main") seenMain = true;

      if (tag === "html" && attrs.class) doc.rootClasses = attrs.class.split(/\s+/).filter(Boolean).slice(0, 50);
      else if (tag === "body" && attrs.class) doc.bodyClasses = attrs.class.split(/\s+/).filter(Boolean).slice(0, 50);
      else if (attrs.class && doc.buttonClasses.length < 80 && !parent.inFooter && isButtonLike(tag, attrs)) {
        doc.buttonClasses.push(attrs.class.split(/\s+/).filter(Boolean).slice(0, 40));
      }

      if (attrs.style && (tag === "body" || tag === "html" || tag === "button" || (tag === "a" && /btn|button/i.test(attrs.class ?? "")))) {
        const sel = tag === "a" ? "a.btn" : tag;
        if (doc.inlineCss.length < 100) doc.inlineCss.push(`${sel}{${attrs.style.replace(/[{}]/g, "")}}`);
      }

      if (VOID.has(tag) || m[3].trimEnd().endsWith("/")) continue;
      if (stack.length >= MAX_STACK) continue;

      const toks = tokens(attrs);
      const role = (attrs.role ?? "").toLowerCase();
      const ctx: Ctx = { ...parent };
      if (tag === "article") ctx.inArticle = true;
      if (((tag === "header" && !parent.inArticle) || role === "banner" || toks.some((t) => HEADER_TOKEN.test(t))) && !parent.inFooter) ctx.inHeader = true;
      if ((tag === "footer" && !parent.inArticle) || role === "contentinfo" || toks.some((t) => FOOTER_TOKEN.test(t))) ctx.inFooter = true;
      if (tag === "nav" || role === "navigation") {
        if (!parent.navId) {
          ctx.navId = ++navCount;
          ctx.navLabel = attrs["aria-label"] ?? "";
          ctx.navInHeader = parent.inHeader;
          ctx.listDepth = 0;
        }
      }
      if ((tag === "ul" || tag === "ol") && ctx.navId) ctx.listDepth = parent.listDepth + 1;
      if (toks.some((t) => DROPDOWN_TOKEN.test(t)) || "hidden" in attrs || attrs["aria-hidden"] === "true" || "x-show" in attrs || "v-show" in attrs || "x-cloak" in attrs || /display\s*:\s*none|visibility\s*:\s*hidden/i.test(attrs.style ?? "") || tag === "details" || tag === "dialog") ctx.inDropdown = true;
      if (toks.some((t) => /logo|brand/i.test(t) && !/brands$/i.test(t))) ctx.logoHint = true;
      if (tag === "a") {
        const href = attrs.href ?? "";
        ctx.homeLink = isHomeHref(href, home);
        if (href) {
          const a: ScannedAnchor = {
            href,
            text: "",
            inHeader: ctx.inHeader,
            inFooter: ctx.inFooter,
            navId: ctx.navId,
            navLabel: ctx.navLabel,
            navInHeader: ctx.navInHeader,
            listDepth: ctx.listDepth,
            inDropdown: ctx.inDropdown,
          };
          ctx.anchor = a;
          if (doc.anchors.length < 1000) doc.anchors.push(a);
          const fb = attrs["aria-label"] || attrs.title;
          if (fb) fallbacks.set(a, fb);
        }
      }
      stack.push({ tag, ctx });
    }
  } catch {
    /* tolerate anything; return what we have */
  }
  for (const a of doc.anchors) {
    a.text = collapseWs(a.text);
    const fb = fallbacks.get(a);
    if (!a.text && fb) a.text = collapseWs(fb);
  }
  return doc;
}

/** button / submit / .btn-ish link / utility-styled CTA link (`bg-*` plus `rounded*` or padding). */
function isButtonLike(tag: string, attrs: Record<string, string>): boolean {
  const cls = attrs.class ?? "";
  if (tag === "button" || (tag === "input" && /^(submit|button)$/i.test(attrs.type ?? ""))) return true;
  if (tag !== "a") return false;
  if (/(^|[\s_-])(btn|button|cta)([\s_-]|$)/i.test(cls)) return true;
  const toks = cls.split(/\s+/);
  return toks.some((t) => /^bg-/.test(t)) && toks.some((t) => /^(rounded|px-|py-|p-)/.test(t));
}

function pickImgSrc(a: Record<string, string>): string | null {
  const lazy = a["data-src"] || a["data-lazy-src"] || a["data-original"];
  const src = a.src?.trim();
  if (lazy && (!src || src.startsWith("data:image/gif") || src.length < 8)) return lazy.trim();
  if (src) return src;
  const srcset = a.srcset || a["data-srcset"];
  if (srcset) return srcset.trim().split(/\s+/)[0] ?? null;
  return null;
}

function indexOfClose(html: string, tag: string, from: number): number {
  const re = new RegExp(`</${tag}\\s*>`, "ig");
  re.lastIndex = from;
  const m = re.exec(html);
  return m ? m.index : -1;
}

/**
 * End index (exclusive) of the <svg> element starting at `start`, honoring nested <svg>. Scans at most
 * `maxScan` chars; past that (or unclosed) the element ends at its start tag's '>'. `scanned` feeds the
 * caller's total budget so many unclosed <svg> tags can't make the scan quadratic.
 */
function indexOfSvgEnd(html: string, start: number, maxScan: number): { end: number; scanned: number } {
  const limit = Math.min(html.length, start + maxScan);
  const window = html.slice(start, limit);
  const re = /<svg[\s>]|<\/svg\s*>/gi;
  let depth = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(window))) {
    if (m[0][1] === "/") {
      if (--depth === 0) return { end: start + m.index + m[0].length, scanned: m.index + m[0].length };
    } else depth++;
  }
  const gt = html.indexOf(">", start);
  return { end: gt === -1 ? html.length : gt + 1, scanned: Math.max(window.length, 1) };
}
