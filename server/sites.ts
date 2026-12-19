// Owner: auth-dashboard agent. Business logic shared by the Hono API (server/api/{sites,posts,settings}.ts)
// and the dashboard loaders/actions. Every function takes orgId from the caller's session and scopes by it.
import { and, asc, count, desc, eq, gte, inArray, sql } from "drizzle-orm";
import type { AnalyzeResponse } from "../shared/analysis";
import { PLANS, postLimitFor, type PlanLimits } from "../shared/plans";
import { testModelConnection } from "./ai";
import { purgeSiteCache } from "./blog/cache";
import { dispatchWebhooks } from "./public-api/webhooks";
import { background } from "./background";
import { decryptSecret, encryptSecret } from "./crypto";
import { schema, type Db } from "./db";
import type { Schedule, SlotStatus } from "./db/schema";
import { renderMarkdown } from "./markdown";
import { canAddSite, canWriteNow } from "./quota";
import { assertPublicHttpUrl } from "./security/ssrf";

export type Site = typeof schema.sites.$inferSelect;
export type Post = typeof schema.posts.$inferSelect;
export type Slot = typeof schema.slots.$inferSelect;
export type Topic = typeof schema.topics.$inferSelect;
export type Org = typeof schema.orgs.$inferSelect;

/** Thrown by helpers; API maps to JSON `{ error }` with `status`, loaders/actions map to responses. */
export class HttpError extends Error {
  constructor(
    public status: 400 | 401 | 402 | 403 | 404 | 409 | 422 | 500 | 502,
    message: string,
  ) {
    super(message);
  }
}

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested in test/dashboard)
// ---------------------------------------------------------------------------

const RESERVED_SLUGS = new Set(["www", "app", "api", "admin", "blog", "edge", "mail", "dashboard", "static", "assets", "cdn", "status", "help", "docs"]);
const SECOND_LEVEL = new Set(["co", "com", "org", "net", "ac", "gov", "edu"]);

/** "https://www.brewlab-coffee.com/x" -> "brewlab-coffee"; "shop.acme.co.uk" -> "shop-acme". */
export function slugFromDomain(domain: string): string {
  let host = domain.trim().toLowerCase();
  host = host.replace(/^[a-z]+:\/\//, "").split(/[/?#]/)[0]!.split(":")[0]!;
  const labels = host.split(".").filter(Boolean);
  if (labels[0] === "www") labels.shift();
  if (labels.length > 1) labels.pop();
  if (labels.length > 1 && SECOND_LEVEL.has(labels[labels.length - 1]!)) labels.pop();
  const slug = labels
    .join("-")
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40)
    .replace(/-$/, "");
  return slug || "blog";
}

/** First free slug: base, base-2, base-3… Reserved words always get a suffix. */
export function uniqueSlug(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  if (!used.has(base) && !RESERVED_SLUGS.has(base)) return base;
  for (let i = 2; ; i++) {
    const candidate = `${base}-${i}`;
    if (!used.has(candidate)) return candidate;
  }
}

export function blogTitleFor(brand: string): string {
  const b = brand.trim() || "Our";
  return `${b} Journal`.slice(0, 120);
}

export function isValidTimezone(tz: unknown): tz is string {
  if (typeof tz !== "string" || !tz || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export function validateSchedule(input: unknown): Result<Schedule> {
  if (!input || typeof input !== "object") return { ok: false, error: "Schedule is required" };
  const { days, time, timezone } = input as Record<string, unknown>;
  if (!Array.isArray(days) || days.length === 0) return { ok: false, error: "Pick at least one day" };
  if (!days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) return { ok: false, error: "Days must be 0 (Sunday) to 6 (Saturday)" };
  if (new Set(days).size !== days.length) return { ok: false, error: "Days must be unique" };
  if (typeof time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { ok: false, error: "Time must be HH:MM (24h)" };
  if (!isValidTimezone(timezone)) return { ok: false, error: "Unknown timezone" };
  return { ok: true, value: { days: [...(days as number[])].sort((a, b) => a - b), time, timezone } };
}

export function defaultSchedule(timezone: unknown): Schedule {
  return { days: [2, 4], time: "09:00", timezone: isValidTimezone(timezone) ? timezone : "UTC" };
}

/** "sk-abc…wxyz" style hint; never more than the last 4 chars. */
export function keyHint(apiKey: string): string {
  return `…${apiKey.slice(-4)}`;
}

export function validateLlmInput(input: unknown): Result<{ baseUrl: string; apiKey: string; model: string }> {
  if (!input || typeof input !== "object") return { ok: false, error: "Missing fields" };
  const { baseUrl, apiKey, model } = input as Record<string, unknown>;
  if (typeof baseUrl !== "string" || !baseUrl.trim()) return { ok: false, error: "Base URL is required" };
  let url: URL;
  try {
    url = new URL(baseUrl.trim());
  } catch {
    return { ok: false, error: "Base URL is not a valid URL" };
  }
  if (url.protocol !== "https:") return { ok: false, error: "Base URL must use https" };
  if (url.username || url.password) return { ok: false, error: "Put credentials in the API key field, not the URL" };
  if (typeof model !== "string" || !model.trim() || model.length > 200) return { ok: false, error: "Model name is required" };
  if (typeof apiKey !== "string" || apiKey.length > 1000) return { ok: false, error: "API key is invalid" };
  return { ok: true, value: { baseUrl: url.toString().replace(/\/+$/, ""), apiKey: apiKey.trim(), model: model.trim() } };
}

export function planFor(org: Pick<Org, "plan">): PlanLimits {
  return PLANS[org.plan] ?? PLANS.free;
}

// ---------------------------------------------------------------------------
// Org + settings
// ---------------------------------------------------------------------------

export async function getOrg(db: Db, orgId: string): Promise<Org> {
  const org = await db.query.orgs.findFirst({ where: eq(schema.orgs.id, orgId) });
  if (!org) throw new HttpError(404, "Workspace not found");
  return org;
}

export interface LlmSummary {
  baseUrl: string;
  model: string;
  hasKey: true;
  keyHint: string;
  updatedAt: number;
}

export async function getLlmSummary(env: Env, db: Db, orgId: string): Promise<LlmSummary | null> {
  const row = await db.query.llmConfigs.findFirst({ where: eq(schema.llmConfigs.orgId, orgId) });
  if (!row) return null;
  let hint = "…";
  try {
    hint = keyHint(await decryptSecret(env, row.apiKeyCiphertext, row.apiKeyIv));
  } catch {
    // key rotated or unreadable; still report that one is stored
  }
  return { baseUrl: row.baseUrl, model: row.model, hasKey: true, keyHint: hint, updatedAt: row.updatedAt.getTime() };
}

/** Monthly post limit for this org right now (own AI key lifts it to the plan's fair-use cap). */
export async function postLimitForOrg(db: Db, orgId: string, plan: PlanLimits): Promise<number> {
  const own = await db.query.llmConfigs.findFirst({ where: eq(schema.llmConfigs.orgId, orgId), columns: { orgId: true } });
  return postLimitFor(plan, Boolean(own));
}

export async function getSettings(env: Env, db: Db, orgId: string) {
  const org = await getOrg(db, orgId);
  const plan = planFor(org);
  const postsLimit = await postLimitForOrg(db, orgId, plan);
  return {
    org: {
      id: org.id,
      name: org.name,
      plan: org.plan,
      planName: plan.name,
      postsUsed: org.postsUsedThisPeriod,
      postsLimit,
      sitesLimit: plan.sites,
      periodEnd: org.periodEnd?.getTime() ?? null,
      requiresOwnModel: plan.requiresOwnModel,
      autopilot: plan.autopilot,
    },
    llm: await getLlmSummary(env, db, orgId),
  };
}

/** Calls the analyze-ai contract `testModelConnection` and normalizes its result. */
export async function testLlm(cfg: { baseUrl: string; apiKey: string; model: string }): Promise<Result<true>> {
  try {
    assertPublicHttpUrl(cfg.baseUrl);
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Base URL is not allowed" };
  }
  try {
    const res = await testModelConnection(cfg);
    return res.ok ? { ok: true, value: true } : { ok: false, error: res.error };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "The model did not respond" };
  }
}

/** Resolves the key to test with: a blank key reuses the stored one (lets users change model without retyping). */
async function resolveLlmInput(env: Env, db: Db, orgId: string, input: unknown) {
  const v = validateLlmInput(input);
  if (!v.ok) throw new HttpError(400, v.error);
  let { apiKey } = v.value;
  if (!apiKey) {
    const row = await db.query.llmConfigs.findFirst({ where: eq(schema.llmConfigs.orgId, orgId) });
    if (!row) throw new HttpError(400, "API key is required");
    apiKey = await decryptSecret(env, row.apiKeyCiphertext, row.apiKeyIv);
  }
  return { ...v.value, apiKey };
}

export async function testLlmConfig(env: Env, db: Db, orgId: string, input: unknown): Promise<Result<true>> {
  const cfg = await resolveLlmInput(env, db, orgId, input);
  return testLlm(cfg);
}

export async function saveLlmConfig(env: Env, db: Db, orgId: string, input: unknown): Promise<LlmSummary> {
  const cfg = await resolveLlmInput(env, db, orgId, input);
  const test = await testLlm(cfg);
  if (!test.ok) throw new HttpError(422, `Connection test failed: ${test.error}`);
  const { ciphertext, iv } = await encryptSecret(env, cfg.apiKey);
  const now = new Date();
  await db
    .insert(schema.llmConfigs)
    .values({ orgId, baseUrl: cfg.baseUrl, model: cfg.model, apiKeyCiphertext: ciphertext, apiKeyIv: iv, updatedAt: now })
    .onConflictDoUpdate({
      target: schema.llmConfigs.orgId,
      set: { baseUrl: cfg.baseUrl, model: cfg.model, apiKeyCiphertext: ciphertext, apiKeyIv: iv, updatedAt: now },
    });
  return { baseUrl: cfg.baseUrl, model: cfg.model, hasKey: true, keyHint: keyHint(cfg.apiKey), updatedAt: now.getTime() };
}

export async function deleteLlmConfig(db: Db, orgId: string): Promise<void> {
  await db.delete(schema.llmConfigs).where(eq(schema.llmConfigs.orgId, orgId));
}

// ---------------------------------------------------------------------------
// Sites
// ---------------------------------------------------------------------------

export async function getOwnedSite(db: Db, orgId: string, siteId: string): Promise<Site> {
  const site = await db.query.sites.findFirst({ where: and(eq(schema.sites.id, siteId), eq(schema.sites.orgId, orgId)) });
  if (!site) throw new HttpError(404, "Site not found");
  return site;
}

export interface SiteOverview {
  id: string;
  domain: string;
  slug: string;
  blogTitle: string;
  status: Site["status"];
  mode: Site["mode"];
  timezone: string;
  nextPublishAt: number | null;
  awaitingApproval: number;
  published: number;
}

export async function listSites(db: Db, orgId: string): Promise<SiteOverview[]> {
  const rows = await db.select().from(schema.sites).where(eq(schema.sites.orgId, orgId)).orderBy(asc(schema.sites.createdAt));
  if (rows.length === 0) return [];
  const ids = rows.map((s) => s.id);
  const now = new Date();
  const [next, awaiting, published] = await Promise.all([
    db
      .select({ siteId: schema.slots.siteId, at: sql<number>`min(${schema.slots.publishAt})` })
      .from(schema.slots)
      .where(
        and(
          inArray(schema.slots.siteId, ids),
          gte(schema.slots.publishAt, now),
          inArray(schema.slots.status, ["planned", "drafting", "awaiting_approval", "scheduled"]),
        ),
      )
      .groupBy(schema.slots.siteId),
    db
      .select({ siteId: schema.slots.siteId, n: count() })
      .from(schema.slots)
      .where(and(inArray(schema.slots.siteId, ids), eq(schema.slots.status, "awaiting_approval")))
      .groupBy(schema.slots.siteId),
    db
      .select({ siteId: schema.posts.siteId, n: count() })
      .from(schema.posts)
      .where(and(inArray(schema.posts.siteId, ids), eq(schema.posts.status, "published")))
      .groupBy(schema.posts.siteId),
  ]);
  const by = <T extends { siteId: string }>(arr: T[]) => new Map(arr.map((r) => [r.siteId, r]));
  const nextM = by(next);
  const awaitM = by(awaiting);
  const pubM = by(published);
  return rows.map((s) => ({
    id: s.id,
    domain: s.domain,
    slug: s.slug,
    blogTitle: s.blogTitle,
    status: s.status,
    mode: s.mode,
    timezone: s.scheduleJson?.timezone ?? "UTC",
    nextPublishAt: nextM.get(s.id)?.at != null ? Number(nextM.get(s.id)!.at) : null,
    awaitingApproval: awaitM.get(s.id)?.n ?? 0,
    published: pubM.get(s.id)?.n ?? 0,
  }));
}

async function pickSlug(db: Db, domain: string): Promise<string> {
  const base = slugFromDomain(domain);
  const taken = await db
    .select({ slug: schema.sites.slug })
    .from(schema.sites)
    .where(sql`${schema.sites.slug} = ${base} or ${schema.sites.slug} like ${base + "-%"}`);
  return uniqueSlug(
    base,
    taken.map((t) => t.slug),
  );
}

export async function claimSite(env: Env, db: Db, orgId: string, input: { claimToken?: unknown; timezone?: unknown }): Promise<Site> {
  const token = typeof input.claimToken === "string" ? input.claimToken.trim() : "";
  if (!token || token.length > 200 || !/^[A-Za-z0-9_-]+$/.test(token)) throw new HttpError(400, "Invalid claim token");
  const key = `claim:${token}`;
  const scan = await env.CACHE.get<AnalyzeResponse>(key, "json");
  if (!scan?.analysis || !scan.domain) throw new HttpError(404, "This scan has expired. Run it again.");

  const quota = await canAddSite(db, orgId);
  if (!quota.ok) throw new HttpError(402, quota.reason);

  // Same org claiming the same domain twice (refresh, double-submit): return the existing site.
  const existing = await db.query.sites.findFirst({ where: and(eq(schema.sites.orgId, orgId), eq(schema.sites.domain, scan.domain)) });
  if (existing) {
    await env.CACHE.delete(key);
    return existing;
  }

  const slug = await pickSlug(db, scan.domain);
  const siteId = crypto.randomUUID();
  const topicRows = scan.analysis.blogTypes.flatMap((bt) =>
    bt.titles.map((title) => ({
      siteId,
      blogType: bt.type,
      title: title.slice(0, 300),
      keyword: null,
      estMonthlySearches: bt.estMonthlySearches ?? null,
    })),
  );
  await db.batch([
    db.insert(schema.sites).values({
      id: siteId,
      orgId,
      domain: scan.domain,
      slug,
      blogTitle: blogTitleFor(scan.analysis.brand),
      analysisJson: scan.analysis,
      pagesJson: scan.pagesRead ?? [],
      themeJson: { detected: scan.brand ?? null, overrides: {} },
      mode: "approval",
      scheduleJson: defaultSchedule(input.timezone),
      status: "active",
    }),
    ...(topicRows.length ? [db.insert(schema.topics).values(topicRows)] : []),
  ]);
  await env.CACHE.delete(key);
  return getOwnedSite(db, orgId, siteId);
}

export async function updateSite(env: Env, db: Db, orgId: string, siteId: string, patch: Record<string, unknown>): Promise<Site> {
  const site = await getOwnedSite(db, orgId, siteId);
  const set: Partial<typeof schema.sites.$inferInsert> = {};
  if (patch.blogTitle !== undefined) {
    if (typeof patch.blogTitle !== "string" || !patch.blogTitle.trim() || patch.blogTitle.length > 120) throw new HttpError(400, "Blog title must be 1–120 characters");
    set.blogTitle = patch.blogTitle.trim();
  }
  if (patch.mode !== undefined) {
    if (patch.mode !== "approval" && patch.mode !== "autopilot") throw new HttpError(400, "Mode must be approval or autopilot");
    if (patch.mode === "autopilot" && !planFor(await getOrg(db, orgId)).autopilot) throw new HttpError(402, "Autopilot is not included in your plan");
    set.mode = patch.mode;
  }
  if (patch.schedule !== undefined) {
    const v = validateSchedule(patch.schedule);
    if (!v.ok) throw new HttpError(400, v.error);
    set.scheduleJson = v.value;
  }
  if (patch.status !== undefined) {
    if (patch.status !== "active" && patch.status !== "paused") throw new HttpError(400, "Status must be active or paused");
    set.status = patch.status;
  }
  if (Object.keys(set).length === 0) return site;
  await db.update(schema.sites).set(set).where(and(eq(schema.sites.id, siteId), eq(schema.sites.orgId, orgId)));
  // Future planned slots no longer match a changed schedule; the dispatcher refills them.
  if (set.scheduleJson || set.status === "paused") {
    await db
      .delete(schema.slots)
      .where(and(eq(schema.slots.siteId, siteId), eq(schema.slots.status, "planned"), eq(schema.slots.workflowStarted, false)));
  }
  if (set.blogTitle) await purgeSiteCache(env, siteId).catch(() => {});
  return { ...site, ...set } as Site;
}

export async function deleteSite(env: Env, db: Db, orgId: string, siteId: string): Promise<void> {
  await getOwnedSite(db, orgId, siteId);
  await db.delete(schema.sites).where(and(eq(schema.sites.id, siteId), eq(schema.sites.orgId, orgId)));
  await purgeSiteCache(env, siteId).catch(() => {});
}

// ---------------------------------------------------------------------------
// Topics
// ---------------------------------------------------------------------------

export async function listTopics(db: Db, orgId: string, siteId: string): Promise<Topic[]> {
  await getOwnedSite(db, orgId, siteId);
  return db.select().from(schema.topics).where(eq(schema.topics.siteId, siteId)).orderBy(asc(schema.topics.used), desc(schema.topics.createdAt));
}

export async function addTopic(db: Db, orgId: string, siteId: string, input: { title?: unknown; blogType?: unknown; keyword?: unknown }): Promise<Topic> {
  await getOwnedSite(db, orgId, siteId);
  const title = typeof input.title === "string" ? input.title.trim() : "";
  if (!title || title.length > 300) throw new HttpError(400, "Topic title must be 1–300 characters");
  const blogType = typeof input.blogType === "string" && input.blogType.trim() ? input.blogType.trim().slice(0, 60) : "custom";
  const keyword = typeof input.keyword === "string" && input.keyword.trim() ? input.keyword.trim().slice(0, 120) : null;
  const [row] = await db.insert(schema.topics).values({ siteId, title, blogType, keyword }).returning();
  return row!;
}

export async function deleteTopic(db: Db, orgId: string, siteId: string, topicId: string): Promise<void> {
  await getOwnedSite(db, orgId, siteId);
  const res = await db
    .delete(schema.topics)
    .where(and(eq(schema.topics.id, topicId), eq(schema.topics.siteId, siteId)))
    .returning({ id: schema.topics.id });
  if (res.length === 0) throw new HttpError(404, "Topic not found");
}

// ---------------------------------------------------------------------------
// Slots + posts
// ---------------------------------------------------------------------------

export interface UpcomingSlot {
  id: string;
  publishAt: number;
  status: SlotStatus;
  topicTitle: string | null;
  error: string | null;
  post: { id: string; title: string; status: Post["status"] } | null;
}

export async function listUpcoming(db: Db, orgId: string, siteId: string): Promise<UpcomingSlot[]> {
  await getOwnedSite(db, orgId, siteId);
  const since = new Date(Date.now() - 24 * 3600 * 1000);
  const rows = await db
    .select({
      id: schema.slots.id,
      publishAt: schema.slots.publishAt,
      status: schema.slots.status,
      error: schema.slots.error,
      topicTitle: schema.topics.title,
      postId: schema.posts.id,
      postTitle: schema.posts.title,
      postStatus: schema.posts.status,
    })
    .from(schema.slots)
    .leftJoin(schema.topics, eq(schema.topics.id, schema.slots.topicId))
    .leftJoin(schema.posts, and(eq(schema.posts.id, schema.slots.postId), eq(schema.posts.siteId, siteId)))
    .where(
      and(
        eq(schema.slots.siteId, siteId),
        sql`(${schema.slots.publishAt} >= ${since.getTime()} or ${schema.slots.status} in ('awaiting_approval', 'missed', 'failed'))`,
        sql`${schema.slots.status} != 'published'`,
      ),
    )
    .orderBy(asc(schema.slots.publishAt))
    .limit(60);
  return rows.map((r) => ({
    id: r.id,
    publishAt: r.publishAt.getTime(),
    status: r.status,
    topicTitle: r.topicTitle,
    error: r.status === "missed" || r.status === "failed" ? r.error : null,
    post: r.postId ? { id: r.postId, title: r.postTitle!, status: r.postStatus! } : null,
  }));
}

export type PostListItem = Pick<Post, "id" | "title" | "slug" | "status" | "blogType" | "slotId"> & { publishedAt: number | null; updatedAt: number };

export async function listPosts(db: Db, orgId: string, siteId: string, status?: Post["status"]): Promise<PostListItem[]> {
  await getOwnedSite(db, orgId, siteId);
  const rows = await db
    .select({
      id: schema.posts.id,
      title: schema.posts.title,
      slug: schema.posts.slug,
      status: schema.posts.status,
      blogType: schema.posts.blogType,
      slotId: schema.posts.slotId,
      publishedAt: schema.posts.publishedAt,
      updatedAt: schema.posts.updatedAt,
    })
    .from(schema.posts)
    .where(status ? and(eq(schema.posts.siteId, siteId), eq(schema.posts.status, status)) : eq(schema.posts.siteId, siteId))
    .orderBy(desc(schema.posts.publishedAt), desc(schema.posts.updatedAt))
    .limit(200);
  return rows.map((r) => ({ ...r, publishedAt: r.publishedAt?.getTime() ?? null, updatedAt: r.updatedAt.getTime() }));
}

/** Post joined to its site, both checked against orgId. */
export async function getOwnedPost(db: Db, orgId: string, postId: string): Promise<{ post: Post; site: Site }> {
  const rows = await db
    .select({ post: schema.posts, site: schema.sites })
    .from(schema.posts)
    .innerJoin(schema.sites, eq(schema.sites.id, schema.posts.siteId))
    .where(and(eq(schema.posts.id, postId), eq(schema.sites.orgId, orgId)))
    .limit(1);
  if (!rows[0]) throw new HttpError(404, "Post not found");
  return rows[0];
}

export async function getPostSlot(db: Db, post: Post): Promise<Slot | null> {
  if (!post.slotId) return null;
  return (await db.query.slots.findFirst({ where: and(eq(schema.slots.id, post.slotId), eq(schema.slots.siteId, post.siteId)) })) ?? null;
}

export async function updatePost(env: Env, db: Db, orgId: string, postId: string, patch: Record<string, unknown>): Promise<Post> {
  const { post } = await getOwnedPost(db, orgId, postId);
  const set: Partial<typeof schema.posts.$inferInsert> = {};
  if (patch.title !== undefined) {
    if (typeof patch.title !== "string" || !patch.title.trim() || patch.title.length > 200) throw new HttpError(400, "Title must be 1–200 characters");
    set.title = patch.title.trim();
  }
  if (patch.description !== undefined) {
    if (typeof patch.description !== "string" || patch.description.length > 320) throw new HttpError(400, "Meta description must be at most 320 characters");
    set.description = patch.description.trim();
  }
  if (patch.markdown !== undefined) {
    if (typeof patch.markdown !== "string" || !patch.markdown.trim()) throw new HttpError(400, "Post body can't be empty");
    if (patch.markdown.length > 200_000) throw new HttpError(400, "Post body is too long");
    set.markdown = patch.markdown;
    set.html = renderMarkdown(patch.markdown);
  }
  if (Object.keys(set).length === 0) return post;
  set.updatedAt = new Date();
  const [updated] = await db
    .update(schema.posts)
    .set(set)
    .where(and(eq(schema.posts.id, postId), eq(schema.posts.siteId, post.siteId)))
    .returning();
  if (post.status === "published") {
    await purgeSiteCache(env, post.siteId);
    dispatchWebhooks(env, background, post.siteId, "post.updated", post.id);
  }
  return updated!;
}

/** Approve a draft waiting in its workflow: slot -> scheduled, send the "approved" event. */
export async function approvePost(env: Env, db: Db, orgId: string, postId: string): Promise<Slot> {
  const { post } = await getOwnedPost(db, orgId, postId);
  const slot = await getPostSlot(db, post);
  if (!slot) throw new HttpError(409, "This post isn't attached to a scheduled slot");
  if (slot.status === "scheduled") return slot;
  if (slot.status !== "awaiting_approval") {
    throw new HttpError(409, slot.status === "missed" ? "The publish time for this draft has passed. Write a new post instead." : "This post isn't waiting for approval");
  }
  await db.update(schema.slots).set({ status: "scheduled" }).where(eq(schema.slots.id, slot.id));
  try {
    const instance = await env.POST_WORKFLOW.get(slot.id);
    await instance.sendEvent({ type: "approved", payload: {} });
  } catch (e) {
    await db.update(schema.slots).set({ status: "awaiting_approval" }).where(eq(schema.slots.id, slot.id));
    console.error("approve: sendEvent failed", slot.id, e);
    throw new HttpError(502, "Couldn't reach the publishing job. Try again in a minute.");
  }
  await db.update(schema.posts).set({ status: "scheduled", updatedAt: new Date() }).where(eq(schema.posts.id, post.id));
  return { ...slot, status: "scheduled" };
}

export async function unpublishPost(env: Env, db: Db, orgId: string, postId: string): Promise<Post> {
  const { post } = await getOwnedPost(db, orgId, postId);
  if (post.status !== "published") throw new HttpError(409, "Post isn't published");
  const [updated] = await db
    .update(schema.posts)
    .set({ status: "draft", publishedAt: null, updatedAt: new Date() })
    .where(eq(schema.posts.id, post.id))
    .returning();
  await purgeSiteCache(env, post.siteId);
  dispatchWebhooks(env, background, post.siteId, "post.unpublished", post.id);
  return updated!;
}

export const WRITE_NOW_LEAD_MS = 5 * 60 * 1000;
export const APPROVAL_LEAD_MS = 48 * 3600 * 1000;

/** Publish time for a manual "write now": soon on autopilot, 48h out in approval mode so there is time to review. */
export function writeNowPublishAt(mode: Site["mode"], now = Date.now()): number {
  return now + (mode === "approval" ? APPROVAL_LEAD_MS : WRITE_NOW_LEAD_MS);
}

export async function writeNow(env: Env, db: Db, orgId: string, input: { siteId?: unknown; topicId?: unknown }): Promise<Slot> {
  if (typeof input.siteId !== "string") throw new HttpError(400, "siteId is required");
  const site = await getOwnedSite(db, orgId, input.siteId);
  const quota = await canWriteNow(db, orgId);
  if (!quota.ok) throw new HttpError(402, quota.reason);
  let topicId: string | null = null;
  if (input.topicId !== undefined && input.topicId !== null && input.topicId !== "") {
    if (typeof input.topicId !== "string") throw new HttpError(400, "Invalid topic");
    const topic = await db.query.topics.findFirst({ where: and(eq(schema.topics.id, input.topicId), eq(schema.topics.siteId, site.id)) });
    if (!topic) throw new HttpError(404, "Topic not found");
    topicId = topic.id;
  }
  const [slot] = await db
    .insert(schema.slots)
    .values({ siteId: site.id, publishAt: new Date(writeNowPublishAt(site.mode)), status: "planned", topicId, workflowStarted: false })
    .returning();
  if (topicId) await db.update(schema.topics).set({ used: true }).where(eq(schema.topics.id, topicId));
  try {
    await env.POST_WORKFLOW.create({ id: slot!.id, params: { slotId: slot!.id } });
  } catch (e) {
    console.error("writeNow: workflow create failed", slot!.id, e);
    await db.delete(schema.slots).where(eq(schema.slots.id, slot!.id));
    if (topicId) await db.update(schema.topics).set({ used: false }).where(eq(schema.topics.id, topicId));
    throw new HttpError(502, "Couldn't start writing. Try again in a minute.");
  }
  await db.update(schema.slots).set({ workflowStarted: true }).where(eq(schema.slots.id, slot!.id));
  return { ...slot!, workflowStarted: true };
}

// ---------------------------------------------------------------------------
// Route action helpers (dashboard loaders/actions)
// ---------------------------------------------------------------------------

/** `{ error }` payload for an action from any thrown value. Non-HttpErrors are logged and hidden. */
export function actionFailure(e: unknown): { ok: false; error: string; status: number } {
  if (e instanceof HttpError) return { ok: false, error: e.message, status: e.status };
  console.error(e);
  return { ok: false, error: "Something went wrong. Try again.", status: 500 };
}

/** Loader helper: HttpError(404) -> 404 Response for the route ErrorBoundary. */
export function rethrowAsResponse(e: unknown): never {
  if (e instanceof HttpError) throw new Response(e.message, { status: e.status });
  throw e;
}

export type LlmActionData = { ok: true; intent: "test-llm" | "save-llm" | "delete-llm" } | { ok: false; intent: string; error: string };

/** Handles the LlmForm intents for any route action. Returns null for other intents. */
export async function handleLlmIntent(env: Env, db: Db, orgId: string, form: FormData): Promise<LlmActionData | null> {
  const intent = String(form.get("intent") ?? "");
  if (intent !== "test-llm" && intent !== "save-llm" && intent !== "delete-llm") return null;
  const input = { baseUrl: form.get("baseUrl"), apiKey: form.get("apiKey") ?? "", model: form.get("model") };
  try {
    if (intent === "delete-llm") {
      await deleteLlmConfig(db, orgId);
      return { ok: true, intent };
    }
    if (intent === "test-llm") {
      const res = await testLlmConfig(env, db, orgId, input);
      return res.ok ? { ok: true, intent } : { ok: false, intent, error: `Connection failed: ${res.error}` };
    }
    await saveLlmConfig(env, db, orgId, input);
    return { ok: true, intent };
  } catch (e) {
    return { ok: false, intent, error: actionFailure(e).error };
  }
}
