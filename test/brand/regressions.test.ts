// Regression fixtures distilled from real sites (basecamp, mailchimp, plausible, allbirds, ghost).
import { describe, expect, it } from "vitest";
import { detectBrand } from "../../server/crawl/brand";
import { normalizeColor } from "../../server/crawl/brand/color";
import { buildBrand, headerWordmark, scanHtml, stylesheetsToFetch } from "../../server/crawl/brand/detect";
import { filterNavLinks, isGoodNavLabel, tidyLabel } from "../../server/crawl/brand/links";
import { cleanSiteName, firstFontFamily, normalizeFontName } from "../../server/crawl/brand/text";

const brandOf = (host: string, html: string, css: string[] = []) => {
  const home = new URL(`https://${host}/`);
  return buildBrand({ home, doc: scanHtml(html, home), css, now: 1 })!;
};

describe("modern color syntax", () => {
  it("converts oklch/oklab/lab/lch/hwb/color() to sRGB hex", () => {
    expect(normalizeColor("oklch(62.8% 0.2577 29.23)")).toBe("#ff0000");
    expect(normalizeColor("oklch(0.628 0.2577 29.23 / 0.9)")).toBe("#ff0000");
    expect(normalizeColor("oklab(0.628 0.2249 0.1258)")).toBe("#ff0000");
    expect(normalizeColor("lab(54.29 80.8 69.89)")).toBe("#ff0000");
    expect(normalizeColor("lch(54.29 106.84 40.85)")).toBe("#ff0000");
    expect(normalizeColor("hwb(0 0% 0%)")).toBe("#ff0000");
    expect(normalizeColor("hwb(120 20% 30%)")).toBe("#33b333");
    expect(normalizeColor("color(srgb 1 0 0)")).toBe("#ff0000");
    expect(normalizeColor("color(srgb 0% 50% 100% / 1)")).toBe("#0080ff");
    expect(normalizeColor("color(srgb-linear 1 0 0)")).toBe("#ff0000");
    expect(normalizeColor("color(display-p3 1 0 0)")).toBe("#ff0000"); // clamped into sRGB
    expect(normalizeColor("oklch(1 0 0)")).toBe("#ffffff");
    expect(normalizeColor("oklch(0 0 0)")).toBe("#000000");
    expect(normalizeColor("oklch(0.5 0.1 200 / 0.2)")).toBeNull(); // mostly transparent
    expect(normalizeColor("rgb(255 0 0 / 50%)")).toBe("#ff0000");
    expect(normalizeColor("hsl(0 100% 50% / .8)")).toBe("#ff0000");
    expect(normalizeColor("color(rec2020 1 0 0)")).toBeNull();
  });
});

describe("basecamp.com: oklch tokens + link color, 'Site navigation' nav", () => {
  const html = `<html><head><title>Basecamp</title><meta property="og:site_name" content="Basecamp">
    <link rel="stylesheet" href="/assets/css/reset.css"><link rel="stylesheet" href="/assets/css/root.css">
    <link rel="stylesheet" href="/assets/css/fonts.css"><link rel="stylesheet" href="/assets/css/elements.css">
    <link rel="stylesheet" href="/assets/css/main.css"><link rel="stylesheet" href="/assets/css/buttons.css"></head>
    <body><nav><a href="/">Basecamp</a><a href="https://launchpad.37signals.com/signin">Have an account? Sign in</a><a href="/pricing">Want an account? Sign up free</a></nav>
    <nav aria-label="Site navigation"><ul><li><a href="/pricing">Pricing &amp; trial</a></li><li><a href="/features">Features</a></li>
    <li><a href="/ai">Works with AI agents</a></li><li><a href="/live">Thousands of people are using Basecamp right now</a></li></ul>
    <a href="/pricing">Want an account? Sign up free</a></nav></body></html>`;
  const root = `:root{--oklch-white:1 0 0;--oklch-link:0.535 0.1602 254.08;--oklch-ink-4:0.3209 0.0204 233.83;--oklch-ink:var(--oklch-ink-4);
    --color-white:oklch(var(--oklch-white));--color-link:oklch(var(--oklch-link));--color-ink:oklch(var(--oklch-ink));--font-family-graphik:'Graphik',sans-serif}`;
  const elements = `body{background:var(--color-white);color:var(--color-ink);font-family:var(--font-family-graphik)} a{color:var(--color-link)}`;

  it("fetches root/elements/main first", () => {
    const home = new URL("https://basecamp.com/");
    expect(stylesheetsToFetch(scanHtml(html, home), home)).toEqual([
      "https://basecamp.com/assets/css/root.css",
      "https://basecamp.com/assets/css/elements.css",
      "https://basecamp.com/assets/css/main.css",
    ]);
  });
  it("resolves 3-level var chains into oklch colors and picks real nav", () => {
    const b = brandOf("basecamp.com", html, [root, elements]);
    expect(b.colors).toEqual({ accent: "#146dc7", background: "#ffffff", text: "#29353c" });
    expect(b.fonts.body).toBe("Graphik");
    expect(b.nav.map((l) => l.label)).toEqual(["Pricing & trial", "Features"]);
  });
});

describe("mailchimp.com: everything in dropdowns / CTA-ish labels", () => {
  it("returns [] instead of teaser links", () => {
    const html = `<header><nav><ul><li><a href="/">Mailchimp Home</a></li>
      <li><button>Products</button><div class="dropdown"><a href="/whats-new/">See what’s new</a><a href="/integrations/">See 300+ Integrations</a></div></li>
      <li><a href="/switch-to-mailchimp/">Switch to Mailchimp</a></li><li><a href="/pricing/marketing/">Pricing</a></li></ul></nav></header>`;
    expect(brandOf("mailchimp.com", html).nav).toEqual([]);
  });
  it("label rules", () => {
    for (const l of ["See what’s new", "See 300+ Integrations", "See all resources", "Switch to Mailchimp", "My dashboard", "Get started", "Book a demo", "Contact sales", "- Open source", "Want an account? Sign up free", "Works with AI agents", "Creators & publishers hub page"])
      expect(isGoodNavLabel(l), l).toBe(false);
    for (const l of ["Pricing", "Features", "Pricing & trial", "Shop All", "Industry", "About us"]) expect(isGoodNavLabel(l), l).toBe(true);
  });
});

describe("plausible.io: Alpine x-show dropdowns and '- ' mobile labels", () => {
  it("skips hidden panels and junk, keeps top-level links", () => {
    const html = `<nav x-data="{}"><a href="/">Plausible logo</a>
      <div x-data="{open:false}"><button>Product</button><div x-show="open" style="display: none;"><ul><li><a href="/for-saas">SaaS</a></li><li><a href="/for-ecommerce">Ecommerce</a></li></ul></div></div>
      <a href="/docs">Docs</a><a href="/blog">Blog</a><a href="/sites">My dashboard</a>
      <div x-show="mobileNav"><a href="/simple-web-analytics">- Simple analytics dashboard</a><a href="/for-saas">- SaaS</a></div></nav>`;
    expect(brandOf("plausible.io", html).nav.map((l) => l.label)).toEqual(["Docs", "Blog"]);
  });
});

describe("allbirds.com: Shopify CDN CSS, Tailwind body classes, ALL CAPS", () => {
  const html = `<html><head><title>Allbirds: Comfortable, Sustainable Shoes &amp; Apparel</title>
    <link href="//cdn.shopify.com/s/files/1/t/4159/assets/theme.css" rel="stylesheet">
    <link href="https://www.allbirds.com/cdn/shopifycloud/portable-wallets/latest/accelerated-checkout-backwards-compat.css" rel="stylesheet"></head>
    <body class='bg-natural-white-60 min-h-full'><header><nav>
      <a href="/collections/bfcm-all">HOLIDAY SALE</a><a href="/collections/shop-all">Shop All</a><a href="/collections/leather">LEATHER ALTERNATIVES</a>
      <a class="rounded-full px-4 bg-brand" href="/collections/new">New</a></nav></header></body></html>`;
  const css = `@layer theme{:root,:host{--font-sans:"Geograph",system-ui,sans-serif;--color-natural-white-60:#ece9e2;--color-black:#212121;--color-brand:oklch(55% .15 150)}}
    @layer utilities{.bg-natural-white-60{background-color:var(--color-natural-white-60)}.bg-brand{background-color:var(--color-brand)}.rounded-full{border-radius:3.40282e38px}}
    html,:host{font-family:var(--font-sans)}`;

  it("fetches cross-origin https CDN CSS first", () => {
    const home = new URL("https://www.allbirds.com/");
    expect(stylesheetsToFetch(scanHtml(html, home), home)[0]).toBe("https://cdn.shopify.com/s/files/1/t/4159/assets/theme.css");
  });
  it("reads utility classes on body and CTA links; title-cases ALL CAPS", () => {
    const b = brandOf("www.allbirds.com", html, [css]);
    expect(b.colors.background).toBe("#ece9e2");
    expect(b.colors.accent).toBe("#05893e");
    expect(b.fonts.body).toBe("Geograph");
    expect(b.logoText).toBe("Allbirds");
    expect(b.nav.map((l) => l.label)).toEqual(["Holiday Sale", "Shop All", "Leather Alternatives", "New"]);
  });
  it("tidyLabel", () => {
    expect(tidyLabel("LEATHER ALTERNATIVES")).toBe("Leather Alternatives");
    expect(tidyLabel("FAQ")).toBe("FAQ");
    expect(tidyLabel("Holiday SALE")).toBe("Holiday SALE");
    expect(tidyLabel("NEW IN")).toBe("New In");
  });
  it("needs at least two good links", () => {
    expect(filterNavLinks([{ href: "/a", text: "Shop" }, { href: "/cart", text: "Cart" }], new URL("https://x.com/"))).toEqual([]);
  });
});

describe("ghost.org: og:site_name with tagline, InterVariable", () => {
  it("cleans site names", () => {
    expect(cleanSiteName("Ghost - The Professional Publishing Platform", "ghost.org")).toBe("Ghost");
    expect(cleanSiteName("Ghost: The best open source blog & newsletter platform", "ghost.org")).toBe("Ghost");
    expect(cleanSiteName("The Professional Publishing Platform | Acme Corp", "unrelated.io")).toBe("Acme Corp");
    expect(cleanSiteName("Bluebird Bakery and Coffee House", "bb.com")).toBe("Bluebird Bakery and");
    expect(cleanSiteName("Home", "x.com")).toBeNull();
  });
  it("normalizes variable-font aliases of known Google fonts only", () => {
    expect(normalizeFontName("InterVariable")).toBe("Inter");
    expect(normalizeFontName("Inter Var")).toBe("Inter");
    expect(normalizeFontName("InterDisplay")).toBe("Inter");
    expect(normalizeFontName("Roboto Flex VF")).toBe("Roboto Flex");
    expect(normalizeFontName("Playfair Display")).toBe("Playfair Display");
    expect(normalizeFontName("Graphik")).toBe("Graphik");
    expect(normalizeFontName("GraphikVariable")).toBe("GraphikVariable");
    expect(firstFontFamily(`"InterVariable", sans-serif`)).toBe("Inter");
  });
  it("end to end", () => {
    const html = `<head><meta property="og:site_name" content="Ghost - The Professional Publishing Platform"><meta name="theme-color" content="#15171A">
      <style>:root{--font-sans-serif:"InterVariable", sans-serif;--color-pink:#ff247d} body{font-family:var(--font-sans-serif)} .gh-btn{background:var(--color-pink)}</style></head>`;
    const b = brandOf("ghost.org", html);
    expect(b.logoText).toBe("Ghost");
    expect(b.fonts.body).toBe("Inter");
    expect(b.colors.accent).toBe("#ff247d");
  });
});


describe("header text wordmark (wasakph.com)", () => {
  const home = new URL("https://wasakph.com/");
  const html = `<html><head><link rel="apple-touch-icon" href="/apple-touch-icon.png"><title>wasakph.com — check the plate before you buy</title></head><body><header class="border-b"><div><a href="/" class="font-bold">wasakph<span class="text-accent">.com</span></a><nav><a href="/tala">Browse</a><a href="/blog">Blog</a></nav></div></header><main></main></body></html>`;
  it("uses the home link text, not the app icon", async () => {
    const d = scanHtml(html, home);
    expect(headerWordmark(d.anchors, home)).toBe("wasakph.com");
    const b = await detectBrand({} as Env, home, html);
    expect(b?.logoUrl).toBeNull();
    expect(b?.logoText).toBe("wasakph.com");
  });
  it("ignores a generic Home link", () => {
    const d = scanHtml(`<header><a href="/">Home</a></header>`, home);
    expect(headerWordmark(d.anchors, home)).toBeNull();
  });
});

describe("language switchers are not nav links", () => {
  const home = new URL("https://wasakph.com/");
  it("drops /set-lang and language-name links", () => {
    const nav = filterNavLinks(
      [
        { href: "/tala", text: "Browse" },
        { href: "/nakita-ko", text: "Report a car" },
        { href: "/set-lang?l=fil&to=%2F", text: "Filipino" },
        { href: "/es/", text: "Español" },
      ],
      home,
      6,
    );
    expect(nav.map((l) => l.label)).toEqual(["Browse", "Report a car"]);
  });
});

describe("layout style on the distilled fixtures", () => {
  it("allbirds: Shopify CDN + collections → store", () => {
    const html = `<html><head><title>Allbirds</title><link href="//cdn.shopify.com/s/files/1/t/4159/assets/theme.css" rel="stylesheet"></head>
      <body class='bg-natural-white-60'><header><nav><a href="/">Allbirds</a><a href="/collections/shop-all">Shop All</a><a href="/collections/men">Men</a><a href="/cart" aria-label="View Cart">Cart</a></nav></header>
      <main><a href="/products/tree-runner">Tree Runner $98</a><a href="/products/wool-lounger">Wool Lounger $105</a></main></body></html>`;
    expect(brandOf("www.allbirds.com", html).style?.siteKind).toBe("store");
  });
  it("basecamp: pricing + sign up + sign-in on another host → saas", () => {
    const html = `<html><body><nav><a href="/">Basecamp</a><a href="https://launchpad.37signals.com/signin">Have an account? Sign in</a><a href="/pricing">Want an account? Sign up free</a></nav>
      <nav aria-label="Site navigation"><a href="/pricing">Pricing &amp; trial</a><a href="/features">Features</a><a href="/integrations">Integrations</a></nav><main><h1>Wrangle your work</h1></main></body></html>`;
    expect(brandOf("basecamp.com", html).style?.siteKind).toBe("saas");
  });
});

// wasakph.com (Astro + Tailwind v4): light header with a bottom border, logo left, content max-w-3xl (768px).
// siteKind: the homepage lists user-submitted car reports in <article> cards, but there is no <time>, no byline,
// no RSS link, no post-like /blog/* links and og:type is "website": one weak publication signal, nothing else.
// Not a clear win → "other" (a plate-search registry is not a publication).
describe("wasakph.com layout style", () => {
  const html = `<!DOCTYPE html><html lang="en"><head><meta name="theme-color" content="#b91c1c"><title>wasakph.com — check the plate before you buy</title>
    <meta property="og:type" content="website"><link rel="stylesheet" href="/_astro/Base.C5R4GkWZ.css"></head>
    <body class="min-h-dvh flex flex-col"><header class="border-b border-neutral-200"><div class="mx-auto max-w-3xl px-4 py-2 sm:py-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
    <a href="/" class="font-bold tracking-tight text-lg leading-none">wasakph<span class="text-accent">.com</span></a>
    <nav class="text-sm flex items-center gap-3 sm:gap-4 overflow-x-auto whitespace-nowrap -mx-1 px-1"><a href="/tala" class="hover:text-accent">Browse</a><a href="/nakita-ko" class="hover:text-accent">Report a car</a>
    <a href="/paano" class="hover:text-accent">How this works</a><a href="/blog" class="hover:text-accent">Blog</a>
    <a href="/set-lang?l=fil&amp;to=%2F" class="border border-neutral-300 rounded px-2 py-0.5 text-xs font-semibold hover:bg-neutral-50 shrink-0">Filipino</a></nav></div></header>
    <main class="flex-1 mx-auto w-full max-w-3xl px-4 py-6"><section class="py-8 text-center space-y-4"><h1 class="text-4xl font-bold tracking-tight sm:text-5xl">Check the plate before you buy the car.</h1>
    <p class="text-neutral-700 max-w-prose mx-auto">People post cars they've seen wrecked, flooded, or torched. Search by plate number.</p>
    <form action="/plaka" method="get" class="max-w-md mx-auto flex gap-2"><input type="text" name="q" class="flex-1 border border-neutral-300 rounded px-4 py-3">
    <button type="submit" class="bg-accent text-white font-semibold px-5 py-3 rounded hover:opacity-90">Search</button></form></section>
    <section class="pt-6 border-t border-neutral-200"><h2 class="font-semibold mb-4">Recently reported</h2><div class="grid gap-4">
    ${[1, 2, 3, 4].map((i) => `<article class="border border-neutral-200 rounded-lg overflow-hidden"><a href="/report/${i}" class="block"><img src="/img/posts/${i}.jpg" alt="Other" class="w-full h-48 sm:h-52 object-cover"></a>
      <div class="p-4 space-y-2"><h2 class="font-semibold">Other</h2><span class="text-sm text-neutral-500">December ${i}, 2026</span><a href="/report/${i}" class="text-accent underline">See full report</a></div></article>`).join("")}
    </div></section></main></body></html>`;
  const css = `@layer theme{:root,:host{--font-sans:ui-sans-serif,system-ui,sans-serif;--color-neutral-200:oklch(92.2% 0 0);--color-white:#fff;--spacing:.25rem;--container-md:28rem;--container-3xl:48rem;
    --font-weight-semibold:600;--font-weight-bold:700;--tracking-tight:-.025em;--radius-lg:.5rem;--color-accent:#b91c1c}}
    @layer base{*,:after,:before,::backdrop{box-sizing:border-box;border:0 solid;margin:0;padding:0}html,:host{-webkit-text-size-adjust:100%;line-height:1.5;font-family:var(--font-sans)}
    h1,h2,h3,h4,h5,h6{font-size:inherit;font-weight:inherit}img{display:block;max-width:100%}button{background-color:#0000;border-radius:0}body{color:#111;background:#fff}}
    @layer utilities{.mx-auto{margin-inline:auto}.flex{display:flex}.grid{display:grid}.max-w-3xl{max-width:var(--container-3xl)}.max-w-md{max-width:var(--container-md)}.max-w-prose{max-width:65ch}
    .flex-col{flex-direction:column}.rounded{border-radius:.25rem}.rounded-lg{border-radius:var(--radius-lg)}.border{border-style:var(--tw-border-style);border-width:1px}
    .border-b{border-bottom-style:var(--tw-border-style);border-bottom-width:1px}.border-neutral-200{border-color:var(--color-neutral-200)}.bg-accent{background-color:var(--color-accent)}
    .py-2{padding-block:calc(var(--spacing) * 2)}.py-6{padding-block:calc(var(--spacing) * 6)}.py-8{padding-block:calc(var(--spacing) * 8)}.pt-6{padding-top:calc(var(--spacing) * 6)}
    .font-bold{--tw-font-weight:var(--font-weight-bold);font-weight:var(--font-weight-bold)}.font-semibold{--tw-font-weight:var(--font-weight-semibold);font-weight:var(--font-weight-semibold)}
    .tracking-tight{--tw-tracking:var(--tracking-tight);letter-spacing:var(--tracking-tight)}.text-center{text-align:center}.overflow-hidden{overflow:hidden}
    @media (width>=40rem){.sm\\:flex-row{flex-direction:row}.sm\\:items-center{align-items:center}.sm\\:justify-between{justify-content:space-between}.sm\\:py-3{padding-block:calc(var(--spacing) * 3)}}}`;

  it("detects the layout", () => {
    const b = brandOf("wasakph.com", html, [css]);
    expect(b.colors.accent).toBe("#b91c1c");
    expect(b.style).toEqual({
      header: { tone: "light", background: null, logoPosition: "left" },
      buttons: { variant: "filled" },
      headings: { weight: 700, uppercase: false, letterSpacingEm: -0.025 },
      pageWidthPx: 768,
      density: "comfortable",
      images: { radius: "soft", shadow: false },
      siteKind: "other",
    });
  });
});
