import { describe, expect, it } from "vitest";
import { firstColorInValue, isAccentCandidate, normalizeColor, parseColor } from "../../server/crawl/brand/color";
import { collectCustomProps, isButtonSelector, isLinkSelector, parseCss, resolveVars } from "../../server/crawl/brand/css";
import { buildBrand, pickAccent, scanHtml, stylesheetsToFetch } from "../../server/crawl/brand/detect";
import { filterFooterLinks, filterLinks, pickStylesheets, resolveImageUrl } from "../../server/crawl/brand/links";
import { sanitizeSnapshot } from "../../server/crawl/brand/snapshot";
import {
  domainLabel,
  firstFontFamily,
  isSafeSvg,
  logoTextFromTitle,
  parseGoogleFontsFamilies,
  radiusBucket,
  svgToDataUri,
} from "../../server/crawl/brand/text";

const home = new URL("https://www.acme.com/");

describe("color parsing", () => {
  it("parses hex in 3/4/6/8 digit forms", () => {
    expect(normalizeColor("#f00")).toBe("#ff0000");
    expect(normalizeColor("#F00F")).toBe("#ff0000");
    expect(normalizeColor("#1A2b3C")).toBe("#1a2b3c");
    expect(normalizeColor("#1a2b3cff")).toBe("#1a2b3c");
    expect(parseColor("#1a2b3c80")?.a).toBeCloseTo(0.5, 1);
    expect(normalizeColor("#12345")).toBeNull();
    expect(normalizeColor("#ggg")).toBeNull();
  });
  it("parses rgb()/rgba() in comma and space syntax", () => {
    expect(normalizeColor("rgb(255, 0, 0)")).toBe("#ff0000");
    expect(normalizeColor("rgba(0,128,255,0.9)")).toBe("#0080ff");
    expect(normalizeColor("rgb(0 128 255 / 90%)")).toBe("#0080ff");
    expect(normalizeColor("rgb(100%, 0%, 0%)")).toBe("#ff0000");
    expect(normalizeColor("rgba(0, 0, 0, 0)")).toBeNull(); // transparent
    expect(normalizeColor("rgba(255,0,0,.2)")).toBeNull();
  });
  it("parses hsl()/hsla()", () => {
    expect(normalizeColor("hsl(0, 100%, 50%)")).toBe("#ff0000");
    expect(normalizeColor("hsl(120deg 100% 25%)")).toBe("#008000");
    expect(normalizeColor("hsla(240, 100%, 50%, 1)")).toBe("#0000ff");
    expect(normalizeColor("hsl(0.5turn 100% 50%)")).toBe("#00ffff");
  });
  it("parses named colors and ignores currentColor/inherit", () => {
    expect(normalizeColor("RebeccaPurple")).toBe("#663399");
    expect(normalizeColor("white")).toBe("#ffffff");
    expect(normalizeColor("transparent")).toBeNull();
    expect(normalizeColor("currentColor")).toBeNull();
    expect(normalizeColor("inherit")).toBeNull();
  });
  it("parses bare design-token channels when loose", () => {
    expect(normalizeColor("0 100% 50%", true)).toBe("#ff0000");
    expect(normalizeColor("59 130 246", true)).toBe("#3b82f6");
    expect(normalizeColor("59 130 246")).toBeNull();
  });
  it("takes the first solid color from shorthands and gradients", () => {
    expect(firstColorInValue("url(/img/bg#abc.png) no-repeat center #ff6600")).toBe("#ff6600");
    expect(firstColorInValue("linear-gradient(90deg, #e91e63 0%, rgba(0,0,0,.5) 100%)")).toBe("#e91e63");
    expect(firstColorInValue("none")).toBeNull();
    expect(firstColorInValue("currentColor")).toBeNull();
  });
  it("rejects greys, near-white and near-black as accent", () => {
    for (const c of ["#ffffff", "#000000", "#808080", "#f5f5f5", "#1a1a1a", "#fafbff", "#333336"]) expect(isAccentCandidate(c)).toBe(false);
    for (const c of ["#ff0000", "#0d6efd", "#e91e63", "#0a1f44", "#16a34a"]) expect(isAccentCandidate(c)).toBe(true);
    expect(isAccentCandidate(null)).toBe(false);
  });
});

describe("CSS scanning and var resolution", () => {
  const css = `
    /* comment { not a rule } */
    @import url("https://fonts.googleapis.com/css2?family=Inter&display=swap");
    :root { --brand: #e91e63; --primary: var(--brand); --chain: var(--primary); --fallback: var(--missing, #00ff00); }
    @media (prefers-color-scheme: dark) { :root { --brand: #111111; } }
    @font-face { font-family: X; src: url(x.woff2); }
    @media (min-width: 600px) { .btn-primary { background: var(--primary); border-radius: 6px; } }
    .x { background: url("data:image/svg+xml;utf8,<svg>;</svg>"); color: red }
  `;
  const parsed = parseCss(css);
  it("parses rules, media blocks and imports", () => {
    expect(parsed.imports).toEqual(["https://fonts.googleapis.com/css2?family=Inter&display=swap"]);
    const btn = parsed.rules.find((r) => r.selectors[0] === ".btn-primary");
    expect(btn?.media).toBe("(min-width: 600px)");
    expect(btn?.decls).toEqual([
      ["background", "var(--primary)"],
      ["border-radius", "6px"],
    ]);
    const x = parsed.rules.find((r) => r.selectors[0] === ".x");
    expect(x?.decls.map((d) => d[0])).toEqual(["background", "color"]);
    expect(parsed.rules.some((r) => r.selectors.includes("@font-face"))).toBe(false);
  });
  it("collects light custom props and resolves var() chains and fallbacks", () => {
    const vars = collectCustomProps(parsed.rules.filter((r) => !/dark/.test(r.media)));
    expect(vars.get("--brand")).toBe("#e91e63");
    expect(resolveVars("var(--primary)", vars)).toBe("#e91e63");
    expect(resolveVars("var(--chain)", vars)).toBe("#e91e63");
    expect(resolveVars("var(--fallback)", vars)).toBe("#00ff00");
    expect(resolveVars("var(--nope)", vars)).toBe("");
    expect(resolveVars("hsl(var(--h, 0) 100% 50%)", vars)).toBe("hsl(0 100% 50%)");
    expect(resolveVars("1px solid var(--brand)", vars)).toBe("1px solid #e91e63");
  });
  it("classifies button and link selectors", () => {
    expect(isButtonSelector("button")).toBe(true);
    expect(isButtonSelector(".btn")).toBe(true);
    expect(isButtonSelector("a.btn-primary")).toBe(true);
    expect(isButtonSelector(".hero .cta-button")).toBe(true);
    expect(isButtonSelector('[class*="button"]')).toBe(true);
    expect(isButtonSelector("button:hover")).toBe(false);
    expect(isButtonSelector(".btn-outline-primary")).toBe(false);
    expect(isButtonSelector(".buttonset")).toBe(false);
    expect(isLinkSelector("a")).toBe(true);
    expect(isLinkSelector("main a:link")).toBe(true);
    expect(isLinkSelector("nav a")).toBe(false);
    expect(isLinkSelector("a:hover")).toBe(false);
  });
});

describe("fonts", () => {
  it("parses Google Fonts css2 and v1 family params", () => {
    expect(parseGoogleFontsFamilies("https://fonts.googleapis.com/css2?family=Inter:wght@400;700&family=Playfair+Display:ital@1&display=swap")).toEqual([
      "Inter",
      "Playfair Display",
    ]);
    expect(parseGoogleFontsFamilies("https://fonts.googleapis.com/css?family=Open+Sans:400,700|Roboto+Slab")).toEqual(["Open Sans", "Roboto Slab"]);
    expect(parseGoogleFontsFamilies("not a url")).toEqual([]);
  });
  it("takes the first explicit family and drops generic/system stacks", () => {
    expect(firstFontFamily(`"Inter", -apple-system, sans-serif`)).toBe("Inter");
    expect(firstFontFamily(`'Playfair Display', Georgia, serif`)).toBe("Playfair Display");
    expect(firstFontFamily(`Roboto, Arial, sans-serif`)).toBe("Roboto");
    expect(firstFontFamily(`-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`)).toBeNull();
    expect(firstFontFamily(`system-ui, sans-serif`)).toBeNull();
    expect(firstFontFamily(`sans-serif`)).toBeNull();
    expect(firstFontFamily(`'__Inter_d65c78', '__Inter_Fallback_d65c78'`)).toBe("Inter");
  });
});

describe("logoText", () => {
  it("splits titles on separators and prefers the domain-matching part", () => {
    expect(logoTextFromTitle("Acme | Running shoes for everyone", "acme.com")).toBe("Acme");
    expect(logoTextFromTitle("Running shoes for everyone – Acme", "acme.com")).toBe("Acme");
    expect(logoTextFromTitle("Home · Bluebird Bakery", "bluebirdbakery.co")).toBe("Bluebird Bakery");
    expect(logoTextFromTitle("Home - Northwind", "nw-traders.com")).toBe("Northwind");
    expect(logoTextFromTitle("Coca-Cola Store", "example.com")).toBe("Coca-Cola Store");
  });
  it("falls back to the capitalized domain label", () => {
    expect(logoTextFromTitle("", "acme-shoes.co.uk")).toBe("Acme Shoes");
    expect(domainLabel("www.bluebird.io")).toBe("Bluebird");
    expect(logoTextFromTitle("The best place on the whole internet to buy things you need today", "shop.com")).toBe("Shop");
  });
});

describe("nav / footer filtering", () => {
  it("dedupes, skips login/cart/account/search/anchors/home and returns absolute URLs", () => {
    const links = filterLinks(
      [
        { href: "/", text: "Home" },
        { href: "/products", text: "Products" },
        { href: "/products/", text: "Products again" },
        { href: "https://acme.com/about#team", text: "About" },
        { href: "#pricing", text: "Pricing" },
        { href: "/#faq", text: "FAQ" },
        { href: "/login", text: "Sign in" },
        { href: "/cart", text: "Cart (0)" },
        { href: "/account/orders", text: "Orders" },
        { href: "/search?q=", text: "Search" },
        { href: "https://twitter.com/acme", text: "Twitter" },
        { href: "mailto:hi@acme.com", text: "Email" },
        { href: "/blog", text: "   " },
        { href: "/x", text: "A very long menu label that goes on and on" },
        { href: "/services", text: "Services" },
        { href: "http://acme.com/contact", text: "Contact" },
      ],
      home,
      6,
    );
    expect(links).toEqual([
      { label: "Products", href: "https://www.acme.com/products" },
      { label: "About", href: "https://acme.com/about" },
      { label: "Services", href: "https://www.acme.com/services" },
      { label: "Contact", href: "http://acme.com/contact" },
    ]);
  });
  it("caps at max", () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ href: `/p${i}`, text: `Page ${i}` }));
    expect(filterLinks(many, home, 6)).toHaveLength(6);
  });
  it("keeps only useful footer links", () => {
    const links = filterFooterLinks(
      [
        { href: "/about", text: "About us" },
        { href: "/c/shoes", text: "Shoes" },
        { href: "/privacy-policy", text: "Privacy" },
        { href: "/termos", text: "Termos de uso" },
        { href: "/login", text: "Login" },
        { href: "https://facebook.com/acme", text: "Contact" },
      ],
      home,
    );
    expect(links.map((l) => l.label)).toEqual(["About us", "Privacy", "Termos de uso"]);
  });
});

describe("radius buckets", () => {
  it("buckets px/rem/% values", () => {
    expect(radiusBucket("0")).toBe("square");
    expect(radiusBucket("2px")).toBe("square");
    expect(radiusBucket("3px")).toBe("soft");
    expect(radiusBucket("0.5rem")).toBe("soft");
    expect(radiusBucket("12px 12px 0 0")).toBe("soft");
    expect(radiusBucket("13px")).toBe("round");
    expect(radiusBucket("9999px")).toBe("round");
    expect(radiusBucket("50%")).toBe("round");
    expect(radiusBucket("inherit")).toBeNull();
    expect(radiusBucket("")).toBeNull();
  });
});

describe("SVG logos and image URLs", () => {
  const ok = `<svg viewBox="0 0 10 10"><path d="M0 0h10v10z" fill="#e91e63"/></svg>`;
  it("accepts small clean SVGs as base64 data URIs", () => {
    const uri = svgToDataUri(ok);
    expect(uri).toMatch(/^data:image\/svg\+xml;base64,/);
    const decoded = Buffer.from(uri!.split(",")[1], "base64").toString("utf8");
    expect(decoded).toContain('xmlns="http://www.w3.org/2000/svg"');
  });
  it("rejects scripts, event handlers, javascript: links and oversized SVGs", () => {
    expect(isSafeSvg(`<svg><script>alert(1)</script><path d="M0"/></svg>`)).toBe(false);
    expect(isSafeSvg(`<svg onload="alert(1)"><path d="M0"/></svg>`)).toBe(false);
    expect(isSafeSvg(`<svg><path onclick='x()' d="M0"/></svg>`)).toBe(false);
    expect(isSafeSvg(`<svg><a href="javascript:alert(1)"><path d="M0"/></a></svg>`)).toBe(false);
    expect(isSafeSvg(`<svg><foreignObject><div/></foreignObject></svg>`)).toBe(false);
    expect(isSafeSvg(`<svg><use href="#logo"/></svg>`)).toBe(false);
    expect(isSafeSvg(`<svg><path d="${"M0 0 ".repeat(7000)}"/></svg>`)).toBe(false);
    expect(svgToDataUri(`<svg onload="x"></svg>`)).toBeNull();
  });
  it("resolves image refs to https or small data URIs only", () => {
    expect(resolveImageUrl("/img/logo.png", home)).toBe("https://www.acme.com/img/logo.png");
    expect(resolveImageUrl("//cdn.acme.com/logo.svg", home)).toBe("https://cdn.acme.com/logo.svg");
    expect(resolveImageUrl("http://acme.com/logo.png", home)).toBeNull();
    expect(resolveImageUrl("javascript:alert(1)", home)).toBeNull();
    expect(resolveImageUrl("data:image/png;base64,AAAA", home)).toBe("data:image/png;base64,AAAA");
    expect(resolveImageUrl(`data:image/png;base64,${"A".repeat(60_000)}`, home)).toBeNull();
    expect(resolveImageUrl("data:text/html,<script>", home)).toBeNull();
  });
});

describe("stylesheet selection", () => {
  it("allows any https origin, prefers theme-ish names, skips vendor, print, Google Fonts and cross-origin http", () => {
    const picked = pickStylesheets(
      [
        { href: "/wp-includes/css/dist/block-library/style.min.css" },
        { href: "https://fonts.googleapis.com/css2?family=Inter" },
        { href: "https://use.typekit.net/abc.css" },
        { href: "/assets/vendor.css" },
        { href: "https://cdn.shopify.com/s/files/1/t/4/assets/theme.css" },
        { href: "http://cdn.other.net/main.css" },
        { href: "/print.css", media: "print" },
        { href: "https://cdn.acme.com/theme/main.css" },
        { href: "/css/bootstrap.min.css" },
      ],
      home,
    );
    expect(picked).toEqual(["https://cdn.shopify.com/s/files/1/t/4/assets/theme.css", "https://cdn.acme.com/theme/main.css", "https://www.acme.com/assets/vendor.css"]);
  });
  it("ranks feature sheets and font CDNs last", () => {
    expect(
      pickStylesheets(
        [{ href: "https://use.typekit.net/abc.css" }, { href: "/cdn/checkout-backwards-compat.css" }, { href: "/a/root.css" }, { href: "/a/fonts.css" }, { href: "/a/elements.css" }],
        home,
      ),
    ).toEqual(["https://www.acme.com/a/root.css", "https://www.acme.com/a/elements.css", "https://www.acme.com/a/fonts.css"]);
  });
});

const FIXTURE = `<!doctype html>
<html lang="en">
<head>
  <title>Home | Acme Running</title>
  <meta name="theme-color" content="#ffffff">
  <meta property="og:site_name" content="Acme">
  <link rel="icon" href="/favicon-32.png" sizes="32x32">
  <link rel="icon" type="image/svg+xml" href="/favicon.svg">
  <link rel="apple-touch-icon" href="/apple-180.png" sizes="180x180">
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;700&family=Playfair+Display&display=swap">
  <link rel="stylesheet" href="/assets/site.css">
  <style>
    :root { --color-primary: #e91e63; --text: #222222; }
    body { background-color: #fdfcf9; color: var(--text); font-family: "Inter", sans-serif; }
    h1, h2 { font-family: 'Playfair Display', serif; }
    .btn { background: var(--color-primary); border-radius: 999px; }
    button.btn-primary { background-color: #e91e63; border-radius: 24px; }
    a { color: #c2185b; }
  </style>
  <script type="application/ld+json">{"@context":"https://schema.org","@type":"Organization","name":"Acme Inc","logo":"https://www.acme.com/schema-logo.png"}</script>
  <script>var x = "<a href='/fake'>Fake</a>";</script>
</head>
<body>
  <header class="site-header">
    <a href="/" class="brand"><img src="/img/acme-logo.svg" alt="Acme"></a>
    <nav aria-label="Main">
      <ul>
        <li><a href="/shop">Shop</a>
          <ul><li><a href="/shop/men">Men</a></li><li><a href="/shop/women">Women</a></li></ul>
        </li>
        <li><a href="/about">About&nbsp;us</a></li>
        <li><a href="/stories">Stories</a></li>
        <li><a href="/login">Log in</a></li>
        <li><a href="/cart"><svg><title>Cart</title><path d="M0"/></svg></a></li>
      </ul>
    </nav>
  </header>
  <main>
    <h1>Run further</h1>
    <section class="partners"><img class="logo" src="/partner-logo.png"></section>
    <a class="btn" href="/shop">Shop now</a>
  </main>
  <footer>
    <a href="/about">About</a> <a href="/contact">Contact</a> <a href="/privacy">Privacy policy</a>
    <a href="/c/sale">Sale</a> <a href="https://instagram.com/acme">Instagram</a>
  </footer>
</body>
</html>`;

describe("scanHtml + buildBrand (static fixture)", () => {
  it("scans head, logo candidates and anchors with context", () => {
    const doc = scanHtml(FIXTURE, home);
    expect(doc.title).toBe("Home | Acme Running");
    expect(doc.metas.get("og:site_name")).toBe("Acme");
    expect(doc.logos[0]).toMatchObject({ kind: "img", value: "/img/acme-logo.svg", inHeader: true });
    expect(doc.anchors.some((a) => a.href === "/fake")).toBe(false);
    const about = doc.anchors.find((a) => a.href === "/about" && !a.inFooter);
    expect(about).toMatchObject({ text: "About us", navLabel: "Main", navInHeader: true, listDepth: 1 });
    expect(doc.anchors.find((a) => a.href === "/cart")?.text).toBe("Cart");
    expect(stylesheetsToFetch(doc, home)).toEqual(["https://www.acme.com/assets/site.css"]);
  });

  it("builds the full DetectedBrand", () => {
    const external = `.btn-secondary{background:#00ff00} button{border-radius:20px}`;
    const brand = buildBrand({ home, doc: scanHtml(FIXTURE, home), css: [external], now: 123 });
    expect(brand).toEqual({
      logoUrl: "https://www.acme.com/img/acme-logo.svg",
      logoText: "Acme",
      faviconUrl: "https://www.acme.com/favicon.svg",
      colors: { accent: "#e91e63", background: "#fdfcf9", text: "#222222" },
      fonts: {
        heading: "Playfair Display",
        body: "Inter",
        googleFontsUrl: "https://fonts.googleapis.com/css2?family=Inter:wght@400;700&family=Playfair+Display&display=swap",
      },
      nav: [
        { label: "Shop", href: "https://www.acme.com/shop" },
        { label: "About us", href: "https://www.acme.com/about" },
        { label: "Stories", href: "https://www.acme.com/stories" },
      ],
      footer: [
        { label: "About", href: "https://www.acme.com/about" },
        { label: "Contact", href: "https://www.acme.com/contact" },
        { label: "Privacy policy", href: "https://www.acme.com/privacy" },
      ],
      radius: "round",
      detectedAt: 123,
      style: {
        header: { tone: "light", background: null, logoPosition: "left" },
        buttons: { variant: "pill" },
        headings: { weight: 700, uppercase: false, letterSpacingEm: 0 },
        pageWidthPx: null,
        density: null,
        images: { radius: null, shadow: null },
        siteKind: "store",
      },
    });
  });

  it("uses inline SVG logos when safe and falls back to og:logo / apple-touch-icon / JSON-LD", () => {
    const svgHtml = `<header><a href="https://acme.com"><svg viewBox="0 0 1 1"><path d="M0"/></svg></a></header>`;
    expect(buildBrand({ home, doc: scanHtml(svgHtml, home), css: [] })?.logoUrl).toMatch(/^data:image\/svg\+xml;base64,/);

    const evil = `<header><div class="logo"><svg onload="alert(1)"><path d="M0"/></svg></div></header><link rel="apple-touch-icon" href="/touch.png">`;
    expect(buildBrand({ home, doc: scanHtml(evil, home), css: [] })?.logoUrl).toBe("https://www.acme.com/touch.png");

    const ld = `<script type="application/ld+json">{"@graph":[{"@type":"WebSite","name":"Acme Site"},{"@type":"Organization","name":"Acme Org","logo":{"@type":"ImageObject","url":"/ld-logo.png"}}]}</script><title>Whatever</title>`;
    const b = buildBrand({ home, doc: scanHtml(ld, home), css: [] });
    expect(b?.logoUrl).toBe("https://www.acme.com/ld-logo.png");
    expect(b?.logoText).toBe("Acme Org");
    expect(b?.faviconUrl).toBe("https://www.acme.com/favicon.ico");
    expect(b?.colors).toEqual({ accent: null, background: null, text: null });
    expect(b?.radius).toBeNull();
  });

  it("returns null with nothing to work with", () => {
    expect(buildBrand({ home, doc: null, css: [] })).toBeNull();
  });

  it("scores accent from buttons when theme-color and vars are absent or grey", () => {
    const rules = parseCss(`.btn{background:#0057ff} .button{background-color:#0057ff} a{color:#ff0000} :root{--primary:#777}`).rules;
    expect(pickAccent({ metas: new Map([["theme-color", "#000"]]) }, rules, collectCustomProps(rules))).toBe("#0057ff");
  });

  it("fills/overrides from the browser snapshot", () => {
    const snap = sanitizeSnapshot({
      bodyBg: "rgb(10, 10, 20)",
      bodyColor: "rgb(240, 240, 240)",
      bodyFont: '"DM Sans", system-ui, sans-serif',
      headingFont: "Fraunces, serif",
      buttonBg: "rgb(255, 87, 34)",
      buttonRadius: "4px",
      linkColor: "rgb(0, 0, 0)",
      logoSrc: "https://www.acme.com/logo.webp",
      nav: [
        { href: "https://www.acme.com/pricing", text: "Pricing" },
        { href: "https://www.acme.com/features", text: "Features" },
        { href: "https://www.acme.com/login", text: "Login" },
        { bogus: true },
      ],
      html: "<html><head><title>Acme</title></head><body><div id=root></div></body></html>",
    });
    const b = buildBrand({ home, doc: scanHtml(snap!.html!, home), css: [], rendered: snap });
    expect(b).toMatchObject({
      logoUrl: "https://www.acme.com/logo.webp",
      colors: { accent: "#ff5722", background: "#0a0a14", text: "#f0f0f0" },
      fonts: { body: "DM Sans", heading: "Fraunces", googleFontsUrl: null },
      nav: [
        { label: "Pricing", href: "https://www.acme.com/pricing" },
        { label: "Features", href: "https://www.acme.com/features" },
      ],
      radius: "soft",
    });
  });

  it("stays fast on hostile markup (unclosed svg/quotes, deep nesting)", () => {
    const t = Date.now();
    for (const h of ["<svg>".repeat(100_000), '<a "x'.repeat(100_000), "<div>".repeat(100_000), "<!".repeat(200_000)]) scanHtml(h, home);
    parseCss(".a{" + "color:red ".repeat(20_000) + " .b{x:y} }");
    expect(Date.now() - t).toBeLessThan(2_000);
  });

  it("never throws on junk input", () => {
    const junk = `<div <a href="x" <<<>>> <svg><svg></svg> <style>{{{;;;}</style><script>`;
    expect(() => buildBrand({ home, doc: scanHtml(junk, home), css: ["}}} @media {{{ a{color:"] })).not.toThrow();
  });
});
