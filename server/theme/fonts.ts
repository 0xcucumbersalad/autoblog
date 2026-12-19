// Owner: theme-engine agent. Font name filtering, CSS font stacks and Google Fonts URLs.

const FONT_NAME_RE = /^[A-Za-z0-9 \-]{1,60}$/;

/** Curated Google Fonts families the owner can pick (plain family names). */
export const GOOGLE_FONTS: readonly string[] = [
  "Inter",
  "Roboto",
  "Open Sans",
  "Lato",
  "Montserrat",
  "Poppins",
  "Source Serif 4",
  "Merriweather",
  "Playfair Display",
  "Lora",
  "DM Sans",
  "Work Sans",
  "Nunito",
  "Raleway",
  "IBM Plex Sans",
  "Libre Baskerville",
  "Fraunces",
  "Newsreader",
  "Space Grotesk",
  "Manrope",
  "Outfit",
  "Rubik",
  "Karla",
  "Mulish",
  "PT Serif",
  "Crimson Pro",
  "EB Garamond",
  "Archivo",
  "Barlow",
  "Figtree",
];

const GOOGLE_SERIFS = new Set(["source serif 4", "merriweather", "playfair display", "lora", "libre baskerville", "fraunces", "newsreader", "pt serif", "crimson pro", "eb garamond"]);

const OTHER_SERIFS = new Set(
  [
    "georgia", "times", "times new roman", "garamond", "baskerville", "cambria", "palatino", "palatino linotype",
    "book antiqua", "charter", "iowan old style", "hoefler text", "noto serif", "roboto serif", "roboto slab",
    "libre caslon text", "cormorant", "cormorant garamond", "spectral", "alegreya", "bitter", "domine",
    "zilla slab", "ibm plex serif", "dm serif display", "dm serif text", "noto serif display", "tiempos",
    "freight text", "ui-serif", "serif",
  ],
);

/** CSS generic families, emitted unquoted. */
const GENERIC = new Set(["serif", "sans-serif", "system-ui", "ui-serif", "ui-sans-serif", "ui-rounded", "cursive", "fantasy"]);

/** Trims, strips one pair of surrounding quotes, collapses spaces; returns null unless it matches the allowlist regex. */
export function sanitizeFontName(input: unknown): string | null {
  if (typeof input !== "string") return null;
  let s = input.trim();
  // Accept a CSS declaration like `"Inter", sans-serif` by taking its first family.
  if (s.includes(",")) s = s.split(",")[0].trim();
  if (s.length >= 2 && (s[0] === '"' || s[0] === "'") && s[s.length - 1] === s[0]) s = s.slice(1, -1).trim();
  s = s.replace(/\s+/g, " ");
  return FONT_NAME_RE.test(s) ? s : null;
}

/** Canonical curated family for a name (case-insensitive), or null. */
export function findGoogleFont(name: string): string | null {
  const k = name.trim().toLowerCase();
  return GOOGLE_FONTS.find((f) => f.toLowerCase() === k) ?? null;
}

/** Best-effort: is this a serif family? */
export function isSerifFont(name: string): boolean {
  const k = name.trim().toLowerCase();
  if (GOOGLE_SERIFS.has(k) || OTHER_SERIFS.has(k)) return true;
  return /\bserif\b/.test(k) && !/\bsans\b/.test(k);
}

const SANS_FALLBACK = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const SERIF_FALLBACK = 'Georgia, Cambria, "Times New Roman", Times, serif';

/**
 * Safe CSS `font-family` value: the (sanitized) family in double quotes followed by fallbacks.
 * `kind` defaults to a guess from the family name. Invalid names yield just the fallback stack.
 */
export function fontStack(name: string | null | undefined, kind?: "sans" | "serif"): string {
  const safe = sanitizeFontName(name ?? "");
  const k = kind ?? (safe && isSerifFont(safe) ? "serif" : "sans");
  const fallback = k === "serif" ? SERIF_FALLBACK : SANS_FALLBACK;
  if (!safe) return fallback;
  const lower = safe.toLowerCase();
  if (GENERIC.has(lower)) {
    if (lower === "system-ui") return SANS_FALLBACK;
    return `${lower}, ${fallback}`;
  }
  return `"${safe}", ${fallback}`;
}

/** Keeps a detected Google Fonts stylesheet URL only if it is on https://fonts.googleapis.com/ and has no unsafe characters. */
export function sanitizeGoogleFontsUrl(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const s = input.trim();
  if (!s.startsWith("https://fonts.googleapis.com/") || s.length > 2048) return null;
  if (/[\s"'<>`\\{}]/.test(s)) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" || u.host !== "fonts.googleapis.com" || u.username || u.password) return null;
  } catch {
    return null;
  }
  return s;
}

/** css2 URL for curated families (unknown names are skipped), weights 400;600, display=swap. Null if none. */
export function buildGoogleFontsUrl(families: ReadonlyArray<string>): string | null {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const f of families) {
    const g = findGoogleFont(f);
    if (!g || seen.has(g)) continue;
    seen.add(g);
    parts.push(`family=${g.replace(/ /g, "+")}:wght@400;600`);
  }
  if (!parts.length) return null;
  return `https://fonts.googleapis.com/css2?${parts.join("&")}&display=swap`;
}
