import { WorkflowEntrypoint, type WorkflowEvent, type WorkflowStep, type WorkflowStepConfig } from "cloudflare:workers";
import { NonRetryableError } from "cloudflare:workflows";
import { and, eq, inArray, like, ne, notInArray } from "drizzle-orm";
import { PLANS } from "../../shared/plans";
import { getModelForOrg, writePost, type PostDraft } from "../ai";
import { purgeSiteCache } from "../blog/cache";
import { getDb, type Db } from "../db";
import { orgMembers, orgs, posts, sites, slots, topics, user, type SlotStatus } from "../db/schema";
import { sendEmail } from "../email";
import { renderMarkdown } from "../markdown";
import { consumePost, canGeneratePost } from "../quota";
import { deliverWebhooks } from "../public-api/webhooks";
import { APPROVAL_EVENT } from "../scheduling";
import { orderTopicsRoundRobin } from "../scheduling/topics";

// Owner: scheduler-blog agent.
export interface GeneratePostParams {
  slotId: string;
}

const DB_STEP: WorkflowStepConfig = { retries: { limit: 3, delay: "5 seconds", backoff: "exponential" }, timeout: "2 minutes" };
const LLM_STEP: WorkflowStepConfig = { retries: { limit: 3, delay: "30 seconds", backoff: "exponential" }, timeout: "10 minutes" };
const MIN_APPROVAL_WAIT_MS = 60_000;
const ACTIVE_STATUSES: SlotStatus[] = ["planned", "drafting", "awaiting_approval", "scheduled"];

type LoadResult =
  | { skip: string }
  | { orgId: string; siteId: string; siteDomain: string; blogTitle: string; publishAt: number; mode: "approval" | "autopilot" };

type DraftResult = { existingPostId: string } | { draft: PostDraft; topicId: string; blogType: string; keyword: string | null } | { error: string };

export class GeneratePostWorkflow extends WorkflowEntrypoint<Env, GeneratePostParams> {
  async run(event: WorkflowEvent<GeneratePostParams>, step: WorkflowStep) {
    const { slotId } = event.payload;
    const env = this.env;
    try {
      return await this.generate(slotId, step);
    } catch (err) {
      // Retries exhausted or fatal error: never leave the slot stuck in "drafting".
      await step.do("mark failed", DB_STEP, async () => {
        await markSlot(getDb(env), slotId, "failed", `Generation failed: ${err instanceof Error ? err.message : String(err)}`);
        return null;
      });
      throw err;
    }
  }

  private async generate(slotId: string, step: WorkflowStep) {
    const env = this.env;

    // a. load + guards
    const ctx = await step.do<LoadResult>("load slot", DB_STEP, async () => {
      const db = getDb(env);
      const [row] = await db
        .select({ slot: slots, site: sites, plan: orgs.plan })
        .from(slots)
        .innerJoin(sites, eq(sites.id, slots.siteId))
        .innerJoin(orgs, eq(orgs.id, sites.orgId))
        .where(eq(slots.id, slotId))
        .limit(1);
      if (!row) return { skip: "slot not found" };
      const { slot, site, plan } = row;
      if (slot.status !== "planned" && slot.status !== "drafting") return { skip: `slot status ${slot.status}` };
      if (site.status !== "active") return { skip: "site paused" };
      const quota = await canGeneratePost(db, site.orgId);
      if (!quota.ok) {
        await markSlot(db, slotId, "failed", `Quota: ${quota.reason}`);
        return { skip: `quota: ${quota.reason}` };
      }
      await db
        .update(slots)
        .set({ status: "drafting", workflowStarted: true })
        .where(and(eq(slots.id, slotId), inArray(slots.status, ["planned", "drafting"])));
      const autopilot = site.mode === "autopilot" && (PLANS[plan]?.autopilot ?? false);
      return {
        orgId: site.orgId,
        siteId: site.id,
        siteDomain: site.domain,
        blogTitle: site.blogTitle,
        publishAt: slot.publishAt.getTime(),
        mode: autopilot ? "autopilot" : "approval",
      };
    });
    if ("skip" in ctx) {
      log("workflow.skip", { slotId, reason: ctx.skip });
      return { status: "skipped", reason: ctx.skip };
    }
    const { orgId, siteId, publishAt, mode } = ctx;

    // b. write the draft (LLM). Idempotent: reuse a post already saved for this slot.
    const written = await step.do<DraftResult>("write draft", LLM_STEP, async () => {
      const db = getDb(env);
      const existing = await findPostForSlot(db, slotId, siteId);
      if (existing) return { existingPostId: existing };

      const topic = await resolveTopic(db, slotId, siteId);
      if (!topic) return { error: "No topics left in the content plan" };
      const [site] = await db.select().from(sites).where(eq(sites.id, siteId)).limit(1);
      if (!site?.analysisJson) return { error: "Site has no analysis yet" };

      try {
        const model = await getModelForOrg(env, orgId);
        const draft = await writePost(model, {
          site: { domain: site.domain, blogTitle: site.blogTitle, analysis: site.analysisJson, pages: site.pagesJson ?? [] },
          topic: { title: topic.title, blogType: topic.blogType, keyword: topic.keyword },
        });
        return { draft, topicId: topic.id, blogType: topic.blogType, keyword: topic.keyword };
      } catch (err) {
        if (isModelNotConfigured(err)) {
          await markSlot(db, slotId, "failed", "No AI model is configured for this account");
          await notifyOwner(env, db, orgId, {
            subject: "Your blog post could not be written",
            text:
              `We couldn't write the post scheduled for ${new Date(publishAt).toUTCString()} because no AI model is configured for your account.\n\n` +
              `Add your model in settings: ${env.APP_URL}/dashboard/settings`,
          });
          throw new NonRetryableError("Model not configured", "ModelNotConfiguredError");
        }
        throw err;
      }
    });
    if ("error" in written) {
      await step.do("mark failed (draft)", DB_STEP, async () => {
        await markSlot(getDb(env), slotId, "failed", written.error);
        return null;
      });
      return { status: "failed", reason: written.error };
    }

    // c. save the post
    const postId =
      "existingPostId" in written
        ? written.existingPostId
        : await step.do("save post", DB_STEP, async () => {
            const db = getDb(env);
            const existing = await findPostForSlot(db, slotId, siteId);
            if (existing) return existing;
            const { draft } = written;
            const slug = await uniqueSlug(db, siteId, slugify(draft.slug || draft.title));
            const id = crypto.randomUUID();
            const now = new Date();
            await db.batch([
              db.insert(posts).values({
                id,
                siteId,
                slotId,
                title: draft.title.slice(0, 200),
                slug,
                description: (draft.description ?? "").slice(0, 300),
                keyword: written.keyword,
                blogType: written.blogType,
                markdown: draft.markdown,
                html: renderMarkdown(draft.markdown),
                faqJson: (draft.faq ?? []).filter((f) => f && f.q && f.a).slice(0, 10),
                status: "draft",
                createdAt: now,
                updatedAt: now,
              }),
              db.update(slots).set({ postId: id }).where(eq(slots.id, slotId)),
              db.update(topics).set({ used: true }).where(eq(topics.id, written.topicId)),
            ]);
            return id;
          });

    // d. approval
    if (mode === "approval") {
      const now = await step.do("request approval", DB_STEP, async () => {
        const db = getDb(env);
        await db
          .update(slots)
          .set({ status: "awaiting_approval" })
          .where(and(eq(slots.id, slotId), inArray(slots.status, ["planned", "drafting"])));
        const [post] = await db.select({ title: posts.title }).from(posts).where(eq(posts.id, postId)).limit(1);
        await notifyOwner(env, db, orgId, {
          subject: `Draft ready for review: ${post?.title ?? "new post"}`,
          text:
            `A new draft "${post?.title ?? ""}" is ready. It is scheduled to publish on ${new Date(publishAt).toUTCString()} once you approve it.\n\n` +
            `Review and approve: ${dashboardPostUrl(env, siteId, postId)}\n\n` +
            `If it isn't approved before then, it stays a draft and nothing is published.`,
        });
        return Date.now();
      });
      const timeout = Math.max(publishAt - now, MIN_APPROVAL_WAIT_MS);
      try {
        await step.waitForEvent("approval", { type: APPROVAL_EVENT, timeout });
      } catch {
        await step.do("mark missed", DB_STEP, async () => {
          const db = getDb(env);
          await db
            .update(slots)
            .set({ status: "missed", error: "Draft was not approved before the publish time" })
            .where(and(eq(slots.id, slotId), eq(slots.status, "awaiting_approval")));
          await notifyOwner(env, db, orgId, {
            subject: "A scheduled post was not published",
            text:
              `The draft scheduled for ${new Date(publishAt).toUTCString()} wasn't approved in time, so it was not published. ` +
              `It is still saved as a draft: ${dashboardPostUrl(env, siteId, postId)}`,
          });
          return null;
        });
        return { status: "missed", postId };
      }
    }

    const now = await step.do("mark scheduled", DB_STEP, async () => {
      const db = getDb(env);
      await db.batch([
        db.update(slots).set({ status: "scheduled" }).where(and(eq(slots.id, slotId), inArray(slots.status, ["planned", "drafting", "awaiting_approval"]))),
        db.update(posts).set({ status: "scheduled", updatedAt: new Date() }).where(and(eq(posts.id, postId), eq(posts.status, "draft"))),
      ]);
      return Date.now();
    });

    // e. wait for the exact publish minute
    if (publishAt > now) await step.sleepUntil("until publish", new Date(publishAt));

    // f. publish
    const result = await step.do("publish", DB_STEP, async () => {
      const db = getDb(env);
      const [row] = await db
        .select({ status: posts.status, siteStatus: sites.status })
        .from(posts)
        .innerJoin(sites, eq(sites.id, posts.siteId))
        .where(and(eq(posts.id, postId), eq(posts.siteId, siteId)))
        .limit(1);
      if (!row) {
        await markSlot(db, slotId, "failed", "post deleted before publish");
        return { published: false, newly: false, reason: "post deleted" };
      }
      if (row.status === "published") {
        await db.update(slots).set({ status: "published" }).where(eq(slots.id, slotId));
        return { published: true, newly: false, reason: "" };
      }
      if (row.status === "draft" || row.siteStatus !== "active") {
        const reason = row.status === "draft" ? "post moved back to draft" : "site paused";
        await markSlot(db, slotId, "missed", reason);
        return { published: false, newly: false, reason };
      }
      const now = new Date();
      const [updated] = await db.batch([
        db
          .update(posts)
          .set({ status: "published", publishedAt: now, updatedAt: now })
          .where(and(eq(posts.id, postId), ne(posts.status, "published")))
          .returning({ id: posts.id }),
        db.update(slots).set({ status: "published" }).where(eq(slots.id, slotId)),
      ]);
      return { published: true, newly: updated.length > 0, reason: "" };
    });
    if (!result.published) return { status: "not_published", reason: result.reason, postId };

    if (result.newly) {
      await step.do("consume quota", DB_STEP, async () => {
        await consumePost(getDb(env), orgId);
        return null;
      });
    }
    await step.do("purge cache", DB_STEP, async () => {
      await purgeSiteCache(env, siteId);
      return null;
    });
    if (result.newly) {
      // Customer webhooks (CMS sync). deliverWebhooks retries internally and never throws.
      await step.do("notify webhooks", { retries: { limit: 0, delay: 1000 }, timeout: "5 minutes" }, async () => {
        await deliverWebhooks(env, siteId, "post.published", postId);
        return null;
      });
    }
    log("workflow.published", { slotId, postId, siteId });
    return { status: "published", postId };
  }
}

// ---------- helpers ----------

function log(event: string, data: Record<string, unknown>) {
  console.log(JSON.stringify({ event, ...data }));
}

function isModelNotConfigured(err: unknown): boolean {
  return err instanceof Error && (err.name === "ModelNotConfiguredError" || err.constructor?.name === "ModelNotConfiguredError");
}

/** Sets a terminal status and stores the human-readable reason in slots.error. */
async function markSlot(db: Db, slotId: string, status: "failed" | "missed", reason: string) {
  log("slot.status", { slotId, status, reason });
  await db.update(slots).set({ status, error: reason.slice(0, 500) }).where(and(eq(slots.id, slotId), ne(slots.status, "published")));
}

async function findPostForSlot(db: Db, slotId: string, siteId: string): Promise<string | null> {
  const [slot] = await db.select({ postId: slots.postId }).from(slots).where(eq(slots.id, slotId)).limit(1);
  if (slot?.postId) return slot.postId;
  const [post] = await db
    .select({ id: posts.id })
    .from(posts)
    .where(and(eq(posts.slotId, slotId), eq(posts.siteId, siteId)))
    .limit(1);
  if (post) {
    await db.update(slots).set({ postId: post.id }).where(eq(slots.id, slotId));
    return post.id;
  }
  return null;
}

interface TopicPick {
  id: string;
  title: string;
  blogType: string;
  keyword: string | null;
}

/** Slot's reserved topic, else the next free one (round-robin), else one derived from the site analysis. Reserves it on the slot. */
async function resolveTopic(db: Db, slotId: string, siteId: string): Promise<TopicPick | null> {
  const [slot] = await db.select({ topicId: slots.topicId }).from(slots).where(eq(slots.id, slotId)).limit(1);
  if (slot?.topicId) {
    const [t] = await db
      .select({ id: topics.id, title: topics.title, blogType: topics.blogType, keyword: topics.keyword })
      .from(topics)
      .where(and(eq(topics.id, slot.topicId), eq(topics.siteId, siteId)))
      .limit(1);
    if (t) return t;
  }

  const reserved = await db
    .select({ topicId: slots.topicId })
    .from(slots)
    .where(and(eq(slots.siteId, siteId), inArray(slots.status, ACTIVE_STATUSES), ne(slots.id, slotId)));
  const reservedIds = reserved.map((r) => r.topicId).filter((x): x is string => !!x);
  const free = await db
    .select({ id: topics.id, title: topics.title, blogType: topics.blogType, keyword: topics.keyword, createdAt: topics.createdAt })
    .from(topics)
    .where(
      and(
        eq(topics.siteId, siteId),
        eq(topics.used, false),
        reservedIds.length ? notInArray(topics.id, reservedIds.slice(0, 90)) : undefined,
      ),
    );
  let pick: TopicPick | undefined = orderTopicsRoundRobin(free.filter((t) => !reservedIds.includes(t.id)))[0];

  if (!pick) {
    // Fall back to a title from the analysis that hasn't been written yet.
    const [site] = await db.select({ analysis: sites.analysisJson }).from(sites).where(eq(sites.id, siteId)).limit(1);
    const used = new Set(
      (
        await db
          .select({ title: topics.title })
          .from(topics)
          .where(eq(topics.siteId, siteId))
      ).map((t) => t.title.trim().toLowerCase()),
    );
    for (const bt of site?.analysis?.blogTypes ?? []) {
      const title = bt.titles.find((t) => !used.has(t.trim().toLowerCase()));
      if (title) {
        const id = crypto.randomUUID();
        await db.insert(topics).values({ id, siteId, blogType: bt.type, title, estMonthlySearches: bt.estMonthlySearches });
        pick = { id, title, blogType: bt.type, keyword: null };
        break;
      }
    }
  }
  if (!pick) return null;
  await db.update(slots).set({ topicId: pick.id }).where(eq(slots.id, slotId));
  return { id: pick.id, title: pick.title, blogType: pick.blogType, keyword: pick.keyword };
}

export function slugify(input: string): string {
  const s = input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
  return s || "post";
}

const RESERVED_SLUGS = new Set(["page", "rss.xml", "sitemap.xml", "robots.txt", "blog", "_blog"]);

async function uniqueSlug(db: Db, siteId: string, base: string): Promise<string> {
  const rows = await db
    .select({ slug: posts.slug })
    .from(posts)
    .where(and(eq(posts.siteId, siteId), like(posts.slug, `${base.replace(/[%_]/g, "")}%`)));
  const taken = new Set(rows.map((r) => r.slug));
  for (const s of RESERVED_SLUGS) taken.add(s);
  if (!taken.has(base)) return base;
  for (let n = 2; n < 1000; n++) {
    const candidate = `${base}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${base}-${crypto.randomUUID().slice(0, 8)}`;
}

function dashboardPostUrl(env: Env, siteId: string, postId: string): string {
  return `${env.APP_URL.replace(/\/+$/, "")}/dashboard/sites/${encodeURIComponent(siteId)}/posts/${encodeURIComponent(postId)}`;
}

async function notifyOwner(env: Env, db: Db, orgId: string, msg: { subject: string; text: string }) {
  const owners = await db
    .select({ email: user.email })
    .from(orgMembers)
    .innerJoin(user, eq(user.id, orgMembers.userId))
    .where(and(eq(orgMembers.orgId, orgId), eq(orgMembers.role, "owner")));
  for (const o of owners) {
    try {
      await sendEmail(env, { to: o.email, subject: msg.subject, text: msg.text });
    } catch (err) {
      log("email.failed", { orgId, error: String(err) });
    }
  }
}
