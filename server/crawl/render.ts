// Browser Rendering fallback for client-rendered sites (SPA shells with no server HTML text).
import puppeteer from "@cloudflare/puppeteer";
import { assertPublicHttpUrl } from "../security/ssrf";
import { SNAPSHOT_SCRIPT, sanitizeSnapshot, type RenderedBrandSnapshot } from "./brand/snapshot";

export interface RenderedPage {
  title: string;
  description: string;
  text: string;
  links: string[];
  /** Computed-style snapshot for brand detection (null if it failed). */
  brand: RenderedBrandSnapshot | null;
}

/** Renders `rawUrl` in a headless browser and returns visible text + links. Caller validates budget. */
export async function renderPage(env: Env, rawUrl: string, timeoutMs = 15_000): Promise<RenderedPage> {
  const url = assertPublicHttpUrl(rawUrl).toString();
  const startedAt = Date.now();
  const browser = await puppeteer.launch(env.BROWSER);
  try {
    const page = await browser.newPage();
    // Desktop viewport so layout measurements (container width, header alignment) match what visitors see.
    await page.setViewport({ width: 1440, height: 900 }).catch(() => {});
    // Every sub-request the page makes is re-checked by the SSRF guard; heavy assets are skipped.
    await page.setRequestInterception(true);
    page.on("request", (req) => {
      const type = req.resourceType();
      if (type === "image" || type === "media" || type === "font") return void req.abort().catch(() => {});
      const u = req.url();
      if (u.startsWith("data:") || u.startsWith("blob:")) return void req.continue().catch(() => {});
      try {
        assertPublicHttpUrl(u);
        void req.continue().catch(() => {});
      } catch {
        void req.abort("blockedbyclient").catch(() => {});
      }
    });
    await page.goto(url, { waitUntil: "networkidle0", timeout: timeoutMs });
    const result = await page.evaluate(() => {
      const meta = document.querySelector('meta[name="description"]') ?? document.querySelector('meta[property="og:description"]');
      return {
        title: document.title ?? "",
        description: meta?.getAttribute("content") ?? "",
        text: document.body?.innerText ?? "",
        links: Array.from(document.querySelectorAll("a[href]"))
          .slice(0, 500)
          .map((a) => (a as HTMLAnchorElement).href),
      };
    });
    // Brand snapshot: a quick in-page evaluation; never fails the render.
    let brand: RenderedBrandSnapshot | null = null;
    // Stays inside the caller's render timeout: only uses what's left of it (max 2 s).
    const snapshotMs = Math.min(2_000, timeoutMs - (Date.now() - startedAt));
    try {
      if (snapshotMs >= 300) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        const raw = await Promise.race([page.evaluate(SNAPSHOT_SCRIPT), new Promise<null>((r) => (timer = setTimeout(() => r(null), snapshotMs)))]).finally(() => clearTimeout(timer));
        brand = sanitizeSnapshot(raw);
      }
    } catch (e) {
      console.warn("render: brand snapshot failed", e instanceof Error ? e.message : String(e));
    }
    return { ...result, brand };
  } finally {
    await browser.close().catch(() => {});
  }
}
