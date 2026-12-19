// Owner: brand-extract agent. Minimal element tree + CSS selector matching for layout/style detection (pure).
// Not a browser: no inheritance, no layout. It answers "which declarations apply to this element at a
// desktop viewport" well enough for header/button/heading/container heuristics.
import { decodeEntities } from "../urls";
import { isAlternateMedia, parseDecls, resolveVars, splitTopLevel, type CssRule } from "./css";
import { RAW, TAG_RE, VOID, parseAttrs } from "./html";

export interface El {
  tag: string;
  attrs: Record<string, string>;
  classes: string[];
  parent: El | null;
  children: El[];
  depth: number;
  /** Document order. */
  order: number;
  /** Length of the element's own (direct) text, whitespace-collapsed. */
  text: number;
  /** Links/buttons/headings only: visible text (capped at 120 chars). */
  label?: string;
}

export interface Tree {
  root: El;
  /** All elements in document order. */
  all: El[];
  /** Visible-ish text of the document (scripts/styles skipped), capped. */
  text: string;
}

const MAX_ELEMENTS = 30_000;
const LABELLED = new Set(["a", "button", "h1", "h2", "h3", "label"]);
const MAX_TEXT = 200_000;
/** Elements whose start tag implicitly closes an open sibling of the same kind. */
const SELF_CLOSING_SIBLINGS = new Set(["p", "li", "option", "tr", "td", "th", "dt", "dd"]);

/** Builds a tolerant element tree from HTML. Never throws. */
export function buildTree(html: string): Tree {
  const root: El = { tag: "#root", attrs: {}, classes: [], parent: null, children: [], depth: 0, order: -1, text: 0 };
  const all: El[] = [];
  let text = "";
  let cur = root;
  const re = new RegExp(TAG_RE.source, "g");
  let last = 0;
  let m: RegExpExecArray | null;
  const addText = (raw: string) => {
    const t = raw.replace(/\s+/g, " ").trim();
    if (!t) return;
    cur.text += t.length;
    for (let e: El | null = cur, i = 0; e && i < 8; e = e.parent, i++) {
      if (LABELLED.has(e.tag)) {
        if ((e.label ?? "").length < 120) e.label = ((e.label ?? "") + " " + decodeEntities(t)).trim().slice(0, 120);
        break;
      }
    }
    if (text.length < MAX_TEXT) text += decodeEntities(t) + " ";
  };
  try {
    while ((m = re.exec(html))) {
      if (m.index > last) addText(html.slice(last, m.index));
      last = re.lastIndex;
      if (!m[2]) continue;
      const tag = m[2].toLowerCase();
      if (m[1] === "/") {
        for (let e: El | null = cur; e && e !== root; e = e.parent) {
          if (e.tag === tag) {
            cur = e.parent ?? root;
            break;
          }
        }
        continue;
      }
      if (all.length >= MAX_ELEMENTS) break;
      const attrs = parseAttrs(m[3]);
      if (SELF_CLOSING_SIBLINGS.has(tag) && cur.tag === tag && cur.parent) cur = cur.parent;
      const el: El = { tag, attrs, classes: (attrs.class ?? "").split(/\s+/).filter(Boolean).slice(0, 60), parent: cur, children: [], depth: cur.depth + 1, order: all.length, text: 0 };
      cur.children.push(el);
      all.push(el);
      if (RAW.has(tag)) {
        const close = new RegExp(`</${tag}\\s*>`, "ig");
        close.lastIndex = last;
        const cm = close.exec(html);
        last = cm ? cm.index + cm[0].length : html.length;
        re.lastIndex = last;
        continue;
      }
      if (tag === "svg") {
        // Skip svg internals (paths etc.): they are never layout signals.
        const end = html.toLowerCase().indexOf("</svg", last);
        if (end !== -1 && end - last < 256 * 1024) {
          last = html.indexOf(">", end) + 1 || html.length;
          re.lastIndex = last;
        }
        continue;
      }
      if (VOID.has(tag) || m[3].trimEnd().endsWith("/") || cur.depth > 300) continue;
      cur = el;
    }
  } catch {
    /* return what we have */
  }
  return { root, all, text };
}

/** Elements in `el`'s subtree (excluding el), document order. */
export function descendants(el: El, max = 5_000): El[] {
  const out: El[] = [];
  const stack = [...el.children].reverse();
  while (stack.length && out.length < max) {
    const e = stack.pop()!;
    out.push(e);
    for (let i = e.children.length - 1; i >= 0; i--) stack.push(e.children[i]);
  }
  return out;
}

export function closest(el: El, pred: (e: El) => boolean): El | null {
  for (let e: El | null = el; e && e.tag !== "#root"; e = e.parent) if (pred(e)) return e;
  return null;
}

/** Total text length in the subtree (incl. own). */
export function deepText(el: El): number {
  let n = el.text;
  for (const d of descendants(el, 2_000)) n += d.text;
  return n;
}

// ---------------------------------------------------------------------------
// Selectors
// ---------------------------------------------------------------------------

interface AttrTest {
  name: string;
  op: "" | "=" | "~=" | "*=" | "^=" | "$=" | "|=";
  value: string;
  ci: boolean;
}

interface Compound {
  tag: string | null;
  id: string | null;
  classes: string[];
  attrs: AttrTest[];
}

interface Selector {
  /** Left to right; the last compound is the subject. */
  parts: Compound[];
  /** combinators[i] joins parts[i] and parts[i+1]. */
  combinators: Array<" " | ">">;
  specificity: number;
}

const unescapeIdent = (s: string) => s.replace(/\\([0-9a-f]{1,6})\s?|\\(.)/gi, (_, hex: string | undefined, ch: string | undefined) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : ch ?? ""));

const IDENT = String.raw`(?:\\[0-9a-fA-F]{1,6}\s?|\\.|[\w-])+`;
const COMPOUND_PART = new RegExp(String.raw`^(?:\.(${IDENT})|#(${IDENT})|\[\s*([\w-]+)\s*(?:([~*^$|]?=)\s*(?:"([^"]*)"|'([^']*)'|([^\]\s]*))\s*(i)?\s*)?\]|(::?[\w-]+(?:\([^()]*\))?))`);
/** Pseudo-classes that don't change which element is matched at rest (ignored), or that we treat as the root. */
const IGNORABLE_PSEUDO = /^:(link|root|any-link|where\(\)|is\(\))$/i;

/** Parses one complex selector; null when it uses anything we can't evaluate (siblings, :not, :hover...). */
export function parseSelector(sel: string): Selector | null {
  const s = sel.trim();
  if (!s || s.length > 300) return null;
  const parts: Compound[] = [];
  const combinators: Array<" " | ">"> = [];
  let i = 0;
  let pendingComb: " " | ">" | null = null;
  while (i < s.length) {
    // combinator / whitespace
    const ws = /^\s*([>+~])?\s*/.exec(s.slice(i))!;
    if (ws[0].length) {
      if (ws[1] === "+" || ws[1] === "~") return null;
      if (parts.length) pendingComb = ws[1] === ">" ? ">" : " ";
      i += ws[0].length;
      if (i >= s.length) break;
    }
    const c: Compound = { tag: null, id: null, classes: [], attrs: [] };
    const tm = /^(\*|[a-zA-Z][\w-]*)/.exec(s.slice(i));
    if (tm) {
      if (tm[1] !== "*") c.tag = tm[1].toLowerCase();
      i += tm[1].length;
    }
    let any = !!tm;
    for (;;) {
      const pm = COMPOUND_PART.exec(s.slice(i));
      if (!pm) break;
      any = true;
      i += pm[0].length;
      if (pm[1]) c.classes.push(unescapeIdent(pm[1]));
      else if (pm[2]) c.id = unescapeIdent(pm[2]);
      else if (pm[3]) c.attrs.push({ name: pm[3].toLowerCase(), op: (pm[4] ?? "") as AttrTest["op"], value: pm[5] ?? pm[6] ?? pm[7] ?? "", ci: !!pm[8] });
      else if (pm[9]) {
        if (/^:root$/i.test(pm[9]) && !c.tag) c.tag = "html";
        else if (!IGNORABLE_PSEUDO.test(pm[9])) return null;
      }
    }
    if (!any) return null;
    if (parts.length) combinators.push(pendingComb ?? " ");
    pendingComb = null;
    parts.push(c);
  }
  if (!parts.length) return null;
  let a = 0;
  let b = 0;
  let cnt = 0;
  for (const p of parts) {
    if (p.id) a++;
    b += p.classes.length + p.attrs.length;
    if (p.tag) cnt++;
  }
  return { parts, combinators, specificity: a * 10_000 + b * 100 + cnt };
}

function attrMatches(el: El, t: AttrTest): boolean {
  const raw = el.attrs[t.name];
  if (raw === undefined) return false;
  if (!t.op) return true;
  const v = t.ci ? raw.toLowerCase() : raw;
  const want = t.ci ? t.value.toLowerCase() : t.value;
  switch (t.op) {
    case "=":
      return v === want;
    case "~=":
      return v.split(/\s+/).includes(want);
    case "*=":
      return !!want && v.includes(want);
    case "^=":
      return !!want && v.startsWith(want);
    case "$=":
      return !!want && v.endsWith(want);
    case "|=":
      return v === want || v.startsWith(want + "-");
  }
}

function compoundMatches(el: El, c: Compound): boolean {
  if (c.tag && el.tag !== c.tag) return false;
  if (c.id && el.attrs.id !== c.id) return false;
  for (const cl of c.classes) if (!el.classes.includes(cl)) return false;
  for (const a of c.attrs) if (!attrMatches(el, a)) return false;
  return true;
}

export function selectorMatches(el: El, sel: Selector): boolean {
  const n = sel.parts.length;
  if (!compoundMatches(el, sel.parts[n - 1])) return false;
  let cur: El | null = el;
  for (let i = n - 2; i >= 0; i--) {
    const comb = sel.combinators[i];
    const part = sel.parts[i];
    if (comb === ">") {
      cur = cur?.parent ?? null;
      if (!cur || cur.tag === "#root" || !compoundMatches(cur, part)) return false;
    } else {
      let p: El | null = cur?.parent ?? null;
      while (p && p.tag !== "#root" && !compoundMatches(p, part)) p = p.parent;
      if (!p || p.tag === "#root") return false;
      cur = p;
    }
  }
  return true;
}

// ---------------------------------------------------------------------------
// Cascade
// ---------------------------------------------------------------------------

/** Viewport width we reason about (a typical laptop). */
export const DESKTOP_VW = 1440;

function lengthPx(n: string, unit: string): number {
  const v = Number(n);
  return unit === "em" || unit === "rem" ? v * 16 : v;
}

/** True when a rule's media condition holds on a light, desktop (1440px) screen. */
export function desktopMedia(media: string): boolean {
  if (!media) return true;
  if (isAlternateMedia(media)) return false;
  if (/\bnot\s+all\b|\bspeech\b|orientation\s*:\s*portrait|hover\s*:\s*none|pointer\s*:\s*coarse/i.test(media)) return false;
  for (const m of media.matchAll(/max-width\s*:\s*([\d.]+)(px|em|rem)/gi)) if (lengthPx(m[1], m[2]) < DESKTOP_VW) return false;
  for (const m of media.matchAll(/min-width\s*:\s*([\d.]+)(px|em|rem)/gi)) if (lengthPx(m[1], m[2]) > DESKTOP_VW) return false;
  for (const m of media.matchAll(/width\s*(<=?|>=?)\s*([\d.]+)(px|em|rem)/gi)) {
    const px = lengthPx(m[2], m[3]);
    if (m[1].startsWith("<") && px < DESKTOP_VW + (m[1] === "<=" ? 0 : 1)) return false;
    if (m[1].startsWith(">") && px > DESKTOP_VW) return false;
  }
  return true;
}

interface IndexedRule {
  sel: Selector;
  decls: Array<[string, string]>;
  order: number;
}

/** Computed-ish declarations for an element: property -> resolved value. */
export type Decls = Map<string, string>;

export interface Styler {
  /** Declarations applying to `el` (cascade by specificity then source order, inline style last), vars resolved. */
  decls(el: El): Decls;
  /** Number of rules usable for matching (0 = no CSS evidence). */
  ruleCount: number;
}

/** Indexes rules by the subject compound's first class / id / tag so per-element matching stays cheap. */
export function createStyler(rules: CssRule[], rootVars: Map<string, string>): Styler {
  const byKey = new Map<string, IndexedRule[]>();
  let order = 0;
  let count = 0;
  for (const r of rules) {
    if (!desktopMedia(r.media)) continue;
    const decls = r.decls.slice(0, 60);
    for (const raw of r.selectors) {
      const sel = parseSelector(raw);
      order++;
      if (!sel) continue;
      const subj = sel.parts[sel.parts.length - 1];
      const key = subj.classes.length ? `.${subj.classes[0]}` : subj.id ? `#${subj.id}` : subj.tag ? subj.tag : "*";
      let list = byKey.get(key);
      if (!list) byKey.set(key, (list = []));
      if (list.length < 400) list.push({ sel, decls, order });
      count++;
    }
  }
  const cache = new WeakMap<El, Decls>();
  return {
    ruleCount: count,
    decls(el: El): Decls {
      const hit = cache.get(el);
      if (hit) return hit;
      const cands: IndexedRule[] = [];
      const seen = new Set<string>();
      const take = (k: string) => {
        if (seen.has(k)) return;
        seen.add(k);
        for (const r of byKey.get(k) ?? []) if (selectorMatches(el, r.sel)) cands.push(r);
      };
      for (const c of el.classes) take(`.${c}`);
      if (el.attrs.id) take(`#${el.attrs.id}`);
      take(el.tag);
      take("*");
      cands.sort((x, y) => x.sel.specificity - y.sel.specificity || x.order - y.order);
      const raw = new Map<string, string>();
      for (const r of cands) for (const [p, v] of r.decls) raw.set(p, v);
      if (el.attrs.style) for (const [p, v] of parseDecls(el.attrs.style.replace(/[{}]/g, ""))) raw.set(p, v);
      const vars = new Map(rootVars);
      for (const [p, v] of raw) if (p.startsWith("--")) vars.set(p, v);
      const out: Decls = new Map();
      for (const [p, v] of raw) if (!p.startsWith("--")) out.set(p, resolveVars(v, vars, 5));
      cache.set(el, out);
      return out;
    },
  };
}

// ---------------------------------------------------------------------------
// Lengths
// ---------------------------------------------------------------------------

/** Evaluates + - * / over numbers (no eval). Null on anything else. */
function evalArith(expr: string): number | null {
  const toks = expr.match(/\d*\.?\d+(?:e[+-]?\d+)?|infinity|[-+*/()]/gi);
  if (!toks || toks.join("") !== expr.replace(/\s+/g, "")) return null;
  let i = 0;
  const atom = (): number | null => {
    const t = toks[i++];
    if (t === undefined) return null;
    if (t === "(") {
      const v = sum();
      if (toks[i++] !== ")") return null;
      return v;
    }
    if (t === "-") {
      const v = atom();
      return v === null ? null : -v;
    }
    if (/^infinity$/i.test(t)) return Infinity;
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  };
  const prod = (): number | null => {
    let v = atom();
    while (v !== null && (toks[i] === "*" || toks[i] === "/")) {
      const op = toks[i++];
      const r = atom();
      if (r === null) return null;
      v = op === "*" ? v * r : v / r;
    }
    return v;
  };
  const sum = (): number | null => {
    let v = prod();
    while (v !== null && (toks[i] === "+" || toks[i] === "-")) {
      const op = toks[i++];
      const r = prod();
      if (r === null) return null;
      v = op === "+" ? v + r : v - r;
    }
    return v;
  };
  const v = sum();
  return i === toks.length ? v : null;
}

/** Average glyph width for `ch` units (65ch prose ≈ 720px). */
const CH_PX = 720 / 65;

/**
 * Converts a CSS length to px: px/rem/em/ch, unitless 0, calc() arithmetic, min()/max()/clamp() (percent and
 * viewport terms ignored). `emPx` is the element font size for em, `remPx` the root font size. Null when not a fixed length.
 */
export function toPx(value: string | null | undefined, emPx = 16, remPx = 16): number | null {
  if (!value) return null;
  const v = value.trim().toLowerCase();
  if (!v) return null;
  const fn = /^(min|max|clamp)\((.*)\)$/.exec(v);
  if (fn) {
    const args = splitTopLevel(fn[2], ",").map((a) => toPx(a.replace(/^calc/, ""), emPx, remPx));
    const nums = args.filter((n): n is number => n !== null);
    if (fn[1] === "clamp") return args[2] ?? args[1] ?? null;
    if (!nums.length) return null;
    return fn[1] === "min" ? Math.min(...nums) : Math.max(...nums);
  }
  const inner = v.replace(/^calc\((.*)\)$/, "$1");
  if (/%|vw|vh|vmin|vmax|dvh|svh|lvh|cqw|auto|none|fit-content|max-content|min-content/.test(inner)) return null;
  let units = 0;
  const replaced = inner.replace(/(\d*\.?\d+(?:e[+-]?\d+)?)(px|rem|em|ch|pt)\b/g, (_, n: string, u: string) => {
    units++;
    const x = Number(n);
    const px = u === "rem" ? x * remPx : u === "em" ? x * emPx : u === "ch" ? x * CH_PX : u === "pt" ? (x * 4) / 3 : x;
    return `(${px})`;
  });
  if (/[a-z]/.test(replaced.replace(/infinity/g, ""))) return null;
  const n = evalArith(replaced);
  if (n === null || Number.isNaN(n)) return null;
  return units || n === 0 ? n : null;
}
