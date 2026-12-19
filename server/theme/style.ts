// Owner: theme-engine agent. Template pick + layout/style resolution (header, headings, widths, density, images).
// Pure functions. Detected style comes from a crawl and overrides may come from stored JSON, so every value is
// re-checked here (enums, finite numbers) rather than trusted.
import type {
  BlogTemplate,
  BlogTheme,
  ButtonVariant,
  Density,
  DetectedBrand,
  HeaderTone,
  SiteKind,
  ThemeOverrides,
} from "../../shared/theme";
import { contrastRatio, fromHsl, isGreyish, normalizeHex, relativeLuminance, setLightness, toHsl } from "./color";

export const TEMPLATES: readonly BlogTemplate[] = ["minimal", "magazine", "cards", "sidebar"];
export const HEADER_TONES: readonly HeaderTone[] = ["light", "dark", "brand"];
export const BUTTON_VARIANTS: readonly ButtonVariant[] = ["filled", "outline", "pill"];
export const DENSITIES: readonly Density[] = ["compact", "comfortable", "airy"];
export const LOGO_POSITIONS = ["left", "center"] as const;
export const HEADING_WEIGHTS = [400, 500, 600, 700, 800] as const;
export const PAGE_WIDTHS = { narrow: 960, normal: 1120, wide: 1280 } as const;
export const SPACE_SCALE: Record<Density, number> = { compact: 0.85, comfortable: 1, airy: 1.2 };
export const IMAGE_RADIUS_PX = { square: 0, soft: 8, round: 16 } as const;

export const TRACKING_MIN = -0.04;
export const TRACKING_MAX = 0.12;
/** Minimum tracking for uppercase headings; below 0.02 they get 0.04. */
const UPPERCASE_TRACKING = 0.04;

/** Header/button text needs at least this against its background. */
export const HEADER_MIN_CONTRAST = 4.5;

export const DEFAULT_STYLE: BlogTheme["style"] = {
  header: { tone: "light", bg: "#fbfaf8", text: "#1c1b19", logoPosition: "left" },
  buttonVariant: "filled",
  headingWeight: 600,
  headingUppercase: false,
  headingTrackingEm: -0.01,
  contentWidthPx: 680,
  pageWidthPx: 1080,
  density: "comfortable",
  spaceScale: 1,
  imageRadiusPx: 8,
  imageShadow: false,
};

const TEMPLATE_REASONS: Record<SiteKind, { template: BlogTemplate; reason: string }> = {
  store: { template: "cards", reason: "Matched to an online store: posts as product-style cards" },
  publication: { template: "magazine", reason: "Matched to a publication: featured story and sections" },
  saas: { template: "minimal", reason: "Matched to a software site: clean reading list" },
  local: { template: "sidebar", reason: "Matched to a local business: posts with a side panel for contact and links" },
  portfolio: { template: "cards", reason: "Matched to a portfolio: visual grid" },
  other: { template: "minimal", reason: "Clean reading list" },
};

export function oneOf<T>(v: unknown, allowed: readonly T[]): T | null {
  return allowed.includes(v as T) ? (v as T) : null;
}

const bool = (v: unknown): boolean | null => (typeof v === "boolean" ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
const round3 = (v: number) => Math.round(v * 1000) / 1000 || 0;

/** Override template wins ("Chosen by you"), then legacy `layout: "grid"` (cards), then the detected site kind. */
export function pickTemplate(
  detected: DetectedBrand | null,
  overrides: ThemeOverrides | null | undefined,
): { template: BlogTemplate; reason: string } {
  const o = overrides ?? {};
  const chosen = oneOf(o.template, TEMPLATES);
  if (chosen) return { template: chosen, reason: "Chosen by you" };
  if (o.layout === "grid") return { template: "cards", reason: "Chosen by you" };
  const kind = oneOf(detected?.style?.siteKind, Object.keys(TEMPLATE_REASONS) as SiteKind[]) ?? "other";
  return { ...TEMPLATE_REASONS[kind] };
}

/** Button color + its text color (white or #111111), both ≥ 4.5:1. Adjusts the bg lightness if neither works. */
export function resolveButton(accent: string): { accent: string; onAccent: string } {
  const white = "#ffffff";
  const dark = "#111111";
  const cw = contrastRatio(white, accent);
  const cd = contrastRatio(dark, accent);
  if (Math.max(cw, cd) >= 4.5) return { accent, onAccent: cw >= cd ? white : dark };
  const useWhite = cw >= cd;
  const hsl = toHsl(accent);
  for (let i = 1; i <= 100; i++) {
    const c = setLightness(accent, useWhite ? hsl.l - i * 0.01 : hsl.l + i * 0.01);
    if (contrastRatio(useWhite ? white : dark, c) >= 4.5) return { accent: c, onAccent: useWhite ? white : dark };
  }
  return useWhite ? { accent: "#000000", onAccent: white } : { accent: white, onAccent: dark };
}

/** Moves `fg` lightness away from `bg` until ≥ 4.5:1; last resort pure black/white (always ≥ 4.58 on one side). */
function readableOn(fg: string, bg: string): string {
  if (contrastRatio(fg, bg) >= HEADER_MIN_CONTRAST) return fg;
  const darker = relativeLuminance(fg) <= relativeLuminance(bg);
  const hsl = toHsl(fg);
  for (let i = 1; i <= 100; i++) {
    const c = fromHsl({ ...hsl, l: clamp(darker ? hsl.l - i * 0.01 : hsl.l + i * 0.01, 0, 1) });
    if (contrastRatio(c, bg) >= HEADER_MIN_CONTRAST) return c;
  }
  return contrastRatio("#000000", bg) >= contrastRatio("#ffffff", bg) ? "#000000" : "#ffffff";
}

/** Detected header bar counts as "light" (page-like) when it is this close to the page bg. */
const LIGHT_HEADER_MAX_RATIO = 1.25;
/** Detected header bar counts as dark enough for near-white text below this luminance. */
const DARK_HEADER_MAX_LUM = 0.06;

function resolveHeader(
  tone: HeaderTone,
  detectedTone: HeaderTone | null,
  detectedBg: string | null,
  colors: { bg: string; text: string; accent: string },
): { bg: string; text: string } {
  if (tone === "dark") {
    let bg: string;
    if (detectedBg && relativeLuminance(detectedBg) < DARK_HEADER_MAX_LUM) bg = detectedBg;
    else {
      const { h, s } = toHsl(colors.bg);
      bg = fromHsl({ h, s: Math.min(s, 0.25), l: 0.1 });
    }
    const { h, s } = toHsl(bg);
    return { bg, text: readableOn(fromHsl({ h, s: Math.min(s, 0.15), l: 0.97 }), bg) };
  }
  if (tone === "brand") {
    const base = detectedBg && detectedTone === "brand" && !isGreyish(detectedBg) ? detectedBg : colors.accent;
    const b = resolveButton(base);
    return { bg: b.accent, text: b.onAccent };
  }
  const bg = detectedBg && contrastRatio(detectedBg, colors.bg) < LIGHT_HEADER_MAX_RATIO ? detectedBg : colors.bg;
  return { bg, text: readableOn(colors.text, bg) };
}

function widths(o: ThemeOverrides, detectedPx: number | null): { pageWidthPx: number; contentWidthPx: number } {
  const contentFor = (pw: number) => Math.min(720, Math.max(600, Math.round(pw * 0.6)));
  const ow = oneOf(o.pageWidth, Object.keys(PAGE_WIDTHS) as Array<keyof typeof PAGE_WIDTHS>);
  if (ow) return { pageWidthPx: PAGE_WIDTHS[ow], contentWidthPx: contentFor(PAGE_WIDTHS[ow]) };
  if (detectedPx !== null && detectedPx > 0) {
    if (detectedPx <= 800) return { pageWidthPx: 960, contentWidthPx: 640 };
    const pw = Math.round(clamp(detectedPx, 960, 1320));
    return { pageWidthPx: pw, contentWidthPx: contentFor(pw) };
  }
  return { pageWidthPx: DEFAULT_STYLE.pageWidthPx, contentWidthPx: DEFAULT_STYLE.contentWidthPx };
}

/**
 * Resolves `BlogTheme.style`. Precedence: override > detected style > default. `colors` must already be the
 * contrast-safe page colors. Guarantees contrast(header.text, header.bg) ≥ 4.5.
 */
export function resolveStyle(
  detected: DetectedBrand | null,
  overrides: ThemeOverrides | null | undefined,
  ctx: { colors: { bg: string; text: string; accent: string }; radiusKey: "square" | "soft" | "round"; radiusPx: number },
): BlogTheme["style"] {
  const o = overrides ?? {};
  const s = detected?.style;

  const detectedTone = oneOf(s?.header?.tone, HEADER_TONES);
  const tone = oneOf(o.headerTone, HEADER_TONES) ?? detectedTone ?? DEFAULT_STYLE.header.tone;
  const header = resolveHeader(tone, detectedTone, normalizeHex(s?.header?.background), ctx.colors);
  const logoPosition =
    oneOf(o.logoPosition, LOGO_POSITIONS) ?? oneOf(s?.header?.logoPosition, LOGO_POSITIONS) ?? DEFAULT_STYLE.header.logoPosition;

  const rawWeight = num(o.headingWeight) ?? num(s?.headings?.weight) ?? DEFAULT_STYLE.headingWeight;
  const headingWeight = Math.round(clamp(rawWeight, 300, 900) / 100) * 100;
  const headingUppercase = bool(o.headingUppercase) ?? bool(s?.headings?.uppercase) ?? DEFAULT_STYLE.headingUppercase;
  let tracking = clamp(num(s?.headings?.letterSpacingEm) ?? DEFAULT_STYLE.headingTrackingEm, TRACKING_MIN, TRACKING_MAX);
  if (headingUppercase && tracking < 0.02) tracking = UPPERCASE_TRACKING;

  const density = oneOf(o.density, DENSITIES) ?? oneOf(s?.density, DENSITIES) ?? DEFAULT_STYLE.density;

  const oImg = oneOf(o.radius, Object.keys(IMAGE_RADIUS_PX) as Array<keyof typeof IMAGE_RADIUS_PX>);
  const dImg = oneOf(s?.images?.radius, Object.keys(IMAGE_RADIUS_PX) as Array<keyof typeof IMAGE_RADIUS_PX>);
  const imageRadiusPx = oImg ? IMAGE_RADIUS_PX[oImg] : dImg ? IMAGE_RADIUS_PX[dImg] : ctx.radiusPx;

  const buttonVariant =
    oneOf(o.buttonVariant, BUTTON_VARIANTS) ??
    oneOf(s?.buttons?.variant, BUTTON_VARIANTS) ??
    (ctx.radiusKey === "round" ? "pill" : "filled");

  return {
    header: { tone, bg: header.bg, text: header.text, logoPosition },
    buttonVariant,
    headingWeight,
    headingUppercase,
    headingTrackingEm: round3(tracking),
    ...widths(o, num(s?.pageWidthPx)),
    density,
    spaceScale: SPACE_SCALE[density],
    imageRadiusPx,
    imageShadow: bool(s?.images?.shadow) ?? DEFAULT_STYLE.imageShadow,
  };
}
