import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PreviewInput } from "../../server/blog/preview";
import type { DetectedBrand } from "../../shared/theme";
import { HttpError } from "../../server/sites";
import { fakeDb, fakeEnv, type FakeSite } from "./fakes";

// Isolate from the blog template renderer: capture what the service hands it.
const rendered: PreviewInput[] = [];
vi.mock("../../server/blog/preview", () => ({
  renderPreviewHtml: (input: PreviewInput) => {
    rendered.push(input);
    return `<!doctype html><title>${input.page}</title>`;
  },
}));

const { parsePreviewPage, previewHtml } = await import("../../server/site-theme");

const brand: DetectedBrand = {
  logoUrl: null,
  logoText: "Acme",
  faviconUrl: null,
  colors: { accent: "#ff5500", background: "#ffffff", text: "#111111" },
  fonts: { heading: null, body: null, googleFontsUrl: null },
  nav: [],
  footer: [],
  radius: "soft",
  detectedAt: 1,
  style: {
    header: { tone: "dark", background: "#111111", logoPosition: "left" },
    buttons: { variant: "outline" },
    headings: { weight: 700, uppercase: false, letterSpacingEm: null },
    pageWidthPx: 1200,
    density: "airy",
    images: { radius: null, shadow: null },
    siteKind: "store",
  },
};

let site: FakeSite;
let other: FakeSite;
beforeEach(() => {
  rendered.length = 0;
  site = { id: "site-1", orgId: "org-a", domain: "acme.com", slug: "acme", blogTitle: "Acme blog", themeJson: { detected: brand, overrides: { accent: "#0044cc" } } };
  other = { id: "site-2", orgId: "org-b", domain: "other.com", slug: "other", blogTitle: "Other", themeJson: null };
});

const setup = () =>
  fakeDb([site, other], {
    orgs: [
      { id: "org-a", plan: "starter" },
      { id: "org-b", plan: "free" },
    ],
    posts: [
      { siteId: "site-1", slug: "hello", title: "Hello", description: "First", publishedAt: new Date("2026-01-02T00:00:00Z"), chars: 13_200 },
      { siteId: "site-2", slug: "secret", title: "Other org post", description: "", publishedAt: null, chars: 10 },
    ],
  });

async function rejection(p: Promise<unknown>): Promise<HttpError> {
  const err = await p.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(HttpError);
  return err as HttpError;
}

describe("previewHtml", () => {
  it("renders the real blog with unsaved overrides and the site's posts, without saving", async () => {
    const { db, writes } = setup();
    const { env } = fakeEnv();
    const html = await previewHtml(env, db, "org-a", "site-1", { template: "magazine", headerTone: "brand", density: "compact" }, "post");
    expect(html).toBe("<!doctype html><title>post</title>");
    expect(writes).toHaveLength(0);
    const input = rendered[0]!;
    expect(input.page).toBe("post");
    expect(input.theme.template).toBe("magazine");
    expect(input.theme.style.header.tone).toBe("brand");
    expect(input.theme.style.density).toBe("compact");
    expect(input.showBadge).toBe(false);
    expect(input.blogTitle).toBe("Acme blog");
    expect(input.siteSlug).toBe("acme");
    expect(input.posts).toEqual([{ slug: "hello", title: "Hello", description: "First", publishedAt: "2026-01-02T00:00:00.000Z", readingMinutes: 10 }]);
  });

  it("maps legacy layout grid to the cards template", async () => {
    const { db } = setup();
    await previewHtml(fakeEnv().env, db, "org-a", "site-1", { layout: "grid" }, "index");
    expect(rendered[0]!.theme.template).toBe("cards");
  });

  it("404s for another org's site and renders nothing", async () => {
    const { db } = setup();
    const err = await rejection(previewHtml(fakeEnv().env, db, "org-a", "site-2", {}, "index"));
    expect(err.status).toBe(404);
    expect(rendered).toHaveLength(0);
  });

  it.each([
    ["bad template", { template: "brutalist" }, /template/i],
    ["bad header", { headerTone: "neon" }, /header/i],
    ["bad weight", { headingWeight: 950 }, /400 and 800/],
    ["bad uppercase", { headingUppercase: "yes" }, /uppercase/i],
    ["bad width", { pageWidth: "huge" }, /narrow, normal or wide/],
    ["bad spacing", { density: "tight" }, /spacing/],
    ["unknown field", { evil: 1 }, /Check the form/],
    ["not an object", "nope", /Check the form/],
  ])("rejects %s with a friendly 422", async (_n, input, msg) => {
    const { db, writes } = setup();
    const err = await rejection(previewHtml(fakeEnv().env, db, "org-a", "site-1", input, "index"));
    expect(err.status).toBe(422);
    expect(err.message).toMatch(msg);
    expect(err.message).not.toMatch(/headingWeight|pageWidth|must be one of/);
    expect(rendered).toHaveLength(0);
    expect(writes).toHaveLength(0);
  });

  it("parsePreviewPage defaults to the blog home", () => {
    expect(parsePreviewPage("post")).toBe("post");
    expect(parsePreviewPage("index")).toBe("index");
    expect(parsePreviewPage("../admin")).toBe("index");
    expect(parsePreviewPage(null)).toBe("index");
  });
});
