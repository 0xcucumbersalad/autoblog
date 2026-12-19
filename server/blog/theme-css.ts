// Owner: blog-theming agent. Theme -> CSS/URL helpers for the blog renderer.
// `themeToCssVars` / `fontStack` come from server/theme (theme-engine agent); re-exported here for the renderer.
import type { BlogTheme } from "../../shared/theme";
import { sanitizeGoogleFontsUrl } from "../theme";

export { fontStack, themeToCssVars } from "../theme";

/** https URL (or null). Used for logo, nav/footer links. */
export function safeHttpsUrl(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 2048) return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

/** https URL or a data:image/* URI (favicon, logo). */
export function safeImageUrl(v: unknown): string | null {
  if (typeof v !== "string") return null;
  if (/^data:image\/(png|jpeg|gif|webp|svg\+xml|x-icon|vnd\.microsoft\.icon)[;,]/i.test(v)) return v.length <= 100_000 ? v : null;
  return safeHttpsUrl(v);
}

/** Only https://fonts.googleapis.com/... stylesheets (CSP allows exactly that host). */
export function safeGoogleFontsUrl(v: unknown): string | null {
  const s = sanitizeGoogleFontsUrl(v);
  if (!s) return null;
  try {
    const u = new URL(s);
    return u.hostname === "fonts.googleapis.com" && !u.port ? s : null;
  } catch {
    return null;
  }
}

/** Short stable hash of the resolved theme (FNV-1a, base36) for cache keys. */
export function themeHash(theme: BlogTheme): string {
  const s = JSON.stringify(theme);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}
