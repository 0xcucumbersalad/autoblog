import { env } from "cloudflare:workers";

export function loader() {
  const body = ["User-agent: *", "Allow: /", "Disallow: /dashboard", "Disallow: /admin", "Disallow: /api/", "Disallow: /invite/", "Disallow: /onboarding", "", `Sitemap: ${env.APP_URL}/sitemap.xml`, ""].join("\n");
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" } });
}
