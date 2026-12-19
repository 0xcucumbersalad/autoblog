// Owner: brand-extract agent. CONTRACT: keep signatures.
// Detects the customer's brand (logo, colors, fonts, nav, footer, radius) from the homepage HTML, up to 3
// linked stylesheets (each ≤ 200 KB, fetched through the SSRF guard) and inline styles, optionally refined
// by a computed-style snapshot from the headless browser (SPA case). Runs within BRAND_BUDGET_MS.
import type { DetectedBrand } from "../../../shared/theme";
import { createSafeFetch } from "../../security/ssrf";
import { buildBrand, scanHtml, stylesheetsToFetch } from "./detect";
import type { RenderedBrandSnapshot } from "./snapshot";

export type { RenderedBrandSnapshot } from "./snapshot";

export const BRAND_BUDGET_MS = 4_000;
const CSS_MAX_BYTES = 200 * 1024;
const USER_AGENT = "Mozilla/5.0 (compatible; AutoBlogBot/1.0; +https://autoblog.app/bot)";

/** Detects logo, colors, fonts and nav from a homepage HTML document (+ linked CSS). Never throws; null on failure. */
export async function detectBrand(env: Env, homeUrl: URL, html: string | null, rendered?: RenderedBrandSnapshot | null): Promise<DetectedBrand | null> {
  void env;
  try {
    const deadline = Date.now() + BRAND_BUDGET_MS;
    const source = rendered?.html && (!html || rendered.html.length > html.length) ? rendered.html : html;
    const doc = source ? scanHtml(source, homeUrl) : null;
    if (!doc && !rendered) return null;
    const sheets = doc ? stylesheetsToFetch(doc, homeUrl, 3) : [];
    // Leave ~300 ms for parsing after the fetches.
    const css = sheets.length ? await Promise.all(sheets.map((u) => fetchCss(u, deadline - Date.now() - 300))) : [];
    return buildBrand({ home: homeUrl, doc, css: css.filter((c): c is string => !!c), rendered: rendered ?? null });
  } catch (e) {
    console.warn("brand: detection failed", e instanceof Error ? e.message : String(e));
    return null;
  }
}

/** Fetches one stylesheet via safeFetch (SSRF-checked on every hop), truncated at 200 KB; null on any failure. */
async function fetchCss(url: string, budgetMs: number): Promise<string | null> {
  if (budgetMs < 200) return null;
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(null);
    }, budgetMs);
  });
  const run = (async () => {
    try {
      const cssFetch = createSafeFetch({ timeoutMs: budgetMs, maxBytes: CSS_MAX_BYTES, onLimit: "truncate" });
      const res = await cssFetch(url, { signal: controller.signal, headers: { "user-agent": USER_AGENT, accept: "text/css,*/*;q=0.1" } });
      if (!res.ok) return null;
      const type = res.headers.get("content-type") ?? "";
      if (type && !/css|text\/plain/i.test(type)) return null;
      return await res.text();
    } catch {
      return null;
    }
  })();
  try {
    return await Promise.race([run, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
