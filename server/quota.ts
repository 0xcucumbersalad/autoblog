// Self-hosted edition: no plans, no quotas. Same exported signatures as the hosted build so callers don't change.
import { count, eq } from "drizzle-orm";
import type { Db } from "./db";
import { orgs, sites } from "./db/schema";
import { planLimits, type PlanLimits } from "../shared/plans";

export interface QuotaSnapshot {
  plan: PlanLimits;
  postsUsed: number;
  periodEnd: Date;
  sitesUsed: number;
}

export async function canGeneratePost(_db: Db, _orgId: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  return { ok: true };
}

export async function canWriteNow(_db: Db, _orgId: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  return { ok: true };
}

/** No usage metering when self-hosted. */
export async function consumePost(_db: Db, _orgId: string): Promise<void> {}

export async function canAddSite(_db: Db, _orgId: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  return { ok: true };
}

/** Plan (always the self-hosted one), usage and a nominal period end one month out. */
export async function getQuotaSnapshot(db: Db, orgId: string): Promise<QuotaSnapshot | null> {
  const org = await db.query.orgs.findFirst({ where: eq(orgs.id, orgId), columns: { plan: true, postsUsedThisPeriod: true } });
  if (!org) return null;
  const [row] = await db.select({ n: count() }).from(sites).where(eq(sites.orgId, orgId));
  const periodEnd = new Date();
  periodEnd.setUTCMonth(periodEnd.getUTCMonth() + 1);
  return { plan: planLimits(org.plan), postsUsed: org.postsUsedThisPeriod, periodEnd, sitesUsed: row?.n ?? 0 };
}
