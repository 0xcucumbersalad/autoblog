import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DetectedBrand, SiteTheme } from "../../shared/theme";
import { HttpError } from "../../server/sites";
import {
  cooldownLeft,
  getSiteTheme,
  homeUrlFor,
  normalizeSiteTheme,
  redetectBrand,
  redetectKey,
  resetOverrides,
  saveOverrides,
} from "../../server/site-theme";
import { fakeDb, fakeEnv, type FakeSite } from "./fakes";

const brand = (over: Partial<DetectedBrand> = {}): DetectedBrand => ({
  logoUrl: "https://acme.com/logo.svg",
  logoText: "Acme",
  faviconUrl: null,
  colors: { accent: "#ff5500", background: "#ffffff", text: "#111111" },
  fonts: { heading: "Inter", body: "Inter", googleFontsUrl: null },
  nav: [{ label: "Pricing", href: "https://acme.com/pricing" }],
  footer: [],
  radius: "soft",
  detectedAt: 1_700_000_000_000,
  ...over,
});

let site: FakeSite;
let other: FakeSite;

beforeEach(() => {
  site = { id: "site-1", orgId: "org-a", domain: "https://www.acme.com/", slug: "acme", blogTitle: "Acme blog", themeJson: { detected: brand(), overrides: { accent: "#0044cc" } } };
  other = { id: "site-2", orgId: "org-b", domain: "other.com", slug: "other", blogTitle: "Other", themeJson: null };
});

async function expectHttp(p: Promise<unknown>, status: number) {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(HttpError);
  expect((err as HttpError).status).toBe(status);
  return err as HttpError;
}

describe("ownership", () => {
  it("returns the theme for the owning org", async () => {
    const { db } = fakeDb([site, other]);
    const view = await getSiteTheme(db, "org-a", "site-1");
    expect(view.site.id).toBe("site-1");
    expect(view.theme.overrides.accent).toBe("#0044cc");
    expect(view.resolved).toBeTruthy();
  });

  it("404s for another org's site on every entry point", async () => {
    const { db, writes } = fakeDb([site, other]);
    const { env } = fakeEnv();
    await expectHttp(getSiteTheme(db, "org-a", "site-2"), 404);
    await expectHttp(saveOverrides(env, db, "org-a", "site-2", {}), 404);
    await expectHttp(resetOverrides(env, db, "org-a", "site-2"), 404);
    await expectHttp(redetectBrand(env, db, "org-a", "site-2", { fetchHtml: async () => "", detect: async () => brand() }), 404);
    await expectHttp(getSiteTheme(db, "org-a", "missing"), 404);
    expect(writes).toHaveLength(0);
  });
});

describe("saveOverrides", () => {
  it.each([
    ["bad hex", { accent: "orange" }],
    ["http logo", { logoUrl: "http://acme.com/logo.png" }],
    ["javascript link", { nav: [{ label: "x", href: "javascript:alert(1)" }] }],
    ["too many header links", { nav: Array.from({ length: 7 }, (_, i) => ({ label: `L${i}`, href: `https://acme.com/${i}` })) }],
    ["bad radius", { radius: "blobby" }],
    ["bad layout", { layout: "masonry" }],
    ["bad template", { template: "masonry" }],
    ["bad button", { buttonVariant: "ghost" }],
    ["bad logo position", { logoPosition: "right" }],
    ["bad heading weight", { headingWeight: "bold" }],
    ["not an object", "nope"],
  ])("rejects %s with 422 and writes nothing", async (_name, input) => {
    const { db, writes } = fakeDb([site]);
    const { env } = fakeEnv();
    const err = await expectHttp(saveOverrides(env, db, "org-a", "site-1", input), 422);
    expect(err.message).not.toMatch(/\[|href|logoUrl/);
    expect(writes).toHaveLength(0);
  });

  it("stores valid overrides, keeps detected, purges the blog cache", async () => {
    const { db, writes } = fakeDb([site]);
    const { env, store } = fakeEnv({ "page:site-1:/": "<html>", "page:site-1:/a": "<html>", "page:site-9:/": "keep" });
    await saveOverrides(env, db, "org-a", "site-1", { layout: "grid", nav: null, accent: "#AA0000" });
    expect(writes).toHaveLength(1);
    const saved = writes[0]!.themeJson as SiteTheme;
    expect(saved.detected?.logoText).toBe("Acme");
    expect(saved.overrides).toMatchObject({ layout: "grid", nav: null });
    expect(saved.overrides.accent?.toLowerCase()).toBe("#aa0000");
    expect([...store.keys()]).toEqual(["page:site-9:/"]);
  });

  it("stores layout/style overrides", async () => {
    const { db, writes } = fakeDb([site]);
    const { env } = fakeEnv();
    const style = { template: "magazine", headerTone: "dark", logoPosition: "center", buttonVariant: "pill", headingWeight: 600, headingUppercase: true, pageWidth: "narrow", density: "compact" };
    const view = await saveOverrides(env, db, "org-a", "site-1", style);
    expect(writes[0]!.themeJson.overrides).toEqual(style);
    expect(view.resolved.template).toBe("magazine");
    expect(view.resolved.style.header.logoPosition).toBe("center");
  });

  it("reset clears overrides but keeps detected", async () => {
    const { db, writes } = fakeDb([site]);
    const { env } = fakeEnv();
    await resetOverrides(env, db, "org-a", "site-1");
    expect(writes[0]!.themeJson).toEqual({ detected: site.themeJson!.detected, overrides: {} });
  });
});

describe("redetectBrand", () => {
  it("fetches the homepage, stores detected, keeps overrides and sets the throttle key", async () => {
    const { db, writes } = fakeDb([site]);
    const { env, puts } = fakeEnv();
    const fetchHtml = vi.fn(async () => "<html></html>");
    const fresh = brand({ logoText: "Acme Inc", detectedAt: 5 });
    const detect = vi.fn(async () => fresh);
    await redetectBrand(env, db, "org-a", "site-1", { fetchHtml, detect, now: () => 1_000_000 });
    expect(fetchHtml).toHaveBeenCalledWith(new URL("https://www.acme.com/"));
    expect(detect).toHaveBeenCalledWith(env, new URL("https://www.acme.com/"), "<html></html>");
    expect(writes[0]!.themeJson).toEqual({ detected: fresh, overrides: { accent: "#0044cc" } });
    expect(puts).toContainEqual({ key: redetectKey("site-1"), value: "1000000", ttl: 120 });
  });

  it("throttles to once per 2 minutes per site", async () => {
    const { db } = fakeDb([site, { ...other, orgId: "org-a" }]);
    const { env } = fakeEnv();
    const deps = { fetchHtml: async () => "<html></html>", detect: async () => brand() };
    await redetectBrand(env, db, "org-a", "site-1", { ...deps, now: () => 1_000_000 });
    const err = await expectHttp(redetectBrand(env, db, "org-a", "site-1", { ...deps, now: () => 1_000_000 + 30_000 }), 409);
    expect(err.message).toMatch(/90 seconds/);
    // other sites aren't affected
    await redetectBrand(env, db, "org-a", "site-2", { ...deps, now: () => 1_000_000 + 30_000 });
    // allowed again after the window
    await redetectBrand(env, db, "org-a", "site-1", { ...deps, now: () => 1_000_000 + 120_000 });
  });

  it("does not fetch when throttled", async () => {
    const { db } = fakeDb([site]);
    const { env } = fakeEnv({ [redetectKey("site-1")]: String(Date.now()) });
    const fetchHtml = vi.fn(async () => "");
    await expectHttp(redetectBrand(env, db, "org-a", "site-1", { fetchHtml, detect: async () => brand() }), 409);
    expect(fetchHtml).not.toHaveBeenCalled();
  });

  it("keeps the previous detection when nothing is found", async () => {
    const { db, writes } = fakeDb([site]);
    const { env } = fakeEnv();
    const err = await expectHttp(redetectBrand(env, db, "org-a", "site-1", { fetchHtml: async () => null, detect: async () => null }), 502);
    expect(err.message).toMatch(/www\.acme\.com/);
    expect(writes).toHaveLength(0);
  });
});

describe("pure helpers", () => {
  it("cooldownLeft", () => {
    expect(cooldownLeft(null, 10)).toBe(0);
    expect(cooldownLeft(0, 119_001)).toBe(1);
    expect(cooldownLeft(0, 120_000)).toBe(0);
    expect(cooldownLeft(Number.NaN, 5)).toBe(0);
  });

  it("homeUrlFor strips scheme and path", () => {
    expect(homeUrlFor({ domain: "http://Shop.Acme.com/menu?x=1" }).toString()).toBe("https://shop.acme.com/");
  });

  it("normalizeSiteTheme tolerates null/partial rows", () => {
    expect(normalizeSiteTheme(null)).toEqual({ detected: null, overrides: {} });
    expect(normalizeSiteTheme({ overrides: { layout: "grid" } })).toEqual({ detected: null, overrides: { layout: "grid" } });
  });
});
