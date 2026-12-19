import { describe, expect, it } from "vitest";
import type { BlogTheme } from "../../shared/theme";
import {
  colorAdjustments,
  fromOverrides,
  normalizeHexInput,
  pageWidthBucket,
  previewOverrides,
  relativeTime,
  siteKindLabel,
  snapHeadingWeight,
  styleDetected,
  styleValues,
  toOverrides,
  withoutStyle,
} from "../../app/components/appearance/form";
import { createDebouncer } from "../../app/components/appearance/debounce";
import { vi } from "vitest";
import { DEFAULT_THEME } from "../../server/theme";
import { friendlyThemeError, googleFontsHref, parseCssVars, validateOverrides } from "../../server/site-theme/engine";

describe("form <-> overrides", () => {
  it("round-trips overrides", () => {
    const o = { logoUrl: null, accent: "#112233", headingFont: "Inter", nav: null, footer: [{ label: "Help", href: "https://a.com/help" }], radius: "round" as const, template: "magazine" as const };
    expect(toOverrides(fromOverrides(o))).toEqual(o);
  });

  it("round-trips every layout/style field, including explicit false", () => {
    const o = {
      template: "sidebar" as const,
      headerTone: "brand" as const,
      logoPosition: "center" as const,
      buttonVariant: "pill" as const,
      headingWeight: 800 as const,
      headingUppercase: false,
      pageWidth: "wide" as const,
      density: "airy" as const,
    };
    expect(toOverrides(fromOverrides(o))).toEqual(o);
    expect(validateOverrides(toOverrides(fromOverrides(o)))).toEqual({ ok: true, value: o });
  });

  it("maps the legacy grid layout to the cards template and never emits layout", () => {
    expect(fromOverrides({ layout: "grid" }).template).toBe("cards");
    expect(toOverrides(fromOverrides({ layout: "grid" }))).toEqual({ template: "cards" });
    expect(toOverrides(fromOverrides({ layout: "list" }))).toEqual({});
    expect(toOverrides(fromOverrides({ layout: "grid", template: "magazine" }))).toEqual({ template: "magazine" });
  });

  it("omits untouched fields so detected values apply", () => {
    expect(toOverrides(fromOverrides({}))).toEqual({});
  });

  it("drops blank link rows and turns an emptied footer into null", () => {
    const f = fromOverrides({});
    f.nav = [{ label: " Docs ", href: " https://a.com/docs " }, { label: "", href: "" }];
    f.footer = [{ label: "", href: "" }];
    expect(toOverrides(f)).toEqual({ nav: [{ label: "Docs", href: "https://a.com/docs" }], footer: null });
  });

  it("preview ignores half-typed values", () => {
    const f = fromOverrides({});
    f.logoUrl = "https://a";
    f.nav = [{ label: "Docs", href: "htt" }];
    expect(previewOverrides({ ...f, logoUrl: "not a url" })).toEqual({ nav: [] });
  });
});

describe("colorAdjustments", () => {
  const resolved: BlogTheme = { ...DEFAULT_THEME, colors: { ...DEFAULT_THEME.colors, accent: "#aa5500", bg: "#ffffff", text: "#111111" } };
  it("reports only overridden colors the engine changed", () => {
    expect(colorAdjustments({ accent: "#FFDD00", background: "#FFFFFF" }, resolved)).toEqual([{ key: "accent", label: "Accent", chosen: "#ffdd00", used: "#aa5500" }]);
    expect(colorAdjustments({}, resolved)).toEqual([]);
  });
});

describe("misc helpers", () => {
  it("normalizeHexInput", () => {
    expect(normalizeHexInput("ABC")).toBe("#aabbcc");
    expect(normalizeHexInput("#1F4FD1")).toBe("#1f4fd1");
    expect(normalizeHexInput("#12")).toBeNull();
  });

  it("relativeTime", () => {
    const now = 1_000_000_000_000;
    expect(relativeTime(now - 10_000, now)).toBe("just now");
    expect(relativeTime(now - 60_000, now)).toBe("1 minute ago");
    expect(relativeTime(now - 3 * 3600_000, now)).toBe("3 hours ago");
    expect(relativeTime(now - 2 * 86400_000, now)).toBe("2 days ago");
  });

  it("googleFontsHref only for curated fonts", () => {
    expect(googleFontsHref([undefined, "system-ui", "Comic Neue Custom"])).toBeNull();
    const href = googleFontsHref(["Open Sans", "Open Sans", "system-ui"]);
    expect(href).toMatch(/^https:\/\/fonts\.googleapis\.com\/css2\?family=Open\+Sans:/);
    expect(href!.match(/family=/g)).toHaveLength(1);
  });

  it("parseCssVars", () => {
    expect(parseCssVars("--ab-bg:#fff; --ab-font-body:\"Inter\", sans-serif;junk")).toEqual({ "--ab-bg": "#fff", "--ab-font-body": "\"Inter\", sans-serif" });
  });

  it("everything the form emits passes the engine validator", () => {
    const f = fromOverrides({});
    Object.assign(f, { logoUrl: "https://a.com/logo.svg", logoText: "Acme", accent: "#abcdef", headingFont: "Inter", bodyFont: "system-ui", radius: "soft", template: "cards", headingWeight: 500, headingUppercase: true });
    f.nav = [{ label: "Docs", href: "https://a.com/docs" }];
    f.footer = [];
    const r = validateOverrides(toOverrides(f));
    expect(r.ok).toBe(true);
    expect(validateOverrides(toOverrides({ ...fromOverrides({}), hideLogo: true, hideNav: true })).ok).toBe(true);
  });

  it("friendlyThemeError", () => {
    expect(friendlyThemeError("nav[1].href must be an absolute https URL")).toBe("Header link 2 needs a full address starting with https://.");
    expect(friendlyThemeError("footer allows at most 8 links")).toBe("You can add up to 8 footer links.");
    expect(friendlyThemeError("unknown field: evil")).toMatch(/Check the form/);
    expect(friendlyThemeError("template must be one of: minimal, magazine, cards, sidebar")).toBe("Pick one of the templates.");
    expect(friendlyThemeError("headingWeight must be one of: 400, 500, 600, 700, 800")).toBe("Pick a heading weight between 400 and 800.");
    expect(friendlyThemeError("density must be one of: compact, comfortable, airy")).toBe("Pick compact, comfortable or airy spacing.");
  });
});

describe("layout and style helpers", () => {
  it("styleValues reads the resolved theme and tolerates themes without style", () => {
    const v = styleValues(DEFAULT_THEME);
    expect(v.template).toBe(DEFAULT_THEME.template);
    expect(v.pageWidth).toBe("normal");
    const legacy = { ...DEFAULT_THEME, layout: "grid" as const, template: undefined, style: undefined } as unknown as BlogTheme;
    expect(styleValues(legacy)).toMatchObject({ template: "cards", headerTone: "light", buttonVariant: "filled", density: "comfortable", headingWeight: 700 });
  });

  it("buckets widths and snaps weights to the offered options", () => {
    expect(pageWidthBucket(800)).toBe("narrow");
    expect(pageWidthBucket(1080)).toBe("normal");
    expect(pageWidthBucket(1440)).toBe("wide");
    expect(pageWidthBucket(null)).toBe("normal");
    expect(snapHeadingWeight(300)).toBe(400);
    expect(snapHeadingWeight(650)).toBe(700);
    expect(snapHeadingWeight(900)).toBe(800);
  });

  it("withoutStyle drops layout/style overrides only", () => {
    expect(withoutStyle({ accent: "#112233", template: "cards", layout: "grid", density: "airy", headingUppercase: false })).toEqual({ accent: "#112233" });
  });

  it("styleDetected and siteKindLabel", () => {
    expect(styleDetected(null).headerTone).toBe(false);
    expect(siteKindLabel("store")).toBe("online store");
    expect(siteKindLabel("other")).toBeNull();
    expect(siteKindLabel(undefined)).toBeNull();
  });
});

describe("createDebouncer", () => {
  it("runs only the last call after the quiet period, and cancel stops it", () => {
    vi.useFakeTimers();
    try {
      const d = createDebouncer(300);
      const calls: number[] = [];
      d.schedule(() => calls.push(1));
      vi.advanceTimersByTime(200);
      d.schedule(() => calls.push(2));
      vi.advanceTimersByTime(299);
      expect(calls).toEqual([]);
      expect(d.pending).toBe(true);
      vi.advanceTimersByTime(1);
      expect(calls).toEqual([2]);
      expect(d.pending).toBe(false);
      d.schedule(() => calls.push(3));
      d.cancel();
      vi.advanceTimersByTime(1000);
      expect(calls).toEqual([2]);
    } finally {
      vi.useRealTimers();
    }
  });
});
