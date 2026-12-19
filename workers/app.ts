import { createRequestHandler } from "react-router";
import { api } from "../server/api";
import { handleBlogRequest, isBlogHost } from "../server/blog";
import { runDispatcher } from "../server/scheduling/dispatcher";
import { handleEmbedScript } from "../server/embed";
import { editionOf } from "../shared/edition";

const DEMO_PATHS = /^\/(?:$|faq$|terms$|privacy$|docs(?:\/.*)?$|showcase(?:\/.*)?$|robots\.txt$|sitemap\.xml$|favicon\.svg$|downloads\/.*|assets\/.*|__manifest.*)/;
function isDemoPath(pathname: string): boolean {
  // React Router data requests ("/docs.data", "/_root.data") follow the same allowlist as their page.
  const page = pathname.endsWith(".data") ? pathname.slice(0, -5).replace(/^\/_root$/, "/") : pathname;
  return DEMO_PATHS.test(page);
}

export { GeneratePostWorkflow } from "../server/workflows/generate-post";

const requestHandler = createRequestHandler(
  () => import("virtual:react-router/server-build"),
  import.meta.env.MODE,
);

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (editionOf(env.EDITION) === "demo") {
      // Public showcase: marketing pages, docs and sample blogs only. No accounts, scans or AI calls.
      if (!isDemoPath(url.pathname)) return Response.redirect(new URL("/", url).toString(), 302);
      return requestHandler(request);
    }
    if (isBlogHost(url, env)) return handleBlogRequest(request, env, ctx);
    if (url.pathname.startsWith("/api/")) return api.fetch(request, env, ctx);
    if (url.pathname === "/embed.js") return handleEmbedScript(request, env);
    return requestHandler(request);
  },
  async scheduled(controller, env, ctx) {
    if (editionOf(env.EDITION) === "demo") return;
    ctx.waitUntil(runDispatcher(env, controller.scheduledTime));
  },
} satisfies ExportedHandler<Env>;
