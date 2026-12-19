// Owner: integrations-ui agent. Content API keys for a site. Every function takes orgId from the session and
// checks the site belongs to that org before touching its keys.
import { and, count, desc, eq, isNull } from "drizzle-orm";
// hashApiKey from the public API so the stored hash always matches what it looks up.
import { apiKeyCacheKey, hashApiKey } from "../public-api";
import { schema, type Db } from "../db";
import { getOrg, getOwnedSite, planFor } from "../sites";
import {
  IntegrationError,
  assertKeyLimit,
  deserializeOrigins,
  generateApiKey,
  keyPrefix,
  parseAllowedOrigins,
  serializeOrigins,
  validateKeyName,
} from "./validate";

export interface ApiKeyView {
  id: string;
  name: string;
  prefix: string;
  allowedOrigins: string[];
  lastUsedAt: number | null;
  createdAt: number;
}

type KeyRow = typeof schema.apiKeys.$inferSelect;

const toView = (k: KeyRow): ApiKeyView => ({
  id: k.id,
  name: k.name,
  prefix: k.prefix,
  allowedOrigins: deserializeOrigins(k.allowedOrigins),
  lastUsedAt: k.lastUsedAt ? k.lastUsedAt.getTime() : null,
  createdAt: k.createdAt.getTime(),
});

/** Active (not revoked) keys, newest first. */
export async function listKeys(db: Db, orgId: string, siteId: string): Promise<ApiKeyView[]> {
  const site = await getOwnedSite(db, orgId, siteId);
  const rows = await db
    .select()
    .from(schema.apiKeys)
    .where(and(eq(schema.apiKeys.siteId, site.id), isNull(schema.apiKeys.revokedAt)))
    .orderBy(desc(schema.apiKeys.createdAt));
  return rows.map(toView);
}

/** Creates a key. Only the SHA-256 hash and display prefix are stored; the full key is returned once. */
export async function createKey(
  env: Env,
  db: Db,
  orgId: string,
  siteId: string,
  userId: string,
  input: { name: unknown; allowedOrigins: unknown },
): Promise<{ key: string; view: ApiKeyView }> {
  void env;
  const site = await getOwnedSite(db, orgId, siteId);
  const plan = planFor(await getOrg(db, orgId));
  if (plan.api === "none") throw new IntegrationError(`API keys and the embed widget aren't included in the ${plan.name} plan. Upgrade to Starter to show posts on your own site.`, 402);
  const name = validateKeyName(input.name);
  const origins = parseAllowedOrigins(input.allowedOrigins);
  const [{ n }] = await db
    .select({ n: count() })
    .from(schema.apiKeys)
    .where(and(eq(schema.apiKeys.siteId, site.id), isNull(schema.apiKeys.revokedAt)));
  assertKeyLimit(n);

  const key = generateApiKey();
  const [row] = await db
    .insert(schema.apiKeys)
    .values({
      siteId: site.id,
      name,
      prefix: keyPrefix(key),
      keyHash: await hashApiKey(key),
      allowedOrigins: serializeOrigins(origins),
      createdBy: userId,
    })
    .returning();
  return { key, view: toView(row) };
}

/** Revokes a key and drops it from the public API's KV cache so it stops working right away. */
export async function revokeKey(env: Env, db: Db, orgId: string, siteId: string, keyId: string): Promise<void> {
  const site = await getOwnedSite(db, orgId, siteId);
  const row = await db.query.apiKeys.findFirst({
    where: and(eq(schema.apiKeys.id, keyId), eq(schema.apiKeys.siteId, site.id), isNull(schema.apiKeys.revokedAt)),
  });
  if (!row) throw new IntegrationError("Key not found.", 404);
  await db
    .update(schema.apiKeys)
    .set({ revokedAt: new Date() })
    .where(and(eq(schema.apiKeys.id, row.id), eq(schema.apiKeys.siteId, site.id)));
  try {
    await env.CACHE.delete(apiKeyCacheKey(row.keyHash));
  } catch (e) {
    console.error("[integrations] KV delete failed for revoked key", e);
  }
}
