// Owner: admin agent. Write side of the platform admin panel. Every action writes an admin_audit row.
// Cross-tenant on purpose: only call behind requireAdmin/adminOnly.
import { and, eq, inArray } from "drizzle-orm";
import { PLANS } from "../../shared/plans";
import { purgeHostCache, purgeSiteCache } from "../blog/cache";
import type { Db } from "../db";
import { adminAudit, domains, orgs, sites, slots } from "../db/schema";
import { cfConfigured, deleteCustomHostname } from "../domains/cloudflare";
import { isAlreadyExists } from "../scheduling/dispatcher";
import { isPlanId, retryPublishAt } from "./helpers";

export class AdminError extends Error {
  constructor(
    public status: 400 | 404 | 409 | 502,
    message: string,
  ) {
    super(message);
  }
}

export type AdminIntent = "override-plan" | "reset-usage" | "pause-site" | "resume-site" | "retry-slot" | "delete-site";
export const ADMIN_INTENTS: readonly AdminIntent[] = ["override-plan", "reset-usage", "pause-site", "resume-site", "retry-slot", "delete-site"];

export interface AdminActionInput {
  intent?: unknown;
  /** Org the page is showing. Site/slot actions verify the target belongs to it. */
  orgId?: unknown;
  siteId?: unknown;
  slotId?: unknown;
  plan?: unknown;
}

export interface AdminActionResult {
  ok: true;
  message: string;
  /** Set after delete-site so the UI can drop the row. */
  deleted?: string;
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 100) : null);

function audit(db: Db, adminUserId: string, action: AdminIntent, targetType: "org" | "site" | "slot", targetId: string, detail: Record<string, unknown>) {
  return db.insert(adminAudit).values({ adminUserId, action, targetType, targetId, detailJson: detail });
}

async function loadOrg(db: Db, orgId: string | null) {
  if (!orgId) throw new AdminError(400, "Missing org");
  const org = await db.query.orgs.findFirst({ where: eq(orgs.id, orgId) });
  if (!org) throw new AdminError(404, "Org not found");
  return org;
}

async function loadSite(db: Db, siteId: string | null, orgId: string | null) {
  if (!siteId) throw new AdminError(400, "Missing site");
  const site = await db.query.sites.findFirst({ where: eq(sites.id, siteId) });
  if (!site || (orgId && site.orgId !== orgId)) throw new AdminError(404, "Site not found");
  return site;
}

export async function overridePlan(db: Db, adminUserId: string, orgId: string | null, plan: unknown): Promise<AdminActionResult> {
  const org = await loadOrg(db, orgId);
  if (!isPlanId(plan)) throw new AdminError(400, "Unknown plan");
  if (org.plan === plan) return { ok: true, message: `Already on ${PLANS[plan].name}.` };
  await db.batch([
    db.update(orgs).set({ plan }).where(eq(orgs.id, org.id)),
    audit(db, adminUserId, "override-plan", "org", org.id, { orgId: org.id, from: org.plan, to: plan }),
  ]);
  return { ok: true, message: `Plan set to ${PLANS[plan].name}.` };
}

export async function resetUsage(db: Db, adminUserId: string, orgId: string | null): Promise<AdminActionResult> {
  const org = await loadOrg(db, orgId);
  await db.batch([
    db.update(orgs).set({ postsUsedThisPeriod: 0 }).where(eq(orgs.id, org.id)),
    audit(db, adminUserId, "reset-usage", "org", org.id, { orgId: org.id, previous: org.postsUsedThisPeriod }),
  ]);
  return { ok: true, message: `Posts used reset (was ${org.postsUsedThisPeriod}).` };
}

export async function setSiteStatus(db: Db, adminUserId: string, orgId: string | null, siteId: string | null, status: "active" | "paused"): Promise<AdminActionResult> {
  const site = await loadSite(db, siteId, orgId);
  if (site.status === status) return { ok: true, message: `${site.domain} is already ${status}.` };
  const intent: AdminIntent = status === "paused" ? "pause-site" : "resume-site";
  await db.batch([
    db.update(sites).set({ status }).where(eq(sites.id, site.id)),
    // Same as the owner pausing (server/sites.ts): drop unstarted planned slots; the dispatcher refills on resume.
    ...(status === "paused"
      ? [db.delete(slots).where(and(eq(slots.siteId, site.id), eq(slots.status, "planned"), eq(slots.workflowStarted, false)))]
      : []),
    audit(db, adminUserId, intent, "site", site.id, { orgId: site.orgId, domain: site.domain, from: site.status, to: status }),
  ]);
  return { ok: true, message: status === "paused" ? `${site.domain} paused.` : `${site.domain} resumed. New slots appear on the next hourly run.` };
}

/**
 * Re-queues a failed/missed slot. Resetting the row alone isn't enough: the hourly planner deletes unstarted planned
 * slots that aren't on the schedule (a retried slot at now+10min never is), and the workflow instance id is the slot id,
 * so a plain create() would hit "already exists". So we claim the row (planned, workflowStarted = true, which both the
 * planner and the dispatcher skip), then create or restart the instance ourselves. The workflow sleeps until publishAt.
 */
export async function retrySlot(env: Env, db: Db, adminUserId: string, orgId: string | null, slotId: string | null, now = Date.now()): Promise<AdminActionResult> {
  if (!slotId) throw new AdminError(400, "Missing slot");
  const [row] = await db
    .select({ slot: slots, siteStatus: sites.status, orgId: sites.orgId, domain: sites.domain })
    .from(slots)
    .innerJoin(sites, eq(sites.id, slots.siteId))
    .where(eq(slots.id, slotId))
    .limit(1);
  if (!row || (orgId && row.orgId !== orgId)) throw new AdminError(404, "Slot not found");
  const { slot } = row;
  if (slot.status !== "failed" && slot.status !== "missed") throw new AdminError(409, `Only failed or missed slots can be retried (this one is ${slot.status}).`);
  if (row.siteStatus !== "active") throw new AdminError(409, "Resume the site before retrying its slots.");

  const publishAt = new Date(retryPublishAt(slot.publishAt.getTime(), now));
  const claimed = await db
    .update(slots)
    .set({ status: "planned", workflowStarted: true, error: null, publishAt })
    .where(and(eq(slots.id, slot.id), inArray(slots.status, ["failed", "missed"])))
    .returning({ id: slots.id })
    .catch((err: unknown) => {
      if (/UNIQUE/i.test(String(err))) throw new AdminError(409, "Another slot already uses that time. Try again in a minute.");
      throw err;
    });
  if (claimed.length === 0) throw new AdminError(409, "Slot changed while retrying. Reload and try again.");

  try {
    await startOrRestart(env, slot.id);
  } catch (err) {
    const reason = `Retry could not start: ${err instanceof Error ? err.message : String(err)}`.slice(0, 500);
    await db.update(slots).set({ status: slot.status, error: reason, publishAt: slot.publishAt, workflowStarted: slot.workflowStarted }).where(eq(slots.id, slot.id));
    console.error(JSON.stringify({ event: "admin.retry_failed", slotId: slot.id, error: reason }));
    throw new AdminError(502, "Couldn't start the post workflow. The slot was left as it was.");
  }

  await audit(db, adminUserId, "retry-slot", "slot", slot.id, {
    orgId: row.orgId,
    siteId: slot.siteId,
    domain: row.domain,
    previousStatus: slot.status,
    previousError: slot.error,
    previousPublishAt: slot.publishAt.getTime(),
    publishAt: publishAt.getTime(),
  });
  return { ok: true, message: `Retry started for ${row.domain}. Publishes ${publishAt.toISOString().slice(0, 16).replace("T", " ")} UTC.` };
}

async function startOrRestart(env: Env, slotId: string): Promise<void> {
  try {
    await env.POST_WORKFLOW.create({ id: slotId, params: { slotId } });
  } catch (err) {
    if (!isAlreadyExists(err)) throw err;
    const instance = await env.POST_WORKFLOW.get(slotId);
    await instance.restart();
  }
}

export async function deleteSiteAsAdmin(env: Env, db: Db, adminUserId: string, orgId: string | null, siteId: string | null): Promise<AdminActionResult> {
  const site = await loadSite(db, siteId, orgId);
  const siteDomains = await db.select().from(domains).where(eq(domains.siteId, site.id));
  // Best effort: a stale custom hostname is cheaper than a site that can't be deleted.
  if (cfConfigured(env)) {
    await Promise.allSettled(siteDomains.filter((d) => d.cfHostnameId).map((d) => deleteCustomHostname(env, d.cfHostnameId!)));
  }
  await db.batch([
    db.delete(sites).where(eq(sites.id, site.id)),
    audit(db, adminUserId, "delete-site", "site", site.id, {
      orgId: site.orgId,
      domain: site.domain,
      slug: site.slug,
      hostnames: siteDomains.map((d) => d.hostname),
    }),
  ]);
  await Promise.allSettled([purgeSiteCache(env, site.id), ...siteDomains.map((d) => purgeHostCache(env, d.hostname))]);
  return { ok: true, message: `${site.domain} deleted.`, deleted: site.id };
}

/** Single entry point shared by the /admin/orgs/:orgId route action and POST /api/admin/actions. */
export async function runAdminAction(env: Env, db: Db, adminUserId: string, input: AdminActionInput): Promise<AdminActionResult> {
  const orgId = str(input.orgId);
  const siteId = str(input.siteId);
  const slotId = str(input.slotId);
  switch (input.intent) {
    case "override-plan":
      return overridePlan(db, adminUserId, orgId, input.plan);
    case "reset-usage":
      return resetUsage(db, adminUserId, orgId);
    case "pause-site":
      return setSiteStatus(db, adminUserId, orgId, siteId, "paused");
    case "resume-site":
      return setSiteStatus(db, adminUserId, orgId, siteId, "active");
    case "retry-slot":
      return retrySlot(env, db, adminUserId, orgId, slotId);
    case "delete-site":
      return deleteSiteAsAdmin(env, db, adminUserId, orgId, siteId);
    default:
      throw new AdminError(400, "Unknown action");
  }
}
