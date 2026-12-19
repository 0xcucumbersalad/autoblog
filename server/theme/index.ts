// Owner: theme-engine agent. CONTRACT: keep signatures. Pure functions, no I/O.
//
// resolveTheme guarantees (for any input):
//   contrast(text, bg) >= 7, contrast(muted, bg) >= 4.5, contrast(link, bg) >= 4.5, contrast(onAccent, accent) >= 4.5.
// Color adjustments move HSL lightness only (see ./color.ts), each followed by a WCAG contrast check.
import type { BlogTheme, SiteTheme } from "../../shared/theme";
import {
  chroma,
  contrastRatio,
  ensureContrast,
  fromHsl,
  isGreyish,
  lighten,
  mix,
  normalizeHex,
  parseHex,
  relativeLuminance,
  toHsl,
} from "./color";
import { buildGoogleFontsUrl, findGoogleFont, fontStack, sanitizeFontName, sanitizeGoogleFontsUrl } from "./fonts";
import { MAX_FOOTER, MAX_LOGO_TEXT, MAX_NAV, cleanText, sanitizeHttpsUrl, sanitizeLinks, sanitizeLogoUrl } from "./sanitize";
import { DEFAULT_STYLE, TRACKING_MAX, TRACKING_MIN, pickTemplate, resolveButton, resolveStyle } from "./style";

export * from "./color";
export * from "./fonts";
export { sanitizeHttpsUrl, sanitizeLinks, sanitizeLogoUrl, MAX_NAV, MAX_FOOTER } from "./sanitize";
export { validateOverrides, type ValidateResult } from "./validate";
export {
  pickTemplate,
  resolveStyle,
  DEFAULT_STYLE,
  TEMPLATES,
  HEADER_TONES,
  BUTTON_VARIANTS,
  DENSITIES,
  LOGO_POSITIONS,
  HEADING_WEIGHTS,
  PAGE_WIDTHS,
  SPACE_SCALE,
  IMAGE_RADIUS_PX,
} from "./style";

/** Neutral fallback used when nothing was detected. */
export const DEFAULT_THEME: BlogTheme = {
  logoUrl: null,
  logoText: "",
  faviconUrl: null,
  colors: { bg: "#fbfaf8", surface: "#ffffff", text: "#1c1b19", muted: "#6b6862", line: "#e6e3dd", accent: "#1f4fd1", onAccent: "#ffffff", link: "#1f4fd1" },
  fonts: { heading: "system-ui", body: "system-ui", googleFontsUrl: null },
  nav: [],
  footer: [],
  radiusPx: 8,
  layout: "list",
  isDark: false,
  template: "minimal",
  templateReason: "Clean reading list",
  style: DEFAULT_STYLE,
};

/** Default accent ("ink") when the brand has none or a grey one. */
export const DEFAULT_ACCENT = "#1f4fd1";

export const RADIUS_PX = { square: 2, soft: 8, round: 16 } as const;

/** Chroma above which a background counts as a saturated, non-neutral color. */
const SATURATED_BG_CHROMA = 0.12;
/** Backgrounds must reach this contrast with pure black or white so tinted text can still hit 7:1. */
const BG_HEADROOM = 7.5;

const pick = (...values: unknown[]): string | null => {
  for (const v of values) {
    const n = normalizeHex(v);
    if (n) return n;
  }
  return null;
};

/** Best possible contrast against pure black or white. */
function headroom(bg: string): number {
  return Math.max(contrastRatio(bg, "#000000"), contrastRatio(bg, "#ffffff"));
}

/** Calm neutral derived from a saturated color: very light tint for light colors, near-black tint for dark. */
function neutralFrom(c: string): string {
  const { h, s } = toHsl(c);
  return relativeLuminance(c) >= 0.2 ? fromHsl({ h, s: Math.min(s, 0.45), l: 0.97 }) : fromHsl({ h, s: Math.min(s, 0.3), l: 0.08 });
}

/** Pushes a mid-luminance background toward its nearer extreme until any text can reach 7:1 on it. */
function ensureBgHeadroom(bg: string): string {
  if (headroom(bg) >= BG_HEADROOM) return bg;
  const lighter = relativeLuminance(bg) >= 0.15;
  const hsl = toHsl(bg);
  for (let i = 1; i <= 100; i++) {
    const c = fromHsl({ ...hsl, l: lighter ? hsl.l + i * 0.01 : hsl.l - i * 0.01 });
    if (headroom(c) >= BG_HEADROOM) return c;
  }
  return lighter ? "#ffffff" : "#000000";
}

function resolveBg(candidate: string | null, textCandidate: string | null): string {
  if (!candidate) return DEFAULT_THEME.colors.bg;
  if (chroma(candidate) > SATURATED_BG_CHROMA) {
    if (textCandidate && contrastRatio(textCandidate, candidate) >= 7) return candidate;
    return neutralFrom(candidate);
  }
  return ensureBgHeadroom(candidate);
}

function resolveText(candidate: string | null, bg: string): string {
  if (candidate && contrastRatio(candidate, bg) >= 7) return candidate;
  const { h, s } = toHsl(bg);
  const tint = Math.min(s, 0.2);
  const nearBlack = fromHsl({ h, s: tint, l: 0.1 });
  const nearWhite = fromHsl({ h, s: tint, l: 0.96 });
  const best = contrastRatio(nearBlack, bg) >= contrastRatio(nearWhite, bg) ? nearBlack : nearWhite;
  return ensureContrast(best, bg, 7, best === nearBlack ? "darker" : "lighter");
}

function resolveMuted(text: string, bg: string): string {
  for (let t = 0.6; t > 0; t -= 0.02) {
    const c = mix(text, bg, t);
    if (contrastRatio(c, bg) >= 4.5) return c;
  }
  return text;
}

/** Merges detected brand + overrides into a contrast-safe theme. `fallbackName` fills logoText. */
export function resolveTheme(theme: SiteTheme | null | undefined, fallbackName: string): BlogTheme {
  const d = theme?.detected ?? null;
  const o = theme?.overrides ?? {};

  // Colors
  const bgCandidate = pick(o.background, d?.colors?.background);
  const textCandidate = pick(o.text, d?.colors?.text);
  const bg = resolveBg(bgCandidate, textCandidate);
  const isDark = relativeLuminance(bg) < 0.2;
  const text = resolveText(textCandidate, bg);
  const muted = resolveMuted(text, bg);
  const line = mix(text, bg, 0.88);
  const surface = isDark ? lighten(bg, 0.04) : mix(bg, "#ffffff", 0.7);

  // Accent: owner's choice (even black/grey) > detected brand colour > for a detected site with no brand
  // colour (black-and-white brands), their own text colour > our default ink for sites we know nothing about.
  const ownerAccent = normalizeHex(o.accent ?? null);
  const detectedAccent = normalizeHex(d?.colors?.accent ?? null);
  const baseAccent =
    ownerAccent ?? (detectedAccent && !isGreyish(detectedAccent) ? detectedAccent : d ? text : DEFAULT_ACCENT);
  const link = ensureContrast(baseAccent, bg, 4.5, isDark ? "lighter" : "darker");
  const button = resolveButton(baseAccent);

  // Fonts
  const oHeading = sanitizeFontName(o.headingFont);
  const oBody = sanitizeFontName(o.bodyFont);
  const dHeading = sanitizeFontName(d?.fonts?.heading);
  const dBody = sanitizeFontName(d?.fonts?.body);
  const heading = oHeading ?? dHeading ?? "system-ui";
  const body = oBody ?? dBody ?? "system-ui";
  const detectedUrl = sanitizeGoogleFontsUrl(d?.fonts?.googleFontsUrl);
  const curated = [heading, body].filter((f) => findGoogleFont(f));
  let googleFontsUrl: string | null;
  if (!oHeading && !oBody && detectedUrl) googleFontsUrl = detectedUrl;
  else if (curated.length) googleFontsUrl = buildGoogleFontsUrl(curated);
  else if (detectedUrl && ((dHeading && heading === dHeading) || (dBody && body === dBody))) googleFontsUrl = detectedUrl;
  else googleFontsUrl = null;

  // Links
  const nav = o.nav === null ? [] : o.nav !== undefined ? sanitizeLinks(o.nav, MAX_NAV) : sanitizeLinks(d?.nav, MAX_NAV);
  const footer =
    o.footer === null ? [] : o.footer !== undefined ? sanitizeLinks(o.footer, MAX_FOOTER) : sanitizeLinks(d?.footer, MAX_FOOTER);

  // Logo
  let logoUrl: string | null;
  if (o.logoUrl === null) logoUrl = null;
  else logoUrl = sanitizeLogoUrl(o.logoUrl) ?? sanitizeLogoUrl(d?.logoUrl);
  const logoText =
    cleanText(o.logoText, MAX_LOGO_TEXT) || cleanText(d?.logoText, MAX_LOGO_TEXT) || cleanText(fallbackName, MAX_LOGO_TEXT);

  const rawRadius: unknown = o.radius ?? d?.radius;
  const radiusKey: keyof typeof RADIUS_PX =
    typeof rawRadius === "string" && Object.hasOwn(RADIUS_PX, rawRadius) ? (rawRadius as keyof typeof RADIUS_PX) : "soft";
  const radiusPx = RADIUS_PX[radiusKey];
  const { template, reason: templateReason } = pickTemplate(d, o);
  const style = resolveStyle(d, o, {
    colors: { bg, text, accent: button.accent },
    radiusKey,
    radiusPx,
  });

  return {
    logoUrl,
    logoText,
    faviconUrl: sanitizeHttpsUrl(d?.faviconUrl),
    colors: { bg, surface, text, muted, line, accent: button.accent, onAccent: button.onAccent, link },
    fonts: { heading, body, googleFontsUrl },
    nav,
    footer,
    radiusPx,
    layout: template === "cards" ? "grid" : "list",
    isDark,
    template,
    templateReason,
    style,
  };
}

/**
 * CSS custom properties for the blog renderer (goes inside a `<style>` block). Every value is rebuilt from
 * sanitized parts: colors re-normalized to #rrggbb, numbers clamped and rounded, keywords from fixed sets,
 * fonts via fontStack (allowlisted names in double quotes). No value can contain `;`, `{`, `}`, `<`, `>`,
 * backslashes or stray quotes. The first 11 declarations are the original contract and keep their order.
 */
export function themeToCssVars(t: BlogTheme): string {
  const c = t?.colors ?? DEFAULT_THEME.colors;
  const s = t?.style ?? DEFAULT_STYLE;
  const ds = DEFAULT_STYLE;
  const color = (v: unknown, fb: string) => normalizeHex(v) ?? fb;
  const dc = DEFAULT_THEME.colors;
  /** Finite number clamped to [lo, hi] and rounded to `step`; else the fallback. */
  const n = (v: unknown, lo: number, hi: number, fb: number, step = 1): number => {
    const x = Number(v);
    if (typeof v !== "number" || !Number.isFinite(x)) return fb;
    return Math.round(Math.min(Math.max(x, lo), hi) / step) * step;
  };
  /** Avoids exponent notation and float noise like 0.30000000000000004. */
  const fmt = (x: number) => String(Math.round(x * 1000) / 1000 || 0);
  const radius = n(t?.radiusPx, 0, 64, DEFAULT_THEME.radiusPx);
  const strip = (v: string) => v.replace(/[;{}<>\\]/g, "");

  const text = color(c.text, dc.text);
  const rgb = parseHex(text) ?? { r: 0, g: 0, b: 0 };
  const shadow =
    s?.imageShadow === true
      ? `0 1px 2px rgba(${rgb.r},${rgb.g},${rgb.b},.06),0 8px 24px rgba(${rgb.r},${rgb.g},${rgb.b},.08)`
      : "none";

  const vars: Array<[string, string]> = [
    ["bg", color(c.bg, dc.bg)],
    ["surface", color(c.surface, dc.surface)],
    ["text", text],
    ["muted", color(c.muted, dc.muted)],
    ["line", color(c.line, dc.line)],
    ["accent", color(c.accent, dc.accent)],
    ["on-accent", color(c.onAccent, dc.onAccent)],
    ["link", color(c.link, dc.link)],
    ["radius", `${radius}px`],
    ["font-heading", fontStack(t?.fonts?.heading)],
    ["font-body", fontStack(t?.fonts?.body)],
    ["header-bg", color(s?.header?.bg, color(c.bg, dc.bg))],
    ["header-text", color(s?.header?.text, text)],
    ["heading-weight", fmt(n(s?.headingWeight, 100, 900, ds.headingWeight, 100))],
    ["heading-transform", s?.headingUppercase === true ? "uppercase" : "none"],
    ["heading-tracking", `${fmt(n(s?.headingTrackingEm, TRACKING_MIN, TRACKING_MAX, ds.headingTrackingEm, 0.001))}em`],
    ["content-width", `${fmt(n(s?.contentWidthPx, 320, 1600, ds.contentWidthPx))}px`],
    ["page-width", `${fmt(n(s?.pageWidthPx, 320, 1920, ds.pageWidthPx))}px`],
    ["space", fmt(n(s?.spaceScale, 0.5, 2, ds.spaceScale, 0.01))],
    ["image-radius", `${fmt(n(s?.imageRadiusPx, 0, 64, radius))}px`],
    ["image-shadow", shadow],
    ["button-radius", s?.buttonVariant === "pill" ? "999px" : `${radius}px`],
  ];
  return vars.map(([k, v]) => `--ab-${k}:${strip(v)}`).join(";");
}
