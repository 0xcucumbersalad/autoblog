// Owner: brand-extract agent. Pure brand assembly: scanned HTML + CSS texts (+ browser snapshot) -> DetectedBrand.
import type { BrandLink, DetectedBrand } from "../../../shared/theme";
import { collapseWs } from "../urls";
import { firstColorInValue, isAccentCandidate, normalizeColor } from "./color";
import { collectCustomProps, isAlternateMedia, isButtonSelector, isElementSelector, isLinkSelector, parseCss, resolveVars, type CssRule } from "./css";
import { scanHtml, type ScannedAnchor, type ScannedDoc } from "./html";
import { acceptLink, filterFooterLinks, filterNavLinks, isGoodNavLabel, isHomeHref, pickStylesheets, resolveImageUrl, tidyLabel } from "./links";
import type { RenderedBrandSnapshot } from "./snapshot";
import { detectStyle } from "./style";
import {
  decodeSvgDataUri,
  firstFontFamily,
  fontFamilyFromShorthand,
  isGoogleFontsUrl,
  isSafeSvg,
  cleanSiteName,
  logoTextFromTitle,
  parseGoogleFontsFamilies,
  radiusBucket,
  svgToDataUri,
} from "./text";

export interface BrandSources {
  home: URL;
  doc: ScannedDoc | null;
  /** Fetched external stylesheet texts, in document order. */
  css: string[];
  rendered?: RenderedBrandSnapshot | null;
  now?: number;
}

/** Stylesheet URLs worth fetching for this document (max 3). */
export function stylesheetsToFetch(doc: ScannedDoc, home: URL, max = 3): string[] {
  const refs = doc.linkTags
    .filter((l) => l.rel.includes("stylesheet") || (l.rel.includes("preload") && l.as === "style"))
    .map((l) => ({ href: l.href, media: l.media }));
  return pickStylesheets(refs, home, max);
}

export { scanHtml };

/** Builds the DetectedBrand. Returns null when there is nothing to work with. Never throws on odd input. */
export function buildBrand(src: BrandSources): DetectedBrand | null {
  const { home, doc, rendered } = src;
  if (!doc && !rendered) return null;
  const d: ScannedDoc = doc ?? { title: "", metas: new Map(), linkTags: [], styles: [], inlineCss: [], jsonLd: [], anchors: [], logos: [], rootClasses: [], bodyClasses: [], buttonClasses: [] };

  // CSS cascade order: external sheets, then <style> blocks, then style="" attributes.
  const rules: CssRule[] = [];
  const imports: string[] = [];
  for (const text of [...src.css, ...d.styles, ...d.inlineCss]) {
    const parsed = parseCss(text);
    rules.push(...parsed.rules);
    imports.push(...parsed.imports);
    if (rules.length > 40_000) break;
  }
  const screenRules = rules.filter((r) => !isAlternateMedia(r.media));
  const vars = collectCustomProps(screenRules);
  const resolve = (v: string) => resolveVars(v, vars);
  // Utility-CSS sites (Tailwind etc.) style via classes in the markup: look those classes up.
  const classIndex = buildClassIndex(screenRules);
  const classDecls = (classes: string[]) => classes.flatMap((c) => classIndex.get(c) ?? []);
  const buttonDecls = d.buttonClasses.map(classDecls);
  const buttonBgs = buttonDecls.flatMap((ds) => ds.filter(([p]) => p === "background-color" || p === "background").map(([, v]) => v));
  const buttonRadii = buttonDecls.flatMap((ds) => ds.filter(([p]) => p === "border-radius" || p === "border-top-left-radius").map(([, v]) => v));

  // ---- colors ----
  let accent = pickAccent(d, screenRules, vars, buttonBgs);
  let background: string | null = null;
  let text: string | null = null;
  {
    let bodyBg: string | null = null;
    let htmlBg: string | null = null;
    let bodyColor: string | null = null;
    let htmlColor: string | null = null;
    for (const r of screenRules) {
      const isBody = r.selectors.some((s) => isElementSelector(s, ["body"]));
      const isHtml = !isBody && r.selectors.some((s) => isElementSelector(s, ["html", ":root"]));
      if (!isBody && !isHtml) continue;
      for (const [p, v] of r.decls) {
        if (p === "background-color" || p === "background") {
          const c = firstColorInValue(resolve(v));
          if (c) isBody ? (bodyBg = c) : (htmlBg = c);
        } else if (p === "color") {
          const c = normalizeColor(resolve(v));
          if (c) isBody ? (bodyColor = c) : (htmlColor = c);
        }
      }
    }
    const fromClasses = (classes: string[]) => {
      let bg: string | null = null;
      let color: string | null = null;
      for (const [p, v] of classDecls(classes)) {
        if (p === "background-color" || p === "background") bg = firstColorInValue(resolve(v)) ?? bg;
        else if (p === "color") color = normalizeColor(resolve(v)) ?? color;
      }
      return { bg, color };
    };
    const bodyCls = fromClasses(d.bodyClasses);
    const rootCls = fromClasses(d.rootClasses);
    background = bodyCls.bg ?? bodyBg ?? rootCls.bg ?? htmlBg;
    text = bodyCls.color ?? bodyColor ?? rootCls.color ?? htmlColor;
  }

  // ---- fonts ----
  const gfUrl =
    d.linkTags.find((l) => (l.rel.includes("stylesheet") || l.rel.includes("preload")) && isGoogleFontsUrl(l.href))?.href ?? imports.find((u) => isGoogleFontsUrl(u)) ?? null;
  const gfFamilies = gfUrl ? parseGoogleFontsFamilies(gfUrl) : [];
  let bodyFont: string | null = null;
  let headingFont: string | null = null;
  for (const r of screenRules) {
    const isBody = r.selectors.some((s) => isElementSelector(s, ["body", "html", ":root"]));
    const isHeading = r.selectors.some((s) => isElementSelector(s, ["h1", "h2"]));
    if (!isBody && !isHeading) continue;
    for (const [p, v] of r.decls) {
      let fam: string | null = null;
      if (p === "font-family") fam = firstFontFamily(resolve(v));
      else if (p === "font") fam = firstFontFamily(fontFamilyFromShorthand(resolve(v)));
      if (!fam) continue;
      if (isBody) bodyFont = fam;
      if (isHeading) headingFont = fam;
    }
  }
  for (const [p, v] of classDecls([...d.rootClasses, ...d.bodyClasses])) {
    if (p === "font-family") bodyFont = firstFontFamily(resolve(v)) ?? bodyFont;
  }
  bodyFont ??= gfFamilies[0] ?? null;

  // ---- radius ----
  let radius = pickRadius(screenRules, vars, buttonRadii);

  // ---- logo ----
  let logoUrl = pickInlineLogo(d, home);
  // A text wordmark in the header's home link is the logo: don't replace it with an app icon.
  const wordmark = logoUrl === null ? headerWordmark(d.anchors, home) : null;
  const strongLogo = logoUrl !== null || wordmark !== null;
  if (!wordmark) {
    logoUrl ??=
      resolveImageUrl(d.metas.get("og:logo"), home) ??
      pickAppleTouchIcon(d, home) ??
      resolveImageUrl(jsonLdOrg(d)?.logo, home);
  }

  const siteName = collapseWs(d.metas.get("og:site_name") ?? "");
  const orgName = collapseWs(jsonLdOrg(d)?.name ?? "");
  const logoText = wordmark ?? cleanSiteName(siteName, home.hostname) ?? cleanSiteName(orgName, home.hostname) ?? logoTextFromTitle(d.title, home.hostname);

  // ---- favicon ----
  const faviconUrl = pickFavicon(d, home);

  // ---- nav + footer ----
  let nav = pickNav(d.anchors, home);
  const footer = filterFooterLinks(
    d.anchors.filter((a) => a.inFooter),
    home,
    8,
  );

  // ---- browser snapshot overrides (SPA fallback) ----
  if (rendered) {
    const rb = normalizeColor(rendered.buttonBg ?? "");
    const rl = normalizeColor(rendered.linkColor ?? "");
    if (isAccentCandidate(rb)) accent = rb;
    else if (!accent && isAccentCandidate(rl)) accent = rl;
    background = normalizeColor(rendered.bodyBg ?? "") ?? background;
    text = normalizeColor(rendered.bodyColor ?? "") ?? text;
    bodyFont = firstFontFamily(rendered.bodyFont) ?? bodyFont;
    headingFont = firstFontFamily(rendered.headingFont) ?? headingFont;
    radius = (rendered.buttonBg && radiusBucket(rendered.buttonRadius)) || radius;
    if (!strongLogo) logoUrl = logoFromRef(rendered.logoSrc, home) ?? logoUrl;
    if (!nav.length) nav = filterNavLinks(rendered.nav, home, 6);
  }

  // ---- layout/style (header, buttons, headings, width, density, images, site kind) ----
  const style = detectStyle({
    home,
    html: d.source ?? null,
    rules: screenRules,
    vars,
    accent,
    background,
    metas: d.metas,
    jsonLd: d.jsonLd,
    linkTags: d.linkTags,
    rendered: rendered?.style ?? null,
  });

  return {
    logoUrl,
    logoText: logoText.slice(0, 80),
    faviconUrl,
    colors: { accent, background, text },
    fonts: { heading: headingFont ?? bodyFont, body: bodyFont, googleFontsUrl: gfUrl },
    nav,
    footer,
    radius,
    detectedAt: src.now ?? Date.now(),
    style,
  };
}

// ---------------------------------------------------------------------------

const VAR_NAME = /primary|brand|accent|main/i;
const VAR_EXCLUDE =
  /foreground|-fg\b|text|contrast|-on-|^--on-|border|shadow|ring|hover|active|focus|visited|light|dark|muted|subtle|disabled|bg|background|font|size|radius|width|height|spacing|gap|weight|family|duration|transition|index|opacity|alpha|nav|menu|header|footer|content|container|max/i;
const BOOTSTRAP_DEFAULTS = new Set(["#0d6efd", "#007bff"]);

/** Scores candidate accent colors: theme-color, brand-ish custom props, button backgrounds, link colors. */
export function pickAccent(doc: Pick<ScannedDoc, "metas">, rules: CssRule[], vars: Map<string, string>, buttonBgs: string[] = []): string | null {
  const scores = new Map<string, { score: number; order: number; caps: Record<string, number> }>();
  let order = 0;
  const add = (hex: string | null, pts: number, source: string, cap: number) => {
    if (!isAccentCandidate(hex)) return;
    let e = scores.get(hex);
    if (!e) scores.set(hex, (e = { score: 0, order: order++, caps: {} }));
    const used = e.caps[source] ?? 0;
    const gain = Math.min(pts, cap - used);
    if (gain <= 0) return;
    e.caps[source] = used + gain;
    e.score += gain;
  };

  add(normalizeColor(doc.metas.get("theme-color") ?? ""), 4, "meta", 4);

  for (const [name, value] of vars) {
    if (!VAR_NAME.test(name) || VAR_EXCLUDE.test(name.replace(/-rgb$|-hsl$/i, ""))) continue;
    const hex = normalizeColor(resolveVars(value, vars), true);
    if (!hex) continue;
    if (/^--bs-/i.test(name) && BOOTSTRAP_DEFAULTS.has(hex)) continue;
    const pts = /primary|brand/i.test(name) ? 4 : /accent/i.test(name) ? 3 : 2;
    add(hex, pts, "var", 6);
  }

  for (const r of rules) {
    const button = r.selectors.some(isButtonSelector);
    const link = !button && r.selectors.some(isLinkSelector);
    if (!button && !link) continue;
    for (const [p, v] of r.decls) {
      if (button && (p === "background-color" || p === "background")) add(firstColorInValue(resolveVars(v, vars)), 2, "button", 8);
      else if (link && p === "color") add(normalizeColor(resolveVars(v, vars)), 1, "link", 3);
    }
  }

  // Backgrounds of button-like elements in the markup, via their utility classes.
  for (const v of buttonBgs) add(firstColorInValue(resolveVars(v, vars)), 2, "button", 8);

  let best: string | null = null;
  let bestScore = 0;
  let bestOrder = Infinity;
  for (const [hex, e] of scores) {
    if (e.score > bestScore || (e.score === bestScore && e.order < bestOrder)) {
      best = hex;
      bestScore = e.score;
      bestOrder = e.order;
    }
  }
  return best;
}

/** Most common radius bucket across button rules. */
export function pickRadius(rules: CssRule[], vars: Map<string, string>, extra: string[] = []): DetectedBrand["radius"] {
  const counts = new Map<NonNullable<DetectedBrand["radius"]>, number>();
  const order: Array<NonNullable<DetectedBrand["radius"]>> = [];
  for (const r of rules) {
    if (!r.selectors.some(isButtonSelector)) continue;
    for (const [p, v] of r.decls) {
      if (p !== "border-radius" && p !== "border-top-left-radius") continue;
      const b = radiusBucket(resolveVars(v, vars));
      if (!b) continue;
      if (!counts.has(b)) order.push(b);
      counts.set(b, (counts.get(b) ?? 0) + 1);
    }
  }
  for (const v of extra) {
    const b = radiusBucket(resolveVars(v, vars));
    if (!b) continue;
    if (!counts.has(b)) order.push(b);
    counts.set(b, (counts.get(b) ?? 0) + 1);
  }
  let best: DetectedBrand["radius"] = null;
  for (const b of order) if (!best || counts.get(b)! > counts.get(best)!) best = b;
  return best;
}

/** `.class` (single, escaped class selector) -> declarations, in cascade order. */
export function buildClassIndex(rules: CssRule[]): Map<string, Array<[string, string]>> {
  const index = new Map<string, Array<[string, string]>>();
  for (const r of rules) {
    for (const sel of r.selectors) {
      const m = /^\.((?:\\.|[\w-])+)$/.exec(sel.trim());
      if (!m) continue;
      const name = m[1].replace(/\\(.)/g, "$1");
      const list = index.get(name) ?? [];
      if (list.length < 50) list.push(...r.decls.slice(0, 20));
      index.set(name, list);
    }
  }
  return index;
}

function logoFromRef(ref: string | null | undefined, home: URL): string | null {
  const url = resolveImageUrl(ref, home);
  if (!url) return null;
  if (/^data:image\/svg\+xml/i.test(url)) {
    const svg = decodeSvgDataUri(url);
    return svg && isSafeSvg(svg) ? url : null;
  }
  return url;
}

/** Header/nav logo first (logo-hinted before home-link), then pre-main page-top logos. */
function pickInlineLogo(doc: ScannedDoc, home: URL): string | null {
  const tiers = [
    doc.logos.filter((l) => l.inHeader && l.logoHint),
    doc.logos.filter((l) => l.inHeader && l.inHomeLink && !l.logoHint),
    doc.logos.filter((l) => !l.inHeader && l.beforeMain && l.logoHint),
    doc.logos.filter((l) => !l.inHeader && l.beforeMain && l.inHomeLink && !l.logoHint),
  ];
  for (const tier of tiers) {
    for (const l of tier) {
      const url = l.kind === "svg" ? svgToDataUri(l.value) : logoFromRef(l.value, home);
      if (url) return url;
    }
  }
  return null;
}

function iconSize(sizes: string): number {
  if (/any/i.test(sizes)) return 10_000;
  let max = 0;
  for (const m of sizes.matchAll(/(\d+)x(\d+)/gi)) max = Math.max(max, Number(m[1]));
  return max;
}

function pickAppleTouchIcon(doc: ScannedDoc, home: URL): string | null {
  const icons = doc.linkTags
    .filter((l) => l.rel.includes("apple-touch-icon") || l.rel.includes("apple-touch-icon-precomposed"))
    .map((l) => ({ url: resolveImageUrl(l.href, home), size: iconSize(l.sizes) || 180 }))
    .filter((l): l is { url: string; size: number } => !!l.url && l.size >= 120)
    .sort((a, b) => b.size - a.size);
  return icons[0]?.url ?? null;
}

function pickFavicon(doc: ScannedDoc, home: URL): string | null {
  const icons = doc.linkTags
    .filter((l) => l.rel.includes("icon"))
    .map((l, i) => {
      const svg = /svg/i.test(l.type) || /\.svg(\?|$)/i.test(l.href);
      return { url: resolveImageUrl(l.href, home), score: svg ? 100_000 : iconSize(l.sizes), i };
    })
    .filter((l): l is { url: string; score: number; i: number } => !!l.url)
    .sort((a, b) => b.score - a.score || a.i - b.i);
  if (icons[0]) return icons[0].url;
  return home.protocol === "https:" ? new URL("/favicon.ico", home.origin).toString() : null;
}

/**
 * Nav from `header nav`, then `nav[aria-label*=main]`, then the first <nav>, then bare header links.
 * Only top-level items (outside dropdowns, shallowest list depth); a group with < 2 good links is skipped.
 */
function pickNav(anchors: ScannedAnchor[], home: URL): BrandLink[] {
  const navIds = [...new Set(anchors.filter((a) => a.navId > 0 && !a.inFooter).map((a) => a.navId))];
  const groups = [
    anchors.filter((a) => a.navId > 0 && (a.navInHeader || a.inHeader) && !a.inFooter),
    anchors.filter((a) => a.navId > 0 && /main|primary|principal|site|global/i.test(a.navLabel) && !a.inFooter),
    // then each <nav> in document order (the first one with >= 2 good links wins)
    ...navIds.map((id) => anchors.filter((a) => a.navId === id && !a.inFooter)),
    anchors.filter((a) => a.inHeader && !a.inFooter),
  ];
  for (const g of groups) {
    const ok = g.filter((a) => !a.inDropdown && acceptLink(a, home) && isGoodNavLabel(tidyLabel(a.text)));
    if (ok.length < 2) continue;
    const minDepth = Math.min(...ok.map((a) => a.listDepth));
    const links = filterNavLinks(
      ok.filter((a) => a.listDepth === minDepth),
      home,
      6,
    );
    if (links.length) return links;
  }
  return [];
}

interface OrgInfo {
  name?: string;
  logo?: string;
}

const ORG_TYPES = /^(Organization|Corporation|LocalBusiness|Store|OnlineStore|OnlineBusiness|NGO|EducationalOrganization|Restaurant|ProfessionalService|Brand|WebSite)$/;

function jsonLdOrg(doc: ScannedDoc): OrgInfo | null {
  const cache = jsonLdCache.get(doc);
  if (cache !== undefined) return cache;
  let found: OrgInfo | null = null;
  const visit = (node: unknown, depth: number): void => {
    if (found?.logo || depth > 6 || !node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.slice(0, 50).forEach((n) => visit(n, depth + 1));
    const o = node as Record<string, unknown>;
    const types = ([] as unknown[]).concat(o["@type"] ?? []).map(String);
    if (types.some((t) => ORG_TYPES.test(t))) {
      const logo = typeof o.logo === "string" ? o.logo : o.logo && typeof o.logo === "object" ? ((o.logo as Record<string, unknown>).url as string | undefined) : undefined;
      const name = typeof o.name === "string" ? o.name : undefined;
      const isSite = types.includes("WebSite");
      if (!found || (logo && !found.logo)) found = { name: isSite ? found?.name ?? name : name ?? found?.name, logo: typeof logo === "string" ? logo : found?.logo };
    }
    for (const k of ["@graph", "publisher", "brand", "author", "provider"]) if (o[k]) visit(o[k], depth + 1);
  };
  for (const raw of doc.jsonLd) {
    try {
      visit(JSON.parse(raw.trim()), 0);
    } catch {
      /* invalid JSON-LD */
    }
  }
  jsonLdCache.set(doc, found);
  return found;
}
const jsonLdCache = new WeakMap<ScannedDoc, OrgInfo | null>();

/** Visible text of the header link back to the homepage (e.g. "wasakph.com"), when it reads like a name. */
export function headerWordmark(anchors: ScannedAnchor[], home: URL): string | null {
  for (const a of anchors) {
    if (!a.inHeader || a.inDropdown || !isHomeHref(a.href, home)) continue;
    const t = collapseWs(a.text);
    if (t.length < 2 || t.length > 40 || t.split(" ").length > 4) continue;
    if (/^(home|inicio|início|accueil|start)$/i.test(t)) continue;
    return t;
  }
  return null;
}
