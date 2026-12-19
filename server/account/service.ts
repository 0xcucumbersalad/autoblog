// Owner: team-account agent. Profile, password, data export and account deletion.
// Shared by /api/account and the /dashboard/account route.
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { MIN_PASSWORD_LENGTH, auth } from "../auth";
import { purgeHostCache, purgeSiteCache } from "../blog/cache";
import { schema, type Db } from "../db";
import { cfConfigured, deleteCustomHostname } from "../domains/cloudflare";
import { HttpError } from "../sites";
import { clearActiveOrgCookie } from "../team/active-org";
import { DELETE_CONFIRMATION, planAccountDeletion, type MembershipFacts } from "./deletion";

const MAX_NAME = 80;
const MAX_PASSWORD = 128;

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

export interface Profile {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  createdAt: number;
  hasPassword: boolean;
}

export async function getProfile(db: Db, userId: string): Promise<Profile> {
  const u = await db.query.user.findFirst({ where: eq(schema.user.id, userId) });
  if (!u) throw new HttpError(404, "Account not found");
  const cred = await db.query.account.findFirst({
    where: and(eq(schema.account.userId, userId), eq(schema.account.providerId, "credential")),
    columns: { id: true },
  });
  return { id: u.id, name: u.name, email: u.email, emailVerified: u.emailVerified, createdAt: +u.createdAt, hasPassword: Boolean(cred) };
}

export function validateName(v: unknown): string {
  const name = typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "";
  if (!name) throw new HttpError(400, "Enter your name");
  if (name.length > MAX_NAME) throw new HttpError(400, `Keep it under ${MAX_NAME} characters`);
  return name;
}

export async function updateName(env: Env, headers: Headers, name: unknown): Promise<{ name: string }> {
  const clean = validateName(name);
  await auth(env).api.updateUser({ body: { name: clean }, headers });
  return { name: clean };
}

/**
 * Changes the password through Better Auth (verifies the current one, revokes other sessions).
 * Returns the Set-Cookie headers Better Auth issued for the refreshed session; forward them.
 */
export async function changePassword(env: Env, headers: Headers, input: { currentPassword?: unknown; newPassword?: unknown }): Promise<{ setCookies: string[] }> {
  const currentPassword = typeof input.currentPassword === "string" ? input.currentPassword : "";
  const newPassword = typeof input.newPassword === "string" ? input.newPassword : "";
  if (!currentPassword) throw new HttpError(400, "Enter your current password");
  if (newPassword.length < MIN_PASSWORD_LENGTH) throw new HttpError(400, `New password must be at least ${MIN_PASSWORD_LENGTH} characters`);
  if (newPassword.length > MAX_PASSWORD) throw new HttpError(400, `New password must be at most ${MAX_PASSWORD} characters`);
  if (newPassword === currentPassword) throw new HttpError(400, "Pick a password you haven't used here");

  const res = await auth(env).api.changePassword({
    body: { currentPassword, newPassword, revokeOtherSessions: true },
    headers,
    asResponse: true,
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { code?: string; message?: string } | null;
    const code = body?.code ?? "";
    if (code === "INVALID_PASSWORD") throw new HttpError(400, "Your current password is incorrect");
    if (code.includes("CREDENTIAL_ACCOUNT_NOT_FOUND")) throw new HttpError(400, "Your account signs in with Google, so there's no password to change");
    if (code === "PASSWORD_TOO_SHORT" || code === "PASSWORD_TOO_LONG") throw new HttpError(400, body?.message ?? "Password length isn't allowed");
    if (res.status === 401) throw new HttpError(401, "Sign in again to change your password");
    throw new HttpError(400, "Couldn't change your password. Try again.");
  }
  return { setCookies: res.headers.getSetCookie() };
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

async function ownedOrgIds(db: Db, userId: string): Promise<string[]> {
  const rows = await db
    .select({ orgId: schema.orgMembers.orgId })
    .from(schema.orgMembers)
    .where(and(eq(schema.orgMembers.userId, userId), eq(schema.orgMembers.role, "owner")));
  return rows.map((r) => r.orgId);
}

/**
 * Everything we hold for this user: profile, memberships, and the full content of workspaces they own.
 * Never includes encrypted API keys, billing identifiers or internal hostname ids.
 */
export async function buildExport(db: Db, userId: string) {
  const profile = await getProfile(db, userId);
  const memberships = await db
    .select({ orgId: schema.orgMembers.orgId, role: schema.orgMembers.role, name: schema.orgs.name })
    .from(schema.orgMembers)
    .innerJoin(schema.orgs, eq(schema.orgs.id, schema.orgMembers.orgId))
    .where(eq(schema.orgMembers.userId, userId));
  const orgIds = await ownedOrgIds(db, userId);

  const orgs = orgIds.length
    ? await db
        .select({
          id: schema.orgs.id,
          name: schema.orgs.name,
          plan: schema.orgs.plan,
          postsUsedThisPeriod: schema.orgs.postsUsedThisPeriod,
          periodEnd: schema.orgs.periodEnd,
          createdAt: schema.orgs.createdAt,
        })
        .from(schema.orgs)
        .where(inArray(schema.orgs.id, orgIds))
    : [];
  const llm = orgIds.length
    ? await db
        .select({ orgId: schema.llmConfigs.orgId, baseUrl: schema.llmConfigs.baseUrl, model: schema.llmConfigs.model, updatedAt: schema.llmConfigs.updatedAt })
        .from(schema.llmConfigs)
        .where(inArray(schema.llmConfigs.orgId, orgIds))
    : [];
  const sites = orgIds.length ? await db.select().from(schema.sites).where(inArray(schema.sites.orgId, orgIds)).orderBy(asc(schema.sites.createdAt)) : [];
  const siteIds = sites.map((s) => s.id);

  const [topics, posts, domains] = siteIds.length
    ? await Promise.all([
        db.select().from(schema.topics).where(inArray(schema.topics.siteId, siteIds)).orderBy(asc(schema.topics.createdAt)),
        db
          .select({
            id: schema.posts.id,
            siteId: schema.posts.siteId,
            title: schema.posts.title,
            slug: schema.posts.slug,
            description: schema.posts.description,
            keyword: schema.posts.keyword,
            blogType: schema.posts.blogType,
            status: schema.posts.status,
            markdown: schema.posts.markdown,
            faq: schema.posts.faqJson,
            publishedAt: schema.posts.publishedAt,
            createdAt: schema.posts.createdAt,
            updatedAt: schema.posts.updatedAt,
          })
          .from(schema.posts)
          .where(inArray(schema.posts.siteId, siteIds))
          .orderBy(asc(schema.posts.createdAt)),
        db
          .select({
            id: schema.domains.id,
            siteId: schema.domains.siteId,
            hostname: schema.domains.hostname,
            mode: schema.domains.mode,
            status: schema.domains.status,
            createdAt: schema.domains.createdAt,
          })
          .from(schema.domains)
          .where(inArray(schema.domains.siteId, siteIds)),
      ])
    : [[], [], []];

  const modelByOrg = new Map(llm.map((l) => [l.orgId, { baseUrl: l.baseUrl, model: l.model, updatedAt: l.updatedAt }]));

  return {
    exportedAt: new Date().toISOString(),
    format: "autoblog-export/v1",
    profile,
    memberships,
    organizations: orgs.map((o) => ({
      ...o,
      model: modelByOrg.get(o.id) ?? null,
      sites: sites
        .filter((s) => s.orgId === o.id)
        .map((s) => ({
          id: s.id,
          domain: s.domain,
          slug: s.slug,
          blogTitle: s.blogTitle,
          mode: s.mode,
          status: s.status,
          schedule: s.scheduleJson,
          analysis: s.analysisJson,
          pages: s.pagesJson,
          createdAt: s.createdAt,
          domains: domains.filter((d) => d.siteId === s.id),
          topics: topics.filter((t) => t.siteId === s.id).map(({ siteId: _s, ...t }) => t),
          posts: posts.filter((p) => p.siteId === s.id).map(({ siteId: _s, ...p }) => p),
        })),
    })),
  };
}

export function exportFilename(kind: "json" | "md", stem: string, now = new Date()): string {
  const safe = stem.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "") || "autoblog";
  return `${safe}-${now.toISOString().slice(0, 10)}.${kind}`;
}

function yamlString(v: string): string {
  return JSON.stringify(v);
}

/** One Markdown file with every post of a site (front matter per post). Zip would need a dependency. */
export async function buildMarkdownExport(db: Db, orgId: string, siteId: string): Promise<{ filename: string; body: string }> {
  const site = await db.query.sites.findFirst({ where: and(eq(schema.sites.id, siteId), eq(schema.sites.orgId, orgId)) });
  if (!site) throw new HttpError(404, "Site not found");
  const posts = await db.select().from(schema.posts).where(eq(schema.posts.siteId, site.id)).orderBy(asc(schema.posts.createdAt));
  const parts = posts.map((p) => {
    const fm = [
      "---",
      `title: ${yamlString(p.title)}`,
      `slug: ${yamlString(p.slug)}`,
      `description: ${yamlString(p.description)}`,
      p.keyword ? `keyword: ${yamlString(p.keyword)}` : null,
      p.blogType ? `type: ${yamlString(p.blogType)}` : null,
      `status: ${p.status}`,
      p.publishedAt ? `publishedAt: ${new Date(+p.publishedAt).toISOString()}` : null,
      `updatedAt: ${new Date(+p.updatedAt).toISOString()}`,
      "---",
    ]
      .filter(Boolean)
      .join("\n");
    const faq = p.faqJson?.length ? `\n\n## FAQ\n\n${p.faqJson.map((f) => `**${f.q}**\n\n${f.a}`).join("\n\n")}` : "";
    return `${fm}\n\n${p.markdown.trim()}${faq}\n`;
  });
  const header = `<!-- ${site.blogTitle} (${site.domain}): ${posts.length} post${posts.length === 1 ? "" : "s"}, exported ${new Date().toISOString()} -->\n\n`;
  return { filename: exportFilename("md", `${site.slug}-posts`), body: header + parts.join("\n") };
}

// ---------------------------------------------------------------------------
// Delete
// ---------------------------------------------------------------------------

async function membershipFacts(db: Db, userId: string): Promise<MembershipFacts[]> {
  const mine = await db
    .select({ orgId: schema.orgMembers.orgId, role: schema.orgMembers.role, name: schema.orgs.name })
    .from(schema.orgMembers)
    .innerJoin(schema.orgs, eq(schema.orgs.id, schema.orgMembers.orgId))
    .where(eq(schema.orgMembers.userId, userId));
  if (!mine.length) return [];
  const counts = await db
    .select({
      orgId: schema.orgMembers.orgId,
      members: sql<number>`count(*)`,
      owners: sql<number>`sum(case when ${schema.orgMembers.role} = 'owner' then 1 else 0 end)`,
    })
    .from(schema.orgMembers)
    .where(inArray(schema.orgMembers.orgId, mine.map((m) => m.orgId)))
    .groupBy(schema.orgMembers.orgId);
  return mine.map((m) => {
    const c = counts.find((x) => x.orgId === m.orgId);
    return {
      orgId: m.orgId,
      orgName: m.name,
      role: m.role,
      memberCount: Number(c?.members ?? 1),
      ownerCount: Number(c?.owners ?? 0),
      // No subscriptions in the self-hosted edition.
      hasActiveSubscription: false,
    };
  });
}

/**
 * Deletes workspaces the user solely owns (sites, posts, topics, domains cascade), their memberships,
 * then the user (sessions and linked accounts cascade). Returns Set-Cookie headers that sign the browser out.
 */
export async function deleteAccount(env: Env, db: Db, userId: string, headers: Headers, confirm: unknown): Promise<{ setCookies: string[] }> {
  if (confirm !== DELETE_CONFIRMATION) throw new HttpError(400, `Type ${DELETE_CONFIRMATION} to confirm`);
  const plan = planAccountDeletion(await membershipFacts(db, userId));
  if (!plan.ok) throw new HttpError(plan.status, plan.error);

  const doomedSites = plan.deleteOrgIds.length
    ? await db.select({ id: schema.sites.id }).from(schema.sites).where(inArray(schema.sites.orgId, plan.deleteOrgIds))
    : [];
  const doomedDomains = doomedSites.length
    ? await db
        .select({ hostname: schema.domains.hostname, cfHostnameId: schema.domains.cfHostnameId })
        .from(schema.domains)
        .where(inArray(schema.domains.siteId, doomedSites.map((s) => s.id)))
    : [];

  const stmts: [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]] = [
    db.delete(schema.orgMembers).where(eq(schema.orgMembers.userId, userId)),
    db.delete(schema.user).where(eq(schema.user.id, userId)),
  ];
  if (plan.deleteOrgIds.length) stmts.unshift(db.delete(schema.orgs).where(inArray(schema.orgs.id, plan.deleteOrgIds)));
  await db.batch(stmts);

  // Best-effort cleanup outside the database; data is already gone.
  await Promise.allSettled([
    ...doomedSites.map((s) => purgeSiteCache(env, s.id)),
    ...doomedDomains.map((d) => purgeHostCache(env, d.hostname)),
    ...(cfConfigured(env) ? doomedDomains.filter((d) => d.cfHostnameId).map((d) => deleteCustomHostname(env, d.cfHostnameId!)) : []),
  ]);

  // Sign-out works without a live session and always emits the cookie-clearing headers.
  const out = await auth(env).api.signOut({ headers, asResponse: true });
  return { setCookies: [...out.headers.getSetCookie(), clearActiveOrgCookie(env.APP_URL)] };
}

/** What deleting the account would do right now, for the danger zone (no side effects). */
export async function deletionPreview(db: Db, userId: string) {
  const facts = await membershipFacts(db, userId);
  const plan = planAccountDeletion(facts);
  const names = new Map(facts.map((f) => [f.orgId, f.orgName]));
  return plan.ok
    ? { blocked: null, deletes: plan.deleteOrgIds.map((id) => names.get(id) ?? id), leaves: plan.leaveOrgIds.map((id) => names.get(id) ?? id) }
    : { blocked: plan.error, deletes: [] as string[], leaves: [] as string[] };
}

/** Sites in the active workspace with post counts, for per-site Markdown export. */
export async function exportableSites(db: Db, orgId: string) {
  return db
    .select({ id: schema.sites.id, domain: schema.sites.domain, blogTitle: schema.sites.blogTitle, posts: sql<number>`count(${schema.posts.id})` })
    .from(schema.sites)
    .leftJoin(schema.posts, eq(schema.posts.siteId, schema.sites.id))
    .where(eq(schema.sites.orgId, orgId))
    .groupBy(schema.sites.id)
    .orderBy(asc(schema.sites.createdAt));
}
