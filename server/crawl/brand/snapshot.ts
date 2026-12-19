// Owner: brand-extract agent. Computed-style snapshot taken in the headless browser (SPA fallback).
import type { RawLink } from "./links";

export interface RenderedBrandSnapshot {
  /** Computed colors as the browser reports them, e.g. "rgb(255, 255, 255)". */
  bodyBg: string | null;
  bodyColor: string | null;
  /** Computed font-family stacks. */
  bodyFont: string | null;
  headingFont: string | null;
  buttonBg: string | null;
  buttonRadius: string | null;
  linkColor: string | null;
  /** Header logo image src (absolute, as resolved by the browser). */
  logoSrc: string | null;
  nav: RawLink[];
  /** Rendered document HTML (capped), so static detection can run on the hydrated DOM. */
  html: string | null;
  /** Layout/style measurements (null when the page script predates them or failed). */
  style?: RenderedStyleSnapshot | null;
}

/** Computed layout/style values from the rendered page (1440px viewport). Any field may be null. */
export interface RenderedStyleSnapshot {
  /** Computed background of the header bar (or its single wrapper), or "transparent". */
  headerBg: string | null;
  /** Header is position absolute/fixed (a transparent one overlays the hero). */
  headerOverlay: boolean | null;
  /** Logo centre within 10% of the header centre. */
  logoCentered: boolean | null;
  /** Logo sits in the left quarter of the header. */
  logoFirst: boolean | null;
  h1Weight: string | null;
  h1Transform: string | null;
  h1LetterSpacing: string | null;
  h1FontSize: string | null;
  /** Most common width (px) of centred, non-full-bleed blocks under body. */
  containerWidth: number | null;
  buttonBg: string | null;
  /** e.g. "1px solid rgb(0, 0, 0)" */
  buttonBorder: string | null;
  buttonRadius: string | null;
  buttonHeight: number | null;
  imgRadius: string | null;
  imgShadow: string | null;
}

export const SNAPSHOT_HTML_MAX = 1_500_000;

/**
 * Script evaluated in the page (as a string so the bundler can't inject helpers like __name into it).
 * Returns a plain object; the caller validates it with `sanitizeSnapshot`.
 */
export const SNAPSHOT_SCRIPT = `(() => {
  const cs = (el) => getComputedStyle(el);
  const solid = (c) => !!c && c !== "transparent" && !/rgba\\([^)]*,\\s*0(\\.0+)?\\)$/.test(c);
  const visible = (el) => { const r = el.getBoundingClientRect(); const s = cs(el); return r.width > 4 && r.height > 4 && s.visibility !== "hidden" && s.display !== "none" && s.opacity !== "0"; };
  const body = document.body;
  if (!body) return null;
  const bs = cs(body);
  let bodyBg = bs.backgroundColor;
  if (!solid(bodyBg)) bodyBg = cs(document.documentElement).backgroundColor;
  const h1 = document.querySelector("h1, h2");
  const buttons = Array.from(document.querySelectorAll('[class*="primary"], [class*="cta"], button, .btn, [class*="button"], a[class*="btn"], [role="button"], input[type="submit"]')).slice(0, 300);
  const btn = buttons.find((el) => !el.closest("header nav") && visible(el) && solid(cs(el).backgroundColor) && (el.tagName === "BUTTON" || el.tagName === "A" || el.tagName === "INPUT" || el.getAttribute("role") === "button"));
  const main = document.querySelector("main, [role=main], article") || body;
  const link = Array.from(main.querySelectorAll("a[href]")).slice(0, 200).find((a) => !a.closest("header, nav, footer") && visible(a) && (a.textContent || "").trim().length > 1);
  const header = document.querySelector("header, [role=banner]") || body;
  const logoImg = Array.from(header.querySelectorAll("img")).find((img) => /logo/i.test((img.className || "") + " " + (img.id || "") + " " + (img.alt || "") + " " + (img.getAttribute("src") || "")) || img.closest('[class*="logo"], [id*="logo"], a[href="/"], a[href="' + location.origin + '"], a[href="' + location.origin + '/"]'));
  const navRoot = document.querySelector("header nav") || document.querySelector('nav[aria-label*="main" i]') || document.querySelector("nav");
  const nav = navRoot ? Array.from(navRoot.querySelectorAll("a[href]")).slice(0, 40).map((a) => ({ href: a.href, text: (a.innerText || a.getAttribute("aria-label") || "").trim().slice(0, 60) })) : [];
  let style = null;
  try {
    const vw = document.documentElement.clientWidth || innerWidth;
    const out = {};
    const hdr = document.querySelector("header, [role=banner]");
    if (hdr && visible(hdr)) {
      let el = hdr, bg = null;
      for (let i = 0; i < 5 && el; i++) { const c = cs(el).backgroundColor; if (solid(c)) { bg = c; break; } const kids = Array.from(el.children).filter(visible); el = kids.length === 1 ? kids[0] : null; }
      out.headerBg = bg || "transparent";
      out.headerOverlay = /absolute|fixed/.test(cs(hdr).position);
      const hr = hdr.getBoundingClientRect();
      const logo = Array.from(hdr.querySelectorAll('[class*="logo" i], [id*="logo" i], a[href="/"], a[href="' + location.origin + '/"], a[href="' + location.origin + '"]')).find(visible);
      if (logo && hr.width > 300) {
        const lr = logo.getBoundingClientRect();
        const off = Math.abs(lr.left + lr.width / 2 - (hr.left + hr.width / 2));
        out.logoCentered = off <= hr.width * 0.1;
        out.logoFirst = lr.left - hr.left < hr.width * 0.25;
      }
    }
    const h = Array.from(document.querySelectorAll("h1, h2")).find((e) => !e.closest("header, footer, [role=banner]") && visible(e));
    if (h) { const s = cs(h); out.h1Weight = s.fontWeight; out.h1Transform = s.textTransform; out.h1LetterSpacing = s.letterSpacing; out.h1FontSize = s.fontSize; }
    const counts = new Map();
    const walk = (el, depth) => {
      if (depth > 7) return;
      for (const c of el.children) {
        if (/^(SCRIPT|STYLE|SVG|IMG|HEADER|FOOTER|NAV|A|P|SPAN|BUTTON)$/i.test(c.tagName)) continue;
        const r = c.getBoundingClientRect();
        if (r.height < 40 || r.width < 480) { if (r.width >= 480) walk(c, depth + 1); continue; }
        const centred = Math.abs(r.left - (vw - r.right)) <= 4;
        if (centred && r.width <= vw - 32) { const w = Math.round(r.width); counts.set(w, (counts.get(w) || 0) + 1); continue; }
        walk(c, depth + 1);
      }
    };
    walk(body, 0);
    let best = null, bestN = 0;
    for (const [w, n] of counts) if (n > bestN || (n === bestN && w > best)) { best = w; bestN = n; }
    out.containerWidth = best;
    const bsel = 'a[class*="btn" i], a[class*="button" i], a[class*="cta" i], button, [role=button], input[type=submit]';
    const cands = Array.from(document.querySelectorAll(bsel)).slice(0, 200).filter((e) => {
      if (e.closest("footer, dialog, [aria-hidden=true]") || !visible(e)) return false;
      const t = (e.innerText || e.value || "").trim();
      if (t.length < 2 || t.length > 40) return false;
      const s = cs(e);
      return solid(s.backgroundColor) || (parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== "none" && solid(s.borderTopColor));
    });
    const b = cands.find((e) => e.closest("main, [role=main]")) || cands[0];
    if (b) { const s = cs(b); out.buttonBg = s.backgroundColor; out.buttonBorder = s.borderTopWidth + " " + s.borderTopStyle + " " + s.borderTopColor; out.buttonRadius = s.borderTopLeftRadius; out.buttonHeight = Math.round(b.getBoundingClientRect().height); }
    const img = Array.from(document.querySelectorAll("main img, img")).slice(0, 200).find((e) => { if (e.closest("header, footer, nav, [role=banner]")) return false; const r = e.getBoundingClientRect(); return r.width >= 120 && r.height >= 80 && visible(e); });
    if (img) {
      let radius = cs(img).borderTopLeftRadius, shadow = cs(img).boxShadow, el = img.parentElement;
      for (let i = 0; i < 3 && el && el !== body; i++, el = el.parentElement) {
        const s = cs(el);
        if ((!radius || parseFloat(radius) === 0) && parseFloat(s.borderTopLeftRadius) > 0 && s.overflow !== "visible") radius = s.borderTopLeftRadius;
        if ((!shadow || shadow === "none") && s.boxShadow && s.boxShadow !== "none") shadow = s.boxShadow;
      }
      out.imgRadius = radius || null; out.imgShadow = shadow || null;
    }
    style = out;
  } catch (e) { style = null; }
  return {
    bodyBg: bodyBg || null,
    bodyColor: bs.color || null,
    bodyFont: bs.fontFamily || null,
    headingFont: h1 ? cs(h1).fontFamily : null,
    buttonBg: btn ? cs(btn).backgroundColor : null,
    buttonRadius: btn ? cs(btn).borderTopLeftRadius : null,
    linkColor: link ? cs(link).color : null,
    logoSrc: logoImg ? (logoImg.currentSrc || logoImg.src || null) : null,
    nav,
    html: document.documentElement.outerHTML.slice(0, ${SNAPSHOT_HTML_MAX}),
    style,
  };
})()`;

const str = (v: unknown, max = 500): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

/** Validates the untrusted object returned from the page. */
export function sanitizeSnapshot(raw: unknown): RenderedBrandSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const nav: RawLink[] = Array.isArray(r.nav)
    ? r.nav
        .slice(0, 40)
        .map((l) => (l && typeof l === "object" ? { href: str((l as RawLink).href, 2000) ?? "", text: str((l as RawLink).text, 60) ?? "" } : null))
        .filter((l): l is RawLink => !!l && !!l.href && !!l.text)
    : [];
  return {
    bodyBg: str(r.bodyBg, 100),
    bodyColor: str(r.bodyColor, 100),
    bodyFont: str(r.bodyFont),
    headingFont: str(r.headingFont),
    buttonBg: str(r.buttonBg, 100),
    buttonRadius: str(r.buttonRadius, 100),
    linkColor: str(r.linkColor, 100),
    logoSrc: str(r.logoSrc, 60_000),
    nav,
    html: typeof r.html === "string" && r.html ? r.html.slice(0, SNAPSHOT_HTML_MAX) : null,
    style: sanitizeStyle(r.style),
  };
}

const bool = (v: unknown): boolean | null => (typeof v === "boolean" ? v : null);
const pos = (v: unknown, max: number): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 && v <= max ? Math.round(v) : null);

function sanitizeStyle(raw: unknown): RenderedStyleSnapshot | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  return {
    headerBg: str(r.headerBg, 100),
    headerOverlay: bool(r.headerOverlay),
    logoCentered: bool(r.logoCentered),
    logoFirst: bool(r.logoFirst),
    h1Weight: str(r.h1Weight, 20),
    h1Transform: str(r.h1Transform, 30),
    h1LetterSpacing: str(r.h1LetterSpacing, 30),
    h1FontSize: str(r.h1FontSize, 30),
    containerWidth: pos(r.containerWidth, 4000),
    buttonBg: str(r.buttonBg, 100),
    buttonBorder: str(r.buttonBorder, 120),
    buttonRadius: str(r.buttonRadius, 60),
    buttonHeight: pos(r.buttonHeight, 400),
    imgRadius: str(r.imgRadius, 60),
    imgShadow: str(r.imgShadow, 300),
  };
}
