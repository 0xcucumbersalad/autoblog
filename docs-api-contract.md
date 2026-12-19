# Public Content API contract (shared by API, docs, embed, plugins, dashboard)

Base URL: `${APP_URL}/api/v1` (production: `https://autoblog.app/api/v1`). Read-only, published posts of ONE site.

## Auth
- Key format `ab_pk_` + 32 base62 chars. Scoped to one site, read-only, revocable. Created in Dashboard → site → Integrations.
- Send as `Authorization: Bearer ab_pk_...` or query `?key=ab_pk_...` (for embeds / no-header clients).
- Keys are "publishable": they only read content that is already public on the blog, so they may appear in browser code. Owners can restrict browser use to specific origins (allowedOrigins).

## Endpoints
- `GET /api/v1/site` → `{ "data": { "id", "name", "domain", "blogUrl", "description", "language": "en" } }`
- `GET /api/v1/posts?page=1&limit=10` (limit 1–50, default 10) → `{ "data": PostSummary[], "page", "limit", "total", "hasMore" }`, newest first
- `GET /api/v1/posts/:slug` → `{ "data": Post }`
- `OPTIONS *` CORS preflight

PostSummary: `{ "id", "slug", "title", "description", "url" (canonical absolute URL on the blog), "publishedAt" (ISO 8601), "updatedAt" (ISO), "readingMinutes", "keyword" (string|null), "type" (blog type|null) }`
Post = PostSummary + `{ "html" (sanitized HTML), "markdown", "faq": [{ "q", "a" }] }`

## Errors
`{ "error": { "code", "message" } }` — `invalid_request` 400, `unauthorized` 401 (missing/invalid/revoked key), `forbidden_origin` 403, `not_found` 404, `rate_limited` 429 (120 requests/minute per key; `Retry-After` header), `internal` 500.

## Headers
- CORS: `Access-Control-Allow-Origin` = request Origin when the key has no origin list or the origin is listed; methods `GET, OPTIONS`; allowed headers `Authorization, Content-Type`.
- Caching: `Cache-Control: public, max-age=60`, `ETag`; `304` on `If-None-Match`.

## Webhooks
Configured per site in Dashboard → Integrations (URL must be public https). Events: `post.published`, `post.updated`, `post.unpublished`.
POST JSON body: `{ "id" (delivery id), "event", "createdAt" (ISO), "site": { "id", "domain", "blogUrl" }, "data": Post }` (for unpublished, `data` has id/slug/url only).
Headers: `Content-Type: application/json`, `User-Agent: AutoBlog-Webhooks/1.0`, `AutoBlog-Event: <event>`, `AutoBlog-Delivery: <id>`, `AutoBlog-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>`.
Verify: recompute HMAC over `t + "." + rawBody` with the webhook secret (`whsec_...`, shown once), constant-time compare, reject if |now - t| > 300s.
Delivery: 10s timeout, success = any 2xx, up to 3 attempts (immediately, +30s, +2min). Last status shown in the dashboard.

## Embed
```html
<div data-autoblog data-key="ab_pk_..." data-limit="6" data-layout="list"></div>
<script src="https://autoblog.app/embed.js" async></script>
```
Attributes: `data-key` (required), `data-limit` (1–24, default 6), `data-layout` `list|grid`, `data-show` comma list of `date,description,readingTime` (default all), `data-theme` `inherit|light|dark` (inherit = host page font and text color), `data-api` (override base URL, testing). Renders in a shadow root; links go to the post URL on the blog. Re-scans for new `[data-autoblog]` nodes on `window.AutoBlog.render()`.
