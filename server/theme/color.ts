// Owner: theme-engine agent. Pure color utilities (sRGB hex, WCAG 2.1 contrast, HSL adjustments).
//
// Lightness adjustments (`lighten`, `darken`, `setLightness`) work in HSL: they keep hue and saturation
// and move only the L channel. HSL is not perceptually uniform, but every adjustment here is followed by
// a WCAG contrast check in a loop, so uniformity is not needed for correctness, and HSL keeps the math tiny.

export interface Rgb {
  r: number; // 0..255
  g: number;
  b: number;
}

export interface Hsl {
  h: number; // 0..360
  s: number; // 0..1
  l: number; // 0..1
}

const HEX_RE = /^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

/** 3/6/8-digit hex (with or without `#`) -> `#rrggbb` lowercase. Alpha is dropped. Invalid -> null. */
export function normalizeHex(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const m = HEX_RE.exec(input.trim());
  if (!m) return null;
  let h = m[1].toLowerCase();
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  return "#" + h.slice(0, 6);
}

export function parseHex(input: string): Rgb | null {
  const n = normalizeHex(input);
  if (!n) return null;
  return {
    r: parseInt(n.slice(1, 3), 16),
    g: parseInt(n.slice(3, 5), 16),
    b: parseInt(n.slice(5, 7), 16),
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function toHex(c: Rgb): string {
  const part = (v: number) => Math.round(clamp(Number.isFinite(v) ? v : 0, 0, 255)).toString(16).padStart(2, "0");
  return "#" + part(c.r) + part(c.g) + part(c.b);
}

function rgbOf(c: string | Rgb): Rgb {
  if (typeof c !== "string") return c;
  const p = parseHex(c);
  if (!p) throw new Error(`invalid color: ${c}`);
  return p;
}

function channel(v: number): number {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

/** WCAG 2.1 relative luminance, 0 (black) .. 1 (white). */
export function relativeLuminance(c: string | Rgb): number {
  const { r, g, b } = rgbOf(c);
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG 2.1 contrast ratio, 1 .. 21. */
export function contrastRatio(a: string | Rgb, b: string | Rgb): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/** Linear interpolation in sRGB: t=0 -> a, t=1 -> b. */
export function mix(a: string, b: string, t: number): string {
  const x = rgbOf(a);
  const y = rgbOf(b);
  const k = clamp(t, 0, 1);
  return toHex({ r: x.r + (y.r - x.r) * k, g: x.g + (y.g - x.g) * k, b: x.b + (y.b - x.b) * k });
}

export function rgbToHsl({ r, g, b }: Rgb): Hsl {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === R) h = ((G - B) / d) % 6;
  else if (max === G) h = (B - R) / d + 2;
  else h = (R - G) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s: clamp(s, 0, 1), l };
}

export function hslToRgb({ h, s, l }: Hsl): Rgb {
  const S = clamp(s, 0, 1);
  const L = clamp(l, 0, 1);
  const c = (1 - Math.abs(2 * L - 1)) * S;
  const hp = (((h % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r = 0, g = 0, b = 0;
  if (hp < 1) [r, g, b] = [c, x, 0];
  else if (hp < 2) [r, g, b] = [x, c, 0];
  else if (hp < 3) [r, g, b] = [0, c, x];
  else if (hp < 4) [r, g, b] = [0, x, c];
  else if (hp < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const m = L - c / 2;
  return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
}

export function toHsl(hex: string): Hsl {
  return rgbToHsl(rgbOf(hex));
}

export function fromHsl(h: Hsl): string {
  return toHex(hslToRgb(h));
}

/** Sets HSL lightness (0..1), keeping hue and saturation. */
export function setLightness(hex: string, l: number): string {
  const h = toHsl(hex);
  return fromHsl({ ...h, l: clamp(l, 0, 1) });
}

/** Raises HSL lightness by `amount` (0..1). */
export function lighten(hex: string, amount: number): string {
  return setLightness(hex, toHsl(hex).l + amount);
}

/** Lowers HSL lightness by `amount` (0..1). */
export function darken(hex: string, amount: number): string {
  return setLightness(hex, toHsl(hex).l - amount);
}

/** sRGB chroma (max - min channel), 0..1. Unlike HSL saturation it does not blow up near black/white. */
export function chroma(hex: string): number {
  const { r, g, b } = rgbOf(hex);
  return (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
}

/** True for greys, near-black and near-white: colors that cannot serve as a brand accent. */
export function isGreyish(hex: string): boolean {
  const n = normalizeHex(hex);
  if (!n) return true;
  return chroma(n) < 0.1;
}

/**
 * Moves `fg` lightness (HSL, keeping hue) toward black or white, whichever side of `bg` has more room,
 * until contrast with `bg` is at least `ratio`. Ends at pure black/white if needed.
 * `prefer` forces a direction ("darker" / "lighter").
 */
export function ensureContrast(fg: string, bg: string, ratio: number, prefer?: "darker" | "lighter"): string {
  if (contrastRatio(fg, bg) >= ratio) return fg;
  const dir = prefer ?? (contrastRatio(bg, "#000000") >= contrastRatio(bg, "#ffffff") ? "darker" : "lighter");
  const hsl = toHsl(fg);
  for (let i = 1; i <= 100; i++) {
    const l = dir === "darker" ? hsl.l - i * 0.01 : hsl.l + i * 0.01;
    const c = fromHsl({ ...hsl, l: clamp(l, 0, 1) });
    if (contrastRatio(c, bg) >= ratio) return c;
    if (l <= 0 || l >= 1) break;
  }
  return dir === "darker" ? "#000000" : "#ffffff";
}
