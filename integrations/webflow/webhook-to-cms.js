/**
 * AutoBlog → Webflow CMS.
 *
 * Receives AutoBlog webhooks, verifies the signature, and upserts an item in
 * a Webflow CMS collection through the Data API v2. Items are matched by
 * slug (GET /v2/collections/{id}/items?slug=…), then published live.
 * post.unpublished takes the live item down and marks it as draft.
 *
 * Runs as a Cloudflare Worker (export default { fetch }) or on any runtime
 * with Fetch + Web Crypto (Node 20+, Deno, Bun) through handleWebhook().
 *
 * ── Environment ──────────────────────────────────────────────────────────
 *   WEBFLOW_TOKEN            Site API token with CMS read + write scope. Secret.
 *   WEBFLOW_COLLECTION_ID    ID of the blog posts collection.
 *   AUTOBLOG_WEBHOOK_SECRET  whsec_… shown once in AutoBlog → Integrations. Secret.
 *   WEBFLOW_PUBLISH          optional, "false" to leave items staged (default: publish live)
 *
 * ── Deploy (Cloudflare Workers) ─────────────────────────────────────────
 *   npx wrangler deploy webhook-to-cms.js --name autoblog-webflow
 *   npx wrangler secret put WEBFLOW_TOKEN
 *   npx wrangler secret put AUTOBLOG_WEBHOOK_SECRET
 *   Then add the Worker URL as a webhook in AutoBlog → Integrations.
 */

/**
 * AutoBlog field → Webflow field slug. Edit to match your collection
 * (Collection settings → each field shows its slug). Set a value to null to
 * skip a field. "name" and "slug" are built-in Webflow fields.
 *
 * Suggested field types: body = Rich text, summary = Plain text,
 * canonical-url = Link, published-date = Date/Time, reading-minutes = Number,
 * autoblog-id = Plain text.
 */
const FIELD_MAP = {
  title: "name",
  slug: "slug",
  html: "post-body",
  description: "post-summary",
  url: "canonical-url",
  publishedAt: "published-date",
  readingMinutes: "reading-minutes",
  keyword: null,
  id: "autoblog-id",
};

/** Append the FAQ to the rich-text body as a heading + definition list. */
const APPEND_FAQ_TO_BODY = true;

const WEBFLOW_API = "https://api.webflow.com/v2";
const SIGNATURE_TOLERANCE_SECONDS = 300;
const MAX_BODY_BYTES = 2 * 1024 * 1024;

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

  const missing = ["WEBFLOW_TOKEN", "WEBFLOW_COLLECTION_ID", "AUTOBLOG_WEBHOOK_SECRET"].filter((name) => !env[name]);
  if (missing.length) {
    console.error(`autoblog-webflow: missing env vars: ${missing.join(", ")}`);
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
  if (!event || !data || typeof data !== "object" || !data.slug) {
    return json(400, { error: "invalid_payload" });
  }

  try {
    const webflow = new WebflowClient(env.WEBFLOW_TOKEN, env.WEBFLOW_COLLECTION_ID);
    const publish = String(env.WEBFLOW_PUBLISH ?? "true").toLowerCase() !== "false";

    switch (event) {
      case "post.published":
      case "post.updated":
        return json(200, { received: true, ...(await upsertItem(webflow, data, publish)) });
      case "post.unpublished":
        return json(200, { received: true, ...(await unpublishItem(webflow, data)) });
      default:
        // Acknowledge unknown events so AutoBlog does not retry them.
        return json(200, { received: true, ignored: event });
    }
  } catch (err) {
    // Non-2xx → AutoBlog retries (up to 3 attempts). Never log tokens/secrets.
    console.error(`autoblog-webflow: ${event} ${data.slug} failed: ${err instanceof Error ? err.message : String(err)}`);
    return json(502, { error: "upstream_failed" });
  }
}

// ── CMS upsert ───────────────────────────────────────────────────────────

async function upsertItem(webflow, post, publish) {
  if (!post.title || typeof post.html !== "string") throw new Error("post payload missing title/html");

  const fieldData = mapFields({
    ...post,
    html: APPEND_FAQ_TO_BODY ? post.html + faqHtml(post.faq) : post.html,
  });

  const existing = await webflow.findBySlug(post.slug);
  const body = { isArchived: false, isDraft: false, fieldData };

  const item = existing
    ? await webflow.request("PATCH", `/items/${encodeURIComponent(existing.id)}`, body)
    : await webflow.request("POST", "/items", body);

  if (publish) await webflow.request("POST", "/items/publish", { itemIds: [item.id] });

  return { action: existing ? "updated" : "created", itemId: item.id, published: publish };
}

async function unpublishItem(webflow, data) {
  const existing = await webflow.findBySlug(data.slug);
  if (!existing) return { action: "ignored" };

  // Take the live version down (404 = it was never live), then mark it draft.
  await webflow.request("DELETE", `/items/${encodeURIComponent(existing.id)}/live`, undefined, [404]);
  await webflow.request("PATCH", `/items/${encodeURIComponent(existing.id)}`, { isDraft: true });

  return { action: "unpublished", itemId: existing.id };
}

/** Build Webflow fieldData from an AutoBlog Post using FIELD_MAP. */
function mapFields(post) {
  const fieldData = {};
  for (const [source, target] of Object.entries(FIELD_MAP)) {
    if (!target) continue;
    const value = post[source];
    if (value === undefined || value === null || value === "") continue;
    fieldData[target] = value;
  }
  return fieldData;
}

// ── Webflow Data API v2 client ───────────────────────────────────────────

class WebflowClient {
  constructor(token, collectionId) {
    if (!/^[a-f0-9]{24}$/i.test(String(collectionId))) {
      throw new Error("WEBFLOW_COLLECTION_ID does not look like a Webflow ID");
    }
    this.token = token;
    this.base = `${WEBFLOW_API}/collections/${collectionId}`;
  }

  async findBySlug(slug) {
    const res = await this.request("GET", `/items?slug=${encodeURIComponent(slug)}&limit=1`);
    const item = res.items?.[0];
    // Defensive: only trust an exact slug match.
    return item && item.fieldData?.slug === slug ? item : null;
  }

  async request(method, path, body, okStatuses = []) {
    const res = await fetch(this.base + path, {
      method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    if (okStatuses.includes(res.status)) return null;
    if (!res.ok) {
      // 429 (rate limit) included: AutoBlog's retry schedule (+30s, +2min) covers it.
      let detail = "";
      try {
        const err = await res.json();
        detail = err.message || err.code || "";
      } catch {
        /* non-JSON error body */
      }
      throw new Error(`Webflow ${method} ${path.split("?")[0]} → HTTP ${res.status}${detail ? `: ${detail}` : ""}`);
    }
    return res.status === 204 ? null : res.json();
  }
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

function faqHtml(faq) {
  if (!Array.isArray(faq)) return "";
  const items = faq
    .filter((f) => f && f.q && f.a)
    .map((f) => `<dt>${escapeHtml(f.q)}</dt><dd>${escapeHtml(f.a)}</dd>`)
    .join("");
  return items ? `<h2>Frequently asked questions</h2><dl>${items}</dl>` : "";
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function json(status, body, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}
