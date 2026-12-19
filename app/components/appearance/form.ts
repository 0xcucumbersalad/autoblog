// Owner: appearance-ui agent. Pure helpers for the Blog appearance form (unit-tested in test/appearance).
import { PAGE_WIDTHS } from "../../../server/theme/style";
import type { BlogTemplate, BlogTheme, BrandLink, ButtonVariant, Density, DetectedBrand, HeaderTone, SiteKind, ThemeOverrides } from "../../../shared/theme";

export type Radius = "square" | "soft" | "round";
export type ColorKey = "accent" | "background" | "text";
export type LogoPosition = "left" | "center";
export type PageWidth = "narrow" | "normal" | "wide";
export type HeadingWeight = 400 | 500 | 600 | 700 | 800;
export type { BlogTemplate, ButtonVariant, Density, HeaderTone };

/** Editable form state. `undefined` on a field means "use what we detected". */
export interface AppearanceForm {
  logoUrl: string;
  hideLogo: boolean;
  logoText: string;
  accent?: string;
  background?: string;
  text?: string;
  headingFont?: string;
  bodyFont?: string;
  radius?: Radius;
  template?: BlogTemplate;
  headerTone?: HeaderTone;
  logoPosition?: LogoPosition;
  buttonVariant?: ButtonVariant;
  headingWeight?: HeadingWeight;
  headingUppercase?: boolean;
  pageWidth?: PageWidth;
  density?: Density;
  nav?: BrandLink[];
  hideNav: boolean;
  footer?: BrandLink[];
}

export function fromOverrides(o: ThemeOverrides): AppearanceForm {
  return {
    logoUrl: typeof o.logoUrl === "string" ? o.logoUrl : "",
    hideLogo: o.logoUrl === null,
    logoText: o.logoText ?? "",
    accent: o.accent,
    background: o.background,
    text: o.text,
    headingFont: o.headingFont,
    bodyFont: o.bodyFont,
    radius: o.radius,
    // Legacy list/grid override: "grid" becomes the Cards template; "list" falls back to auto.
    template: o.template ?? (o.layout === "grid" ? "cards" : undefined),
    headerTone: o.headerTone,
    logoPosition: o.logoPosition,
    buttonVariant: o.buttonVariant,
    headingWeight: o.headingWeight,
    headingUppercase: o.headingUppercase,
    pageWidth: o.pageWidth,
    density: o.density,
    nav: o.nav ? o.nav.map((l) => ({ ...l })) : undefined,
    hideNav: o.nav === null,
    footer: o.footer === null ? [] : o.footer ? o.footer.map((l) => ({ ...l })) : undefined,
  };
}

const isBlankRow = (l: BrandLink) => !l.label.trim() && !l.href.trim();
const cleanRows = (rows: BrandLink[]) => rows.filter((l) => !isBlankRow(l)).map((l) => ({ label: l.label.trim(), href: l.href.trim() }));

/** Layout/style fields: `undefined` means "use what we detected". The legacy `layout` field is never emitted. */
export const STYLE_KEYS = ["template", "headerTone", "logoPosition", "buttonVariant", "headingWeight", "headingUppercase", "pageWidth", "density"] as const;
export type StyleKey = (typeof STYLE_KEYS)[number];

/** Form state -> overrides payload. Omits untouched fields so the detected brand keeps applying. */
export function toOverrides(f: AppearanceForm): ThemeOverrides {
  const o: ThemeOverrides = {};
  if (f.hideLogo) o.logoUrl = null;
  else if (f.logoUrl.trim()) o.logoUrl = f.logoUrl.trim();
  if (f.logoText.trim()) o.logoText = f.logoText.trim();
  if (f.accent) o.accent = f.accent.toLowerCase();
  if (f.background) o.background = f.background.toLowerCase();
  if (f.text) o.text = f.text.toLowerCase();
  if (f.headingFont) o.headingFont = f.headingFont;
  if (f.bodyFont) o.bodyFont = f.bodyFont;
  if (f.radius) o.radius = f.radius;
  for (const k of STYLE_KEYS) if (f[k] !== undefined) (o as Record<string, unknown>)[k] = f[k];
  if (f.hideNav) o.nav = null;
  else if (f.nav) o.nav = cleanRows(f.nav);
  if (f.footer) {
    const rows = cleanRows(f.footer);
    o.footer = rows.length ? rows : null;
  }
  return o;
}

/** Overrides used for the live preview: like toOverrides, but drops fields the engine would reject mid-typing. */
export function previewOverrides(f: AppearanceForm): ThemeOverrides {
  const o = toOverrides(f);
  if (typeof o.logoUrl === "string" && !/^https:\/\/[^\s]+$/i.test(o.logoUrl)) delete o.logoUrl;
  for (const k of ["accent", "background", "text"] as const) if (o[k] && !isHex(o[k])) delete o[k];
  const okLink = (l: BrandLink) => !!l.label && /^https:\/\//i.test(l.href);
  if (o.nav) o.nav = o.nav.filter(okLink);
  if (o.footer) o.footer = o.footer.filter(okLink);
  return o;
}

export function isHex(v: string | null | undefined): v is string {
  return !!v && /^#[0-9a-f]{6}$/i.test(v);
}

/** "#ABC" | "abc" | "#aabbcc" -> "#aabbcc", else null. */
export function normalizeHexInput(v: string): string | null {
  const s = v.trim().replace(/^#?/, "#").toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(s)) return s;
  if (/^#[0-9a-f]{3}$/.test(s)) return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`;
  return null;
}

export const COLOR_LABELS: Record<ColorKey, string> = { accent: "Accent", background: "Background", text: "Text" };

export function resolvedColor(theme: BlogTheme, key: ColorKey): string {
  return key === "accent" ? theme.colors.accent : key === "background" ? theme.colors.bg : theme.colors.text;
}

/** Colors the owner picked that the theme engine had to change for readability. */
export function colorAdjustments(o: ThemeOverrides, resolved: BlogTheme): Array<{ key: ColorKey; label: string; chosen: string; used: string }> {
  const out: Array<{ key: ColorKey; label: string; chosen: string; used: string }> = [];
  for (const key of ["accent", "background", "text"] as const) {
    const chosen = o[key];
    if (!isHex(chosen)) continue;
    const used = resolvedColor(resolved, key);
    if (used.toLowerCase() !== chosen.toLowerCase()) out.push({ key, label: COLOR_LABELS[key], chosen: chosen.toLowerCase(), used: used.toLowerCase() });
  }
  return out;
}

/** "just now", "5 minutes ago", "3 hours ago", "2 days ago", else a date. */
export function relativeTime(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} minute${m === 1 ? "" : "s"} ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d} day${d === 1 ? "" : "s"} ago`;
  return `on ${new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })}`;
}

/** Display name for a font value. */
export function fontLabel(v: string | null | undefined): string {
  if (!v) return "Not detected";
  return v === "system-ui" ? "System" : v;
}

// ---------------------------------------------------------------- Layout and style

export const TEMPLATES: Array<{ value: BlogTemplate; label: string; description: string }> = [
  { value: "minimal", label: "Minimal", description: "One calm reading column, text first." },
  { value: "magazine", label: "Magazine", description: "A large featured post above recent stories." },
  { value: "cards", label: "Cards", description: "Posts as cards in a tidy grid." },
  { value: "sidebar", label: "Sidebar", description: "Post list with a side column for links." },
];

const SITE_KIND_LABELS: Record<SiteKind, string | null> = {
  store: "online store",
  saas: "software product",
  publication: "publication",
  local: "local business",
  portfolio: "portfolio",
  other: null,
};

export function siteKindLabel(kind: SiteKind | null | undefined): string | null {
  return kind ? SITE_KIND_LABELS[kind] ?? null : null;
}

export const HEADER_TONE_LABELS: Record<HeaderTone, string> = { light: "Light", dark: "Dark", brand: "Brand color" };
export const LOGO_POSITION_LABELS: Record<LogoPosition, string> = { left: "Left", center: "Centered" };
export const BUTTON_LABELS: Record<ButtonVariant, string> = { filled: "Filled", outline: "Outline", pill: "Pill" };
export const PAGE_WIDTH_LABELS: Record<PageWidth, string> = { narrow: "Narrow", normal: "Normal", wide: "Wide" };
export const DENSITY_LABELS: Record<Density, string> = { compact: "Compact", comfortable: "Comfortable", airy: "Airy" };
export const HEADING_WEIGHTS: Array<{ value: HeadingWeight; label: string }> = [
  { value: 400, label: "Regular (400)" },
  { value: 500, label: "Medium (500)" },
  { value: 600, label: "Semibold (600)" },
  { value: 700, label: "Bold (700)" },
  { value: 800, label: "Extra bold (800)" },
];

/** Outer page width (px) -> the closest preset (narrow 960, normal 1120, wide 1280). */
export function pageWidthBucket(px: number | null | undefined): PageWidth {
  const n = Number(px);
  if (!Number.isFinite(n) || n <= 0) return "normal";
  let best: PageWidth = "normal";
  for (const k of Object.keys(PAGE_WIDTHS) as PageWidth[]) if (Math.abs(PAGE_WIDTHS[k] - n) < Math.abs(PAGE_WIDTHS[best] - n)) best = k;
  return best;
}

/** Any CSS weight -> the closest weight offered in the form (400-800). */
export function snapHeadingWeight(w: number | null | undefined): HeadingWeight {
  const n = Number(w);
  if (!Number.isFinite(n)) return 700;
  return (Math.min(800, Math.max(400, Math.round(n / 100) * 100)) as HeadingWeight);
}

/** Form values for each layout/style field as the theme engine resolved them (tolerates themes without `style`). */
export interface StyleValues {
  template: BlogTemplate;
  templateReason: string;
  headerTone: HeaderTone;
  logoPosition: LogoPosition;
  buttonVariant: ButtonVariant;
  headingWeight: HeadingWeight;
  headingUppercase: boolean;
  pageWidth: PageWidth;
  density: Density;
}

export function styleValues(t: BlogTheme): StyleValues {
  const s = (t as Partial<BlogTheme>).style;
  return {
    template: t.template ?? (t.layout === "grid" ? "cards" : "minimal"),
    templateReason: t.templateReason ?? "",
    headerTone: s?.header?.tone ?? "light",
    logoPosition: s?.header?.logoPosition ?? "left",
    buttonVariant: s?.buttonVariant ?? "filled",
    headingWeight: snapHeadingWeight(s?.headingWeight),
    headingUppercase: s?.headingUppercase ?? false,
    pageWidth: pageWidthBucket(s?.pageWidthPx),
    density: s?.density ?? "comfortable",
  };
}

/** Overrides without any layout/style field, so the engine shows what it would pick on its own. */
export function withoutStyle(o: ThemeOverrides): ThemeOverrides {
  const out: ThemeOverrides = { ...o };
  for (const k of STYLE_KEYS) delete out[k];
  delete out.layout;
  return out;
}

/** Whether the scan saw each style field on the owner's site (else the value is our default). */
export function styleDetected(d: DetectedBrand | null | undefined): Record<Exclude<StyleKey, "template">, boolean> {
  const s = d?.style;
  return {
    headerTone: s?.header?.tone != null,
    logoPosition: s?.header?.logoPosition != null,
    buttonVariant: s?.buttons?.variant != null,
    headingWeight: s?.headings?.weight != null,
    headingUppercase: s?.headings?.uppercase != null,
    pageWidth: s?.pageWidthPx != null,
    density: s?.density != null,
  };
}
