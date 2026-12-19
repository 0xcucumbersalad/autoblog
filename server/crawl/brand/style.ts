// Owner: brand-extract agent. Layout/style detection (DetectedStyle) from HTML + CSS (+ browser snapshot).
// Deterministic heuristics only. Every field is null unless the evidence is clear: a wrong guess is worse
// than none, because the blog renderer falls back to sensible defaults for null.
import type { ButtonVariant, Density, DetectedStyle, HeaderTone } from "../../../shared/theme";
import { colorStats, firstColorInValue, normalizeColor, parseColor } from "./color";
import { NON_PRIMARY, type CssRule } from "./css";
import { buildTree, closest, createStyler, deepText, descendants, toPx, type Decls, type El, type Styler, type Tree } from "./dom";
import { isHomeHref } from "./links";
import { detectSiteKind } from "./sitekind";
import type { RenderedStyleSnapshot } from "./snapshot";
import { radiusBucket } from "./text";

export interface StyleSources {
  home: URL;
  /** Homepage HTML (static or hydrated). */
  html: string | null;
  /** All parsed rules (screen; alternate media is filtered here too). */
  rules: CssRule[];
  /** Custom properties from :root/html/body. */
  vars: Map<string, string>;
  /** Already-detected page colours (hex or null). */
  accent: string | null;
  background: string | null;
  metas?: Map<string, string>;
  jsonLd?: string[];
  linkTags?: Array<{ rel: string[]; href: string; type: string }>;
  rendered?: RenderedStyleSnapshot | null;
}

export const EMPTY_STYLE: DetectedStyle = {
  header: { tone: null, background: null, logoPosition: null },
  buttons: { variant: null },
  headings: { weight: null, uppercase: null, letterSpacingEm: null },
  pageWidthPx: null,
  density: null,
  images: { radius: null, shadow: null },
  siteKind: null,
};

/** Builds DetectedStyle. Never throws; returns all-null fields when there is nothing to go on. */
export function detectStyle(src: StyleSources): DetectedStyle {
  try {
    return detectStyleUnsafe(src);
  } catch (e) {
    console.warn("brand: style detection failed", e instanceof Error ? e.message : String(e));
    return structuredClone(EMPTY_STYLE);
  }
}

function detectStyleUnsafe(src: StyleSources): DetectedStyle {
  const style: DetectedStyle = structuredClone(EMPTY_STYLE);
  const tree = src.html ? buildTree(src.html) : null;
  if (tree) {
    const styler = createStyler(src.rules, src.vars);
    const ctx: Ctx = { tree, styler, home: src.home, accent: src.accent, pageBg: src.background, cssKnown: styler.ruleCount > 0, rem: 16 };
    ctx.rem = rootFontPx(ctx);
    const header = findHeader(tree);
    if (header) {
      Object.assign(style.header, headerTone(ctx, header));
      style.header.logoPosition = logoPosition(ctx, header);
    }
    style.buttons.variant = buttonVariant(ctx);
    style.headings = headingStyle(ctx);
    style.pageWidthPx = pageWidth(ctx);
    style.density = density(ctx);
    style.images = imageStyle(ctx);
    style.siteKind = detectSiteKind({ tree, home: src.home, metas: src.metas ?? new Map(), jsonLd: src.jsonLd ?? [], linkTags: src.linkTags ?? [], html: src.html ?? "" });
  }
  if (src.rendered) applySnapshot(style, src.rendered, src.accent, src.background);
  return style;
}

interface Ctx {
  tree: Tree;
  styler: Styler;
  home: URL;
  accent: string | null;
  pageBg: string | null;
  /** True when any CSS rule was available (absence of a declaration then means something). */
  cssKnown: boolean;
  /** Root font size in px (sites using `html{font-size:62.5%}` have 10px rems). */
  rem: number;
}

// ---------------------------------------------------------------------------
// Utility-class fallback (Tailwind-style names), used when the CSS didn't provide the property
// ---------------------------------------------------------------------------

const MAX_W: Record<string, number> = {
  xs: 320, sm: 384, md: 448, lg: 512, xl: 576, "2xl": 672, "3xl": 768, "4xl": 896, "5xl": 1024, "6xl": 1152, "7xl": 1280,
  "screen-sm": 640, "screen-md": 768, "screen-lg": 1024, "screen-xl": 1280, "screen-2xl": 1536, prose: 720,
};
const FONT_WEIGHT: Record<string, number> = { thin: 100, extralight: 200, light: 300, normal: 400, medium: 500, semibold: 600, bold: 700, extrabold: 800, black: 900 };
const TRACKING: Record<string, number> = { tighter: -0.05, tight: -0.025, normal: 0, wide: 0.025, wider: 0.05, widest: 0.1 };
const ROUNDED: Record<string, number> = { none: 0, xs: 2, sm: 2, "": 4, md: 6, lg: 8, xl: 12, "2xl": 16, "3xl": 24, "4xl": 32, full: 9999 };
const LEADING: Record<string, number> = { none: 1, tight: 1.25, snug: 1.375, normal: 1.5, relaxed: 1.625, loose: 2 };
/** Responsive prefixes that apply at a 1440px viewport, in cascade order. */
const BREAKPOINTS = ["", "sm:", "md:", "lg:", "xl:"];

/** Declarations implied by utility class names (base, then sm/md/lg/xl overrides). Unknown classes are ignored. */
export function utilityDecls(classes: string[]): Decls {
  const out: Decls = new Map();
  for (const bp of BREAKPOINTS) {
    for (const c of classes) {
      if (bp ? !c.startsWith(bp) : c.includes(":")) continue;
      const u = c.slice(bp.length).replace(/^!/, "");
      let m: RegExpExecArray | null;
      const arb = (s: string) => s.replace(/_/g, " ");
      if ((m = /^max-w-(.+)$/.exec(u))) {
        const px = MAX_W[m[1]] ?? (/^\[(.+)\]$/.exec(m[1]) ? toPx(arb(m[1].slice(1, -1))) : null);
        if (px) out.set("max-width", `${px}px`);
        else if (m[1] === "none" || m[1] === "full") out.set("max-width", "none");
      } else if ((m = /^font-(\w+)$/.exec(u)) && FONT_WEIGHT[m[1]]) out.set("font-weight", String(FONT_WEIGHT[m[1]]));
      else if (u === "uppercase") out.set("text-transform", "uppercase");
      else if (u === "normal-case" || u === "capitalize" || u === "lowercase") out.set("text-transform", u === "normal-case" ? "none" : u);
      else if ((m = /^tracking-(.+)$/.exec(u))) {
        if (m[1] in TRACKING) out.set("letter-spacing", `${TRACKING[m[1]]}em`);
        else if (/^\[(.+)\]$/.test(m[1])) out.set("letter-spacing", arb(m[1].slice(1, -1)));
      } else if ((m = /^rounded(?:-(none|xs|sm|md|lg|xl|2xl|3xl|4xl|full))?$/.exec(u))) out.set("border-radius", `${ROUNDED[m[1] ?? ""]}px`);
      else if ((m = /^rounded-\[(.+)\]$/.exec(u))) out.set("border-radius", arb(m[1]));
      else if ((m = /^shadow(?:-(2xs|xs|sm|md|lg|xl|2xl|inner|none))?$/.exec(u))) out.set("box-shadow", m[1] === "none" ? "none" : "0 4px 6px -1px rgb(0 0 0 / 0.1)");
      else if ((m = /^(p|py|pt|pb)-(\d+(?:\.\d+)?|\[.+\])$/.exec(u))) {
        const px = m[2].startsWith("[") ? toPx(arb(m[2].slice(1, -1))) : Number(m[2]) * 4;
        if (px === null) continue;
        if (m[1] !== "pb") out.set("padding-top", `${px}px`);
        if (m[1] !== "pt") out.set("padding-bottom", `${px}px`);
      } else if ((m = /^leading-(\w+)$/.exec(u)) && LEADING[m[1]]) out.set("line-height", String(LEADING[m[1]]));
      else if (u === "bg-white") out.set("background-color", "#ffffff");
      else if (u === "bg-black") out.set("background-color", "#000000");
      else if (u === "bg-transparent") out.set("background-color", "transparent");
      else if ((m = /^bg-\[(#[0-9a-fA-F]{3,8})\]$/.exec(u))) out.set("background-color", m[1]);
      else if (u === "border" || /^border-[248]$/.test(u)) out.set("border-width", `${u === "border" ? 1 : Number(u.slice(7))}px`);
      else if (u === "border-0") out.set("border-width", "0px");
      else if (u === "border-transparent") out.set("border-color", "transparent");
      else if (u === "justify-center") out.set("justify-content", "center");
      else if (u === "justify-between") out.set("justify-content", "space-between");
      else if (u === "justify-start") out.set("justify-content", "flex-start");
      else if (u === "text-center") out.set("text-align", "center");
      else if (u === "text-left") out.set("text-align", "left");
      else if (u === "items-center") out.set("align-items", "center");
      else if (u === "flex-col") out.set("flex-direction", "column");
      else if (u === "flex-row") out.set("flex-direction", "row");
      else if (u === "hidden") out.set("display", "none");
      else if (/^(block|flex|grid|inline-flex|inline-block|inline|table|contents)$/.test(u)) out.set("display", u);
      else if (/^(absolute|fixed|relative|static|sticky)$/.test(u)) out.set("position", u);
      else if ((m = /^(left|right)-(0|px|\d+(?:\.\d+)?)$/.exec(u))) out.set(m[1], m[2] === "px" ? "1px" : `${Number(m[2]) * 4}px`);
    }
  }
  return out;
}

/** CSS declarations merged with utility-class fallbacks (CSS wins when both define a property). */
function declsOf(ctx: Ctx, el: El): Decls {
  const css = ctx.styler.decls(el);
  const util = utilityDecls(el.classes);
  if (!util.size) return css;
  const out = new Map(util);
  for (const [p, v] of css) out.set(p, v);
  return out;
}

// ---------------------------------------------------------------------------
// Colour helpers
// ---------------------------------------------------------------------------

function rgb(hex: string): [number, number, number] {
  const c = parseColor(hex)!;
  return [c.r, c.g, c.b];
}

/** WCAG relative luminance 0..1. */
export function relLuminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function lab(hex: string): [number, number, number] {
  const [r, g, b] = rgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (t * 24389) / 27 / 116 + 16 / 116);
  return [116 * f(y) - 16, 500 * (f(x) - f(y)), 200 * (f(y) - f(z))];
}

/** CIE76 colour difference. */
export function deltaE(a: string, b: string): number {
  const [l1, a1, b1] = lab(a);
  const [l2, a2, b2] = lab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}

/** Background colour in a declaration value: hex, "transparent", or null when absent/unreadable. */
export function backgroundOf(decls: Decls): string | "transparent" | null {
  const v = decls.get("background-color") ?? decls.get("background");
  if (!v) return null;
  const t = v.trim().toLowerCase();
  if (/^(transparent|none|initial|unset|inherit|revert)$/.test(t)) return "transparent";
  // color-mix(in oklab, #fff 80%, transparent): the colour shows through when it dominates.
  const mix = /^color-mix\(\s*in\s+[\w-]+\s*,\s*(.+?)\s+(\d+(?:\.\d+)?)%\s*,\s*transparent\s*\)$/.exec(t);
  if (mix) return Number(mix[2]) >= 50 ? normalizeColor(mix[1]) : "transparent";
  const c = parseColor(t);
  if (c) return c.a < 0.5 ? "transparent" : normalizeColor(t);
  return firstColorInValue(t);
}

/**
 * Header tone from its background vs the page background: close → light (no hex); dark → dark;
 * saturated and near the accent → brand; other light tints → light with hex; else brand when saturated.
 */
export function classifyHeaderBg(bg: string | "transparent" | null, pageBg: string | null, accent: string | null): { tone: HeaderTone | null; background: string | null } {
  if (!bg) return { tone: null, background: null };
  const page = pageBg ?? "#ffffff";
  if (bg === "transparent") return { tone: relLuminance(page) < 0.25 ? "dark" : "light", background: null };
  const lum = relLuminance(bg);
  if (Math.abs(lum - relLuminance(page)) < 0.06 && deltaE(bg, page) < 12) return { tone: relLuminance(page) < 0.25 ? "dark" : "light", background: null };
  const { chroma } = colorStats(bg);
  if (accent && chroma >= 0.2 && deltaE(bg, accent) < 20) return { tone: "brand", background: bg };
  if (lum < 0.25) return { tone: "dark", background: bg };
  if (lum > 0.6) return { tone: "light", background: bg };
  if (chroma >= 0.25) return { tone: "brand", background: bg };
  return { tone: null, background: bg };
}

// ---------------------------------------------------------------------------
// Header
// ---------------------------------------------------------------------------

const HEADER_TOKEN = /^(site-header|header|masthead|navbar|main-header|top-header|topbar|top-bar|global-header|header-main|site-nav|main-nav|navigation)$/i;
const SR_ONLY = /sr-only|skip|visually-hidden|screen-reader|screenreader/i;

/** `<header>` (not inside article), `[role=banner]`, a header-ish class, or the first top-level `<nav>`. */
export function findHeader(tree: Tree): El | null {
  const inArticle = (e: El) => !!closest(e.parent ?? e, (p) => p.tag === "article" || p.tag === "main");
  const firstMainOrder = tree.all.find((e) => e.tag === "main" || e.tag === "h1" || e.attrs.role === "main")?.order ?? Infinity;
  const tiers: Array<(e: El) => boolean> = [
    (e) => e.tag === "header" && !inArticle(e),
    (e) => (e.attrs.role ?? "").toLowerCase() === "banner",
    (e) => e.order < firstMainOrder && e.tag !== "body" && e.tag !== "html" && e.classes.some((c) => HEADER_TOKEN.test(c)),
    (e) => e.tag === "nav" && e.order < firstMainOrder && e.depth <= 5,
  ];
  for (const t of tiers) {
    const hit = tree.all.find((e) => t(e) && !closest(e, (p) => p.tag === "footer"));
    if (hit) return hit;
  }
  return null;
}

function headerTone(ctx: Ctx, header: El): { tone: HeaderTone | null; background: string | null } {
  // The bar colour may sit on the header or on a single wrapping child (`<header><div class="bg-white">`).
  let bg: string | "transparent" | null = null;
  let overlay = false;
  let el: El | undefined = header;
  for (let i = 0; i < 5 && el; i++) {
    const d = declsOf(ctx, el);
    if (i === 0 && /^(absolute|fixed)$/.test(d.get("position") ?? "")) overlay = true;
    const b = backgroundOf(d);
    if (b && b !== "transparent") {
      bg = b;
      break;
    }
    if (b === "transparent" && !bg) bg = "transparent";
    // Fixed-position children are menus/overlays, not the bar itself.
    const kids: El[] = el.children.filter((c) => rendersSomething(ctx, c) && declsOf(ctx, c).get("position") !== "fixed");
    el = kids.length === 1 ? kids[0] : undefined;
  }
  if (!bg) {
    // No background anywhere: it shows the page background, as long as we had CSS to read at all.
    if (!ctx.cssKnown) return { tone: null, background: null };
    bg = "transparent";
  }
  // A transparent header laid over the hero takes the hero's colour: unknown.
  if (bg === "transparent" && overlay) return { tone: null, background: null };
  return classifyHeaderBg(bg, ctx.pageBg, ctx.accent);
}

function isHiddenEl(ctx: Ctx, el: El): boolean {
  if ("hidden" in el.attrs || el.attrs["aria-hidden"] === "true") return true;
  if (el.classes.some((c) => SR_ONLY.test(c))) return true;
  if (/^(script|style|template|noscript|link|meta|dialog)$/.test(el.tag)) return true;
  return declsOf(ctx, el).get("display") === "none";
}

const LOGO_TOKEN = /logo|brand/i;
const CENTER_HINT = /(logo|brand)[-_]+(center|centre|centered|middle)|(header|navbar|nav|masthead)[-_]+(center|centre|centered)|(center|centered|centre)[-_]+(logo|header)/i;

function isLogoEl(ctx: Ctx, el: El): boolean {
  if (el.tag === "a" && isHomeHref(el.attrs.href ?? "", ctx.home)) return true;
  const toks = [...el.classes, el.attrs.id ?? ""];
  if (toks.some((t) => LOGO_TOKEN.test(t) && !/brands$/i.test(t))) return true;
  if (el.tag === "img" && /logo/i.test(el.attrs.alt ?? "")) return true;
  return false;
}

/** True when the element shows anything at desktop width (text, media, controls) once hidden parts are skipped. */
function rendersSomething(ctx: Ctx, el: El, depth = 0): boolean {
  if (isHiddenEl(ctx, el)) return false;
  if (el.text > 0 || /^(img|svg|picture|video|input|select|textarea|iframe)$/.test(el.tag)) return true;
  if (depth > 8) return true;
  return el.children.some((c) => rendersSomething(ctx, c, depth + 1));
}

/** Children that render something at desktop width (skip-links, mobile-only toggles and empty nodes removed). */
function visibleKids(ctx: Ctx, el: El): El[] {
  return el.children.filter((c) => rendersSomething(ctx, c));
}

const outOfFlow = (d: Decls) => /^(absolute|fixed)$/.test(d.get("position") ?? "");

/**
 * "center" for centred logos (3-part row with the logo in the middle, a stacked centred header, class hints),
 * "left" when the logo comes first (or is pinned to the left edge); null when unclear.
 */
export function logoPosition(ctx: Ctx, header: El): "left" | "center" | null {
  const all = [header, ...descendants(header, 3_000)];
  if (all.some((e) => e.classes.some((c) => CENTER_HINT.test(c)))) return "center";
  const logo = all.find((e) => isLogoEl(ctx, e) && !isHiddenEl(ctx, e) && !closest(e, (p) => p !== header && isHiddenEl(ctx, p) && !!closest(p, (q) => q === header)));
  if (!logo) return null;
  let cur: El = logo;
  while (cur !== header && cur.parent) {
    const parent: El = cur.parent;
    const kids = visibleKids(ctx, parent);
    if (kids.length >= 2) {
      if (!kids.includes(cur)) return null;
      const own = declsOf(ctx, cur);
      if (outOfFlow(own)) {
        // Pinned logo: `absolute left-0` is a left logo whatever the rest of the row does.
        if (own.has("left") && !own.has("right")) return "left";
        return null;
      }
      const inFlow = kids.filter((k) => k === cur || !outOfFlow(declsOf(ctx, k)));
      const idx = inFlow.indexOf(cur);
      const d = declsOf(ctx, parent);
      const stackedCentred = (d.get("flex-direction") === "column" && d.get("align-items") === "center") || (d.get("text-align") === "center" && !/flex|grid/.test(d.get("display") ?? ""));
      if (inFlow.length === 3 && idx === 1) return "center";
      if (inFlow.length === 1 && (d.get("justify-content") === "center" || d.get("text-align") === "center")) return "center";
      if (stackedCentred && idx === 0) return "center";
      if (idx === 0) return "left";
      return null;
    }
    if (parent === header) break;
    cur = parent;
  }
  // Logo alone in its row.
  for (let e: El | null = logo.parent; e; e = e.parent) {
    const d = declsOf(ctx, e);
    if (d.get("text-align") === "center" || d.get("justify-content") === "center") return "center";
    if (e === header) break;
  }
  return "left";
}

// ---------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------

function borderVisible(d: Decls, rem = 16): boolean | null {
  let width: number | null = null;
  let color: string | null = null;
  let styleNone = false;
  const shorthand = d.get("border");
  if (shorthand) {
    const t = shorthand.toLowerCase();
    if (/^(none|0|0px)$/.test(t.trim())) return false;
    const w = /(\d*\.?\d+)(px|rem|em)\b|\b(thin|medium|thick)\b/.exec(t);
    width = w ? (w[3] ? 1 : (toPx(w[0], rem, rem) ?? 0)) : 1;
    if (/\bnone\b|\bhidden\b/.test(t)) styleNone = true;
    const c = /transparent/.test(t) ? "transparent" : firstColorInValue(t);
    if (c) color = c;
  }
  const bw = d.get("border-width");
  if (bw) width = toPx(bw.split(/\s+/)[0], rem, rem) ?? width;
  const bc = d.get("border-color");
  if (bc) color = /transparent/.test(bc) ? "transparent" : normalizeColor(bc) ?? color;
  if (/^(none|hidden)$/.test(d.get("border-style") ?? "")) styleNone = true;
  if (width === null) return null;
  return width > 0 && !styleNone && color !== "transparent";
}

/** pill (radius ≥ 999px, ≥ 50% or ≥ half the height), filled (solid background), outline (no background + visible border). */
export function classifyButton(d: Decls, rem = 16): ButtonVariant | null {
  const radiusRaw = d.get("border-radius") ?? d.get("border-top-left-radius");
  if (radiusRaw) {
    const first = radiusRaw.trim().split(/\s+|\//)[0];
    const pct = /^(\d+(?:\.\d+)?)%$/.exec(first);
    const r = pct ? null : toPx(first, rem, rem);
    const height = toPx(d.get("height") ?? d.get("min-height") ?? "", rem, rem);
    if ((pct && Number(pct[1]) >= 50) || (r !== null && (r >= 999 || (height ? r >= height / 2 - 1 : r >= 20)))) return "pill";
  }
  const bg = backgroundOf(d);
  if (bg && bg !== "transparent") return "filled";
  const border = borderVisible(d, rem);
  if (border && (bg === "transparent" || bg === null)) return "outline";
  return null;
}

/** Utility-CSS class names (`text-white`, `hover:bg-x`): their words say nothing about the button's role. */
const UTILITY_CLASS = /:|^-?(bg|text|font|p[xytblrse]?|m[xytblrse]?|rounded|border|shadow|ring|outline|w|h|min|max|flex|grid|items|justify|self|gap|space|inline|block|leading|tracking|transition|duration|ease|opacity|z|top|left|right|bottom|inset|overflow|cursor|select|whitespace|decoration|underline|no-underline|uppercase|lowercase|capitalize)(-|$)/;

function isButtonEl(el: El): boolean {
  const cls = el.classes.join(" ");
  if (el.tag === "button" || (el.tag === "input" && /^(submit|button)$/i.test(el.attrs.type ?? ""))) return true;
  if ((el.attrs.role ?? "") === "button" && el.tag === "a") return true;
  if (el.tag !== "a") return false;
  if (/(^|[\s_-])(btn|button|cta)([\s_-]|$)/i.test(cls)) return true;
  return el.classes.some((t) => /^bg-/.test(t)) && el.classes.some((t) => /^(rounded|px-|py-|p-)/.test(t));
}

function buttonVariant(ctx: Ctx): ButtonVariant | null {
  const votes = new Map<ButtonVariant, number>();
  let n = 0;
  for (const el of ctx.tree.all) {
    if (n >= 40) break;
    if (!isButtonEl(el)) continue;
    if (el.classes.some((c) => NON_PRIMARY.test(c) && !/primary/i.test(c) && !UTILITY_CLASS.test(c))) continue;
    if (closest(el, (p) => p.tag === "footer" || "hidden" in p.attrs || p.attrs["aria-hidden"] === "true" || p.tag === "dialog")) continue;
    const label = deepText(el) || (el.attrs.value ?? "").length;
    if (label < 2 || label > 40) continue; // icon buttons, toggles
    n++;
    const d = declsOf(ctx, el);
    const v = classifyButton(d, ctx.rem);
    if (!v) continue;
    const bg = backgroundOf(d);
    const primary = el.classes.some((c) => /primary|cta/i.test(c)) || (!!ctx.accent && !!bg && bg !== "transparent" && deltaE(bg, ctx.accent) < 10);
    votes.set(v, (votes.get(v) ?? 0) + (primary ? 3 : 1));
  }
  return winner(votes);
}

/** Top key, or null on a tie / no votes. */
function winner<K>(votes: Map<K, number>): K | null {
  const sorted = [...votes].sort((a, b) => b[1] - a[1]);
  if (!sorted.length || (sorted[1] && sorted[1][1] === sorted[0][1])) return null;
  return sorted[0][0];
}

// ---------------------------------------------------------------------------
// Headings
// ---------------------------------------------------------------------------

export function parseWeight(v: string | null | undefined): number | null {
  if (!v) return null;
  const t = v.trim().toLowerCase();
  if (t === "bold") return 700;
  if (t === "normal") return 400;
  const n = Number(t);
  return Number.isFinite(n) && n >= 100 && n <= 1000 ? Math.round(n / 100) * 100 : null;
}

function weightFromFontShorthand(v: string | undefined): number | null {
  if (!v) return null;
  const m = /(?:^|\s)(bold|[1-9]00)(?=\s)/.exec(v.toLowerCase());
  return m ? parseWeight(m[1]) : null;
}

/** letter-spacing → em (px are divided by the font size when known, else 16). */
export function letterSpacingEm(v: string | null | undefined, fontPx: number | null = null, rem = 16): number | null {
  if (!v) return null;
  const t = v.trim().toLowerCase();
  if (t === "normal" || t === "0") return 0;
  let em: number | null = null;
  const m = /^(-?\d*\.?\d+)em$/.exec(t);
  if (m) em = Number(m[1]);
  else {
    const px = toPx(t, fontPx ?? rem, rem);
    if (px !== null) em = px / (fontPx ?? rem);
  }
  if (em === null || !Number.isFinite(em) || em < -0.2 || em > 0.5) return null;
  return Math.round(em * 1000) / 1000;
}

function headingStyle(ctx: Ctx): DetectedStyle["headings"] {
  const pick = (tag: string) =>
    ctx.tree.all.find((e) => e.tag === tag && deepText(e) > 0 && !closest(e, (p) => p.tag === "header" || p.tag === "footer" || isLogoEl(ctx, p)) && !closest(e, (p) => isHiddenEl(ctx, p)));
  const out: DetectedStyle["headings"] = { weight: null, uppercase: null, letterSpacingEm: null };
  // The first h1 speaks for headings; an h2 only when there is no h1, and never a small eyebrow/kicker label.
  let h = pick("h1");
  if (!h) {
    const h2 = pick("h2");
    const fs = h2 ? toPx(declsOf(ctx, h2).get("font-size") ?? "", ctx.rem, ctx.rem) : null;
    h = h2 && !(fs !== null && fs < 18) && !h2.classes.some((c) => /^text-(xs|sm|base)$/.test(c)) ? h2 : undefined;
  }
  if (!h) return out;
  const d = declsOf(ctx, h);
  out.weight = headingWeight(ctx, h, d);
  const tt = d.get("text-transform");
  if (tt && !/inherit|unset|initial/.test(tt)) out.uppercase = /uppercase/i.test(tt);
  const fs = toPx(d.get("font-size") ?? "", ctx.rem, ctx.rem);
  out.letterSpacingEm = letterSpacingEm(d.get("letter-spacing"), fs, ctx.rem);
  // Declared nowhere: browsers don't uppercase or track headings by default.
  if (ctx.cssKnown || h.classes.length) {
    out.uppercase ??= false;
    out.letterSpacingEm ??= 0;
  }
  return out;
}

/** Declared weight; `inherit` walks up the ancestors (body default 400); undeclared → UA bold, when CSS was read. */
function headingWeight(ctx: Ctx, h: El, d: Decls): number | null {
  const own = d.get("font-weight") ?? (d.has("font") ? String(weightFromFontShorthand(d.get("font")) ?? "") : undefined);
  if (own && !/^(inherit|unset)$/.test(own.trim())) return parseWeight(own);
  if (!own) return ctx.cssKnown ? 700 : null;
  for (let e = h.parent; e && e.tag !== "#root"; e = e.parent) {
    const v = declsOf(ctx, e).get("font-weight");
    if (v && !/^(inherit|unset)$/.test(v.trim())) return parseWeight(v);
  }
  return 400;
}

/** Root font size from `html{font-size:…}` (62.5% → 10px). */
function rootFontPx(ctx: Ctx): number {
  const html = ctx.tree.all.find((e) => e.tag === "html");
  const raw = html ? ctx.styler.decls(html).get("font-size") : undefined;
  if (!raw) return 16;
  const pct = /^(\d+(?:\.\d+)?)%$/.exec(raw.trim());
  const px = pct ? (16 * Number(pct[1])) / 100 : toPx(raw, 16, 16);
  return px && px >= 8 && px <= 24 ? px : 16;
}

// ---------------------------------------------------------------------------
// Page width
// ---------------------------------------------------------------------------

const CONTAINER_TOKEN = /container|wrapper|wrap$|inner|content|max-w|site-width|page-width|l-center|mx-auto/i;

/** max-width (or fixed width) in px of a container element, or null. */
function containerWidth(ctx: Ctx, el: El): number | null {
  const d = declsOf(ctx, el);
  const mw = toPx(d.get("max-width") ?? "", ctx.rem, ctx.rem);
  if (mw !== null && mw > 0) return mw;
  if (el.classes.some((c) => CONTAINER_TOKEN.test(c)) || el.tag === "main") {
    const w = toPx(d.get("width") ?? "", ctx.rem, ctx.rem);
    if (w !== null && w > 0) return w;
  }
  return null;
}

/**
 * Most common container max-width among body-level sections (outermost container per branch), clamped to
 * 600–1600. A width needs two containers, or one that holds ≥ 30% of the page text (full-bleed sites with
 * one narrow text block get null).
 */
function pageWidth(ctx: Ctx): number | null {
  const body = ctx.tree.all.find((e) => e.tag === "body") ?? ctx.tree.root;
  const stats = new Map<number, { n: number; text: number }>();
  const visit = (el: El, depth: number) => {
    if (depth > 7) return;
    for (const c of el.children) {
      if (/^(script|style|svg|img|picture|video|form|button|a|p|span|h[1-6]|ul|ol|nav|dialog|template|noscript|aside)$/.test(c.tag)) continue;
      if (c.tag === "header" || c.tag === "footer" || c.attrs.role === "banner" || c.attrs.role === "contentinfo" || c.attrs.role === "dialog" || c.attrs["aria-modal"] === "true") continue;
      if (isHiddenEl(ctx, c) || c.classes.some((k) => /modal|drawer|popup|overlay|cookie|banner/i.test(k)) || outOfFlow(declsOf(ctx, c))) continue;
      const w = containerWidth(ctx, c);
      if (w !== null && w >= 560) {
        const px = Math.round(w);
        const st = stats.get(px) ?? { n: 0, text: 0 };
        st.n++;
        st.text += deepText(c);
        stats.set(px, st);
        continue; // outermost container wins for this branch
      }
      visit(c, depth + 1);
    }
  };
  visit(body, 0);
  if (!stats.size) return null;
  const total = Math.max(1, deepText(body));
  const ok = [...stats].filter(([, st]) => st.n >= 2 || st.text >= total * 0.3);
  if (!ok.length) return null;
  const best = ok.sort((a, b) => b[1].n + b[1].text / total * 4 - (a[1].n + a[1].text / total * 4) || b[0] - a[0])[0][0];
  return Math.min(1600, Math.max(600, best));
}

// ---------------------------------------------------------------------------
// Density
// ---------------------------------------------------------------------------

function verticalPadding(d: Decls, rem = 16): number | null {
  const vals: number[] = [];
  const add = (v: string | undefined) => {
    const px = toPx(v ?? "", rem, rem);
    if (px !== null) vals.push(px);
  };
  const pad = d.get("padding");
  if (pad) {
    const parts = pad.trim().split(/\s+(?![^(]*\))/);
    add(parts[0]);
    add(parts[2] ?? parts[0]);
  }
  const block = d.get("padding-block");
  if (block) {
    const parts = block.trim().split(/\s+(?![^(]*\))/);
    add(parts[0]);
    add(parts[1] ?? parts[0]);
  }
  add(d.get("padding-top"));
  add(d.get("padding-bottom"));
  add(d.get("padding-block-start"));
  add(d.get("padding-block-end"));
  return vals.length ? Math.max(...vals) : null;
}

const SECTION_TOKEN = /^(section|hero|block|band|module|panel|stripe)([-_]|$)|[-_](section|hero|block)$/i;

function density(ctx: Ctx): Density | null {
  const main = ctx.tree.all.find((e) => e.tag === "main" || e.attrs.role === "main");
  const sections = ctx.tree.all.filter(
    (e) =>
      (e.tag === "section" || e.classes.some((c) => SECTION_TOKEN.test(c)) || (main && e.parent === main && /^(div|article|aside)$/.test(e.tag))) &&
      !closest(e, (p) => p.tag === "header" || p.tag === "footer" || p.tag === "nav"),
  );
  const pads: number[] = [];
  for (const s of sections.slice(0, 40)) {
    const p = verticalPadding(declsOf(ctx, s), ctx.rem);
    if (p !== null) pads.push(p);
  }
  const body = ctx.tree.all.find((e) => e.tag === "body");
  const html = ctx.tree.all.find((e) => e.tag === "html");
  let lh: number | null = null;
  for (const el of [html, body]) {
    if (!el) continue;
    const d = declsOf(ctx, el);
    const raw = d.get("line-height");
    if (!raw) continue;
    const n = Number(raw);
    if (Number.isFinite(n) && n > 0.8 && n < 3) lh = n;
    else {
      const px = toPx(raw, ctx.rem, ctx.rem);
      const fs = toPx(d.get("font-size") ?? "", ctx.rem, ctx.rem) ?? ctx.rem;
      if (px !== null) lh = px / fs;
    }
  }
  if (!pads.length && lh === null) return null;
  if (pads.length) {
    const sorted = [...pads].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const big = pads.filter((p) => p >= 80).length;
    if (median >= 80 || big >= 2) return "airy";
    if (median < 24 && lh !== null && lh < 1.45) return "compact";
    return "comfortable";
  }
  return lh! >= 1.35 && lh! <= 1.9 ? "comfortable" : null;
}

// ---------------------------------------------------------------------------
// Images / cards
// ---------------------------------------------------------------------------

function hasShadow(v: string | undefined): boolean | null {
  if (!v) return null;
  const t = v.trim().toLowerCase();
  if (/^(none|initial|unset)$/.test(t)) return false;
  for (const layer of t.split(/,(?![^(]*\))/)) {
    const nums = [...layer.replace(/(rgba?|hsla?|oklch|oklab|lab|lch|color)\([^)]*\)|#[0-9a-f]{3,8}/g, " ").matchAll(/-?\d*\.?\d+(px|rem|em)?/g)].map((m) => toPx(m[0]) ?? Number(m[0]));
    const color = /(rgba?|hsla?|oklch|oklab|lab|lch|color)\([^)]*\)|#[0-9a-f]{3,8}\b/.exec(layer)?.[0];
    const transparent = color ? (parseColor(color)?.a ?? 1) < 0.02 : /transparent/.test(layer);
    if (!transparent && nums.slice(0, 3).some((n) => Math.abs(n) > 0)) return true;
  }
  return false;
}

/** radiusBucket that also understands calc()/huge values (Tailwind `calc(infinity * 1px)`). */
export function radiusBucketOf(v: string | null | undefined): "square" | "soft" | "round" | null {
  if (!v) return null;
  const direct = radiusBucket(v);
  if (direct) return direct;
  const px = toPx(v.trim().split(/\s+(?![^(]*\))|\//)[0]);
  return px === null ? null : radiusBucket(`${Math.min(px, 9999)}px`);
}

const CARD_TOKEN = /(^|[-_])card($|[-_])|^tile$|^teaser$/i;

function imageStyle(ctx: Ctx): DetectedStyle["images"] {
  const radii = new Map<"square" | "soft" | "round", number>();
  let shadows = 0;
  let seen = 0;
  const consider = (el: El, ancestors: El[]) => {
    let radius: "square" | "soft" | "round" | null = null;
    let shadow: boolean | null = null;
    for (const e of [el, ...ancestors]) {
      const d = declsOf(ctx, e);
      radius ??= radiusBucketOf(d.get("border-radius") ?? d.get("border-top-left-radius"));
      if (hasShadow(d.get("box-shadow"))) shadow = true;
    }
    seen++;
    if (radius) radii.set(radius, (radii.get(radius) ?? 0) + 1);
    if (shadow) shadows++;
  };
  const imgs = ctx.tree.all.filter((e) => {
    if (e.tag !== "img") return false;
    if (closest(e, (p) => p.tag === "header" || p.tag === "footer" || p.tag === "nav" || isLogoEl(ctx, p) || p.attrs.role === "banner")) return false;
    const w = Number(e.attrs.width);
    const h = Number(e.attrs.height);
    if ((w && w < 64) || (h && h < 64)) return false;
    return !/logo|icon|avatar|badge|sprite|pixel|spacer/i.test(`${e.attrs.src ?? ""} ${e.attrs.alt ?? ""} ${e.classes.join(" ")}`);
  });
  for (const img of imgs.slice(0, 20)) {
    const anc: El[] = [];
    for (let p = img.parent, i = 0; p && i < 3 && p.tag !== "body"; p = p.parent, i++) anc.push(p);
    consider(img, anc);
  }
  const cards = ctx.tree.all.filter((e) => (e.classes.some((c) => CARD_TOKEN.test(c)) || e.tag === "article") && !closest(e, (p) => p.tag === "footer"));
  for (const c of cards.slice(0, 20)) consider(c, []);
  if (!seen) return { radius: null, shadow: null };
  const evidence = ctx.cssKnown;
  const radius = winner(radii) ?? (evidence && !radii.size ? "square" : null);
  const shadow = shadows * 2 > seen ? true : evidence ? false : null;
  return { radius, shadow };
}

// ---------------------------------------------------------------------------
// Browser snapshot (overrides static guesses)
// ---------------------------------------------------------------------------

export function applySnapshot(style: DetectedStyle, r: RenderedStyleSnapshot, accent: string | null, pageBg: string | null): void {
  if (r.headerBg) {
    const bg = backgroundOf(new Map([["background-color", r.headerBg]]));
    if (bg && !(bg === "transparent" && r.headerOverlay)) {
      const tone = classifyHeaderBg(bg, pageBg, accent);
      if (tone.tone) style.header = { ...style.header, ...tone };
    }
  }
  if (r.logoCentered === true) style.header.logoPosition = "center";
  else if (r.logoCentered === false && r.logoFirst === true) style.header.logoPosition = "left";

  const w = parseWeight(r.h1Weight);
  if (w) style.headings.weight = w;
  if (r.h1Transform) style.headings.uppercase = /uppercase/i.test(r.h1Transform);
  const ls = letterSpacingEm(r.h1LetterSpacing, toPx(r.h1FontSize ?? ""));
  if (ls !== null) style.headings.letterSpacingEm = ls;

  if (r.containerWidth && r.containerWidth >= 560) style.pageWidthPx = Math.min(1600, Math.max(600, Math.round(r.containerWidth)));

  if (r.buttonBg !== null || r.buttonBorder !== null || r.buttonRadius !== null) {
    const d: Decls = new Map();
    if (r.buttonBg) d.set("background-color", r.buttonBg);
    if (r.buttonBorder) d.set("border", r.buttonBorder);
    if (r.buttonRadius) d.set("border-radius", r.buttonRadius);
    if (r.buttonHeight) d.set("height", `${r.buttonHeight}px`);
    const v = classifyButton(d);
    if (v) style.buttons.variant = v;
  }

  if (r.imgRadius !== null) style.images.radius = radiusBucketOf(r.imgRadius) ?? style.images.radius;
  if (r.imgShadow !== null) style.images.shadow = hasShadow(r.imgShadow) ?? style.images.shadow;
}
