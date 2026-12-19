/**
 * AutoBlog → Shopify blog articles.
 *
 * Receives AutoBlog webhooks, verifies the signature, and creates/updates a
 * Shopify blog article through the Admin GraphQL API (articleCreate /
 * articleUpdate). Unpublished AutoBlog posts are hidden on Shopify.
 *
 * Runs as a Cloudflare Worker (export default { fetch }) or on any runtime
 * with Fetch + Web Crypto (Node 20+, Deno, Bun) through handleWebhook().
 *
 * ── Environment ──────────────────────────────────────────────────────────
 *   SHOPIFY_STORE            your-store.myshopify.com
 *   SHOPIFY_ADMIN_TOKEN      Admin API access token (custom app) with
 *                            write_content (articles) scope. Secret.
 *   SHOPIFY_BLOG_ID          gid://shopify/Blog/123456789 (or just 123456789)
 *   AUTOBLOG_WEBHOOK_SECRET  whsec_… shown once in AutoBlog → Integrations. Secret.
 *   SHOPIFY_API_VERSION      optional, default below
 *   SHOPIFY_AUTHOR_NAME      optional author name on created articles
 *
 * Optional KV binding (Workers): AUTOBLOG_KV — stores "autoblog:<postId>" →
 * article GID. Without it, existing articles are found by handle (= slug).
 *
 * ── Deploy (Cloudflare Workers) ─────────────────────────────────────────
 *   npx wrangler deploy webhook-to-articles.js --name autoblog-shopify
 *   npx wrangler secret put SHOPIFY_ADMIN_TOKEN
 *   npx wrangler secret put AUTOBLOG_WEBHOOK_SECRET
 *   Then add the Worker URL as a webhook in AutoBlog → Integrations.
 */

const DEFAULT_API_VERSION = "2026-10";
const SIGNATURE_TOLERANCE_SECONDS = 300;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const METAFIELD_NAMESPACE = "autoblog";

export default {
  async fetch(request, env, ctx) {
    return handleWebhook(request, env);
  },
};

/**
 * @param {Request} request
 * @param {Record<string, any>} env
 * @returns {Promise<Response>}
 */
export async function handleWebhook(request, env) {
  if (request.method !== "POST") {
    return json(405, { error: "method_not_allowed" }, { Allow: "POST" });
  }

  const missing = ["SHOPIFY_STORE", "SHOPIFY_ADMIN_TOKEN", "SHOPIFY_BLOG_ID", "AUTOBLOG_WEBHOOK_SECRET"].filter(
    (name) => !env[name],
  );
  if (missing.length) {
    console.error(`autoblog-shopify: missing env vars: ${missing.join(", ")}`);
    return json(500, { error: "not_configured" });
  }

  // Read the raw body once: the signature covers the exact bytes we received.
  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).length > MAX_BODY_BYTES) {
    return json(413, { error: "payload_too_large" });
  }

  const valid = await verifyAutoBlogSignature(
    env.AUTOBLOG_WEBHOOK_SECRET,
    request.headers.get("AutoBlog-Signature"),
    rawBody,
  );
  if (!valid) return json(401, { error: "invalid_signature" });

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return json(400, { error: "invalid_json" });
  }
  const { event, data } = payload ?? {};
  if (!event || !data || typeof data !== "object" || !data.id) {
    return json(400, { error: "invalid_payload" });
  }

  try {
    const shopify = new ShopifyClient(env);
    switch (event) {
      case "post.published":
      case "post.updated": {
        const result = await upsertArticle(shopify, env, data);
        return json(200, { received: true, ...result });
      }
      case "post.unpublished": {
        const result = await unpublishArticle(shopify, env, data);
        return json(200, { received: true, ...result });
      }
      default:
        // Acknowledge unknown events so AutoBlog does not retry them.
        return json(200, { received: true, ignored: event });
    }
  } catch (err) {
    // Non-2xx → AutoBlog retries (up to 3 attempts). Never log tokens/secrets.
    console.error(`autoblog-shopify: ${event} ${data.id} failed: ${err instanceof Error ? err.message : String(err)}`);
    return json(502, { error: "upstream_failed" });
  }
}

// ── Article upsert ────────────────────────────────────────────────────────

const ARTICLE_FIELDS = `id handle`;

const ARTICLE_CREATE = `
  mutation ArticleCreate($article: ArticleCreateInput!) {
    articleCreate(article: $article) {
      article { ${ARTICLE_FIELDS} }
      userErrors { code field message }
    }
  }`;

const ARTICLE_UPDATE = `
  mutation ArticleUpdate($id: ID!, $article: ArticleUpdateInput!) {
    articleUpdate(id: $id, article: $article) {
      article { ${ARTICLE_FIELDS} }
      userErrors { code field message }
    }
  }`;

const ARTICLE_EXISTS = `
  query ArticleExists($id: ID!) {
    node(id: $id) { ... on Article { id } }
  }`;

const FIND_BY_HANDLE = `
  query FindArticle($query: String!) {
    articles(first: 10, query: $query) {
      nodes { id handle blog { id } }
    }
  }`;

/** Create or update the article for an AutoBlog Post. */
async function upsertArticle(shopify, env, post) {
  if (!post.slug || !post.title || typeof post.html !== "string") {
    throw new Error("post payload missing slug/title/html");
  }

  const blogId = blogGid(env.SHOPIFY_BLOG_ID);
  const fields = {
    title: post.title,
    handle: post.slug,
    body: post.html + faqHtml(post.faq),
    summary: post.description ? `<p>${escapeHtml(post.description)}</p>` : undefined,
    isPublished: true,
    publishDate: post.publishedAt || undefined,
    tags: post.keyword ? [post.keyword] : undefined,
    metafields: [
      { namespace: METAFIELD_NAMESPACE, key: "post_id", type: "single_line_text_field", value: String(post.id) },
      { namespace: METAFIELD_NAMESPACE, key: "canonical_url", type: "url", value: post.url },
      { namespace: METAFIELD_NAMESPACE, key: "updated_at", type: "single_line_text_field", value: String(post.updatedAt ?? "") },
      // Shopify's SEO meta description.
      ...(post.description
        ? [{ namespace: "global", key: "description_tag", type: "single_line_text_field", value: post.description }]
        : []),
    ].filter((m) => m.value),
  };

  const existingId = await findArticleId(shopify, env, post);

  if (existingId) {
    const res = await shopify.graphql(ARTICLE_UPDATE, { id: existingId, article: stripUndefined(fields) });
    const article = unwrap(res.articleUpdate, "articleUpdate");
    await rememberArticle(env, post.id, article.id);
    return { action: "updated", articleId: article.id };
  }

  const res = await shopify.graphql(ARTICLE_CREATE, {
    article: stripUndefined({
      ...fields,
      blogId,
      author: { name: env.SHOPIFY_AUTHOR_NAME || "AutoBlog" },
    }),
  });
  const article = unwrap(res.articleCreate, "articleCreate");
  await rememberArticle(env, post.id, article.id);
  return { action: "created", articleId: article.id };
}

/** Hide the article (post.unpublished: data has id/slug/url only). */
async function unpublishArticle(shopify, env, data) {
  const id = await findArticleId(shopify, env, data);
  if (!id) return { action: "ignored" };
  const res = await shopify.graphql(ARTICLE_UPDATE, { id, article: { isPublished: false } });
  unwrap(res.articleUpdate, "articleUpdate");
  return { action: "unpublished", articleId: id };
}

/**
 * Article GID for an AutoBlog post: KV mapping first, then by handle within
 * the configured blog (results are checked locally, so a loose search can
 * never update an article in another blog or with another handle).
 */
async function findArticleId(shopify, env, post) {
  if (env.AUTOBLOG_KV) {
    const mapped = await env.AUTOBLOG_KV.get(`autoblog:${post.id}`);
    if (mapped) {
      const res = await shopify.graphql(ARTICLE_EXISTS, { id: mapped });
      if (res.node?.id) return res.node.id;
      await env.AUTOBLOG_KV.delete(`autoblog:${post.id}`); // Article was deleted in Shopify.
    }
  }

  if (!post.slug) return null;
  const blogId = blogGid(env.SHOPIFY_BLOG_ID);
  const res = await shopify.graphql(FIND_BY_HANDLE, {
    query: `handle:${searchValue(post.slug)} AND blog_id:${blogId.split("/").pop()}`,
  });
  const match = res.articles?.nodes?.find((a) => a.handle === post.slug && a.blog?.id === blogId);
  return match?.id ?? null;
}

async function rememberArticle(env, postId, articleId) {
  if (env.AUTOBLOG_KV) await env.AUTOBLOG_KV.put(`autoblog:${postId}`, articleId);
}

// ── Shopify Admin GraphQL client ─────────────────────────────────────────

class ShopifyClient {
  constructor(env) {
    const store = String(env.SHOPIFY_STORE).replace(/^https?:\/\//, "").replace(/\/+$/, "");
    if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i.test(store)) {
      throw new Error("SHOPIFY_STORE must look like your-store.myshopify.com");
    }
    this.endpoint = `https://${store}/admin/api/${env.SHOPIFY_API_VERSION || DEFAULT_API_VERSION}/graphql.json`;
    this.token = env.SHOPIFY_ADMIN_TOKEN;
  }

  async graphql(query, variables) {
    const res = await fetch(this.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "X-Shopify-Access-Token": this.token,
      },
      body: JSON.stringify({ query, variables }),
    });
    if (!res.ok) throw new Error(`Shopify HTTP ${res.status}`);
    const body = await res.json();
    if (body.errors?.length) {
      // Includes THROTTLED; a retry from AutoBlog will usually succeed.
      throw new Error(`Shopify GraphQL: ${body.errors.map((e) => e.message).join("; ")}`);
    }
    return body.data;
  }
}

function unwrap(payload, name) {
  if (!payload) throw new Error(`${name}: empty response`);
  if (payload.userErrors?.length) {
    throw new Error(`${name}: ${payload.userErrors.map((e) => `${(e.field || []).join(".")} ${e.message}`).join("; ")}`);
  }
  if (!payload.article?.id) throw new Error(`${name}: no article returned`);
  return payload.article;
}

// ── AutoBlog signature verification (Web Crypto) ────────────────────────

/**
 * Verify `AutoBlog-Signature: t=<unix>,v1=<hex>`.
 * v1 = hex(HMAC-SHA256(key = full "whsec_…" secret as UTF-8, `${t}.${rawBody}`)).
 */
export async function verifyAutoBlogSignature(secret, header, rawBody, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!secret || !header) return false;

  let timestamp = null;
  const signatures = [];
  for (const part of header.split(",")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const key = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (key === "t" && /^\d+$/.test(value)) timestamp = value;
    else if (key === "v1" && /^[0-9a-f]{64}$/i.test(value)) signatures.push(value.toLowerCase());
  }
  if (timestamp === null || signatures.length === 0) return false;
  if (Math.abs(nowSeconds - Number(timestamp)) > SIGNATURE_TOLERANCE_SECONDS) return false;

  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(`${timestamp}.${rawBody}`));
  const expected = toHex(new Uint8Array(mac));

  let ok = false;
  for (const sig of signatures) ok = timingSafeEqual(expected, sig) || ok;
  return ok;
}

/** Constant-time comparison of two equal-length ASCII strings. */
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function toHex(bytes) {
  let out = "";
  for (const b of bytes) out += b.toString(16).padStart(2, "0");
  return out;
}

// ── Helpers ───────────────────────────────────────────────────────────────

function blogGid(id) {
  const value = String(id).trim();
  return value.startsWith("gid://") ? value : `gid://shopify/Blog/${value}`;
}

/** FAQ as a heading + definition list, appended to the article body. */
function faqHtml(faq) {
  if (!Array.isArray(faq)) return "";
  const items = faq
    .filter((f) => f && f.q && f.a)
    .map((f) => `\n<dt>${escapeHtml(f.q)}</dt>\n<dd>${escapeHtml(f.a)}</dd>`)
    .join("");
  return items ? `\n\n<h2>Frequently asked questions</h2>\n<dl class="autoblog-faq">${items}\n</dl>` : "";
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Quote a value for Shopify search syntax. */
function searchValue(value) {
  return `"${String(value).replace(/["\\]/g, "")}"`;
}

function stripUndefined(obj) {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined));
}

function json(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}
