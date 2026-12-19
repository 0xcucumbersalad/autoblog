// Owner: brand-extract agent. Pure CSS color parsing (no Workers APIs; unit-tested in node).

export interface Rgba {
  r: number;
  g: number;
  b: number;
  /** 0..1 */
  a: number;
}

const NAMED: Record<string, string> = {
  black: "#000000",
  white: "#ffffff",
  red: "#ff0000",
  green: "#008000",
  blue: "#0000ff",
  yellow: "#ffff00",
  orange: "#ffa500",
  purple: "#800080",
  fuchsia: "#ff00ff",
  magenta: "#ff00ff",
  lime: "#00ff00",
  aqua: "#00ffff",
  cyan: "#00ffff",
  teal: "#008080",
  navy: "#000080",
  maroon: "#800000",
  olive: "#808000",
  silver: "#c0c0c0",
  gray: "#808080",
  grey: "#808080",
  pink: "#ffc0cb",
  crimson: "#dc143c",
  gold: "#ffd700",
  indigo: "#4b0082",
  violet: "#ee82ee",
  tomato: "#ff6347",
  coral: "#ff7f50",
  salmon: "#fa8072",
  turquoise: "#40e0d0",
  royalblue: "#4169e1",
  dodgerblue: "#1e90ff",
  steelblue: "#4682b4",
  darkblue: "#00008b",
  darkgreen: "#006400",
  darkred: "#8b0000",
  forestgreen: "#228b22",
  seagreen: "#2e8b57",
  firebrick: "#b22222",
  orangered: "#ff4500",
  hotpink: "#ff69b4",
  deeppink: "#ff1493",
  slateblue: "#6a5acd",
  rebeccapurple: "#663399",
  whitesmoke: "#f5f5f5",
  gainsboro: "#dcdcdc",
  lightgray: "#d3d3d3",
  lightgrey: "#d3d3d3",
  darkgray: "#a9a9a9",
  darkgrey: "#a9a9a9",
  dimgray: "#696969",
  dimgrey: "#696969",
  ivory: "#fffff0",
  beige: "#f5f5dc",
  snow: "#fffafa",
};

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/**
 * Parses one CSS color: hex (3/4/6/8), rgb()/rgba(), hsl()/hsla() (comma or space syntax, `/ alpha`),
 * hwb(), lab(), lch(), oklab(), oklch(), color(srgb|srgb-linear|display-p3 ...), basic named colors,
 * transparent. Wide-gamut colors are clamped into sRGB.
 */
export function parseColor(input: string): Rgba | null {
  const s = input.trim().toLowerCase();
  if (!s) return null;
  if (s === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  if (s[0] === "#") return parseHex(s);
  if (NAMED[s]) return parseHex(NAMED[s]);
  const fn = /^(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(\s*([^()]*)\)$/.exec(s);
  if (!fn) return null;
  const name = fn[1];
  let body = fn[2].trim();
  let space = "";
  if (name === "color") {
    const sp = /^([a-z0-9-]+)\s+(.*)$/.exec(body);
    if (!sp) return null;
    space = sp[1];
    body = sp[2];
  }
  const slash = body.split("/");
  if (slash.length > 2) return null;
  const parts = slash[0].split(/\s*,\s*|\s+/).filter(Boolean);
  let alphaRaw: string | undefined = slash[1]?.trim();
  if (alphaRaw === undefined && parts.length === 4 && /^(rgba?|hsla?)$/.test(name)) alphaRaw = parts.pop();
  if (parts.length !== 3) return null;
  const alpha = alphaRaw === undefined || alphaRaw === "" ? 1 : parseAlpha(alphaRaw);
  if (alpha === null) return null;
  const withAlpha = (c: { r: number; g: number; b: number } | null): Rgba | null => (c ? { ...c, a: alpha } : null);

  switch (name) {
    case "rgb":
    case "rgba": {
      const ch = parts.map(parseRgbChannel);
      if (ch.some((c) => c === null)) return null;
      return { r: ch[0]!, g: ch[1]!, b: ch[2]!, a: alpha };
    }
    case "hsl":
    case "hsla": {
      const h = parseHue(parts[0]);
      const sat = parsePercent(parts[1]);
      const l = parsePercent(parts[2]);
      if (h === null || sat === null || l === null) return null;
      return withAlpha(hslToRgb(h, sat, l));
    }
    case "hwb": {
      const h = parseHue(parts[0]);
      const w = parsePercent(parts[1]);
      const b = parsePercent(parts[2]);
      if (h === null || w === null || b === null) return null;
      return withAlpha(hwbToRgb(h, w, b));
    }
    case "oklab": {
      const [L, A, B] = [num(parts[0], 1), num(parts[1], 0.4), num(parts[2], 0.4)];
      if (L === null || A === null || B === null) return null;
      return withAlpha(oklabToRgb(L, A, B));
    }
    case "oklch": {
      const [L, C, H] = [num(parts[0], 1), num(parts[1], 0.4), parseHue(parts[2])];
      if (L === null || C === null || H === null) return null;
      const rad = (H * Math.PI) / 180;
      return withAlpha(oklabToRgb(L, C * Math.cos(rad), C * Math.sin(rad)));
    }
    case "lab": {
      const [L, A, B] = [num(parts[0], 100), num(parts[1], 125), num(parts[2], 125)];
      if (L === null || A === null || B === null) return null;
      return withAlpha(labToRgb(L, A, B));
    }
    case "lch": {
      const [L, C, H] = [num(parts[0], 100), num(parts[1], 150), parseHue(parts[2])];
      if (L === null || C === null || H === null) return null;
      const rad = (H * Math.PI) / 180;
      return withAlpha(labToRgb(L, C * Math.cos(rad), C * Math.sin(rad)));
    }
    case "color": {
      const ch = parts.map((p) => num(p, 1));
      if (ch.some((c) => c === null)) return null;
      const [x, y, z] = ch as number[];
      if (space === "srgb") return withAlpha({ r: x * 255, g: y * 255, b: z * 255 });
      if (space === "srgb-linear") return withAlpha(linearToRgb(x, y, z));
      if (space === "display-p3") {
        const [lr, lg, lb] = [x, y, z].map(srgbDecode);
        const X = 0.4865709486482162 * lr + 0.26566769316909306 * lg + 0.1982172852343625 * lb;
        const Y = 0.2289745640697488 * lr + 0.6917385218365064 * lg + 0.079286914093745 * lb;
        const Z = 0.04511338185890264 * lg + 1.043944368900976 * lb;
        return withAlpha(xyzD65ToRgb(X, Y, Z));
      }
      return null;
    }
  }
  return null;
}

/** Number or percentage (`pct100` = the value 100% maps to); `none` = 0. */
function num(p: string, pct100: number): number | null {
  if (p === "none") return 0;
  const n = p.endsWith("%") ? (Number(p.slice(0, -1)) / 100) * pct100 : Number(p);
  return Number.isFinite(n) ? n : null;
}

function srgbEncode(c: number): number {
  const v = Math.abs(c) <= 0.0031308 ? 12.92 * c : Math.sign(c) * (1.055 * Math.pow(Math.abs(c), 1 / 2.4) - 0.055);
  return clamp(v, 0, 1) * 255;
}

function srgbDecode(c: number): number {
  return Math.abs(c) <= 0.04045 ? c / 12.92 : Math.sign(c) * Math.pow((Math.abs(c) + 0.055) / 1.055, 2.4);
}

function linearToRgb(r: number, g: number, b: number): { r: number; g: number; b: number } {
  return { r: srgbEncode(r), g: srgbEncode(g), b: srgbEncode(b) };
}

function xyzD65ToRgb(x: number, y: number, z: number): { r: number; g: number; b: number } {
  return linearToRgb(
    3.2409699419045226 * x - 1.537383177570094 * y - 0.4986107602930034 * z,
    -0.9692436362808796 * x + 1.8759675015077202 * y + 0.04155505740717559 * z,
    0.05563007969699366 * x - 0.20397695888897652 * y + 1.0569715142428786 * z,
  );
}

function oklabToRgb(L: number, a: number, b: number): { r: number; g: number; b: number } {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return linearToRgb(
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  );
}

/** CIE Lab (D50, as CSS defines it) -> sRGB via Bradford adaptation to D65. */
function labToRgb(L: number, a: number, b: number): { r: number; g: number; b: number } {
  const k = 24389 / 27;
  const e = 216 / 24389;
  const fy = (L + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;
  const x = (fx ** 3 > e ? fx ** 3 : (116 * fx - 16) / k) * 0.3457 / 0.3585;
  const y = L > k * e ? fy ** 3 : L / k;
  const z = (fz ** 3 > e ? fz ** 3 : (116 * fz - 16) / k) * (1 - 0.3457 - 0.3585) / 0.3585;
  return xyzD65ToRgb(
    0.9554734527042182 * x - 0.023098536874261423 * y + 0.0632593086610217 * z,
    -0.028369706963208136 * x + 1.0099954580058226 * y + 0.021041398966943008 * z,
    0.012314001688319899 * x - 0.020507696433477912 * y + 1.3303659366080753 * z,
  );
}

function hwbToRgb(h: number, w: number, b: number): { r: number; g: number; b: number } {
  if (w + b >= 1) {
    const g = (w / (w + b)) * 255;
    return { r: g, g, b: g };
  }
  const base = hslToRgb(h, 1, 0.5);
  const f = (c: number) => (c / 255) * (1 - w - b) * 255 + w * 255;
  return { r: f(base.r), g: f(base.g), b: f(base.b) };
}

/**
 * Like parseColor, but also accepts the "bare channel" values design systems put in custom properties:
 * `222.2 47.4% 11.2%` (hsl components, shadcn) and `59 130 246` / `59, 130, 246` (rgb triplets, Tailwind).
 */
export function parseLooseColor(input: string): Rgba | null {
  const direct = parseColor(input);
  if (direct) return direct;
  const s = input.trim().toLowerCase();
  const hsl = /^(-?[\d.]+)(deg)?\s+([\d.]+)%\s+([\d.]+)%$/.exec(s);
  if (hsl) return { ...hslToRgb(Number(hsl[1]), Number(hsl[3]) / 100, Number(hsl[4]) / 100), a: 1 };
  const rgb = /^(\d{1,3})(?:\s*,\s*|\s+)(\d{1,3})(?:\s*,\s*|\s+)(\d{1,3})$/.exec(s);
  if (rgb) {
    const [r, g, b] = [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
    if (r <= 255 && g <= 255 && b <= 255) return { r, g, b, a: 1 };
  }
  return null;
}

function parseHex(s: string): Rgba | null {
  const h = s.slice(1);
  if (!/^[0-9a-f]+$/.test(h)) return null;
  if (h.length === 3 || h.length === 4) {
    const [r, g, b, a] = h.split("").map((c) => parseInt(c + c, 16));
    return { r, g, b, a: a === undefined ? 1 : a / 255 };
  }
  if (h.length === 6 || h.length === 8) {
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
  }
  return null;
}

function parseRgbChannel(p: string): number | null {
  if (p === "none") return 0;
  if (p.endsWith("%")) {
    const n = Number(p.slice(0, -1));
    return Number.isFinite(n) ? Math.round(clamp(n, 0, 100) * 2.55) : null;
  }
  const n = Number(p);
  return Number.isFinite(n) ? Math.round(clamp(n, 0, 255)) : null;
}

function parseAlpha(p: string): number | null {
  const n = p.endsWith("%") ? Number(p.slice(0, -1)) / 100 : Number(p);
  return Number.isFinite(n) ? clamp(n, 0, 1) : null;
}

function parsePercent(p: string): number | null {
  const n = Number(p.endsWith("%") ? p.slice(0, -1) : p);
  return Number.isFinite(n) ? clamp(n, 0, 100) / 100 : null;
}

function parseHue(p: string): number | null {
  if (p === "none") return 0;
  const m = /^(-?[\d.]+)(deg|turn|rad|grad)?$/.exec(p);
  if (!m) return null;
  let n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  if (m[2] === "turn") n *= 360;
  else if (m[2] === "rad") n = (n * 180) / Math.PI;
  else if (m[2] === "grad") n *= 0.9;
  return n;
}

function hslToRgb(hDeg: number, s: number, l: number): { r: number; g: number; b: number } {
  const h = (((hDeg % 360) + 360) % 360) / 360;
  if (s === 0) {
    const v = Math.round(l * 255);
    return { r: v, g: v, b: v };
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hue = (t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return { r: Math.round(hue(h + 1 / 3) * 255), g: Math.round(hue(h) * 255), b: Math.round(hue(h - 1 / 3) * 255) };
}

export function toHex(c: Rgba): string {
  const x = (n: number) => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, "0");
  return `#${x(c.r)}${x(c.g)}${x(c.b)}`;
}

/** Parses a color and returns #rrggbb, or null if unparseable or mostly transparent (alpha < 0.5). */
export function normalizeColor(input: string, loose = false): string | null {
  const c = loose ? parseLooseColor(input) : parseColor(input);
  if (!c || c.a < 0.5) return null;
  return toHex(c);
}

const COLOR_TOKEN = /#[0-9a-f]{3,8}\b|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([^()]*\)|\b[a-z]+\b/gi;

/**
 * First solid color in a declaration value: handles `background` shorthands (`url(x) no-repeat #fff`) and
 * gradients (first stop). Ignores currentColor/inherit/var leftovers. Returns #rrggbb or null.
 */
export function firstColorInValue(value: string): string | null {
  const v = value.replace(/url\((?:"[^"]*"|'[^']*'|[^)]*)\)/gi, " ").replace(/var\([^)]*\)/gi, " ");
  for (const m of v.matchAll(COLOR_TOKEN)) {
    const tok = m[0];
    if (/^[a-z]+$/i.test(tok) && !NAMED[tok.toLowerCase()] && tok.toLowerCase() !== "transparent") continue;
    const c = parseColor(tok);
    if (c) return c.a >= 0.5 ? toHex(c) : null;
  }
  return null;
}

/** Chroma (0..1) and lightness (0..1) of a #rrggbb color. */
export function colorStats(hex: string): { chroma: number; lightness: number } {
  const c = parseHex(hex.toLowerCase());
  if (!c) return { chroma: 0, lightness: 0 };
  const max = Math.max(c.r, c.g, c.b) / 255;
  const min = Math.min(c.r, c.g, c.b) / 255;
  return { chroma: max - min, lightness: (max + min) / 2 };
}

/** True for colors usable as a brand accent: saturated, not near-white/near-black/grey. */
export function isAccentCandidate(hex: string | null): hex is string {
  if (!hex) return false;
  const { chroma, lightness } = colorStats(hex);
  return chroma >= 0.12 && lightness > 0.12 && lightness < 0.94;
}
