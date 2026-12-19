// Owner: theme-engine agent. URL / link / label sanitizers shared by resolveTheme and validateOverrides.
import type { BrandLink } from "../../shared/theme";

export const MAX_NAV = 6;
export const MAX_FOOTER = 8;
export const MAX_LABEL = 30;
export const MAX_LOGO_TEXT = 80;
export const MAX_URL = 2048;
export const MAX_SVG_LOGO_BYTES = 40 * 1024;

/** Absolute https URL without credentials, returned in normalized form (URL.href); else null. */
export function sanitizeHttpsUrl(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const s = input.trim();
  if (!s || s.length > MAX_URL) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" || !u.hostname || u.username || u.password) return null;
    return u.href;
  } catch {
    return null;
  }
}

const SVG_PREFIX = "data:image/svg+xml;base64,";

/** https URL, or `data:image/svg+xml;base64,...` whose decoded size is at most 40 KB. */
export function sanitizeLogoUrl(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const s = input.trim();
  if (s.startsWith(SVG_PREFIX)) {
    const b64 = s.slice(SVG_PREFIX.length);
    if (!b64 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b64) || b64.length % 4 !== 0) return null;
    const pad = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
    const bytes = (b64.length / 4) * 3 - pad;
    return bytes <= MAX_SVG_LOGO_BYTES ? s : null;
  }
  return sanitizeHttpsUrl(s);
}

/** Strips control chars, collapses whitespace, trims, truncates to `max` chars. */
export function cleanText(input: unknown, max: number): string {
  if (typeof input !== "string") return "";
  // eslint-disable-next-line no-control-regex
  const s = input.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028\u2029\ufeff]/g, " ").replace(/\s+/g, " ").trim();
  return Array.from(s).slice(0, max).join("").trim();
}

/** Keeps links with an https href and a non-empty label (≤ 30 chars), up to `max`. */
export function sanitizeLinks(input: unknown, max: number): BrandLink[] {
  if (!Array.isArray(input)) return [];
  const out: BrandLink[] = [];
  for (const item of input) {
    if (out.length >= max) break;
    if (!item || typeof item !== "object") continue;
    const { label, href } = item as Record<string, unknown>;
    const l = cleanText(label, MAX_LABEL);
    const h = sanitizeHttpsUrl(href);
    if (l && h) out.push({ label: l, href: h });
  }
  return out;
}
