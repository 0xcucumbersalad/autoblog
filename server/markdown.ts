// Owner: scheduler-blog agent. CONTRACT: markdown -> sanitized HTML (allowlist). Never trust model HTML.
import { Marked } from "marked";
import { FilterXSS, safeAttrValue, type IWhiteList } from "xss";

const marked = new Marked({ gfm: true, breaks: false, async: false });

const ALLOW: IWhiteList = {
  p: [],
  h2: [],
  h3: [],
  h4: [],
  ul: [],
  ol: ["start"],
  li: [],
  strong: [],
  em: [],
  a: ["href", "title"],
  blockquote: [],
  code: ["class"],
  pre: [],
  table: [],
  thead: [],
  tbody: [],
  tr: [],
  th: ["align"],
  td: ["align"],
  hr: [],
  br: [],
  img: ["src", "alt", "title"],
};

/** Headings outside h2–h4 are clamped (the page title is the only h1). */
const HEADING_MAP: Record<string, string> = { h1: "h2", h5: "h4", h6: "h4" };

const SCHEME_RE = /^([a-z][a-z0-9+.-]*):/;

const codePoint = (n: number) => (Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "");

/** Decode the entity tricks used to smuggle schemes (`jav&#x61;script:`, `&colon;`) and drop whitespace/control chars. */
function normalizeUrl(value: string): string {
  return value
    .replace(/&#x([0-9a-f]{1,8});?/gi, (_, h: string) => codePoint(parseInt(h, 16)))
    .replace(/&#(\d{1,8});?/g, (_, d: string) => codePoint(parseInt(d, 10)))
    .replace(/&colon;?/gi, ":")
    .replace(/&(tab|newline);?/gi, "")
    .replace(/[\u0000-\u0020\u007f-\u009f\u200b-\u200f\u2028\u2029\ufeff]/g, "")
    .toLowerCase();
}

export function isSafeHref(value: string): boolean {
  const v = normalizeUrl(value);
  if (!v) return false;
  if (v.startsWith("\\") || v.startsWith("/\\")) return false;
  const m = SCHEME_RE.exec(v);
  if (!m) return true; // relative: /path, #hash, ?q, path, //host
  return m[1] === "http" || m[1] === "https";
}

export function isSafeImgSrc(value: string): boolean {
  const v = normalizeUrl(value);
  return v.startsWith("https://");
}

const attrEscape = (v: string) => v.replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const filter = new FilterXSS({
  whiteList: ALLOW,
  stripIgnoreTag: true,
  stripIgnoreTagBody: ["script", "style", "iframe", "object", "embed", "noscript", "template", "svg", "math", "textarea", "select", "xmp", "noembed", "noframes"],
  allowCommentTag: false,
  css: false,
  onTag(tag, html, opts) {
    const mapped = HEADING_MAP[tag];
    if (mapped) return opts.isClosing ? `</${mapped}>` : `<${mapped}>`;
    return undefined;
  },
  onTagAttr(tag, name, value) {
    if (!ALLOW[tag]?.includes(name)) return ""; // drop (also kills on* handlers, style, etc.)
    if (tag === "a" && name === "href") {
      if (!isSafeHref(value)) return "";
    } else if (tag === "img" && name === "src") {
      if (!isSafeImgSrc(value)) return "";
    } else if (tag === "code" && name === "class") {
      if (!/^language-[a-z0-9_+-]{1,32}$/i.test(value)) return "";
    } else if ((tag === "th" || tag === "td") && name === "align") {
      if (!/^(left|right|center)$/.test(value)) return "";
    } else if (tag === "ol" && name === "start") {
      if (!/^\d{1,6}$/.test(value)) return "";
    }
    // Defense in depth: xss's own URL/entity filter, then attribute escaping.
    const safe = safeAttrValue(tag, name, value, { process: (s: string) => s });
    if (!safe) return "";
    return `${name}="${attrEscape(safe)}"`;
  },
});

/** Render untrusted (LLM) markdown to HTML that only contains allowlisted tags/attributes. */
export function renderMarkdown(markdown: string): string {
  const raw = marked.parse(markdown ?? "") as string;
  const clean = filter.process(raw);
  // Every surviving <a> gets rel="noopener" (sanitized output has no other "<a" sequences: text is escaped).
  return clean.replace(/<a(?=[\s>])/g, '<a rel="noopener"');
}
