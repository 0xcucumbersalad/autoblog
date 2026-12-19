import { describe, expect, it } from "vitest";
import type { DetectedBrand, DetectedStyle, SiteTheme } from "../../shared/theme";
import {
  DEFAULT_STYLE,
  DEFAULT_THEME,
  GOOGLE_FONTS,
  contrastRatio,
  darken,
  fontStack,
  isGreyish,
  lighten,
  mix,
  normalizeHex,
  parseHex,
  pickTemplate,
  relativeLuminance,
  resolveTheme,
  themeToCssVars,
  toHex,
  toHsl,
  validateOverrides,
} from "../../server/theme";

function brand(p: Partial<DetectedBrand> = {}): DetectedBrand {
  return {
    logoUrl: null,
    logoText: "Acme",
    faviconUrl: null,
    colors: { accent: null, background: null, text: null },
    fonts: { heading: null, body: null, googleFontsUrl: null },
    nav: [],
    footer: [],
    radius: null,
    detectedAt: 0,
    ...p,
  };
}

const theme = (detected: DetectedBrand | null, overrides: SiteTheme["overrides"] = {}): SiteTheme => ({ detected, overrides });

function style(p: Partial<DetectedStyle> = {}): DetectedStyle {
  return {
    header: { tone: null, background: null, logoPosition: null },
    buttons: { variant: null },
    headings: { weight: null, uppercase: null, letterSpacingEm: null },
    pageWidthPx: null,
    density: null,
    images: { radius: null, shadow: null },
    siteKind: null,
    ...p,
  };
}

function expectGuarantees(t: ReturnType<typeof resolveTheme>) {
  const c = t.colors;
  for (const v of Object.values(c)) expect(v).toMatch(/^#[0-9a-f]{6}$/);
  const h = t.style.header;
  expect(h.bg).toMatch(/^#[0-9a-f]{6}$/);
  expect(h.text).toMatch(/^#[0-9a-f]{6}$/);
  expect(contrastRatio(h.text, h.bg)).toBeGreaterThanOrEqual(4.5);
  expect(t.layout).toBe(t.template === "cards" ? "grid" : "list");
  expect(contrastRatio(c.text, c.bg)).toBeGreaterThanOrEqual(7);
  expect(contrastRatio(c.muted, c.bg)).toBeGreaterThanOrEqual(4.5);
  expect(contrastRatio(c.link, c.bg)).toBeGreaterThanOrEqual(4.5);
  expect(contrastRatio(c.onAccent, c.accent)).toBeGreaterThanOrEqual(4.5);
}

describe("color utilities", () => {
  it("normalizeHex", () => {
    expect(normalizeHex("#ABC")).toBe("#aabbcc");
    expect(normalizeHex("AABBCC")).toBe("#aabbcc");
    expect(normalizeHex("#11223344")).toBe("#112233");
    expect(normalizeHex(" #fff ")).toBe("#ffffff");
    for (const bad of ["", "#ab", "#abcd", "#gggggg", "red", "rgb(0,0,0)", "#fff;}", null, 12]) {
      expect(normalizeHex(bad)).toBeNull();
    }
  });

  it("parseHex / toHex round-trip and clamping", () => {
    expect(parseHex("#ff8000")).toEqual({ r: 255, g: 128, b: 0 });
    expect(parseHex("nope")).toBeNull();
    expect(toHex({ r: 300, g: -5, b: 127.6 })).toBe("#ff0080");
  });

  it("WCAG luminance and contrast match known values", () => {
    expect(relativeLuminance("#ffffff")).toBeCloseTo(1, 5);
    expect(relativeLuminance("#000000")).toBe(0);
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#ffffff", "#ffffff")).toBe(1);
    expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
    expect(contrastRatio("#767676", "#ffffff")).toBeCloseTo(4.54, 2);
    expect(contrastRatio("#595959", "#ffffff")).toBeCloseTo(7.0, 1);
    expect(contrastRatio("#0000ff", "#ffffff")).toBeCloseTo(8.59, 2);
    expect(contrastRatio("#ff0000", "#ffffff")).toBeCloseTo(4.0, 2);
  });

  it("mix, lighten, darken", () => {
    expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(mix("#000000", "#ffffff", 0)).toBe("#000000");
    expect(mix("#000000", "#ffffff", 2)).toBe("#ffffff");
    expect(relativeLuminance(lighten("#1f4fd1", 0.2))).toBeGreaterThan(relativeLuminance("#1f4fd1"));
    expect(relativeLuminance(darken("#1f4fd1", 0.2))).toBeLessThan(relativeLuminance("#1f4fd1"));
    expect(lighten("#123456", 1)).toBe("#ffffff");
    expect(darken("#123456", 1)).toBe("#000000");
  });

  it("isGreyish", () => {
    for (const g of ["#808080", "#111111", "#fafafa", "#7a7d80", "#000000"]) expect(isGreyish(g)).toBe(true);
    for (const c of ["#1f4fd1", "#e11d48", "#16a34a", "#f59e0b"]) expect(isGreyish(c)).toBe(false);
    expect(isGreyish("not-a-color")).toBe(true);
  });
});

describe("resolveTheme", () => {
  it("defaults when nothing is known", () => {
    const t = resolveTheme(null, "My Site");
    expect(t.logoText).toBe("My Site");
    expect(t.colors.bg).toBe(DEFAULT_THEME.colors.bg);
    expect(t.colors.accent).toBe("#1f4fd1");
    expect(t.fonts).toEqual({ heading: "system-ui", body: "system-ui", googleFontsUrl: null });
    expect(t.radiusPx).toBe(8);
    expect(t.layout).toBe("list");
    expect(t.isDark).toBe(false);
    expect(t.template).toBe("minimal");
    expect(t.templateReason).toBe("Clean reading list");
    expect(t.style).toEqual({ ...DEFAULT_STYLE, header: { ...DEFAULT_STYLE.header, bg: t.colors.bg, text: t.colors.text } });
    expect(DEFAULT_THEME.style).toEqual({
      header: { tone: "light", bg: DEFAULT_THEME.colors.bg, text: DEFAULT_THEME.colors.text, logoPosition: "left" },
      buttonVariant: "filled",
      headingWeight: 600,
      headingUppercase: false,
      headingTrackingEm: -0.01,
      contentWidthPx: 680,
      pageWidthPx: 1080,
      density: "comfortable",
      spaceScale: 1,
      imageRadiusPx: DEFAULT_THEME.radiusPx,
      imageShadow: false,
    });
    expectGuarantees(t);
  });

  it("detects dark sites and keeps link light enough", () => {
    const t = resolveTheme(theme(brand({ colors: { background: "#0b0d12", text: "#e8e8e8", accent: "#1f4fd1" } })), "x");
    expect(t.isDark).toBe(true);
    expect(t.colors.bg).toBe("#0b0d12");
    expect(t.colors.text).toBe("#e8e8e8");
    expect(relativeLuminance(t.colors.link)).toBeGreaterThan(relativeLuminance("#1f4fd1"));
    expect(relativeLuminance(t.colors.surface)).toBeGreaterThan(relativeLuminance(t.colors.bg));
    expectGuarantees(t);
  });

  it("replaces low-contrast text with a tinted near-black", () => {
    const t = resolveTheme(theme(brand({ colors: { background: "#ffffff", text: "#999999", accent: null } })), "x");
    expect(t.colors.text).not.toBe("#999999");
    expect(relativeLuminance(t.colors.text)).toBeLessThan(0.05);
    expectGuarantees(t);
  });

  it("saturated background: kept when text works, neutralized otherwise", () => {
    const kept = resolveTheme(theme(brand({ colors: { background: "#ffeb3b", text: "#111111", accent: "#d32f2f" } })), "x");
    expect(kept.colors.bg).toBe("#ffeb3b");
    expectGuarantees(kept);

    const neutral = resolveTheme(theme(brand({ colors: { background: "#e11d48", text: "#ffffff", accent: null } })), "x");
    expect(neutral.colors.bg).not.toBe("#e11d48");
    expectGuarantees(neutral);

    const darkSat = resolveTheme(theme(brand({ colors: { background: "#1e3a8a", text: "#9999ff", accent: null } })), "x");
    expect(darkSat.isDark).toBe(true);
    expect(relativeLuminance(darkSat.colors.bg)).toBeLessThan(0.02);
    expectGuarantees(darkSat);
  });

  it("mid-grey background is pushed to a readable surface", () => {
    const t = resolveTheme(theme(brand({ colors: { background: "#777777", text: null, accent: null } })), "x");
    expectGuarantees(t);
  });

  it("detected black-and-white brands use their own text colour as accent", () => {
    for (const accent of ["#888888", "#000", "bogus"]) {
      const t = resolveTheme(theme(brand({ colors: { accent, background: null, text: null } })), "x");
      expect(t.colors.accent).toBe(t.colors.text);
      expectGuarantees(t);
    }
  });

  it("default ink only when nothing was detected", () => {
    expect(resolveTheme(null, "x").colors.accent).toBe("#1f4fd1");
    expect(resolveTheme({ detected: null, overrides: {} }, "x").colors.accent).toBe("#1f4fd1");
  });

  it("owner can pick a black or grey accent", () => {
    const t = resolveTheme({ detected: null, overrides: { accent: "#111111" } }, "x");
    expect(t.colors.link).toBe("#111111");
    expectGuarantees(t);
  });

  it("mid-luminance accent gets adjusted for buttons", () => {
    // #c0392b-ish orange-red with ~4.4:1 on white
    const t = resolveTheme(theme(brand({ colors: { accent: "#ff5f1f", background: null, text: null } })), "x");
    expectGuarantees(t);
  });

  it("override precedence: override > detected > default", () => {
    const d = brand({
      colors: { accent: "#e11d48", background: "#ffffff", text: "#111111" },
      fonts: { heading: "Lora", body: "Inter", googleFontsUrl: null },
      radius: "square",
      logoText: "Detected",
      logoUrl: "https://acme.com/logo.svg",
      nav: [{ label: "Home", href: "https://acme.com/" }],
    });
    const base = resolveTheme(theme(d), "Fallback");
    expect(base.colors.accent).toBe("#e11d48");
    expect(base.radiusPx).toBe(2);
    expect(base.logoText).toBe("Detected");
    expect(base.logoUrl).toBe("https://acme.com/logo.svg");
    expect(base.nav).toHaveLength(1);

    const t = resolveTheme(
      theme(d, {
        accent: "#16a34a",
        background: "#0a0a0a",
        text: "#f5f5f5",
        headingFont: "Fraunces",
        radius: "round",
        layout: "grid",
        logoText: "Override",
        logoUrl: null,
        nav: null,
      }),
      "Fallback",
    );
    expect(t.colors.accent).toBe("#16a34a");
    expect(t.colors.bg).toBe("#0a0a0a");
    expect(t.colors.text).toBe("#f5f5f5");
    expect(t.isDark).toBe(true);
    expect(t.fonts.heading).toBe("Fraunces");
    expect(t.fonts.body).toBe("Inter");
    expect(t.radiusPx).toBe(16);
    expect(t.layout).toBe("grid");
    expect(t.logoText).toBe("Override");
    expect(t.logoUrl).toBeNull();
    expect(t.nav).toEqual([]);

    const fb = resolveTheme(theme(brand({ logoText: "  " })), "Fallback");
    expect(fb.logoText).toBe("Fallback");
  });

  it("invalid override colors fall back to detected", () => {
    const t = resolveTheme(theme(brand({ colors: { accent: "#e11d48", background: null, text: null } }), { accent: "red;}" }), "x");
    expect(t.colors.accent).toBe("#e11d48");
  });

  it("filters font names and google fonts urls", () => {
    const evil = resolveTheme(
      theme(brand({ fonts: { heading: 'Inter"; } body{x:y', body: "a".repeat(61), googleFontsUrl: "https://evil.com/css" } })),
      "x",
    );
    expect(evil.fonts).toEqual({ heading: "system-ui", body: "system-ui", googleFontsUrl: null });

    const detected = resolveTheme(
      theme(brand({ fonts: { heading: "'Playfair Display'", body: "Inter", googleFontsUrl: "https://fonts.googleapis.com/css2?family=Inter&display=swap" } })),
      "x",
    );
    expect(detected.fonts.heading).toBe("Playfair Display");
    expect(detected.fonts.googleFontsUrl).toBe("https://fonts.googleapis.com/css2?family=Inter&display=swap");

    const tricky = resolveTheme(theme(brand({ fonts: { heading: null, body: null, googleFontsUrl: "https://fonts.googleapis.com.evil.com/x" } })), "x");
    expect(tricky.fonts.googleFontsUrl).toBeNull();
    const quoted = resolveTheme(theme(brand({ fonts: { heading: null, body: null, googleFontsUrl: 'https://fonts.googleapis.com/css?family=A"><script>' } })), "x");
    expect(quoted.fonts.googleFontsUrl).toBeNull();

    const over = resolveTheme(theme(brand(), { headingFont: "source serif 4", bodyFont: "Inter" }), "x");
    expect(over.fonts.googleFontsUrl).toBe(
      "https://fonts.googleapis.com/css2?family=Source+Serif+4:wght@400;600&family=Inter:wght@400;600&display=swap",
    );
    const notCurated = resolveTheme(theme(brand(), { headingFont: "Comic Neue Custom" }), "x");
    expect(notCurated.fonts.heading).toBe("Comic Neue Custom");
    expect(notCurated.fonts.googleFontsUrl).toBeNull();
    const sys = resolveTheme(theme(brand({ fonts: { heading: "Inter", body: "Inter", googleFontsUrl: null } }), { headingFont: "system-ui", bodyFont: "system-ui" }), "x");
    expect(sys.fonts).toEqual({ heading: "system-ui", body: "system-ui", googleFontsUrl: null });
  });

  it("GOOGLE_FONTS is a list of ~30 plain names", () => {
    expect(GOOGLE_FONTS.length).toBeGreaterThanOrEqual(28);
    expect(GOOGLE_FONTS).toContain("Inter");
    for (const f of GOOGLE_FONTS) expect(f).toMatch(/^[A-Za-z0-9 \-]{1,60}$/);
  });

  it("fontStack", () => {
    expect(fontStack("Inter", "sans")).toMatch(/^"Inter", system-ui.*sans-serif$/);
    expect(fontStack("Lora")).toMatch(/^"Lora", Georgia.*serif$/);
    expect(fontStack("Merriweather")).toContain("serif");
    expect(fontStack("system-ui")).toMatch(/^system-ui,.*sans-serif$/);
    expect(fontStack('x";}</style>')).not.toMatch(/[;{}<>]/);
  });

  it("nav/footer/logo filtering", () => {
    const nav = [
      { label: "  Home  ", href: "https://acme.com/" },
      { label: "Bad", href: "javascript:alert(1)" },
      { label: "Http", href: "http://acme.com/" },
      { label: "", href: "https://acme.com/empty" },
      { label: "A very long label that keeps going and going", href: "https://acme.com/long" },
      ...Array.from({ length: 10 }, (_, i) => ({ label: `L${i}`, href: `https://acme.com/${i}` })),
    ];
    const t = resolveTheme(theme(brand({ nav, footer: nav, logoUrl: "javascript:alert(1)", faviconUrl: "http://x.com/f.ico" })), "x");
    expect(t.nav).toHaveLength(6);
    expect(t.footer).toHaveLength(8);
    expect(t.nav[0]).toEqual({ label: "Home", href: "https://acme.com/" });
    expect(t.nav[1].label.length).toBeLessThanOrEqual(30);
    expect(t.nav.every((l) => l.href.startsWith("https://"))).toBe(true);
    expect(t.logoUrl).toBeNull();
    expect(t.faviconUrl).toBeNull();

    const svg = "data:image/svg+xml;base64," + Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>").toString("base64");
    expect(resolveTheme(theme(brand(), { logoUrl: svg }), "x").logoUrl).toBe(svg);
    const big = "data:image/svg+xml;base64," + Buffer.from("a".repeat(41 * 1024)).toString("base64");
    expect(resolveTheme(theme(brand(), { logoUrl: big }), "x").logoUrl).toBeNull();
    expect(resolveTheme(theme(brand(), { logoUrl: "data:text/html;base64,PHNjcmlwdD4=" }), "x").logoUrl).toBeNull();
  });

  it("fuzz: every resolved theme meets the contrast guarantees", () => {
    let seed = 1234567;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const hex = () => "#" + Math.floor(rnd() * 0xffffff).toString(16).padStart(6, "0");
    const maybe = () => (rnd() < 0.15 ? null : hex());
    const pickOf = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)];
    const tones = ["light", "dark", "brand", null] as const;
    const seen = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const st = style({
        header: { tone: pickOf(tones), background: rnd() < 0.6 ? hex() : null, logoPosition: pickOf(["left", "center", null] as const) },
        buttons: { variant: pickOf(["filled", "outline", "pill", null] as const) },
        headings: { weight: rnd() < 0.8 ? Math.floor(rnd() * 1200) - 100 : null, uppercase: pickOf([true, false, null]), letterSpacingEm: rnd() < 0.8 ? rnd() * 0.4 - 0.2 : null },
        pageWidthPx: rnd() < 0.8 ? Math.floor(rnd() * 2400) : null,
        density: pickOf(["compact", "comfortable", "airy", null] as const),
        images: { radius: pickOf(["square", "soft", "round", null] as const), shadow: pickOf([true, false, null]) },
        siteKind: pickOf(["store", "saas", "publication", "local", "portfolio", "other", null] as const),
      });
      const d = brand({ colors: { accent: maybe(), background: maybe(), text: maybe() }, style: rnd() < 0.85 ? st : undefined });
      const o: SiteTheme["overrides"] =
        rnd() < 0.3 ? { accent: hex(), background: rnd() < 0.5 ? hex() : undefined, text: rnd() < 0.5 ? hex() : undefined } : {};
      if (rnd() < 0.3) o.headerTone = pickOf(["light", "dark", "brand"] as const);
      const t = resolveTheme(theme(d, o), "x");
      expectGuarantees(t);
      seen.add(t.style.header.tone);
      expect(t.isDark).toBe(relativeLuminance(t.colors.bg) < 0.2);
      const y = t.style;
      expect(y.headingWeight % 100).toBe(0);
      expect(y.headingWeight).toBeGreaterThanOrEqual(300);
      expect(y.headingWeight).toBeLessThanOrEqual(900);
      expect(y.headingTrackingEm).toBeGreaterThanOrEqual(-0.04);
      expect(y.headingTrackingEm).toBeLessThanOrEqual(0.12);
      if (y.headingUppercase) expect(y.headingTrackingEm).toBeGreaterThanOrEqual(0.02);
      expect(y.pageWidthPx).toBeGreaterThanOrEqual(960);
      expect(y.pageWidthPx).toBeLessThanOrEqual(1320);
      expect(y.contentWidthPx).toBeGreaterThanOrEqual(600);
      expect(y.contentWidthPx).toBeLessThanOrEqual(720);
      expect(themeToCssVars(t).split(";")).toHaveLength(22);
    }
    expect(seen).toEqual(new Set(["light", "dark", "brand"]));
  });
});

describe("themeToCssVars", () => {
  it("emits the expected declaration list", () => {
    const css = themeToCssVars(DEFAULT_THEME);
    expect(css).toBe(
      '--ab-bg:#fbfaf8;--ab-surface:#ffffff;--ab-text:#1c1b19;--ab-muted:#6b6862;--ab-line:#e6e3dd;--ab-accent:#1f4fd1;--ab-on-accent:#ffffff;--ab-link:#1f4fd1;--ab-radius:8px;' +
        '--ab-font-heading:system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;' +
        '--ab-font-body:system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;' +
        "--ab-header-bg:#fbfaf8;--ab-header-text:#1c1b19;--ab-heading-weight:600;--ab-heading-transform:none;" +
        "--ab-heading-tracking:-0.01em;--ab-content-width:680px;--ab-page-width:1080px;--ab-space:1;" +
        "--ab-image-radius:8px;--ab-image-shadow:none;--ab-button-radius:8px",
    );
  });

  it("sanitizes injection attempts", () => {
    const evil = "red;}</style><script>alert(1)</script>";
    const css = themeToCssVars({
      ...DEFAULT_THEME,
      colors: { bg: evil, surface: evil, text: evil, muted: evil, line: evil, accent: evil, onAccent: evil, link: evil },
      radiusPx: "8px;}</style>" as unknown as number,
      fonts: { heading: 'Inter";}</style><script>', body: "Lora'}", googleFontsUrl: null },
    });
    const decls = css.split(";");
    expect(decls).toHaveLength(22);
    expect(css).not.toMatch(/[{}<>\\]/);
    expect(css).not.toContain("'");
    for (const d of decls) {
      expect(d).toMatch(/^--ab-[a-z-]+:/);
      expect((d.match(/"/g) ?? []).length % 2).toBe(0);
    }
    expect(css).toContain("--ab-bg:#fbfaf8");
    expect(css).toContain("--ab-radius:8px");
    const huge = themeToCssVars({ ...DEFAULT_THEME, radiusPx: 1e9 });
    expect(huge).toContain("--ab-radius:64px");
  });
});

describe("validateOverrides", () => {
  it("accepts and normalizes a full payload", () => {
    const r = validateOverrides({
      logoUrl: "https://acme.com/logo.png",
      logoText: "  Acme  Blog ",
      accent: "#ABC",
      background: "ffffff",
      text: "#111111",
      headingFont: "Playfair Display",
      bodyFont: "Inter",
      nav: [{ label: " Home ", href: "https://acme.com" }],
      footer: null,
      radius: "round",
      layout: "grid",
    });
    expect(r).toEqual({
      ok: true,
      value: {
        logoUrl: "https://acme.com/logo.png",
        logoText: "Acme Blog",
        accent: "#aabbcc",
        background: "#ffffff",
        text: "#111111",
        headingFont: "Playfair Display",
        bodyFont: "Inter",
        nav: [{ label: "Home", href: "https://acme.com/" }],
        footer: null,
        radius: "round",
        layout: "grid",
      },
    });
  });

  it("empty object and empty strings are fine", () => {
    expect(validateOverrides({})).toEqual({ ok: true, value: {} });
    expect(validateOverrides({ accent: "", logoText: "", logoUrl: null })).toEqual({ ok: true, value: { logoUrl: null } });
  });

  it.each([
    [null],
    [[]],
    ["x"],
    [{ unknown: 1 }],
    [{ accent: "blue" }],
    [{ background: "#12345" }],
    [{ text: 5 }],
    [{ headingFont: 'Inter";}' }],
    [{ bodyFont: "x".repeat(61) }],
    [{ logoUrl: "http://acme.com/l.png" }],
    [{ logoUrl: "javascript:alert(1)" }],
    [{ logoUrl: "data:image/svg+xml;base64,PHN2Zy8+" }],
    [{ logoText: "x".repeat(81) }],
    [{ nav: "nope" }],
    [{ nav: [{ label: "a", href: "http://acme.com" }] }],
    [{ nav: [{ label: "", href: "https://acme.com" }] }],
    [{ nav: [{ label: "x".repeat(31), href: "https://acme.com" }] }],
    [{ nav: Array.from({ length: 7 }, () => ({ label: "a", href: "https://acme.com" })) }],
    [{ footer: Array.from({ length: 9 }, () => ({ label: "a", href: "https://acme.com" })) }],
    [{ radius: "pill" }],
    [{ layout: "masonry" }],
  ])("rejects %j", (input) => {
    const r = validateOverrides(input);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBeTruthy();
  });

  it("never throws on hostile input", () => {
    const hostile = new Proxy({}, { ownKeys: () => { throw new Error("boom"); } });
    expect(validateOverrides(hostile).ok).toBe(false);
  });
});

describe("pickTemplate", () => {
  it.each([
    ["store", "cards", "Matched to an online store: posts as product-style cards"],
    ["publication", "magazine", "Matched to a publication: featured story and sections"],
    ["saas", "minimal", "Matched to a software site: clean reading list"],
    ["local", "sidebar", "Matched to a local business: posts with a side panel for contact and links"],
    ["portfolio", "cards", "Matched to a portfolio: visual grid"],
    ["other", "minimal", "Clean reading list"],
  ] as const)("siteKind %s -> %s", (siteKind, template, reason) => {
    expect(pickTemplate(brand({ style: style({ siteKind }) }), {})).toEqual({ template, reason });
    const t = resolveTheme(theme(brand({ style: style({ siteKind }) })), "x");
    expect(t.template).toBe(template);
    expect(t.templateReason).toBe(reason);
    expect(t.layout).toBe(template === "cards" ? "grid" : "list");
  });

  it("falls back to minimal for null, missing style and junk", () => {
    const fb = { template: "minimal", reason: "Clean reading list" };
    expect(pickTemplate(null, {})).toEqual(fb);
    expect(pickTemplate(brand(), {})).toEqual(fb);
    expect(pickTemplate(brand({ style: style({ siteKind: null }) }), undefined as never)).toEqual(fb);
    expect(pickTemplate(brand({ style: style({ siteKind: "toString" as never }) }), {})).toEqual(fb);
  });

  it("override wins, then legacy layout grid", () => {
    const store = brand({ style: style({ siteKind: "store" }) });
    expect(pickTemplate(store, { template: "magazine" })).toEqual({ template: "magazine", reason: "Chosen by you" });
    expect(pickTemplate(store, { template: "minimal", layout: "grid" })).toEqual({ template: "minimal", reason: "Chosen by you" });
    expect(pickTemplate(brand({ style: style({ siteKind: "saas" }) }), { layout: "grid" })).toEqual({ template: "cards", reason: "Chosen by you" });
    expect(pickTemplate(store, { layout: "list" }).template).toBe("cards");
    expect(pickTemplate(store, { template: "bogus" as never }).template).toBe("cards");
    const t = resolveTheme(theme(store, { template: "sidebar" }), "x");
    expect(t.template).toBe("sidebar");
    expect(t.layout).toBe("list");
  });
});

describe("resolveTheme style", () => {
  const light = brand({ colors: { background: "#ffffff", text: "#111111", accent: "#e11d48" } });
  const withStyle = (p: Partial<DetectedStyle>, colors = light.colors) => brand({ colors, style: style(p) });

  it("light header uses page bg, or a detected header bg close to it", () => {
    const t = resolveTheme(theme(light), "x");
    expect(t.style.header).toEqual({ tone: "light", bg: t.colors.bg, text: t.colors.text, logoPosition: "left" });
    const near = resolveTheme(theme(withStyle({ header: { tone: "light", background: "#f4f4f5", logoPosition: "center" } })), "x");
    expect(near.style.header.bg).toBe("#f4f4f5");
    expect(near.style.header.logoPosition).toBe("center");
    const far = resolveTheme(theme(withStyle({ header: { tone: "light", background: "#334155", logoPosition: null } })), "x");
    expect(far.style.header.bg).toBe(far.colors.bg);
    expectGuarantees(near);
  });

  it("dark header: detected bg when dark enough, else tinted near-black; near-white text", () => {
    const t = resolveTheme(theme(withStyle({ header: { tone: "dark", background: "#0f172a", logoPosition: null } })), "x");
    expect(t.style.header.bg).toBe("#0f172a");
    expect(relativeLuminance(t.style.header.text)).toBeGreaterThan(0.8);
    const fb = resolveTheme(theme(withStyle({ header: { tone: "dark", background: "#64748b", logoPosition: null } })), "x");
    expect(fb.style.header.bg).not.toBe("#64748b");
    expect(relativeLuminance(fb.style.header.bg)).toBeLessThan(0.03);
    const ov = resolveTheme(theme(light, { headerTone: "dark" }), "x");
    expect(ov.style.header.tone).toBe("dark");
    expect(relativeLuminance(ov.style.header.bg)).toBeLessThan(0.03);
    for (const x of [t, fb, ov]) expectGuarantees(x);
  });

  it("brand header: accent or detected brand bar, text white/near-black", () => {
    const t = resolveTheme(theme(light, { headerTone: "brand" }), "x");
    expect(t.style.header.bg).toBe(t.colors.accent);
    expect(["#ffffff", "#111111"]).toContain(t.style.header.text);
    const det = resolveTheme(theme(withStyle({ header: { tone: "brand", background: "#16a34a", logoPosition: null } })), "x");
    expect(["#ffffff", "#111111"]).toContain(det.style.header.text);
    expect(toHsl(det.style.header.bg).h).toBeCloseTo(toHsl("#16a34a").h, 0);
    // mid-luminance yellow-ish where neither may pass at first
    const mid = resolveTheme(theme(withStyle({ header: { tone: "brand", background: "#ff5f1f", logoPosition: null } })), "x");
    for (const x of [t, det, mid]) expectGuarantees(x);
  });

  it("headings: weight clamp + snap, uppercase tracking", () => {
    const w = (weight: number | null, extra: Partial<DetectedStyle["headings"]> = {}) =>
      resolveTheme(theme(withStyle({ headings: { weight, uppercase: null, letterSpacingEm: null, ...extra } })), "x").style;
    expect(w(250).headingWeight).toBe(300);
    expect(w(1000).headingWeight).toBe(900);
    expect(w(649).headingWeight).toBe(600);
    expect(w(650).headingWeight).toBe(700);
    expect(w(null).headingWeight).toBe(600);
    expect(w(Number.NaN).headingWeight).toBe(600);
    expect(w(null, { letterSpacingEm: -0.5 }).headingTrackingEm).toBe(-0.04);
    expect(w(null, { letterSpacingEm: 0.5 }).headingTrackingEm).toBe(0.12);
    expect(w(null, { letterSpacingEm: 0.05 }).headingTrackingEm).toBe(0.05);
    expect(w(null, { uppercase: true }).headingTrackingEm).toBe(0.04);
    expect(w(null, { uppercase: true, letterSpacingEm: 0.08 }).headingTrackingEm).toBe(0.08);
    const ov = resolveTheme(theme(withStyle({ headings: { weight: 300, uppercase: false, letterSpacingEm: -0.02 } }), { headingWeight: 800, headingUppercase: true }), "x").style;
    expect(ov.headingWeight).toBe(800);
    expect(ov.headingUppercase).toBe(true);
    expect(ov.headingTrackingEm).toBe(0.04);
  });

  it("widths and density math", () => {
    const s = (pageWidthPx: number | null, o: SiteTheme["overrides"] = {}) => resolveTheme(theme(withStyle({ pageWidthPx }), o), "x").style;
    expect([s(null).pageWidthPx, s(null).contentWidthPx]).toEqual([1080, 680]);
    expect([s(768).pageWidthPx, s(768).contentWidthPx]).toEqual([960, 640]);
    expect([s(800).pageWidthPx, s(800).contentWidthPx]).toEqual([960, 640]);
    expect([s(900).pageWidthPx, s(900).contentWidthPx]).toEqual([960, 600]);
    expect([s(1200).pageWidthPx, s(1200).contentWidthPx]).toEqual([1200, 720]);
    expect([s(1100).pageWidthPx, s(1100).contentWidthPx]).toEqual([1100, 660]);
    expect([s(4000).pageWidthPx, s(4000).contentWidthPx]).toEqual([1320, 720]);
    expect([s(1200, { pageWidth: "narrow" }).pageWidthPx, s(1200, { pageWidth: "narrow" }).contentWidthPx]).toEqual([960, 600]);
    expect([s(768, { pageWidth: "normal" }).pageWidthPx, s(768, { pageWidth: "normal" }).contentWidthPx]).toEqual([1120, 672]);
    expect([s(null, { pageWidth: "wide" }).pageWidthPx, s(null, { pageWidth: "wide" }).contentWidthPx]).toEqual([1280, 720]);

    const d = (density: DetectedStyle["density"], o: SiteTheme["overrides"] = {}) => resolveTheme(theme(withStyle({ density }), o), "x").style;
    expect([d("compact").density, d("compact").spaceScale]).toEqual(["compact", 0.85]);
    expect(d("airy").spaceScale).toBe(1.2);
    expect(d(null).spaceScale).toBe(1);
    expect(d("airy", { density: "compact" }).spaceScale).toBe(0.85);
  });

  it("images and button variant", () => {
    const s = (p: Partial<DetectedStyle>, o: SiteTheme["overrides"] = {}, radius: DetectedBrand["radius"] = null) =>
      resolveTheme(theme(brand({ radius, style: style(p) }), o), "x").style;
    expect(s({ images: { radius: "square", shadow: true } })).toMatchObject({ imageRadiusPx: 0, imageShadow: true });
    expect(s({ images: { radius: "round", shadow: null } })).toMatchObject({ imageRadiusPx: 16, imageShadow: false });
    expect(s({}, {}, "round").imageRadiusPx).toBe(16);
    expect(s({}, {}, "square").imageRadiusPx).toBe(2);
    expect(s({ images: { radius: "round", shadow: null } }, { radius: "square" }).imageRadiusPx).toBe(0);
    expect(s({}).buttonVariant).toBe("filled");
    expect(s({}, {}, "round").buttonVariant).toBe("pill");
    expect(s({ buttons: { variant: "outline" } }, {}, "round").buttonVariant).toBe("outline");
    expect(s({ buttons: { variant: "outline" } }, { buttonVariant: "pill" }).buttonVariant).toBe("pill");
    expect(s({ buttons: { variant: "bogus" as never } }).buttonVariant).toBe("filled");
  });

  it("older detections without style get defaults (except colour-derived header)", () => {
    const t = resolveTheme(theme(light), "x");
    expect({ ...t.style, header: undefined }).toEqual({ ...DEFAULT_STYLE, header: undefined });
  });
});

describe("themeToCssVars style vars", () => {
  it("emits style-derived values", () => {
    const t = resolveTheme(
      theme(
        brand({
          colors: { background: "#ffffff", text: "#102030", accent: "#e11d48" },
          style: style({ images: { radius: "round", shadow: true }, headings: { weight: 800, uppercase: true, letterSpacingEm: 0.06 }, density: "airy", pageWidthPx: 1200 }),
        }),
        { buttonVariant: "pill", headerTone: "dark" },
      ),
      "x",
    );
    const css = themeToCssVars(t);
    expect(css).toContain(`--ab-header-bg:${t.style.header.bg};--ab-header-text:${t.style.header.text}`);
    expect(css).toContain("--ab-heading-weight:800;--ab-heading-transform:uppercase;--ab-heading-tracking:0.06em");
    expect(css).toContain("--ab-content-width:720px;--ab-page-width:1200px;--ab-space:1.2;--ab-image-radius:16px");
    expect(css).toContain("--ab-image-shadow:0 1px 2px rgba(16,32,48,.06),0 8px 24px rgba(16,32,48,.08)");
    expect(css.endsWith("--ab-button-radius:999px")).toBe(true);
    expect(css.split(";")).toHaveLength(22);
  });

  it("sanitizes malicious style values", () => {
    const evil = "1;}</style><script>alert(1)</script>";
    const css = themeToCssVars({
      ...DEFAULT_THEME,
      style: {
        header: { tone: evil as never, bg: evil, text: "#fff;}", logoPosition: evil as never },
        buttonVariant: evil as never,
        headingWeight: evil as unknown as number,
        headingUppercase: evil as unknown as boolean,
        headingTrackingEm: 1e-30,
        contentWidthPx: Number.POSITIVE_INFINITY,
        pageWidthPx: -5,
        density: evil as never,
        spaceScale: 1e9,
        imageRadiusPx: Number.NaN,
        imageShadow: evil as unknown as boolean,
      },
    });
    const decls = css.split(";");
    expect(decls).toHaveLength(22);
    expect(css).not.toMatch(/[{}<>\\']/);
    for (const d of decls) expect(d).toMatch(/^--ab-[a-z-]+:[^;]+$/);
    expect(css).toContain("--ab-header-bg:#fbfaf8;--ab-header-text:#1c1b19");
    expect(css).toContain("--ab-heading-weight:600;--ab-heading-transform:none;--ab-heading-tracking:0em");
    expect(css).toContain("--ab-content-width:680px;--ab-page-width:320px;--ab-space:2;--ab-image-radius:8px;--ab-image-shadow:none;--ab-button-radius:8px");
    const noStyle = themeToCssVars({ ...DEFAULT_THEME, style: undefined as never });
    expect(noStyle).toBe(themeToCssVars(DEFAULT_THEME));
  });
});

describe("validateOverrides style fields", () => {
  it("accepts every new field", () => {
    const input = {
      template: "magazine",
      headerTone: "brand",
      logoPosition: "center",
      buttonVariant: "outline",
      headingWeight: 700,
      headingUppercase: false,
      pageWidth: "wide",
      density: "airy",
    };
    expect(validateOverrides(input)).toEqual({ ok: true, value: input });
    for (const w of [400, 500, 600, 700, 800]) expect(validateOverrides({ headingWeight: w }).ok).toBe(true);
    expect(validateOverrides({ template: "", density: undefined })).toEqual({ ok: true, value: {} });
  });

  it.each([
    [{ template: "grid" }],
    [{ template: "toString" }],
    [{ headerTone: "neon" }],
    [{ logoPosition: "right" }],
    [{ buttonVariant: "ghost" }],
    [{ headingWeight: 300 }],
    [{ headingWeight: 900 }],
    [{ headingWeight: "700" }],
    [{ headingWeight: 650 }],
    [{ headingUppercase: "true" }],
    [{ headingUppercase: 1 }],
    [{ headingUppercase: null }],
    [{ pageWidth: 1200 }],
    [{ pageWidth: "huge" }],
    [{ density: "dense" }],
    [{ headerStyle: "dark" }],
  ])("rejects %j", (input) => {
    const r = validateOverrides(input);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBeTruthy();
  });
});
