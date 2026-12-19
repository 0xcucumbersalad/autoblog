// Owner: brand-extract agent. Pure link/URL helpers for brand detection (unit-tested in node).
import type { BrandLink } from "../../../shared/theme";
import { collapseWs, sameSite, stripWww } from "../urls";

export interface RawLink {
  href: string;
  text: string;
}

const DATA_URI_MAX = 50 * 1024;

/**
 * Resolves an image reference to something safe to store as a logo/favicon URL: absolute https, or a small
 * raster/svg `data:image/*` URI (≤ 50 KB). http:, javascript:, oversized data URIs -> null.
 */
export function resolveImageUrl(ref: string | null | undefined, base: URL): string | null {
  const r = ref?.trim();
  if (!r) return null;
  if (/^data:/i.test(r)) {
    if (r.length > DATA_URI_MAX) return null;
    return /^data:image\/(png|jpe?g|gif|webp|avif|svg\+xml|x-icon|vnd\.microsoft\.icon)[;,]/i.test(r) ? r : null;
  }
  let u: URL;
  try {
    u = new URL(r, base);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.username || u.password) return null;
  return u.toString();
}

const SKIP_TEXT =
  /^(log ?in|log ?out|sign ?in|sign ?up|sign ?out|register|my account|account|cart|basket|bag|checkout|search|menu|close|skip to content|skip to main content|entrar|sair|cadastr\w*|minha conta|carrinho|sacola|buscar|busca|pesquisar|iniciar sesión|mi cuenta|carrito|wishlist|favorites|favoritos|\d+)$/i;
const SKIP_PATH =
  /(^|\/)(login|log-in|logout|signin|sign-in|signup|sign-up|register|account|my-account|minha-conta|conta|cart|carrinho|basket|bag|checkout|search|busca|wishlist|wp-admin|wp-login|cdn-cgi|auth|oauth)(\/|$)/i;

/** Normalizes link text/aria-label: collapsed whitespace, 1–30 chars, else null. */
export function cleanLinkText(text: string): string | null {
  const t = collapseWs(text);
  if (t.length < 1 || t.length > 30) return null;
  return t;
}

/** Resolves + validates a nav/footer link. Same-site http(s), no fragments-only, no login/cart/account/search. */
export function acceptLink(raw: RawLink, home: URL): BrandLink | null {
  const label = cleanLinkText(raw.text);
  if (!label || SKIP_TEXT.test(label)) return null;
  const h = raw.href.trim();
  if (!h || h.startsWith("#") || /^(mailto|tel|javascript|data|sms|whatsapp|ftp):/i.test(h)) return null;
  let u: URL;
  try {
    u = new URL(h, home);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (u.username || u.password) return null;
  if (!sameSite(u, home)) return null;
  if (SKIP_PATH.test(u.pathname)) return null;
  // In-page anchors on the homepage (/#pricing) aren't pages.
  if (u.hash && (u.pathname === "/" || u.pathname === home.pathname)) return null;
  if (u.pathname === "/" && !u.search) return null; // home link (the logo covers it)
  u.hash = "";
  return { label, href: u.toString() };
}

/** Filters, dedupes (by href, ignoring trailing slash) and caps links. */
export function filterLinks(links: RawLink[], home: URL, max: number): BrandLink[] {
  const out: BrandLink[] = [];
  const seen = new Set<string>();
  for (const l of links) {
    const ok = acceptLink(l, home);
    if (!ok) continue;
    const key = ok.href.replace(/\/$/, "").toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(ok);
    if (out.length >= max) break;
  }
  return out;
}

const NAV_JUNK =
  /^(see|view|explore all|browse all)\s|\b(sign ?up|sign ?in|log ?in|log ?out|get started|start (?:free|now|trial|your)|free trial|try|switch to|see all|see what|view all|my dashboard|dashboard|account|cart|search|book a demo|request a demo|get a demo|demo|contact sales|talk to sales|download|subscribe|join|register|entrar|cadastr\w*|minha conta|carrinho|buscar|comece|experimente|teste grátis)\b/i;

/** ALL-CAPS labels -> Title Case ("LEATHER ALTERNATIVES" -> "Leather Alternatives"); single short acronyms (FAQ) stay. */
export function tidyLabel(label: string): string {
  const letters = label.replace(/[^\p{L}]/gu, "");
  if (letters.length < 2 || letters !== letters.toUpperCase() || letters === letters.toLowerCase()) return label;
  const words = label.split(" ");
  if (words.length === 1 && letters.length <= 4) return label;
  return words.map((w) => (w ? w[0] + w.slice(1).toLowerCase() : w)).join(" ");
}

/** Is this a plausible top-level nav label (not a CTA, utility link, teaser or dropdown blurb)? */
export function isGoodNavLabel(label: string): boolean {
  if (!/^\p{L}/u.test(label)) return false;
  if (label.includes("?")) return false;
  if (label.length > 24 || label.split(/\s+/).length > 3) return false;
  return !NAV_JUNK.test(label);
}

/**
 * Main-nav links: `filterLinks` rules plus label quality (no CTAs/utility links, ≤ 24 chars, ≤ 3 words,
 * starts with a letter, no "?"), ALL-CAPS tidied. Fewer than 2 good links -> [] (better none than junk).
 */
/** Language switchers ("Filipino", "Español", /set-lang?l=fil) are site utilities, not pages to link from a blog. */
const LANG_HREF = /([?&](l|lang|locale|hl)=|\/(set-?lang|set-?locale|change-?language|switch-?lang)\b)/i;
const LANG_LABEL =
  /^(english|filipino|tagalog|español|espanol|português|portugues|français|francais|deutsch|italiano|nederlands|polski|русский|中文|日本語|한국어|bahasa( indonesia| melayu)?|tiếng việt|ไทย|العربية|türkçe|en|fil|es|pt|fr|de|it|nl|pl|ru|zh|ja|ko|id|ms|vi|th|ar|tr)$/i;
export function isLanguageSwitch(href: string, label: string): boolean {
  return LANG_HREF.test(href) || LANG_LABEL.test(label.trim());
}

export function filterNavLinks(links: RawLink[], home: URL, max = 6): BrandLink[] {
  const good = links
    .map((l) => ({ href: l.href, text: tidyLabel(collapseWs(l.text)) }))
    .filter((l) => isGoodNavLabel(l.text) && !isLanguageSwitch(l.href, l.text));
  const out = filterLinks(good, home, max);
  return out.length >= 2 ? out : [];
}

const FOOTER_USEFUL =
  /\b(about|about us|our story|company|team|contact|contact us|get in touch|privacy|terms|legal|shop|store|services|products|pricing|plans|careers|jobs|faq|help|support|locations|stores|press|sobre|quem somos|nossa história|contato|contacto|fale conosco|privacidade|privacidad|termos|términos|condiciones|loja|tienda|serviços|servicios|produtos|productos|preços|precios|carreiras|trabalhe conosco|empleo|ajuda|ayuda|perguntas|preguntas|lojas)\b/i;
const FOOTER_USEFUL_PATH = /\/(about|contact|privacy|terms|legal|shop|store|services|products|pricing|careers|jobs|faq|help|support|locations|sobre|contato|privacidade|termos|loja|servicos|produtos)/i;

/** Footer links worth repeating on the blog (About, Contact, Privacy, Terms, Shop, Services...), max `max`. */
export function filterFooterLinks(links: RawLink[], home: URL, max = 8): BrandLink[] {
  const useful = links
    .map((l) => ({ href: l.href, text: tidyLabel(collapseWs(l.text)) }))
    .filter((l) => /^\p{L}/u.test(l.text) && !l.text.includes("?"))
    .filter((l) => FOOTER_USEFUL.test(l.text) || FOOTER_USEFUL_PATH.test(safePath(l.href, home)));
  return filterLinks(useful, home, max);
}

function safePath(href: string, home: URL): string {
  try {
    return new URL(href, home).pathname;
  } catch {
    return "";
  }
}

/** True when `href` points at the homepage (`/`, `./`, the origin, or www/apex variant). */
export function isHomeHref(href: string, home: URL): boolean {
  const h = href.trim();
  if (!h) return false;
  if (h === "/" || h === "./") return true;
  try {
    const u = new URL(h, home);
    return stripWww(u.hostname) === stripWww(home.hostname) && (u.pathname === "/" || u.pathname === "") && !u.search;
  } catch {
    return false;
  }
}

const FONT_CDN_HOSTS = /^(fonts\.googleapis\.com|use\.typekit\.net|p\.typekit\.net|fonts\.bunny\.net|fast\.fonts\.net|cloud\.typography\.com|api\.fontshare\.com)$/i;
const VENDOR_CSS =
  /(bootstrap|font-?awesome|fontawesome|icons?[.-]|icomoon|animate|slick|swiper|owl\.|carousel|lightbox|fancybox|magnific|aos\.|select2|flatpickr|datepicker|wp-block-library|block-library|dashicons|jquery|normalize|reset\.|cookie|gdpr|consent|onetrust|intl-tel|leaflet|mapbox|video-?js|plyr|photoswipe|print|recaptcha|intercom|hubspot|zendesk|klaviyo|yotpo|trustpilot)/i;
/** File names that usually hold design tokens / site-wide styles. */
const PREFERRED_CSS = /(^|[\/._-])(app|main|theme|style|styles|global|globals|site|base|bundle|root|tokens?|vars|variables|colou?rs|elements|common|core|layout|index)([._-]|$)/i;
/** Feature-specific sheets that rarely carry brand colors. */
const MINOR_CSS = /(checkout|wallet|cart|drawer|modal|popup|tooltip|footer|quick-?add|rtl|amp|\bie\d|search|review|chat|widget)/i;

/** Same registrable-ish domain (incl. subdomains like cdn.site.com) or a known font CDN. */
export function isSameSiteStylesheetHost(u: URL, home: URL): boolean {
  if (FONT_CDN_HOSTS.test(u.hostname)) return true;
  const a = stripWww(u.hostname);
  const b = stripWww(home.hostname);
  return a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);
}

/**
 * Picks up to `max` stylesheet URLs to fetch. Any https origin is allowed (CDNs like cdn.shopify.com,
 * assets.* hosts; every fetch still goes through the SSRF guard); same-site may also be http. Skips Google
 * Fonts (parsed from the URL instead), print styles and vendor/library CSS. Ranking: preferred names
 * (app|main|theme|style|global|site|base|bundle|root|tokens...) > other > feature sheets > font CDNs, then <head> order.
 */
export function pickStylesheets(refs: Array<{ href: string; media?: string }>, home: URL, max = 3): string[] {
  const ranked: Array<{ url: string; rank: number; i: number }> = [];
  const seen = new Set<string>();
  refs.forEach((ref, i) => {
    if (ref.media && /^\s*print\s*$/i.test(ref.media)) return;
    let u: URL;
    try {
      u = new URL(ref.href.trim(), home);
    } catch {
      return;
    }
    if (u.username || u.password) return;
    const sameSite = isSameSiteStylesheetHost(u, home);
    if (u.protocol !== "https:" && !(u.protocol === "http:" && sameSite)) return;
    if (u.hostname === "fonts.googleapis.com") return;
    const key = u.toString();
    if (seen.has(key)) return;
    seen.add(key);
    const file = u.pathname.split("/").pop() ?? "";
    if (VENDOR_CSS.test(u.pathname + u.search)) return;
    const rank = FONT_CDN_HOSTS.test(u.hostname) ? 3 : MINOR_CSS.test(file) ? 2 : PREFERRED_CSS.test(file) ? 0 : 1;
    ranked.push({ url: key, rank, i });
  });
  return ranked
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .slice(0, max)
    .map((r) => r.url);
}
