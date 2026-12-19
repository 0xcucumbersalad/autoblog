// Owner: admin agent. Read side of the platform admin panel. Cross-tenant on purpose: only call behind requireAdmin/adminOnly.
import { and, asc, between, count, desc, eq, gte, inArray, lte, sql, type SQL } from "drizzle-orm";
import { PLANS, type PlanId } from "../../shared/plans";
import { dayKey } from "../analytics/classify";
import { getOrgAnalyticsSummary, periodRange } from "../analytics/query";
import type { Db } from "../db";
import { adminAudit, domains, orgMembers, orgs, pageViewsDaily, posts, sites, slots, user, type SlotStatus } from "../db/schema";
import { ORGS_PAGE_SIZE, estimateMrr, isPlanId, likePattern, pageCount, pageOffset } from "./helpers";

const DAY = 86_400_000;
// Drizzle renders columns unqualified inside single-table select fields, which would bind to the
// subquery's own table. Correlated subqueries reference the outer row through these instead.
const ORG_ID = sql.raw(`"orgs"."id"`);
const SITE_ID = sql.raw(`"sites"."id"`);
const num = (v: unknown) => Number(v ?? 0) || 0;
const ms = (d: Date | null | undefined) => (d ? d.getTime() : null);

// ---------------------------------------------------------------------------------------------- overview

export interface AdminOverview {
  users: number;
  signups7: number;
  signups30: number;
  orgs: number;
  orgsByPlan: Record<PlanId, number>;
  sitesActive: number;
  sitesPaused: number;
  posts7: number;
  posts30: number;
  mrrUsd: number;
  /** Always 0 in the self-hosted edition. */
  paidWithoutSubscription: number;
  failedSlots7: number;
  missedSlots7: number;
  views7: number;
}

export async function getOverview(db: Db, now = Date.now()): Promise<AdminOverview> {
  const d7 = new Date(now - 7 * DAY);
  const d30 = new Date(now - 30 * DAY);
  const { start, end } = periodRange(7, dayKey(new Date(now)));

  const [userRows, planRows, siteRows, postRows, slotRows, viewRows] = await db.batch([
    db
      .select({
        total: count(),
        // Explicit aliases: D1 raw results merge identically-named columns.
        s7: sql<number>`sum(case when ${user.createdAt} >= ${d7.getTime()} then 1 else 0 end)`.as("s7"),
        s30: sql<number>`sum(case when ${user.createdAt} >= ${d30.getTime()} then 1 else 0 end)`.as("s30"),
      })
      .from(user),
    db
      .select({
        plan: orgs.plan,
        n: count(),
      })
      .from(orgs)
      .groupBy(orgs.plan),
    db.select({ status: sites.status, n: count() }).from(sites).groupBy(sites.status),
    db
      .select({
        p7: sql<number>`sum(case when ${posts.publishedAt} >= ${d7.getTime()} then 1 else 0 end)`,
        p30: count(),
      })
      .from(posts)
      .where(and(eq(posts.status, "published"), gte(posts.publishedAt, d30))),
    db
      .select({ status: slots.status, n: count() })
      .from(slots)
      .where(and(inArray(slots.status, ["failed", "missed"]), gte(slots.publishAt, d7)))
      .groupBy(slots.status),
    db
      .select({ views: sql<number>`coalesce(sum(${pageViewsDaily.views}), 0)` })
      .from(pageViewsDaily)
      .where(between(pageViewsDaily.day, start, end)),
  ]);

  const orgsByPlan = Object.fromEntries(Object.keys(PLANS).map((p) => [p, 0])) as Record<PlanId, number>;
  let orgTotal = 0;
  let paidWithoutSubscription = 0;
  for (const r of planRows) {
    const n = num(r.n);
    orgTotal += n;
    if (isPlanId(r.plan)) orgsByPlan[r.plan] += n;
  }
  const siteCount = (s: string) => num(siteRows.find((r) => r.status === s)?.n);
  const slotCount = (s: string) => num(slotRows.find((r) => r.status === s)?.n);

  return {
    users: num(userRows[0]?.total),
    signups7: num(userRows[0]?.s7),
    signups30: num(userRows[0]?.s30),
    orgs: orgTotal,
    orgsByPlan,
    sitesActive: siteCount("active"),
    sitesPaused: siteCount("paused"),
    posts7: num(postRows[0]?.p7),
    posts30: num(postRows[0]?.p30),
    mrrUsd: estimateMrr(planRows.map((r) => ({ plan: r.plan, n: num(r.n) }))),
    paidWithoutSubscription,
    failedSlots7: slotCount("failed"),
    missedSlots7: slotCount("missed"),
    views7: num(viewRows[0]?.views),
  };
}

// ---------------------------------------------------------------------------------------------- failures feed

export interface FailureRow {
  slotId: string;
  status: SlotStatus;
  publishAt: number;
  error: string | null;
  siteId: string;
  domain: string;
  orgId: string;
  orgName: string;
}

/** Failed slots across all orgs whose publish time is within the last 7 days (or upcoming), newest first. */
export async function listRecentFailures(db: Db, opts: { now?: number; limit?: number } = {}): Promise<FailureRow[]> {
  const now = opts.now ?? Date.now();
  const rows = await db
    .select({
      slotId: slots.id,
      status: slots.status,
      publishAt: slots.publishAt,
      error: slots.error,
      siteId: sites.id,
      domain: sites.domain,
      orgId: orgs.id,
      orgName: orgs.name,
    })
    .from(slots)
    .innerJoin(sites, eq(sites.id, slots.siteId))
    .innerJoin(orgs, eq(orgs.id, sites.orgId))
    .where(and(eq(slots.status, "failed"), gte(slots.publishAt, new Date(now - 7 * DAY))))
    .orderBy(desc(slots.publishAt))
    .limit(Math.min(200, opts.limit ?? 50));
  return rows.map((r) => ({ ...r, publishAt: r.publishAt.getTime() }));
}

// ---------------------------------------------------------------------------------------------- orgs list

export interface OrgListRow {
  id: string;
  name: string;
  plan: PlanId;
  ownerEmail: string | null;
  sites: number;
  postsUsed: number;
  postsLimit: number;
  createdAt: number;
}

export interface OrgList {
  rows: OrgListRow[];
  total: number;
  page: number;
  pages: number;
  pageSize: number;
}

export async function listOrgs(db: Db, opts: { q?: string | null; plan?: string | null; page?: number }): Promise<OrgList> {
  const conds: SQL[] = [];
  const pattern = likePattern(opts.q);
  if (pattern) {
    conds.push(sql`(lower(${orgs.name}) like ${pattern} escape '\\' or exists (
      select 1 from ${orgMembers} m inner join ${user} u on u.id = m.user_id
      where m.org_id = ${ORG_ID} and lower(u.email) like ${pattern} escape '\\'))`);
  }
  if (isPlanId(opts.plan)) conds.push(eq(orgs.plan, opts.plan));
  const where = conds.length ? and(...conds) : undefined;

  const totalRows = await db.select({ n: count() }).from(orgs).where(where);
  const total = num(totalRows[0]?.n);
  const pages = pageCount(total);
  const page = Math.min(Math.max(1, opts.page ?? 1), pages);

  const rows = await db
    .select({
      id: orgs.id,
      name: orgs.name,
      plan: orgs.plan,
      postsUsed: orgs.postsUsedThisPeriod,
      createdAt: orgs.createdAt,
      ownerEmail: sql<string | null>`(select u.email from ${orgMembers} m inner join ${user} u on u.id = m.user_id
        where m.org_id = ${ORG_ID} order by case when m.role = 'owner' then 0 else 1 end, u.created_at limit 1)`,
      sites: sql<number>`(select count(*) from ${sites} s where s.org_id = ${ORG_ID})`,
    })
    .from(orgs)
    .where(where)
    .orderBy(desc(orgs.createdAt), asc(orgs.id))
    .limit(ORGS_PAGE_SIZE)
    .offset(pageOffset(page));

  return {
    rows: rows.map((r) => ({
      id: r.id,
      name: r.name,
      plan: isPlanId(r.plan) ? r.plan : "free",
      ownerEmail: r.ownerEmail ?? null,
      sites: num(r.sites),
      postsUsed: r.postsUsed,
      postsLimit: (isPlanId(r.plan) ? PLANS[r.plan] : PLANS.free).postsPerMonth,
      createdAt: r.createdAt.getTime(),
    })),
    total,
    page,
    pages,
    pageSize: ORGS_PAGE_SIZE,
  };
}

// ---------------------------------------------------------------------------------------------- org detail

export interface AuditRow {
  id: string;
  adminUserId: string;
  adminEmail: string | null;
  action: string;
  targetType: string;
  targetId: string;
  detail: Record<string, unknown> | null;
  createdAt: number;
}

export async function getOrgDetail(db: Db, orgId: string, now = Date.now()) {
  const org = await db.query.orgs.findFirst({ where: eq(orgs.id, orgId) });
  if (!org) return null;

  const [members, siteRows, domainRows, slotRows, auditRows] = await db.batch([
    db
      .select({ userId: user.id, email: user.email, name: user.name, role: orgMembers.role, userCreatedAt: user.createdAt })
      .from(orgMembers)
      .innerJoin(user, eq(user.id, orgMembers.userId))
      .where(eq(orgMembers.orgId, orgId))
      .orderBy(asc(user.createdAt)),
    db
      .select({
        id: sites.id,
        domain: sites.domain,
        slug: sites.slug,
        status: sites.status,
        mode: sites.mode,
        createdAt: sites.createdAt,
        published: sql<number>`(select count(*) from ${posts} p where p.site_id = ${SITE_ID} and p.status = 'published')`,
        nextSlot: sql<number | null>`(select min(sl.publish_at) from ${slots} sl where sl.site_id = ${SITE_ID}
          and sl.publish_at > ${now} and sl.status in ('planned','drafting','awaiting_approval','scheduled'))`,
      })
      .from(sites)
      .where(eq(sites.orgId, orgId))
      .orderBy(asc(sites.createdAt)),
    db
      .select({ id: domains.id, siteId: domains.siteId, hostname: domains.hostname, mode: domains.mode, status: domains.status, createdAt: domains.createdAt })
      .from(domains)
      .innerJoin(sites, eq(sites.id, domains.siteId))
      .where(eq(sites.orgId, orgId))
      .orderBy(asc(domains.createdAt)),
    // Last 50 slots up to the 48h start window (far-future planned slots are noise here).
    db
      .select({
        id: slots.id,
        siteId: slots.siteId,
        domain: sites.domain,
        publishAt: slots.publishAt,
        status: slots.status,
        error: slots.error,
        postId: slots.postId,
        workflowStarted: slots.workflowStarted,
      })
      .from(slots)
      .innerJoin(sites, eq(sites.id, slots.siteId))
      .where(and(eq(sites.orgId, orgId), lte(slots.publishAt, new Date(now + 2 * DAY))))
      .orderBy(desc(slots.publishAt))
      .limit(50),
    db
      .select({
        id: adminAudit.id,
        adminUserId: adminAudit.adminUserId,
        adminEmail: user.email,
        action: adminAudit.action,
        targetType: adminAudit.targetType,
        targetId: adminAudit.targetId,
        detail: adminAudit.detailJson,
        createdAt: adminAudit.createdAt,
      })
      .from(adminAudit)
      .leftJoin(user, eq(user.id, adminAudit.adminUserId))
      .where(
        sql`(${adminAudit.targetType} = 'org' and ${adminAudit.targetId} = ${orgId}) or json_extract(${adminAudit.detailJson}, '$.orgId') = ${orgId}`,
      )
      .orderBy(desc(adminAudit.createdAt))
      .limit(30),
  ]);

  const analytics = await getOrgAnalyticsSummary(db, orgId, 30, dayKey(new Date(now))).catch(() => null);
  const viewsBySite = new Map((analytics?.sites ?? []).map((s) => [s.siteId, s.views]));
  const plan = isPlanId(org.plan) ? PLANS[org.plan] : PLANS.free;

  return {
    org: {
      id: org.id,
      name: org.name,
      plan: plan.id,
      planName: plan.name,
      priceUsd: plan.priceUsd,
      createdAt: org.createdAt.getTime(),
    },
    usage: {
      postsUsed: org.postsUsedThisPeriod,
      postsLimit: plan.postsPerMonth,
      sitesUsed: siteRows.length,
      sitesLimit: plan.sites,
      periodEnd: ms(org.periodEnd),
      /** periodEnd is in the past: the counter resets the next time quota is checked. */
      periodStale: org.periodEnd ? org.periodEnd.getTime() <= now : false,
      views30: analytics?.totalViews ?? null,
    },
    members: members.map((m) => ({ ...m, userCreatedAt: m.userCreatedAt.getTime() })),
    sites: siteRows.map((s) => ({
      ...s,
      createdAt: s.createdAt.getTime(),
      published: num(s.published),
      nextSlot: s.nextSlot == null ? null : num(s.nextSlot),
      views30: viewsBySite.get(s.id) ?? 0,
    })),
    domains: domainRows.map((d) => ({ ...d, createdAt: d.createdAt.getTime() })),
    slots: slotRows.map((s) => ({ ...s, publishAt: s.publishAt.getTime() })),
    audit: auditRows.map((a): AuditRow => ({ ...a, adminEmail: a.adminEmail ?? null, detail: a.detail ?? null, createdAt: a.createdAt.getTime() })),
  };
}

export type OrgDetail = NonNullable<Awaited<ReturnType<typeof getOrgDetail>>>;
