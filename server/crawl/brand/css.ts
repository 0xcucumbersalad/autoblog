// Owner: brand-extract agent. Tolerant CSS scanner + custom-property resolution (pure; unit-tested in node).

export interface CssRule {
  selectors: string[];
  decls: Array<[prop: string, value: string]>;
  /** Enclosing @media/@supports conditions joined with " and " ("" at top level). */
  media: string;
}

export interface ParsedCss {
  rules: CssRule[];
  /** URLs from `@import` statements (raw, unresolved). */
  imports: string[];
}

const MAX_RULES = 20_000;
/** At-rules whose blocks contain normal rules we want. Others (@font-face, @keyframes, @page...) are skipped. */
const NESTING_AT = /^@(media|supports|layer|container|document|scope)\b/i;

/** Parses a stylesheet into flat rules. Never throws; malformed parts are skipped. */
export function parseCss(css: string): ParsedCss {
  const out: ParsedCss = { rules: [], imports: [] };
  parseBlock(stripComments(css), "", out, 0);
  return out;
}

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, " ");
}

function parseBlock(css: string, media: string, out: ParsedCss, depth: number): void {
  let i = 0;
  const n = css.length;
  while (i < n && out.rules.length < MAX_RULES) {
    // Next prelude ends at '{' or ';' (top level, outside strings/parens).
    const stop = findTopLevel(css, i, "{;}");
    if (stop === -1) break;
    const prelude = css.slice(i, stop).trim();
    const ch = css[stop];
    if (ch === "}") {
      i = stop + 1;
      continue;
    }
    if (ch === ";") {
      const imp = /^@import\s+(?:url\(\s*)?["']?([^"')\s]+)/i.exec(prelude);
      if (imp) out.imports.push(imp[1]);
      i = stop + 1;
      continue;
    }
    const end = matchBrace(css, stop);
    const body = css.slice(stop + 1, end === -1 ? n : end);
    i = end === -1 ? n : end + 1;
    if (prelude.startsWith("@")) {
      if (depth < 6 && NESTING_AT.test(prelude)) {
        const cond = prelude.replace(/^@(media|supports|layer|container|document|scope)\s*/i, "").trim();
        const isMedia = /^@media/i.test(prelude);
        parseBlock(body, isMedia ? [media, cond].filter(Boolean).join(" and ") : media, out, depth + 1);
      }
      continue;
    }
    if (!prelude) continue;
    out.rules.push({ selectors: splitTopLevel(prelude, ",").map((s) => s.trim()).filter(Boolean), decls: parseDecls(body), media });
  }
}

/** Index of the first char in `chars` at nesting level 0 (outside quotes/parens/brackets), or -1. */
function findTopLevel(s: string, from: number, chars: string): number {
  let paren = 0;
  let quote = "";
  for (let i = from; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = "";
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === "(" || c === "[") paren++;
    else if (c === ")" || c === "]") paren = Math.max(0, paren - 1);
    else if (paren === 0 && chars.includes(c)) return i;
  }
  return -1;
}

/** Given index of '{', returns index of its matching '}', or -1. */
function matchBrace(s: string, open: number): number {
  let depth = 0;
  let quote = "";
  for (let i = open; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = "";
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return i;
  }
  return -1;
}

/** Splits on `sep` at nesting level 0. */
export function splitTopLevel(s: string, sep: string): string[] {
  const parts: string[] = [];
  let start = 0;
  for (;;) {
    const idx = findTopLevel(s, start, sep);
    if (idx === -1) break;
    parts.push(s.slice(start, idx));
    start = idx + 1;
  }
  parts.push(s.slice(start));
  return parts;
}

/** Parses `prop: value; ...` (also a style="" attribute). Drops nested rules and `!important`. */
export function parseDecls(body: string): Array<[string, string]> {
  const decls: Array<[string, string]> = [];
  // Native CSS nesting: drop nested blocks so they don't bleed into declarations.
  const flat = body.includes("{") ? dropNestedBlocks(body) : body;
  for (const part of splitTopLevel(flat, ";")) {
    const colon = part.indexOf(":");
    if (colon <= 0) continue;
    const prop = part.slice(0, colon).trim();
    const value = part
      .slice(colon + 1)
      .replace(/!\s*important\s*$/i, "")
      .trim();
    if (!prop || !value || /[\s{}]/.test(prop)) continue;
    decls.push([prop.startsWith("--") ? prop : prop.toLowerCase(), value]);
  }
  return decls;
}

/** Removes nested `selector { ... }` blocks (CSS nesting) from a declaration body, in linear time. */
function dropNestedBlocks(body: string): string {
  let out = "";
  let depth = 0;
  let stmtStart = 0; // start (in `out`) of the current top-level statement
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === "{") {
      if (depth === 0) out = out.slice(0, stmtStart); // drop the nested selector text
      depth++;
    } else if (c === "}") {
      depth = Math.max(0, depth - 1);
      if (depth === 0) {
        out += ";";
        stmtStart = out.length;
      }
    } else if (depth === 0) {
      out += c;
      if (c === ";") stmtStart = out.length;
    }
  }
  return out;
}

/** True when the media condition means "not the default light screen" (dark mode, print, etc). */
export function isAlternateMedia(media: string): boolean {
  return /prefers-color-scheme\s*:\s*dark|\bprint\b|forced-colors|prefers-contrast/i.test(media);
}

const ROOT_SELECTOR = /^(?::root|html|body|:host|\*|html:root|\[data-theme=["']?light["']?\]|:root\[data-theme=["']?light["']?\]|html\[data-theme=["']?light["']?\]|\.light|\.theme-light)$/i;

/** Custom properties declared on :root/html/body (light, screen); later declarations win. */
export function collectCustomProps(rules: CssRule[]): Map<string, string> {
  const vars = new Map<string, string>();
  for (const r of rules) {
    if (isAlternateMedia(r.media)) continue;
    if (!r.selectors.some((s) => ROOT_SELECTOR.test(s.trim()))) continue;
    for (const [p, v] of r.decls) if (p.startsWith("--")) vars.set(p, v);
  }
  return vars;
}

/**
 * Substitutes `var(--x, fallback)` references using `vars`. Resolves chains up to `depth` levels
 * (a var whose value is itself `var(--y)`). Unknown vars without fallback become "".
 */
export function resolveVars(value: string, vars: Map<string, string>, depth = 3): string {
  let v = value;
  for (let level = 0; level < depth && /var\(/i.test(v); level++) v = substituteOnce(v, vars);
  return /var\(/i.test(v) ? v.replace(/var\([^()]*\)/gi, "").trim() : v.trim();
}

function substituteOnce(value: string, vars: Map<string, string>): string {
  let out = "";
  let i = 0;
  for (;;) {
    const at = value.toLowerCase().indexOf("var(", i);
    if (at === -1) return out + value.slice(i);
    out += value.slice(i, at);
    // find matching ')'
    let depth = 0;
    let end = -1;
    for (let j = at + 3; j < value.length; j++) {
      if (value[j] === "(") depth++;
      else if (value[j] === ")" && --depth === 0) {
        end = j;
        break;
      }
    }
    if (end === -1) return out + value.slice(at);
    const inner = value.slice(at + 4, end);
    const comma = findTopLevel(inner, 0, ",");
    const name = (comma === -1 ? inner : inner.slice(0, comma)).trim();
    const fallback = comma === -1 ? "" : inner.slice(comma + 1).trim();
    out += vars.get(name) ?? fallback;
    i = end + 1;
  }
}

/** Last compound selector of a complex selector (`.header .nav > a:hover` -> `a:hover`). */
export function lastCompound(selector: string): string {
  const parts = selector.trim().split(/\s*[>+~]\s*|\s+/);
  return parts[parts.length - 1] ?? "";
}

const STATE_PSEUDO = /:(hover|focus|focus-visible|focus-within|active|disabled|visited|checked|before|after|placeholder|not|first-letter|selection)|::/i;
export const NON_PRIMARY = /(outline|secondary|ghost|light|link|close|toggle|text|white|transparent|disabled|tertiary|dark|black|cookie|search|menu|nav|burger|social|share|slick|swiper|carousel|pagination|arrow)/i;

/** True when a selector targets a (primary-ish) button: `button`, `.btn`, `[class*=button]`, `a.btn`, submit inputs. */
export function isButtonSelector(selector: string): boolean {
  const last = lastCompound(selector);
  if (!last || STATE_PSEUDO.test(last)) return false;
  const tagMatch = /^(button|input|a)?/i.exec(last);
  const tag = (tagMatch?.[1] ?? "").toLowerCase();
  const classes = [...last.matchAll(/\.([\w-]+)/g)].map((m) => m[1]);
  if (classes.some((c) => NON_PRIMARY.test(c))) return false;
  if (tag === "button" && !/^button[\w-]/i.test(last)) return true;
  if (/\[type=["']?submit["']?\]/i.test(last)) return true;
  if (classes.some((c) => /^(btn|button|cta)(?:$|[-_])|(?:^|[-_])(btn|button|cta)$/i.test(c))) return true;
  if (/\[class\*=["']?(btn|button)/i.test(last)) return true;
  return false;
}

/** True when a selector targets plain links: `a`, `a:link`, `main a`, `.content a` (not nav/header/footer/buttons). */
export function isLinkSelector(selector: string): boolean {
  const last = lastCompound(selector);
  if (!/^a(?::link)?$/i.test(last)) return false;
  return !/(nav|header|footer|menu|btn|button|breadcrumb|social|logo)/i.test(selector);
}

/** True when a selector list entry is exactly the given element(s), e.g. `body`, `html`, `html body`. */
export function isElementSelector(selector: string, tags: string[]): boolean {
  const s = selector.trim().toLowerCase();
  return tags.some((t) => s === t || s === `html ${t}` || s === `:root ${t}` || s === `${t}:root`);
}
