import { env } from "cloudflare:workers";

const PAGES = ["/", "/faq", "/terms", "/privacy", "/signup"];

export function loader() {
  const urls = PAGES.map((p) => `  <url><loc>${env.APP_URL}${p}</loc></url>`).join("\n");
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
  return new Response(body, { headers: { "Content-Type": "application/xml; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
