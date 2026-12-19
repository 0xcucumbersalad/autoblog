import { sql } from "drizzle-orm";
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import type { PlanId } from "../../shared/plans";

export * from "./auth-schema";

const id = () => text("id").primaryKey().$defaultFn(() => crypto.randomUUID());
const createdAt = () => integer("created_at", { mode: "timestamp_ms" }).notNull().default(sql`(unixepoch() * 1000)`);

/** Billing + ownership boundary. Every tenant query filters by orgId taken from the session, never the request body. */
export const orgs = sqliteTable("orgs", {
  id: id(),
  name: text("name").notNull(),
  plan: text("plan").$type<PlanId>().notNull().default("free"),
  postsUsedThisPeriod: integer("posts_used_this_period").notNull().default(0),
  periodEnd: integer("period_end", { mode: "timestamp_ms" }),
  createdAt: createdAt(),
});

export const orgMembers = sqliteTable(
  "org_members",
  {
    orgId: text("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    role: text("role").$type<"owner" | "member">().notNull().default("owner"),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.userId] }), index("org_members_user").on(t.userId)],
);

/** Bring-your-own OpenAI-compatible model. Required on free plan, optional on paid. API key encrypted with AES-GCM (server/crypto.ts). */
export const llmConfigs = sqliteTable("llm_configs", {
  orgId: text("org_id").primaryKey().references(() => orgs.id, { onDelete: "cascade" }),
  baseUrl: text("base_url").notNull(),
  model: text("model").notNull(),
  apiKeyCiphertext: text("api_key_ciphertext").notNull(),
  apiKeyIv: text("api_key_iv").notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

export interface Schedule {
  /** 0 = Sunday … 6 = Saturday */
  days: number[];
  /** "HH:MM" local time */
  time: string;
  /** IANA timezone, e.g. "America/Sao_Paulo" */
  timezone: string;
}

export const sites = sqliteTable(
  "sites",
  {
    id: id(),
    orgId: text("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
    domain: text("domain").notNull(),
    /** Hosted at <slug>.BLOG_ROOT_DOMAIN */
    slug: text("slug").notNull(),
    blogTitle: text("blog_title").notNull(),
    analysisJson: text("analysis_json", { mode: "json" }).$type<import("../../shared/analysis").Analysis>(),
    /** Pages read during scan, used for internal links. */
    pagesJson: text("pages_json", { mode: "json" }).$type<string[]>(),
    mode: text("mode").$type<"approval" | "autopilot">().notNull().default("approval"),
    scheduleJson: text("schedule_json", { mode: "json" }).$type<Schedule>(),
    /** Blog appearance: detected brand + owner overrides (shared/theme.ts). */
    themeJson: text("theme_json", { mode: "json" }).$type<import("../../shared/theme").SiteTheme>(),
    status: text("status").$type<"active" | "paused">().notNull().default("active"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("sites_slug").on(t.slug), index("sites_org").on(t.orgId)],
);

/** Custom hostname (blog.customer.com) or /blog path proxy registration. */
export const domains = sqliteTable(
  "domains",
  {
    id: id(),
    siteId: text("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
    hostname: text("hostname").notNull(),
    mode: text("mode").$type<"subdomain" | "path">().notNull(),
    cfHostnameId: text("cf_hostname_id"),
    status: text("status").$type<"pending" | "active" | "failed">().notNull().default("pending"),
    verificationJson: text("verification_json", { mode: "json" }).$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("domains_hostname").on(t.hostname)],
);

/** Topic backlog from the analysis; scheduler picks unused topics for slots. */
export const topics = sqliteTable(
  "topics",
  {
    id: id(),
    siteId: text("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
    blogType: text("blog_type").notNull(),
    title: text("title").notNull(),
    keyword: text("keyword"),
    estMonthlySearches: text("est_monthly_searches"),
    used: integer("used", { mode: "boolean" }).notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("topics_site").on(t.siteId, t.used)],
);

export type SlotStatus = "planned" | "drafting" | "awaiting_approval" | "scheduled" | "published" | "missed" | "failed";

/** One planned publish time. Workflow instance id = slot id (idempotent dispatch). */
export const slots = sqliteTable(
  "slots",
  {
    id: id(),
    siteId: text("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
    publishAt: integer("publish_at", { mode: "timestamp_ms" }).notNull(),
    status: text("status").$type<SlotStatus>().notNull().default("planned"),
    topicId: text("topic_id"),
    postId: text("post_id"),
    workflowStarted: integer("workflow_started", { mode: "boolean" }).notNull().default(false),
    /** Human-readable reason when status is failed/missed. */
    error: text("error"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("slots_site_time").on(t.siteId, t.publishAt), index("slots_due").on(t.status, t.publishAt)],
);

export const posts = sqliteTable(
  "posts",
  {
    id: id(),
    siteId: text("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
    slotId: text("slot_id"),
    title: text("title").notNull(),
    slug: text("slug").notNull(),
    description: text("description").notNull().default(""),
    keyword: text("keyword"),
    blogType: text("blog_type"),
    markdown: text("markdown").notNull(),
    /** Sanitized HTML rendered from markdown. Never store or serve raw LLM HTML. */
    html: text("html").notNull(),
    faqJson: text("faq_json", { mode: "json" }).$type<{ q: string; a: string }[]>(),
    status: text("status").$type<"draft" | "scheduled" | "published">().notNull().default("draft"),
    publishedAt: integer("published_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull().default(sql`(unixepoch() * 1000)`),
  },
  (t) => [uniqueIndex("posts_site_slug").on(t.siteId, t.slug), index("posts_site_status").on(t.siteId, t.status, t.publishedAt)],
);

/** Team invites. Token is single-use, hashed (SHA-256 hex) at rest. */
export const orgInvites = sqliteTable(
  "org_invites",
  {
    id: id(),
    orgId: text("org_id").notNull().references(() => orgs.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: text("role").$type<"owner" | "member">().notNull().default("member"),
    tokenHash: text("token_hash").notNull(),
    invitedBy: text("invited_by").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    acceptedAt: integer("accepted_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("org_invites_token").on(t.tokenHash), index("org_invites_org").on(t.orgId)],
);

/**
 * Blog analytics, aggregated per day (UTC "YYYY-MM-DD"). Cookieless: visitors are counted with a
 * daily-rotating salted hash of ip+user-agent kept only in KV for 24h, never stored here.
 * postId = "" for index/list pages.
 */
export const pageViewsDaily = sqliteTable(
  "page_views_daily",
  {
    siteId: text("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
    postId: text("post_id").notNull().default(""),
    day: text("day").notNull(),
    views: integer("views").notNull().default(0),
    visitors: integer("visitors").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.postId, t.day] })],
);

export const referrersDaily = sqliteTable(
  "referrers_daily",
  {
    siteId: text("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    /** Referrer hostname, or "direct" / "search:google" style buckets. */
    source: text("source").notNull(),
    views: integer("views").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.day, t.source] })],
);

export const countriesDaily = sqliteTable(
  "countries_daily",
  {
    siteId: text("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    country: text("country").notNull(),
    views: integer("views").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.day, t.country] })],
);

/** Platform admin audit trail (plan overrides, site pauses, etc.). */
export const adminAudit = sqliteTable("admin_audit", {
  id: id(),
  adminUserId: text("admin_user_id").notNull(),
  action: text("action").notNull(),
  targetType: text("target_type").notNull(),
  targetId: text("target_id").notNull(),
  detailJson: text("detail_json", { mode: "json" }).$type<Record<string, unknown>>(),
  createdAt: createdAt(),
});

/**
 * Public Content API keys (read-only, published content of one site). Format `ab_pk_<32 base62>`.
 * Only a SHA-256 hash is stored; `prefix` (first 12 chars) is shown in the dashboard.
 */
export const apiKeys = sqliteTable(
  "api_keys",
  {
    id: id(),
    siteId: text("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    prefix: text("prefix").notNull(),
    keyHash: text("key_hash").notNull(),
    /** Optional comma-separated list of allowed browser origins for CORS (embed use). Empty = any. */
    allowedOrigins: text("allowed_origins"),
    createdBy: text("created_by").notNull(),
    lastUsedAt: integer("last_used_at", { mode: "timestamp_ms" }),
    revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("api_keys_hash").on(t.keyHash), index("api_keys_site").on(t.siteId)],
);

export type WebhookEvent = "post.published" | "post.updated" | "post.unpublished";

/** Outgoing webhooks so customers can sync posts into their own CMS. Secret encrypted (server/crypto.ts). */
export const webhooks = sqliteTable(
  "webhooks",
  {
    id: id(),
    siteId: text("site_id").notNull().references(() => sites.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    secretCiphertext: text("secret_ciphertext").notNull(),
    secretIv: text("secret_iv").notNull(),
    events: text("events", { mode: "json" }).$type<WebhookEvent[]>().notNull(),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    lastStatus: integer("last_status"),
    lastError: text("last_error"),
    lastDeliveredAt: integer("last_delivered_at", { mode: "timestamp_ms" }),
    createdAt: createdAt(),
  },
  (t) => [index("webhooks_site").on(t.siteId)],
);
