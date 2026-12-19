/**
 * Blog appearance. `DetectedBrand` comes from the site scan (server/crawl/brand); the owner can override
 * any field in the dashboard (Blog appearance page). The renderer resolves both into a `BlogTheme`
 * with contrast-safe colors (server/theme).
 */

export interface BrandLink {
  label: string;
  /** Absolute https URL on the customer's site. */
  href: string;
}

export interface DetectedBrand {
  /** Absolute https URL of the logo image (svg/png/webp/jpg), or null. */
  logoUrl: string | null;
  /** Logo as text when no usable image is found (usually the site name). */
  logoText: string;
  faviconUrl: string | null;
  /** Hex colors (#rrggbb). Any may be null when not detected. */
  colors: {
    /** Brand/accent color used for links and buttons. */
    accent: string | null;
    background: string | null;
    text: string | null;
  };
  /** Font family names as the site declares them, e.g. "Inter". */
  fonts: {
    heading: string | null;
    body: string | null;
    /** Google Fonts stylesheet URL if the site loads its fonts from Google Fonts. */
    googleFontsUrl: string | null;
  };
  /** Main navigation links from the site header (max 6). */
  nav: BrandLink[];
  /** Footer links worth repeating on the blog (max 8). */
  footer: BrandLink[];
  /** Detected corner style of buttons/cards. */
  radius: "square" | "soft" | "round" | null;
  /** When the detection ran (ms epoch). */
  detectedAt: number;
  /** Layout/style signals (added later; may be missing on older detections). */
  style?: DetectedStyle;
}

export type BlogTemplate = "minimal" | "magazine" | "cards" | "sidebar";
export type HeaderTone = "light" | "dark" | "brand";
export type ButtonVariant = "filled" | "outline" | "pill";
export type Density = "compact" | "comfortable" | "airy";
export type SiteKind = "store" | "saas" | "publication" | "local" | "portfolio" | "other";

/** How the customer's site is laid out and styled, beyond colours/fonts. Every field may be null (not detected). */
export interface DetectedStyle {
  header: {
    /** light = near-bg header, dark = dark bar, brand = accent-coloured bar. */
    tone: HeaderTone | null;
    /** Hex background of the header bar when it differs from the page background. */
    background: string | null;
    logoPosition: "left" | "center" | null;
  };
  buttons: { variant: ButtonVariant | null };
  headings: {
    /** 300–900 */
    weight: number | null;
    uppercase: boolean | null;
    /** letter-spacing in em (e.g. -0.02, 0.05) */
    letterSpacingEm: number | null;
  };
  /** Max width of the main content container in px (e.g. 768, 1200). */
  pageWidthPx: number | null;
  density: Density | null;
  images: { radius: "square" | "soft" | "round" | null; shadow: boolean | null };
  /** What kind of site this is, used to pick a blog template. */
  siteKind: SiteKind | null;
}

/** Owner overrides; every field optional. `null` means "explicitly none" (e.g. hide nav). */
export interface ThemeOverrides {
  logoUrl?: string | null;
  logoText?: string;
  accent?: string;
  background?: string;
  text?: string;
  headingFont?: string;
  bodyFont?: string;
  nav?: BrandLink[] | null;
  footer?: BrandLink[] | null;
  radius?: "square" | "soft" | "round";
  /** Layout of the post list (legacy; `template` supersedes it). */
  layout?: "list" | "grid";
  template?: BlogTemplate;
  headerTone?: HeaderTone;
  logoPosition?: "left" | "center";
  buttonVariant?: ButtonVariant;
  headingWeight?: 400 | 500 | 600 | 700 | 800;
  headingUppercase?: boolean;
  pageWidth?: "narrow" | "normal" | "wide";
  density?: Density;
}

/** Stored on sites.themeJson. */
export interface SiteTheme {
  detected: DetectedBrand | null;
  overrides: ThemeOverrides;
}

/** What the blog renderer consumes. All colors are contrast-checked hex. */
export interface BlogTheme {
  logoUrl: string | null;
  logoText: string;
  faviconUrl: string | null;
  colors: {
    bg: string;
    surface: string;
    text: string;
    muted: string;
    line: string;
    accent: string;
    /** Text color on top of `accent` (buttons). */
    onAccent: string;
    /** Accent safe to use as link text on `bg`. */
    link: string;
  };
  fonts: { heading: string; body: string; googleFontsUrl: string | null };
  nav: BrandLink[];
  footer: BrandLink[];
  radiusPx: number;
  /** Legacy list/grid; kept in sync with template (cards → grid, else list). */
  layout: "list" | "grid";
  isDark: boolean;
  template: BlogTemplate;
  /** Why this template was chosen, for the dashboard ("Matched to an online store"). */
  templateReason: string;
  style: {
    header: {
      tone: HeaderTone;
      /** Contrast-checked header colours. */
      bg: string;
      text: string;
      logoPosition: "left" | "center";
    };
    buttonVariant: ButtonVariant;
    headingWeight: number;
    headingUppercase: boolean;
    /** em, clamped to [-0.04, 0.12] */
    headingTrackingEm: number;
    /** Reading column width in px (article). */
    contentWidthPx: number;
    /** Outer page width in px (index pages, header). */
    pageWidthPx: number;
    density: Density;
    /** Spacing multiplier derived from density: compact 0.85, comfortable 1, airy 1.2 */
    spaceScale: number;
    imageRadiusPx: number;
    imageShadow: boolean;
  };
}
