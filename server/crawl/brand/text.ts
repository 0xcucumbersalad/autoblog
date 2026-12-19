// Owner: brand-extract agent. Pure helpers: fonts, logo text, radius buckets, SVG logo safety.
import { collapseWs, stripWww } from "../urls";

// ---------------------------------------------------------------------------
// Fonts
// ---------------------------------------------------------------------------

const GENERIC_FONTS = new Set([
  "serif",
  "sans-serif",
  "monospace",
  "cursive",
  "fantasy",
  "math",
  "fangsong",
  "ui-sans-serif",
  "ui-serif",
  "ui-monospace",
  "ui-rounded",
  "inherit",
  "initial",
  "unset",
  "revert",
  "revert-layer",
  "apple color emoji",
  "segoe ui emoji",
  "segoe ui symbol",
  "noto color emoji",
  "emoji",
]);
/** Fonts that, when first in the list, mean "system font stack" rather than a brand choice. */
const SYSTEM_STACK_HEAD = new Set(["system-ui", "-apple-system", "blinkmacsystemfont", "segoe ui", "-webkit-system-font", "sf pro text", "sf pro display"]);

/** Popular Google Fonts families (canonical names), used to normalize variable-font aliases. */
const KNOWN_GOOGLE_FONTS = [
  "Inter", "Inter Tight", "Roboto", "Roboto Flex", "Roboto Slab", "Roboto Mono", "Open Sans", "Lato", "Montserrat", "Poppins", "Raleway",
  "Nunito", "Nunito Sans", "Work Sans", "DM Sans", "DM Serif Display", "Manrope", "Playfair Display", "Merriweather", "Rubik", "Noto Sans",
  "Noto Serif", "Figtree", "Outfit", "Plus Jakarta Sans", "IBM Plex Sans", "IBM Plex Serif", "Space Grotesk", "Lexend", "Karla", "Mulish",
  "Fraunces", "Recursive", "Oswald", "PT Sans", "PT Serif", "Archivo", "Barlow", "Source Sans 3", "Source Sans Pro", "Source Serif 4",
  "Lora", "Libre Baskerville", "Libre Franklin", "Josefin Sans", "Quicksand", "Cabin", "Hind", "Mukta", "Heebo", "Urbanist", "Sora",
  "Onest", "Geist", "Geist Mono", "Instrument Sans", "Instrument Serif", "Bricolage Grotesque", "Hanken Grotesk", "Public Sans",
  "Red Hat Display", "Red Hat Text", "Big Shoulders Display", "Epilogue", "Syne", "Space Mono", "JetBrains Mono", "Fira Sans",
  "Fira Code", "Exo 2", "Titillium Web", "Ubuntu", "Crimson Pro", "Cormorant Garamond", "EB Garamond", "Bitter", "Arvo", "Anton",
  "Bebas Neue", "Archivo Black", "Albert Sans", "Be Vietnam Pro", "Schibsted Grotesk", "Atkinson Hyperlegible",
];
const KNOWN_BY_KEY = new Map(KNOWN_GOOGLE_FONTS.map((f) => [f.toLowerCase().replace(/\s+/g, ""), f]));

/**
 * Normalizes variable/display aliases of known Google fonts: "InterVariable", "Inter Var", "Inter VF",
 * "InterDisplay" -> "Inter". Known names ("Playfair Display") and unknown custom fonts are kept as-is.
 */
export function normalizeFontName(name: string): string {
  const key = name.toLowerCase().replace(/\s+/g, "");
  const known = KNOWN_BY_KEY.get(key);
  if (known) return known;
  const base = key.replace(/(variable|vf|var|display)$/i, "").replace(/[-_]+$/, "");
  if (base !== key) {
    const k = KNOWN_BY_KEY.get(base);
    if (k) return k;
  }
  return name;
}

/**
 * First real family from a `font-family` value. Strips quotes and generic fallbacks; returns null for
 * system stacks (`-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, ...`). Explicit Roboto/Inter are kept.
 */
export function firstFontFamily(value: string | null | undefined): string | null {
  if (!value) return null;
  for (const raw of value.split(",")) {
    let name = collapseWs(raw.replace(/["']/g, ""));
    if (!name || /^var\(/i.test(name)) continue;
    // next/font: "__Inter_a1b2c3" / "__Inter_Fallback_a1b2c3"
    const nf = /^__(.+?)_[0-9a-f]{5,}$/i.exec(name);
    if (nf) {
      if (/_Fallback$/i.test(nf[1])) continue;
      name = nf[1].replace(/_/g, " ");
    }
    const key = name.toLowerCase();
    if (GENERIC_FONTS.has(key)) continue;
    if (SYSTEM_STACK_HEAD.has(key)) return null;
    if (name.length > 60 || /[;{}<>()]/.test(name)) return null;
    return normalizeFontName(name);
  }
  return null;
}

/** Families from the `font` shorthand (`700 16px/1.5 "Inter", sans-serif`). */
export function fontFamilyFromShorthand(value: string): string | null {
  const m = /(?:^|\s)[\d.]+(?:px|em|rem|pt|%|vw|vh)?(?:\s*\/\s*[\d.]+[a-z%]*)?\s+(.+)$/i.exec(value.trim());
  return m ? m[1] : null;
}

/** Is `u` a Google Fonts stylesheet URL we can keep as-is (https only)? */
export function isGoogleFontsUrl(u: string): boolean {
  try {
    const url = new URL(u);
    return url.protocol === "https:" && url.hostname === "fonts.googleapis.com" && /^\/css2?$/.test(url.pathname);
  } catch {
    return false;
  }
}

/** Family names from a Google Fonts URL (`css2?family=Inter:wght@400;700&family=Playfair+Display` or v1 `css?family=A|B:400`). */
export function parseGoogleFontsFamilies(u: string): string[] {
  let url: URL;
  try {
    url = new URL(u);
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const fam of url.searchParams.getAll("family")) {
    for (const part of fam.split("|")) {
      const name = collapseWs(part.split(":")[0].replace(/\+/g, " "));
      if (name && name.length <= 60 && !out.includes(name)) out.push(name);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Logo text
// ---------------------------------------------------------------------------

const GENERIC_TITLE_PART = /^(home|homepage|home page|welcome|início|inicio|página inicial|pagina inicial|bem-vindo|bienvenido|accueil|startseite|official site|official website|site oficial)$/i;

/** "acme-shoes.co.uk" -> "Acme Shoes". */
export function domainLabel(hostOrDomain: string): string {
  const label = stripWww(hostOrDomain).split(".")[0] ?? hostOrDomain;
  return label
    .split(/[-_]+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");
}

const squash = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]/g, "");

/**
 * Cleans a site name candidate (og:site_name, <title>): when it has separators (` - `, ` | `, ` – `, ` — `,
 * ` · `, `:`), takes the segment matching the domain label, else the shortest non-generic segment.
 * Capped at 3 words. Returns null when nothing usable remains.
 */
export function cleanSiteName(text: string, domain: string): string | null {
  const t = collapseWs(text);
  if (!t) return null;
  const parts = t
    .split(/\s*[|–—·•»]\s*|\s+-\s+|:\s+/)
    .map((p) => p.trim())
    .filter(Boolean);
  let pick: string | null = null;
  if (parts.length > 1) {
    const dom = squash(stripWww(domain).split(".")[0] ?? "");
    if (dom.length >= 3) {
      pick =
        parts.find((p) => squash(p) === dom) ??
        parts.find((p) => {
          const sp = squash(p);
          return sp.length >= 2 && p.length <= 40 && (dom.includes(sp) || sp.includes(dom));
        }) ??
        null;
    }
    if (!pick) {
      const useful = parts.filter((p) => !GENERIC_TITLE_PART.test(p));
      pick = useful.length ? useful.reduce((a, b) => (b.length < a.length ? b : a)) : null;
    }
  } else if (!GENERIC_TITLE_PART.test(t) && t.length <= 40) {
    pick = t;
  }
  if (!pick || pick.length > 40) return null;
  return pick.split(" ").slice(0, 3).join(" ");
}

/** Site name from a <title>, falling back to the capitalized domain label. */
export function logoTextFromTitle(title: string, domain: string): string {
  return cleanSiteName(title, domain) ?? domainLabel(domain);
}

// ---------------------------------------------------------------------------
// Radius
// ---------------------------------------------------------------------------

/** Buckets a border-radius value: 0–2px square, 3–12px soft, ≥13px / ≥20% / 9999px round. */
export function radiusBucket(value: string | null | undefined): "square" | "soft" | "round" | null {
  if (!value) return null;
  const first = value.trim().split(/\s+|\//)[0]?.toLowerCase() ?? "";
  const m = /^(-?[\d.]+)(px|rem|em|%)?$/.exec(first);
  if (!m) return null;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n < 0) return null;
  if (m[2] === "%") return n === 0 ? "square" : n >= 20 ? "round" : "soft";
  if (!m[2] && n !== 0) return null;
  const px = m[2] === "rem" || m[2] === "em" ? n * 16 : n;
  if (px <= 2) return "square";
  if (px < 13) return "soft";
  return "round";
}

// ---------------------------------------------------------------------------
// SVG logos
// ---------------------------------------------------------------------------

const SVG_MAX_BYTES = 30 * 1024;

/** True when inline SVG markup is safe to embed as an <img> data URI. Rejects (never edits) anything scriptable. */
export function isSafeSvg(svg: string): boolean {
  if (utf8Length(svg) >= SVG_MAX_BYTES) return false;
  if (!/^\s*<svg[\s>]/i.test(svg)) return false;
  if (/<script|<foreignobject|<iframe|<embed|<object|<!entity|<!doctype/i.test(svg)) return false;
  if (/[\s"'/]on[a-z]+\s*=/i.test(svg)) return false;
  if (/(?:href|src)\s*=\s*["']?\s*(?:javascript|data:text|vbscript):/i.test(svg)) return false;
  // Sprite references (<use href="#icon">) render nothing standalone.
  if (/<use[\s>]/i.test(svg) && !/<(path|rect|circle|ellipse|polygon|polyline|line|text|image|g)[\s>/]/i.test(svg.replace(/<use[^>]*>/gi, ""))) return false;
  return true;
}

/** `data:image/svg+xml;base64,...` for a safe inline SVG logo, else null. */
export function svgToDataUri(svg: string): string | null {
  if (!isSafeSvg(svg)) return null;
  let markup = svg.trim();
  if (!/^<svg[^>]*\sxmlns\s*=/i.test(markup)) markup = markup.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return `data:image/svg+xml;base64,${base64Utf8(markup)}`;
}

function utf8Length(s: string): number {
  return new TextEncoder().encode(s).byteLength;
}

function base64Utf8(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/** Decodes a `data:image/svg+xml` URI (base64 or percent-encoded) to markup, or null. */
export function decodeSvgDataUri(uri: string): string | null {
  const m = /^data:image\/svg\+xml(;[^,]*)?,(.*)$/is.exec(uri);
  if (!m) return null;
  try {
    if (/;base64/i.test(m[1] ?? "")) {
      const bin = atob(m[2]);
      return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    }
    return decodeURIComponent(m[2]);
  } catch {
    return null;
  }
}
