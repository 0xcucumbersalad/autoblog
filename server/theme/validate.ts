// Owner: theme-engine agent. Validates owner overrides coming from the dashboard API.
import type { BrandLink, ThemeOverrides } from "../../shared/theme";
import { normalizeHex } from "./color";
import { sanitizeFontName } from "./fonts";
import { BUTTON_VARIANTS, DENSITIES, HEADER_TONES, HEADING_WEIGHTS, LOGO_POSITIONS, PAGE_WIDTHS, TEMPLATES, oneOf } from "./style";
import { MAX_FOOTER, MAX_LABEL, MAX_LOGO_TEXT, MAX_NAV, MAX_URL, cleanText, sanitizeHttpsUrl } from "./sanitize";

export type ValidateResult = { ok: true; value: ThemeOverrides } | { ok: false; error: string };

const KEYS = new Set([
  "logoUrl", "logoText", "accent", "background", "text", "headingFont", "bodyFont", "nav", "footer", "radius", "layout",
  "template", "headerTone", "logoPosition", "buttonVariant", "headingWeight", "headingUppercase", "pageWidth", "density",
]);

const ENUMS = {
  template: TEMPLATES,
  headerTone: HEADER_TONES,
  logoPosition: LOGO_POSITIONS,
  buttonVariant: BUTTON_VARIANTS,
  pageWidth: Object.keys(PAGE_WIDTHS) as Array<keyof typeof PAGE_WIDTHS>,
  density: DENSITIES,
} as const;

function fail(error: string): ValidateResult {
  return { ok: false, error };
}

function links(field: string, v: unknown, max: number): BrandLink[] | string {
  if (!Array.isArray(v)) return `${field} must be an array or null`;
  if (v.length > max) return `${field} allows at most ${max} links`;
  const out: BrandLink[] = [];
  for (let i = 0; i < v.length; i++) {
    const item = v[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) return `${field}[${i}] must be an object`;
    const { label, href } = item as Record<string, unknown>;
    if (typeof label !== "string" || typeof href !== "string") return `${field}[${i}] needs label and href strings`;
    const l = cleanText(label, Infinity);
    if (!l) return `${field}[${i}].label is empty`;
    if (Array.from(l).length > MAX_LABEL) return `${field}[${i}].label is longer than ${MAX_LABEL} characters`;
    const h = sanitizeHttpsUrl(href);
    if (!h) return `${field}[${i}].href must be an absolute https URL`;
    out.push({ label: l, href: h });
  }
  return out;
}

/**
 * Strict validation of a ThemeOverrides payload. Unknown fields are rejected. `undefined` and empty
 * strings mean "not set" and are omitted from the result. Colors are normalized to #rrggbb, URLs to URL.href.
 */
export function validateOverrides(input: unknown): ValidateResult {
  try {
    return validateInner(input);
  } catch {
    return fail("invalid overrides");
  }
}

function validateInner(input: unknown): ValidateResult {
  if (!input || typeof input !== "object" || Array.isArray(input)) return fail("overrides must be an object");
  const obj = input as Record<string, unknown>;
  const value: ThemeOverrides = {};

  for (const key of Object.keys(obj)) {
    if (!KEYS.has(key)) return fail(`unknown field: ${key.slice(0, 40)}`);
  }
  const has = (k: string) => obj[k] !== undefined && obj[k] !== "";

  if (obj.logoUrl === null) value.logoUrl = null;
  else if (has("logoUrl")) {
    if (typeof obj.logoUrl !== "string" || obj.logoUrl.length > MAX_URL) return fail("logoUrl must be an https URL");
    const u = sanitizeHttpsUrl(obj.logoUrl);
    if (!u) return fail("logoUrl must be an absolute https URL");
    value.logoUrl = u;
  }

  if (has("logoText")) {
    if (typeof obj.logoText !== "string") return fail("logoText must be a string");
    const t = cleanText(obj.logoText, Infinity);
    if (Array.from(t).length > MAX_LOGO_TEXT) return fail(`logoText is longer than ${MAX_LOGO_TEXT} characters`);
    if (t) value.logoText = t;
  }

  for (const k of ["accent", "background", "text"] as const) {
    if (!has(k)) continue;
    const hex = normalizeHex(obj[k]);
    if (!hex) return fail(`${k} must be a hex color like #1f4fd1`);
    value[k] = hex;
  }

  for (const k of ["headingFont", "bodyFont"] as const) {
    if (!has(k)) continue;
    if (typeof obj[k] !== "string" || !/^[A-Za-z0-9 \-]{1,60}$/.test((obj[k] as string).trim())) {
      return fail(`${k} must be a font family name (letters, digits, spaces, hyphens; max 60)`);
    }
    const f = sanitizeFontName(obj[k]);
    if (!f) return fail(`${k} is not a valid font family name`);
    value[k] = f;
  }

  for (const [k, max] of [["nav", MAX_NAV], ["footer", MAX_FOOTER]] as const) {
    if (obj[k] === null) value[k] = null;
    else if (obj[k] !== undefined) {
      const r = links(k, obj[k], max);
      if (typeof r === "string") return fail(r);
      value[k] = r;
    }
  }

  if (has("radius")) {
    if (obj.radius !== "square" && obj.radius !== "soft" && obj.radius !== "round") {
      return fail("radius must be square, soft or round");
    }
    value.radius = obj.radius;
  }

  if (has("layout")) {
    if (obj.layout !== "list" && obj.layout !== "grid") return fail("layout must be list or grid");
    value.layout = obj.layout;
  }

  for (const k of Object.keys(ENUMS) as Array<keyof typeof ENUMS>) {
    if (!has(k)) continue;
    const allowed: readonly string[] = ENUMS[k];
    const v = oneOf(obj[k], allowed);
    if (v === null) return fail(`${k} must be one of: ${allowed.join(", ")}`);
    (value as Record<string, unknown>)[k] = v;
  }

  if (has("headingWeight")) {
    const w = oneOf(obj.headingWeight, HEADING_WEIGHTS);
    if (w === null) return fail(`headingWeight must be one of: ${HEADING_WEIGHTS.join(", ")}`);
    value.headingWeight = w;
  }

  if (obj.headingUppercase !== undefined) {
    if (typeof obj.headingUppercase !== "boolean") return fail("headingUppercase must be true or false");
    value.headingUppercase = obj.headingUppercase;
  }

  return { ok: true, value };
}
