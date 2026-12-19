# AutoBlog integrations

Ready-made ways to show or copy AutoBlog posts on other platforms. All of them use the public Content API, webhooks and embed described in [`../docs-api-contract.md`](../docs-api-contract.md).

| Package | What it does | Needs |
|---|---|---|
| `wordpress/autoblog-sync/` | WordPress plugin: imports posts, hourly sync + webhooks, canonical tags, `[autoblog_posts]` shortcode | API key; webhook secret (optional) |
| `shopify/autoblog-posts.liquid` | Theme section showing the latest posts | API key |
| `shopify/webhook-to-articles.js` | Worker that copies posts into a Shopify blog as articles | Webhook secret + Shopify Admin token |
| `webflow/embed-snippet.html` | Code Embed showing the latest posts | API key |
| `webflow/webhook-to-cms.js` | Worker that copies posts into a Webflow CMS collection | Webhook secret + Webflow site token |

Keys: the API key (`ab_pk_…`) is publishable and read-only, so it can sit in page markup (restrict it to your origins in the dashboard). The webhook signing secret (`whsec_…`) is private: keep it in server settings or Worker secrets only.

## Webhook signatures

Every handler here verifies deliveries the same way:

```
AutoBlog-Signature: t=<unix seconds>,v1=<hex>
v1 = hex( HMAC-SHA256( key = the full secret string "whsec_…" as UTF-8,
                       message = t + "." + rawBody ) )
```

Compare in constant time, reject when `|now - t| > 300` seconds, and always hash the raw body before parsing JSON. A non-2xx answer makes AutoBlog retry (immediately, +30 s, +2 min), so the handlers return 5xx when the destination API fails and 2xx for events they ignore.

## WordPress plugin

Download: `/downloads/autoblog-sync.zip` (built by `node scripts/build-integrations.mjs`).

1. Plugins → Add New → Upload Plugin → choose the zip → Activate.
2. Settings → AutoBlog: paste the API key, choose draft or published, category, author and canonical mode, then save and click **Sync now**.
3. Optional, for instant updates: in AutoBlog → Integrations add a webhook to `https://your-site.com/wp-json/autoblog/v1/webhook` and paste its signing secret into the plugin.

How it works:
- Sync pages through `GET /posts` and fetches `GET /posts/{slug}` only for new posts or posts whose `updatedAt` differs from post meta `_autoblog_updated_at`. Posts are matched by `_autoblog_id`. A 401 or 429 stops the run, and the error is shown on the settings page.
- Content is `wp_kses_post(html)`, followed by the FAQ as an `<h2>` and a `<dl>`. The excerpt is the post description. `_autoblog_url` holds the AutoBlog URL.
- Webhooks: `post.published` / `post.updated` upsert from the payload (older out-of-order deliveries are skipped), `post.unpublished` moves the post to draft. Posts the editor trashed are never re-imported.
- Canonical (mode `autoblog`): `wpseo_canonical` for Yoast, `rank_math/frontend/canonical` for Rank Math, otherwise core's tag is replaced in `wp_head`.
- Shortcode: `[autoblog_posts limit="6" layout="list|grid" show="date,description,readingTime" theme="inherit|light|dark"]`. It enqueues `embed.js` from the API's origin, loaded async.
- Filters: `autoblog_sync_post_data`, `autoblog_sync_faq_heading`, `autoblog_sync_embed_script_url`. Action: `autoblog_sync_post_saved`.
- Uninstall removes options and the cron event. Imported posts stay.

Requires WordPress 6.0+ and PHP 7.4+. No Composer, no block editor code.

## Shopify

**Theme section.** Online Store → Themes → Edit code → Sections → *Add a new section* `autoblog-posts`, paste `autoblog-posts.liquid`, save. Add the "AutoBlog posts" section in the theme editor and fill in the key, number of posts (1–12), layout and heading.

**Articles sync (optional).** Deploy `webhook-to-articles.js` as a Cloudflare Worker (or wrap `handleWebhook(request, env)` in any Fetch-compatible server):

| Variable | Value |
|---|---|
| `SHOPIFY_STORE` | `your-store.myshopify.com` |
| `SHOPIFY_ADMIN_TOKEN` | Admin API token from a custom app with `write_content` scope (secret) |
| `SHOPIFY_BLOG_ID` | Blog ID, `123456789` or `gid://shopify/Blog/123456789` |
| `AUTOBLOG_WEBHOOK_SECRET` | `whsec_…` (secret) |
| `SHOPIFY_API_VERSION` | optional, defaults to `2026-10` |
| `SHOPIFY_AUTHOR_NAME` | optional, default `AutoBlog` |

Bind a KV namespace as `AUTOBLOG_KV` to store the post → article mapping. Without it, existing articles are found by handle (the AutoBlog slug) inside the configured blog. Each article also gets `autoblog.post_id`, `autoblog.canonical_url` and `autoblog.updated_at` metafields, plus the SEO description (`global.description_tag`). Unpublished posts become hidden articles.

## Webflow

**Embed.** Paste `embed-snippet.html` into a Code Embed element, replace `ab_pk_YOUR_KEY`, then publish. The widget only renders on the published or preview site.

**CMS sync (optional).** Deploy `webhook-to-cms.js` as a Worker:

| Variable | Value |
|---|---|
| `WEBFLOW_TOKEN` | Site API token with CMS read/write (secret) |
| `WEBFLOW_COLLECTION_ID` | Blog posts collection ID |
| `AUTOBLOG_WEBHOOK_SECRET` | `whsec_…` (secret) |
| `WEBFLOW_PUBLISH` | optional, `false` to leave items staged |

Edit `FIELD_MAP` at the top of the file to match your collection's field slugs (`name`, `slug`, `post-body`, `post-summary`, `canonical-url`, `published-date`, `reading-minutes`, `autoblog-id` by default). Items are found with `GET /v2/collections/{id}/items?slug=…`, created or updated, then published with `POST …/items/publish`. `post.unpublished` removes the live item and marks it draft.

## Node usage (any handler)

```js
import { createServer } from "node:http";
import { handleWebhook } from "./webflow/webhook-to-cms.js";

createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const request = new Request(`https://${req.headers.host}${req.url}`, {
    method: req.method,
    headers: req.headers,
    body: req.method === "POST" ? Buffer.concat(chunks) : undefined,
  });
  const response = await handleWebhook(request, process.env);
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(await response.text());
}).listen(8787);
```
