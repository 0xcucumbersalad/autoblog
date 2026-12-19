// Owner: brand-extract agent. What kind of site this is (store / saas / publication / local / portfolio / other),
// used to pick a blog template. Each kind scores independent signals; the top kind must beat the runner-up
// by at least 2 points, otherwise "other". Pure.
import type { SiteKind } from "../../../shared/theme";
import { closest, type El, type Tree } from "./dom";
import { stripWww } from "../urls";

export interface SiteKindSources {
  tree: Tree;
  home: URL;
  metas: Map<string, string>;
  jsonLd: string[];
  linkTags: Array<{ rel: string[]; href: string; type: string }>;
  /** Raw HTML (platform markers live in scripts/asset URLs). */
  html: string;
}

export type Scores = Record<Exclude<SiteKind, "other">, number>;

const LOCAL_TYPES =
  /^(LocalBusiness|Restaurant|CafeOrCoffeeShop|Bakery|BarOrPub|FoodEstablishment|Dentist|Physician|MedicalClinic|MedicalBusiness|HealthAndBeautyBusiness|BeautySalon|HairSalon|DaySpa|NailSalon|AutoRepair|AutomotiveBusiness|AutoDealer|HomeAndConstructionBusiness|Plumber|Electrician|HVACBusiness|RoofingContractor|GeneralContractor|Locksmith|LegalService|Attorney|Notary|AccountingService|FinancialService|RealEstateAgent|LodgingBusiness|Hotel|BedAndBreakfast|Motel|SportsActivityLocation|ExerciseGym|HealthClub|ChildCare|Preschool|VeterinaryCare|Optician|Pharmacy|DryCleaningOrLaundry|EntertainmentBusiness|TravelAgency|ProfessionalService|EmergencyService|Store|FurnitureStore|ClothingStore|Florist)$/;
const PUBLICATION_TYPES = /^(NewsArticle|BlogPosting|Article|Blog|NewsMediaOrganization|Periodical|ReportageNewsArticle)$/;
const SOFTWARE_TYPES = /^(SoftwareApplication|WebApplication|MobileApplication)$/;
const PRODUCT_TYPES = /^(Product|ProductGroup|Offer|AggregateOffer|OfferCatalog)$/;

/** All @type values in the JSON-LD blocks (nested, @graph). */
export function jsonLdTypes(blocks: string[]): { types: Set<string>; keys: Set<string> } {
  const types = new Set<string>();
  const keys = new Set<string>();
  const visit = (node: unknown, depth: number) => {
    if (depth > 8 || !node || typeof node !== "object") return;
    if (Array.isArray(node)) return void node.slice(0, 100).forEach((n) => visit(n, depth + 1));
    const o = node as Record<string, unknown>;
    for (const t of ([] as unknown[]).concat(o["@type"] ?? [])) if (typeof t === "string") types.add(t.replace(/^https?:\/\/schema\.org\//, ""));
    for (const [k, v] of Object.entries(o)) {
      keys.add(k);
      if (v && typeof v === "object") visit(v, depth + 1);
    }
  };
  for (const raw of blocks) {
    try {
      visit(JSON.parse(raw.trim()), 0);
    } catch {
      /* invalid JSON-LD */
    }
  }
  return { types, keys };
}

function pathOf(href: string, home: URL): { path: string; host: string; sameSite: boolean } | null {
  try {
    const u = new URL(href, home);
    if (!/^https?:$/.test(u.protocol)) return null;
    const host = stripWww(u.hostname);
    const homeHost = stripWww(home.hostname);
    const base = (h: string) => h.split(".").slice(-2).join(".");
    return { path: u.pathname.toLowerCase(), host, sameSite: base(host) === base(homeHost) };
  } catch {
    return null;
  }
}

/** Scores every kind. Exported for tests and debugging. */
export function scoreSiteKind(src: SiteKindSources): Scores {
  const s: Scores = { store: 0, saas: 0, publication: 0, local: 0, portfolio: 0 };
  const { tree, home } = src;
  const text = tree.text.toLowerCase();
  const html = src.html.length > 2_000_000 ? src.html.slice(0, 2_000_000) : src.html;
  const ld = jsonLdTypes(src.jsonLd);
  const anyType = (re: RegExp) => [...ld.types].some((t) => re.test(t));
  const anchors = tree.all.filter((e) => e.tag === "a" && e.attrs.href);
  const links = anchors.map((a) => ({ el: a, href: a.attrs.href, p: pathOf(a.attrs.href, home) }));
  const paths = new Set(links.filter((l) => l.p?.sameSite).map((l) => l.p!.path));
  const countPaths = (re: RegExp) => [...paths].filter((p) => re.test(p)).length;
  const has = (re: RegExp) => re.test(text);
  const ogType = (src.metas.get("og:type") ?? "").toLowerCase();
  const count = (tag: string) => tree.all.filter((e) => e.tag === tag).length;

  // ---- store ----
  if (countPaths(/^\/(cart|basket|bag|checkout)(\/|$)/) || links.some((l) => /^\/cart\b/.test(l.p?.path ?? "") || /cart|basket|bag/i.test(l.el.attrs["aria-label"] ?? ""))) s.store += 2;
  const productLinks = countPaths(/^\/(products?|collections|shop|store|catalog|p)\/[^/]+/);
  if (productLinks >= 2) s.store += productLinks >= 6 ? 2 : 1;
  if (/cdn\.shopify\.com|shopify\.theme|shopify-section|myshopify\.com|\/cdn\/shop\//i.test(html)) s.store += 2;
  if (/woocommerce|wc-block-|add_to_cart_button/i.test(html)) s.store += 2;
  if (/cdn11\.bigcommerce|mage\/cookies|vtexassets|vteximg|nuvemshop|prestashop|static\.ecwid|shopware|wixstores|salesforce-commerce|demandware/i.test(html)) s.store += 2;
  if (/^(product|product\.group|og:product)$/.test(ogType)) s.store += 2;
  if (anyType(PRODUCT_TYPES) || /itemprop=["']?price\b/i.test(html)) s.store += 1;
  if (has(/\badd to (cart|bag|basket)\b|\bshop (now|all|the collection)\b|\bbuy now\b/)) s.store += 1;
  if ((text.match(/[$€£¥₱]\s?\d{1,5}(?:[.,]\d{2})?\b|\b\d{1,5}[.,]\d{2}\s?(?:€|usd|eur|php|gbp)\b/g) ?? []).length >= 4) s.store += 1;

  // ---- saas ----
  if (countPaths(/^\/(pricing|plans|prices)(\/|$)/)) s.saas += 1;
  if (countPaths(/^\/(features|integrations|docs|documentation|changelog|api|product|solutions|security|customers)(\/|$)/) >= 2) s.saas += 1;
  if (links.some((l) => /\/(sign-?up|register|log-?in|sign-?in|signin|join|trial|start|get-started|demo)(\/|$|\?)/.test(l.p?.path ?? ""))) s.saas += 1;
  if (has(/\b(sign up|log in|sign in|start (for )?free|free trial|get started|book a demo|request a demo|try (it )?(for )?free|start your trial)\b/)) s.saas += 1;
  if (links.some((l) => l.p && /^(app|dashboard|console|portal|my|admin|launchpad|accounts?|id|auth)\./.test(l.p.host) && l.p.host !== stripWww(home.hostname))) s.saas += 1;
  if (anyType(SOFTWARE_TYPES)) s.saas += 2;
  if (has(/\bper (month|user|seat)\b|\/mo\b|\b\d+-day (free )?trial\b|\bno credit card\b/)) s.saas += 1;

  // ---- publication ----
  // <article> cards alone are weak: listings of products/reports use them too.
  if (count("article") >= 3) s.publication += 1;
  const times = count("time");
  if (times >= 3) s.publication += times >= 6 ? 2 : 1;
  const posts = countPaths(/^\/(blog|news|articles?|stories|posts?|magazine|journal|\d{4}\/\d{2})\/[^/]+/);
  if (posts >= 3) s.publication += posts >= 8 ? 2 : 1;
  if (ogType === "article") s.publication += 2;
  if (src.linkTags.some((l) => l.rel.includes("alternate") && /rss|atom/i.test(l.type))) s.publication += 1;
  const bylines = tree.all.filter((e) => e.attrs.rel === "author" || e.classes.some((c) => /byline|post-author|article-author|author-name/i.test(c))).length + (text.match(/\b\d+ min(ute)? read\b/g) ?? []).length;
  if (bylines >= 2) s.publication += 1;
  if (anyType(PUBLICATION_TYPES)) s.publication += 1;

  // ---- local ----
  if (anyType(LOCAL_TYPES)) s.local += 2;
  if (links.some((l) => /^tel:/i.test(l.href.trim()))) s.local += 1;
  if (count("address") || ld.types.has("PostalAddress") || ld.keys.has("streetAddress") || /itemprop=["']?(streetAddress|address)\b/i.test(html)) s.local += 1;
  if (ld.keys.has("openingHours") || ld.keys.has("openingHoursSpecification") || has(/\b(opening hours|hours of operation|business hours|open daily|open today)\b|\bmon(day)?\s*[-–]\s*(fri|sat|sun)/)) s.local += 1;
  if (tree.all.some((e) => e.tag === "iframe" && /google\.[a-z.]+\/maps|maps\.google|openstreetmap|mapbox|waze\.com/i.test(e.attrs.src ?? e.attrs["data-src"] ?? "")) || links.some((l) => /maps\.app\.goo\.gl|goo\.gl\/maps|google\.[a-z.]+\/maps|maps\.apple\.com/i.test(l.href))) s.local += 1;
  if (has(/\b(book now|book a table|reserve a table|make a reservation|book an appointment|make an appointment|schedule an appointment|get directions|visit us)\b/)) s.local += 1;

  // ---- portfolio ----
  const navLinks = anchors.filter((a) => closest(a, (p) => p.tag === "nav" || p.tag === "header") && !closest(a, (p) => p.tag === "footer"));
  const navLabels = navLinks.map((a) => anchorText(a).toLowerCase()).filter(Boolean);
  const portfolioLabels = navLabels.filter((t) => /^(work|projects|portfolio|selected work|case studies|about|about me|contact|studio|cv|resume|résumé)$/.test(t));
  if (navLabels.length && navLabels.length <= 7 && portfolioLabels.some((t) => /^(work|projects|portfolio|selected work|case studies)$/.test(t)) && portfolioLabels.length >= 2) s.portfolio += 2;
  if (countPaths(/^\/(work|projects|portfolio|case-studies)\/[^/]+/) >= 2) s.portfolio += 1;
  if (count("img") >= 8 && text.length < 2_500) s.portfolio += 1;

  return s;
}

function anchorText(a: El): string {
  return (a.label || a.attrs["aria-label"] || a.attrs.title || "").replace(/\s+/g, " ").trim();
}

/** Picks the kind; "other" when nothing clearly wins; null only for an empty page. */
export function detectSiteKind(src: SiteKindSources): SiteKind | null {
  if (src.tree.all.length < 5 && src.tree.text.trim().length < 20) return null;
  return pickKind(scoreSiteKind(src));
}

export function pickKind(scores: Scores): SiteKind {
  const sorted = (Object.entries(scores) as Array<[keyof Scores, number]>).sort((a, b) => b[1] - a[1]);
  const [top, second] = sorted;
  return top[1] >= 2 && top[1] - second[1] >= 2 ? top[0] : "other";
}
