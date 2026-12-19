// Layout/style detection (brand.style): header, buttons, headings, page width, density, images, site kind.
import { describe, expect, it } from "vitest";
import type { DetectedStyle } from "../../shared/theme";
import { buildBrand, scanHtml } from "../../server/crawl/brand/detect";
import { buildTree, desktopMedia, parseSelector, selectorMatches, toPx } from "../../server/crawl/brand/dom";
import { pickKind } from "../../server/crawl/brand/sitekind";
import { sanitizeSnapshot } from "../../server/crawl/brand/snapshot";
import { applySnapshot, classifyButton, classifyHeaderBg, EMPTY_STYLE, letterSpacingEm, radiusBucketOf, utilityDecls } from "../../server/crawl/brand/style";

const styleOf = (html: string, css: string[] = [], host = "acme.com"): DetectedStyle => {
  const home = new URL(`https://${host}/`);
  return buildBrand({ home, doc: scanHtml(html, home), css, now: 1 })!.style!;
};
const page = (body: string, head = "") => `<html><head><title>Acme</title>${head}</head><body>${body}</body></html>`;

describe("helpers", () => {
  it("toPx handles units, calc, min/max/clamp and rejects relative values", () => {
    expect(toPx("12px")).toBe(12);
    expect(toPx("2rem")).toBe(32);
    expect(toPx("2rem", 16, 10)).toBe(20);
    expect(toPx("calc(.25rem * 8)")).toBe(32);
    expect(toPx("calc(infinity * 1px)")).toBe(Infinity);
    expect(toPx("min(100% - 2rem, 1100px)")).toBe(1100);
    expect(toPx("clamp(1rem, 5vw, 3rem)")).toBe(48);
    expect(toPx("65ch")).toBeCloseTo(720, 0);
    expect(toPx("50%")).toBeNull();
    expect(toPx("1.5")).toBeNull();
    expect(toPx("0")).toBe(0);
  });
  it("desktopMedia keeps min-width/range queries up to 1440px, drops mobile/dark/print", () => {
    expect(desktopMedia("")).toBe(true);
    expect(desktopMedia("(min-width: 768px)")).toBe(true);
    expect(desktopMedia("(width>=64rem)")).toBe(true);
    expect(desktopMedia("(width>=96rem)")).toBe(false);
    expect(desktopMedia("(max-width: 767px)")).toBe(false);
    expect(desktopMedia("(width<48rem)")).toBe(false);
    expect(desktopMedia("(prefers-color-scheme: dark)")).toBe(false);
    expect(desktopMedia("print")).toBe(false);
  });
  it("selector matching: classes (escaped), attributes, descendant and child combinators", () => {
    const tree = buildTree(`<body><header class="site-header"><div class="md:max-w-3xl"><a class="btn btn-primary" href="/x">Go</a></div></header></body>`);
    const a = tree.all.find((e) => e.tag === "a")!;
    const div = tree.all.find((e) => e.tag === "div")!;
    const m = (s: string, el = a) => selectorMatches(el, parseSelector(s)!);
    expect(m(".btn.btn-primary")).toBe(true);
    expect(m("header .btn")).toBe(true);
    expect(m(".site-header > .btn")).toBe(false);
    expect(m(".site-header > div > a")).toBe(true);
    expect(m('a[class*="btn"]')).toBe(true);
    expect(m('a[href^="/x"]')).toBe(true);
    expect(m(String.raw`.md\:max-w-3xl`, div)).toBe(true);
    expect(parseSelector(".btn:hover")).toBeNull();
    expect(parseSelector(".a + .b")).toBeNull();
  });
  it("utilityDecls maps Tailwind names, later breakpoints win, 2xl/hover ignored", () => {
    const d = utilityDecls(["max-w-3xl", "lg:max-w-5xl", "2xl:max-w-7xl", "font-semibold", "tracking-tight", "uppercase", "rounded-full", "py-20", "hover:bg-white"]);
    expect(d.get("max-width")).toBe("1024px");
    expect(d.get("font-weight")).toBe("600");
    expect(d.get("letter-spacing")).toBe("-0.025em");
    expect(d.get("text-transform")).toBe("uppercase");
    expect(d.get("border-radius")).toBe("9999px");
    expect(d.get("padding-top")).toBe("80px");
    expect(d.has("background-color")).toBe(false);
  });
  it("classifyHeaderBg", () => {
    expect(classifyHeaderBg("#ffffff", "#ffffff", "#e63946")).toEqual({ tone: "light", background: null });
    expect(classifyHeaderBg("#fafafa", "#ffffff", null)).toEqual({ tone: "light", background: null });
    expect(classifyHeaderBg("#f1ede4", "#ffffff", null)).toEqual({ tone: "light", background: "#f1ede4" });
    expect(classifyHeaderBg("#111827", "#ffffff", "#e63946")).toEqual({ tone: "dark", background: "#111827" });
    expect(classifyHeaderBg("#e63946", "#ffffff", "#e63946")).toEqual({ tone: "brand", background: "#e63946" });
    expect(classifyHeaderBg("transparent", "#ffffff", null)).toEqual({ tone: "light", background: null });
    expect(classifyHeaderBg(null, "#ffffff", null)).toEqual({ tone: null, background: null });
  });
  it("classifyButton / letterSpacingEm / radiusBucketOf", () => {
    expect(classifyButton(new Map([["background", "#e63946"], ["border-radius", "999px"]]))).toBe("pill");
    expect(classifyButton(new Map([["background", "#e63946"], ["border-radius", "50%"]]))).toBe("pill");
    expect(classifyButton(new Map([["background", "#e63946"], ["border-radius", "22px"], ["height", "44px"]]))).toBe("pill");
    expect(classifyButton(new Map([["background", "#e63946"], ["border-radius", "8px"], ["height", "44px"]]))).toBe("filled");
    expect(classifyButton(new Map([["background", "transparent"], ["border", "2px solid #111"]]))).toBe("outline");
    expect(classifyButton(new Map([["background", "transparent"], ["border", "1px solid transparent"]]))).toBeNull();
    expect(letterSpacingEm("0.05em")).toBe(0.05);
    expect(letterSpacingEm("2px", 40)).toBe(0.05);
    expect(letterSpacingEm("-1px")).toBe(-0.062);
    expect(letterSpacingEm("normal")).toBe(0);
    expect(radiusBucketOf("calc(infinity * 1px)")).toBe("round");
    expect(radiusBucketOf("0.5rem")).toBe("soft");
  });
  it("pickKind needs a 2-point lead", () => {
    expect(pickKind({ store: 5, saas: 2, publication: 0, local: 0, portfolio: 0 })).toBe("store");
    expect(pickKind({ store: 3, saas: 2, publication: 0, local: 0, portfolio: 0 })).toBe("other");
    expect(pickKind({ store: 1, saas: 0, publication: 0, local: 0, portfolio: 0 })).toBe("other");
  });
});

describe("header", () => {
  it("centred logo: middle of a 3-part flex row", () => {
    const html = page(`<header class="site-header"><nav class="nav-left"><a href="/shop">Shop</a><a href="/about">About</a></nav>
      <a href="/" class="logo"><img src="/logo.svg" alt="Acme"></a><nav class="nav-right"><a href="/account">Account</a><a href="/cart">Cart</a></nav></header>`);
    expect(styleOf(html, [`.site-header{display:flex;justify-content:space-between;align-items:center}`]).header.logoPosition).toBe("center");
  });
  it("centred logo: class hint and stacked text-align:center header", () => {
    expect(styleOf(page(`<header class="header header--centered"><a href="/">Acme</a><nav><a href="/a">A</a><a href="/b">B</a></nav></header>`)).header.logoPosition).toBe("center");
    const stacked = page(`<header><div class="brand-row"><a href="/"><img src="/l.png" alt="logo"></a></div><nav><a href="/a">A</a><a href="/b">B</a></nav></header>`);
    expect(styleOf(stacked, [`header{text-align:center}`]).header.logoPosition).toBe("center");
  });
  it("left logo, ignoring skip links and mobile-only toggles; pinned absolute-left logo stays left", () => {
    const html = page(`<header class="flex justify-between"><a class="sr-only" href="#main">Skip to content</a><button class="lg:hidden">Menu</button>
      <a href="/" class="font-bold">Acme</a><nav class="hidden lg:flex"><a href="/a">Docs</a><a href="/b">Blog</a></nav><a class="btn" href="/signup">Sign up</a></header>`);
    expect(styleOf(html).header.logoPosition).toBe("left");
    const pinned = page(`<header><nav class="row"><div class="pin"><a href="/"><img src="/l.svg" alt="logo"></a></div><div class="links"><a href="/a">A</a><a href="/b">B</a></div><div class="cta"><a href="/c">Login</a></div></nav></header>`);
    expect(styleOf(pinned, [`.row{display:flex;justify-content:center}.pin{position:absolute;left:0}`]).header.logoPosition).toBe("left");
  });
  it("dark header", () => {
    const s = styleOf(page(`<header class="site-header"><a href="/">Acme</a></header><main><p>Hi</p></main>`), [`body{background:#fff}.site-header{background-color:#111827}`]);
    expect(s.header).toMatchObject({ tone: "dark", background: "#111827" });
  });
  it("brand-colour header (bar colour on the single inner wrapper)", () => {
    const s = styleOf(page(`<header><div class="bar"><a href="/">Acme</a><nav><a href="/a">A</a><a href="/b">B</a></nav></div></header><main><a class="btn-primary" href="/go">Go</a></main>`), [
      `:root{--brand:#e63946} body{background:#ffffff} .bar{background:var(--brand)} .btn-primary{background:var(--brand)}`,
    ]);
    expect(s.header).toMatchObject({ tone: "brand", background: "#e63946" });
  });
  it("light header with no background; transparent overlay header is unknown", () => {
    expect(styleOf(page(`<header class="border-b"><a href="/">Acme</a></header>`), [`body{background:#fff}.border-b{border-bottom-width:1px}`]).header).toMatchObject({ tone: "light", background: null });
    expect(styleOf(page(`<header class="hero-nav"><a href="/">Acme</a></header>`), [`.hero-nav{position:absolute;top:0}`]).header.tone).toBeNull();
    // No CSS at all and no colour: unsure.
    expect(styleOf(page(`<header><a href="/">Acme</a></header>`)).header.tone).toBeNull();
  });
});

describe("buttons", () => {
  it("outline", () => {
    expect(styleOf(page(`<main><a class="btn btn-primary" href="/x">Start now</a></main>`), [`.btn-primary{background:transparent;border:2px solid #222;border-radius:4px}`]).buttons.variant).toBe("outline");
  });
  it("pill (CSS and Tailwind utilities without CSS)", () => {
    expect(styleOf(page(`<main><button type="submit" class="cta">Subscribe</button></main>`), [`.cta{background:#e63946;border-radius:999px}`]).buttons.variant).toBe("pill");
    expect(styleOf(page(`<main><a class="bg-blue-600 text-white rounded-full px-5 py-2" href="/signup">Get started</a></main>`)).buttons.variant).toBe("pill");
  });
  it("filled", () => {
    expect(styleOf(page(`<main><a class="button" href="/x">Buy</a><button>Send</button></main>`), [`.button,button{background-color:#0a7;border-radius:6px}`]).buttons.variant).toBe("filled");
  });
  it("icon-only / menu buttons don't vote", () => {
    expect(styleOf(page(`<header><button class="menu-toggle"><svg></svg></button></header>`), [`button{border-radius:999px;background:#000}`]).buttons.variant).toBeNull();
  });
});

describe("headings", () => {
  it("uppercase tracked headings via CSS", () => {
    const s = styleOf(page(`<main><h1>Big news</h1></main>`), [`h1{font-weight:800;text-transform:uppercase;letter-spacing:.1em}`]);
    expect(s.headings).toEqual({ weight: 800, uppercase: true, letterSpacingEm: 0.1 });
  });
  it("px letter-spacing divided by font size; bold keyword", () => {
    const s = styleOf(page(`<main><h1 class="title">Hello</h1></main>`), [`.title{font-weight:bold;font-size:40px;letter-spacing:2px}`]);
    expect(s.headings).toEqual({ weight: 700, uppercase: false, letterSpacingEm: 0.05 });
  });
  it("Tailwind classes on the first h1", () => {
    const s = styleOf(page(`<main><h1 class="text-5xl font-black uppercase tracking-widest">Loud</h1></main>`));
    expect(s.headings).toEqual({ weight: 900, uppercase: true, letterSpacingEm: 0.1 });
  });
  it("font-weight: inherit (Tailwind preflight) resolves to the body weight", () => {
    const s = styleOf(page(`<main><h1 class="text-4xl">Quiet</h1></main>`), [`h1,h2{font-size:inherit;font-weight:inherit}`]);
    expect(s.headings.weight).toBe(400);
  });
  it("small eyebrow h2 doesn't stand in for headings", () => {
    const s = styleOf(page(`<main><h2 class="text-xs uppercase tracking-widest">Features</h2></main>`));
    expect(s.headings).toEqual({ weight: null, uppercase: null, letterSpacingEm: null });
  });
});

describe("page width", () => {
  it("max-w-* utilities (no CSS needed)", () => {
    expect(styleOf(page(`<main class="mx-auto max-w-3xl px-4"><p>${"text ".repeat(100)}</p></main>`)).pageWidthPx).toBe(768);
    expect(styleOf(page(`<section><div class="max-w-7xl mx-auto"><p>a</p></div></section><section><div class="max-w-7xl mx-auto"><p>b</p></div></section>`)).pageWidthPx).toBe(1280);
  });
  it("Bootstrap-like container: desktop breakpoint wins; most common width", () => {
    const css = `.container{max-width:540px}@media (min-width:1200px){.container{max-width:1140px}}@media (min-width:1400px){.container{max-width:1320px}}.narrow{max-width:720px}`;
    const html = page(`<section><div class="container">a</div></section><section><div class="container">b</div></section><section><div class="narrow">c</div></section>`);
    expect(styleOf(html, [css]).pageWidthPx).toBe(1320);
  });
  it("min()/clamp, 10px rems and the 600–1600 clamp", () => {
    expect(styleOf(page(`<main class="wrap"><p>${"x ".repeat(300)}</p></main>`), [`.wrap{max-width:min(100% - 2rem, 1100px)}`]).pageWidthPx).toBe(1100);
    expect(styleOf(page(`<main class="wrap"><p>${"x ".repeat(300)}</p></main>`), [`html{font-size:62.5%}.wrap{max-width:120rem}`]).pageWidthPx).toBe(1200);
    expect(styleOf(page(`<main class="wrap"><p>${"x ".repeat(300)}</p></main>`), [`.wrap{max-width:2400px}`]).pageWidthPx).toBe(1600);
  });
  it("one narrow text block on a full-bleed page → null; modals ignored", () => {
    const html = page(`<section class="hero"><p>${"x ".repeat(400)}</p></section><section><div class="max-w-4xl mx-auto"><p>short</p></div></section><div class="modal"><div class="max-w-2xl">Join</div></div>`);
    expect(styleOf(html).pageWidthPx).toBeNull();
  });
});

describe("density", () => {
  it("airy: py-20+ sections", () => {
    expect(styleOf(page(`<section class="py-24">a</section><section class="py-20">b</section><section class="py-32">c</section>`)).density).toBe("airy");
  });
  it("compact: small paddings and tight line-height", () => {
    expect(styleOf(page(`<section>a</section><section>b</section>`), [`body{line-height:1.3}section{padding:12px 0}`]).density).toBe("compact");
  });
  it("comfortable otherwise; null without evidence", () => {
    expect(styleOf(page(`<section class="py-8">a</section><section class="py-12">b</section>`), [`html{line-height:1.5}`]).density).toBe("comfortable");
    expect(styleOf(page(`<div>plain</div>`)).density).toBeNull();
  });
});

describe("images", () => {
  it("rounded cards with shadows (CSS)", () => {
    const html = page(`<main><div class="card"><img src="/a.jpg" alt="A"></div><div class="card"><img src="/b.jpg" alt="B"></div></main>`);
    expect(styleOf(html, [`.card{border-radius:16px;box-shadow:0 4px 12px rgba(0,0,0,.12);overflow:hidden}`]).images).toEqual({ radius: "round", shadow: true });
  });
  it("Tailwind rounded-lg + shadow-md on images", () => {
    expect(styleOf(page(`<main><img class="rounded-lg shadow-md" src="/a.jpg"><img class="rounded-lg shadow-md" src="/b.jpg"></main>`)).images).toEqual({ radius: "soft", shadow: true });
  });
  it("plain images with CSS present → square, no shadow; Tailwind zero shadow layers don't count", () => {
    expect(styleOf(page(`<main><img src="/a.jpg"><img src="/b.jpg"></main>`), [`img{max-width:100%}`]).images).toEqual({ radius: "square", shadow: false });
    expect(styleOf(page(`<main><img class="x" src="/a.jpg"></main>`), [`.x{box-shadow:0 0 #0000, 0 0 #0000}`]).images.shadow).toBe(false);
  });
  it("logos and icons are not content images", () => {
    expect(styleOf(page(`<header><img src="/logo.png" class="rounded-full"></header><main><img src="/icon-check.svg" width="24" height="24"></main>`)).images).toEqual({ radius: null, shadow: null });
  });
});

describe("siteKind", () => {
  it("Shopify-like store", () => {
    const html = page(
      `<header><a href="/">Shoe Co</a><nav><a href="/collections/men">Men</a><a href="/collections/women">Women</a></nav><a href="/cart" aria-label="Cart">Bag</a></header>
       <main><div class="shopify-section"><a href="/products/runner">Runner $98.00</a><a href="/products/lounger">Lounger $105.00</a><a href="/products/sock">Sock $14.00</a><a href="/products/tee">Tee $38.00</a>
       <button>Add to cart</button></div></main>`,
      `<link rel="stylesheet" href="//cdn.shopify.com/s/files/1/theme.css">`,
    );
    expect(styleOf(html).siteKind).toBe("store");
  });
  it("saas", () => {
    const html = page(`<header><a href="/">Tool</a><nav><a href="/features">Features</a><a href="/pricing">Pricing</a><a href="/docs">Docs</a></nav>
      <a href="https://app.tool.io/login">Log in</a><a class="btn" href="/signup">Start free trial</a></header><main><h1>Ship faster</h1><p>No credit card required.</p></main>`, "", );
    expect(styleOf(html, [], "tool.io").siteKind).toBe("saas");
  });
  it("publication", () => {
    const posts = [1, 2, 3, 4].map((i) => `<article><h2><a href="/blog/post-${i}">Post ${i}</a></h2><time datetime="2026-01-0${i}">Jan ${i}</time><span class="byline">By Ann</span></article>`).join("");
    const html = page(`<main>${posts}</main>`, `<link rel="alternate" type="application/rss+xml" href="/feed.xml">`);
    expect(styleOf(html).siteKind).toBe("publication");
  });
  it("local business with LocalBusiness JSON-LD", () => {
    const ld = JSON.stringify({ "@context": "https://schema.org", "@type": "Restaurant", name: "Luigi's", address: { "@type": "PostalAddress", streetAddress: "1 Main St" }, openingHours: "Mo-Su 11:00-22:00" });
    const html = page(`<header><a href="/">Luigi's</a></header><main><a href="tel:+15551234">Call us</a><a href="/reserve">Book a table</a>
      <iframe src="https://www.google.com/maps/embed?pb=1"></iframe></main>`, `<script type="application/ld+json">${ld}</script>`);
    expect(styleOf(html).siteKind).toBe("local");
  });
  it("portfolio", () => {
    const imgs = Array.from({ length: 10 }, (_, i) => `<a href="/work/p${i}"><img src="/p${i}.jpg"></a>`).join("");
    const html = page(`<header><a href="/">Jane Doe</a><nav><a href="/work">Work</a><a href="/about">About</a><a href="/contact">Contact</a></nav></header><main>${imgs}</main>`);
    expect(styleOf(html).siteKind).toBe("portfolio");
  });
  it("other (no clear winner) and null for an empty page", () => {
    expect(styleOf(page(`<header><a href="/">Club</a></header><main><h1>Welcome to our club</h1><p>We meet on Fridays.</p></main>`)).siteKind).toBe("other");
    expect(styleOf("").siteKind).toBeNull();
  });
});

describe("browser snapshot", () => {
  it("sanitizes untrusted style values", () => {
    const s = sanitizeSnapshot({ bodyBg: "rgb(255, 255, 255)", nav: [], html: null, style: { headerBg: "rgb(17, 24, 39)", logoCentered: "yes", containerWidth: 1200.4, buttonHeight: -3, h1Weight: 700 } });
    expect(s?.style).toMatchObject({ headerBg: "rgb(17, 24, 39)", logoCentered: null, containerWidth: 1200, buttonHeight: null, h1Weight: null });
    expect(sanitizeSnapshot({ nav: [] })?.style).toBeNull();
  });
  it("snapshot values override static guesses", () => {
    const style: DetectedStyle = structuredClone(EMPTY_STYLE);
    style.header.logoPosition = "left";
    style.pageWidthPx = 768;
    applySnapshot(
      style,
      {
        headerBg: "rgb(17, 24, 39)",
        headerOverlay: false,
        logoCentered: true,
        logoFirst: false,
        h1Weight: "800",
        h1Transform: "uppercase",
        h1LetterSpacing: "-0.96px",
        h1FontSize: "48px",
        containerWidth: 1184,
        buttonBg: "rgba(0, 0, 0, 0)",
        buttonBorder: "2px solid rgb(0, 0, 0)",
        buttonRadius: "6px",
        buttonHeight: 44,
        imgRadius: "16px",
        imgShadow: "rgba(0, 0, 0, 0.1) 0px 4px 6px -1px",
      },
      "#e63946",
      "#ffffff",
    );
    expect(style).toEqual({
      header: { tone: "dark", background: "#111827", logoPosition: "center" },
      buttons: { variant: "outline" },
      headings: { weight: 800, uppercase: true, letterSpacingEm: -0.02 },
      pageWidthPx: 1184,
      density: null,
      images: { radius: "round", shadow: true },
      siteKind: null,
    });
  });
  it("buildBrand uses rendered.style", () => {
    const home = new URL("https://acme.com/");
    const rendered = sanitizeSnapshot({ bodyBg: "rgb(255, 255, 255)", nav: [], html: null, style: { headerBg: "rgb(230, 57, 70)", containerWidth: 1000 } })!;
    const b = buildBrand({ home, doc: scanHtml(page(`<header><a href="/">Acme</a></header>`, `<meta name="theme-color" content="#e63946">`), home), css: [], rendered, now: 1 })!;
    expect(b.style?.header).toMatchObject({ tone: "brand", background: "#e63946" });
    expect(b.style?.pageWidthPx).toBe(1000);
  });
});
