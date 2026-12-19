// Owner: integrations-ui agent. Outgoing webhook endpoints for a site. Every function takes orgId from the
// session and checks the site belongs to that org. Allowed on every plan (no plan gate).
import { and, count, desc, eq } from "drizzle-orm";
import { sendTestWebhook } from "../public-api/webhooks";
import { encryptSecret } from "../crypto";
import { schema, type Db } from "../db";
import { getOwnedSite, getOrg, planFor } from "../sites";
import { IntegrationError, assertWebhookLimit, generateWebhookSecret, validateEvents, validateWebhookUrl } from "./validate";
import type { WebhookEvent } from "../db/schema";

export interface WebhookView {
  id: string;
  url: string;
  events: WebhookEvent[];
  active: boolean;
  lastStatus: number | null;
  lastError: string | null;
  lastDeliveredAt: number | null;
  createdAt: number;
}

type WebhookRow = typeof schema.webhooks.$inferSelect;

const toView = (w: WebhookRow): WebhookView => ({
  id: w.id,
  url: w.url,
  events: w.events,
  active: w.active,
  lastStatus: w.lastStatus ?? null,
  lastError: w.lastError ?? null,
  lastDeliveredAt: w.lastDeliveredAt ? w.lastDeliveredAt.getTime() : null,
  createdAt: w.createdAt.getTime(),
});

async function getOwnedWebhook(db: Db, orgId: string, siteId: string, webhookId: string): Promise<WebhookRow> {
  const site = await getOwnedSite(db, orgId, siteId);
  const row = await db.query.webhooks.findFirst({ where: and(eq(schema.webhooks.id, webhookId), eq(schema.webhooks.siteId, site.id)) });
  if (!row) throw new IntegrationError("Webhook not found.", 404);
  return row;
}

export async function listWebhooks(db: Db, orgId: string, siteId: string): Promise<WebhookView[]> {
  const site = await getOwnedSite(db, orgId, siteId);
  const rows = await db.select().from(schema.webhooks).where(eq(schema.webhooks.siteId, site.id)).orderBy(desc(schema.webhooks.createdAt));
  return rows.map(toView);
}

/** Creates an endpoint. The signing secret is stored encrypted and returned once. */
export async function createWebhook(
  env: Env,
  db: Db,
  orgId: string,
  siteId: string,
  input: { url: unknown; events: unknown },
): Promise<{ secret: string; view: WebhookView }> {
  const site = await getOwnedSite(db, orgId, siteId);
  const plan = planFor(await getOrg(db, orgId));
  if (plan.api !== "full") throw new IntegrationError(`Webhooks and CMS sync aren't included in the ${plan.name} plan. Upgrade to Growth to sync posts into WordPress, Shopify or Webflow.`, 402);
  const url = validateWebhookUrl(input.url);
  const events = validateEvents(input.events);
  const [{ n }] = await db.select({ n: count() }).from(schema.webhooks).where(eq(schema.webhooks.siteId, site.id));
  assertWebhookLimit(n);

  const secret = generateWebhookSecret();
  const enc = await encryptSecret(env, secret);
  const [row] = await db
    .insert(schema.webhooks)
    .values({ siteId: site.id, url, events, secretCiphertext: enc.ciphertext, secretIv: enc.iv })
    .returning();
  return { secret, view: toView(row) };
}

/** Pause (active=false) or resume. */
export async function toggleWebhook(db: Db, orgId: string, siteId: string, webhookId: string, active: boolean): Promise<WebhookView> {
  const row = await getOwnedWebhook(db, orgId, siteId, webhookId);
  const [updated] = await db
    .update(schema.webhooks)
    .set({ active })
    .where(and(eq(schema.webhooks.id, row.id), eq(schema.webhooks.siteId, row.siteId)))
    .returning();
  return toView(updated);
}

export async function deleteWebhook(db: Db, orgId: string, siteId: string, webhookId: string): Promise<void> {
  const row = await getOwnedWebhook(db, orgId, siteId, webhookId);
  await db.delete(schema.webhooks).where(and(eq(schema.webhooks.id, row.id), eq(schema.webhooks.siteId, row.siteId)));
}

/** New signing secret (old one stops working immediately). Returned once. */
export async function rotateSecret(env: Env, db: Db, orgId: string, siteId: string, webhookId: string): Promise<{ secret: string }> {
  const row = await getOwnedWebhook(db, orgId, siteId, webhookId);
  const secret = generateWebhookSecret();
  const enc = await encryptSecret(env, secret);
  await db
    .update(schema.webhooks)
    .set({ secretCiphertext: enc.ciphertext, secretIv: enc.iv })
    .where(and(eq(schema.webhooks.id, row.id), eq(schema.webhooks.siteId, row.siteId)));
  return { secret };
}

/**
 * Sends one test event via `sendTestWebhook` (server/public-api/webhooks.ts, which records lastStatus/lastError).
 * Ownership is checked here first, as that helper requires.
 */
export async function testWebhook(env: Env, db: Db, orgId: string, siteId: string, webhookId: string): Promise<{ ok: boolean; status: number | null; error: string | null }> {
  const row = await getOwnedWebhook(db, orgId, siteId, webhookId);
  const res = await sendTestWebhook(env, row.id);
  return { ok: res.ok, status: res.status, error: res.error };
}
