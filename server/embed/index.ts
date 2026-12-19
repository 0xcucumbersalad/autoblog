// Owner: embed agent. Serves the drop-in widget script at GET /embed.js.
import { WIDGET_PLACEHOLDER, WIDGET_SOURCE } from "./widget.js";

const HOST_RE = /^(?:[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*|\[[0-9A-Fa-f:.]+\])(?::\d{1,5})?$/;

/** Returns the http(s) origin of `value`, or null if it is not a plain http(s) URL. */
export function safeOrigin(value: string | undefined | null): string | null {
  if (!value) return null;
  let u: URL;
  try {
    u = new URL(value);
  } catch {
    return null;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password) return null;
  if (!HOST_RE.test(u.host)) return null;
  return u.origin;
}

/** JSON-encodes a string so it is safe to splice into JavaScript source (and inline <script>). */
export function jsString(value: string): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/** Public API base the widget calls: `${APP_URL}/api/v1`, falling back to the request origin. */
export function embedApiBase(appUrl: string | undefined, requestUrl: string): string {
  const origin = safeOrigin(appUrl) ?? safeOrigin(requestUrl) ?? "https://autoblog.app";
  return `${origin}/api/v1`;
}

export function buildEmbedScript(apiBase: string): string {
  return WIDGET_SOURCE.replace(WIDGET_PLACEHOLDER, () => jsString(apiBase));
}

export function handleEmbedScript(request: Request, env: Env): Response {
  const body = buildEmbedScript(embedApiBase(env.APP_URL, request.url));
  return new Response(request.method === "HEAD" ? null : body, {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "public, max-age=300, s-maxage=3600",
      "Access-Control-Allow-Origin": "*",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function escAttr(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Two-line HTML snippet for docs and the dashboard. */
export function EMBED_SNIPPET(key: string, appUrl: string): string {
  const origin = safeOrigin(appUrl) ?? "https://autoblog.app";
  return (
    `<div data-autoblog data-key="${escAttr(key)}" data-limit="6" data-layout="list"></div>\n` +
    `<script src="${escAttr(origin)}/embed.js" async></script>`
  );
}
