// Owner: billing-domains agent. Custom hostnames (SaaS) REST client + domain service.
import { and, eq } from "drizzle-orm";
import { getDb } from "../db";
import { domains, orgs, sites } from "../db/schema";
import { planLimits } from "../../shared/plans";
import { purgeHostCache } from "../blog/cache";
import { hostBelongsToSite, normalizeHostname } from "./hostname";
import { proxySnippets, type ProxySnippet } from "./snippets";

export { proxySnippets } from "./snippets";

const API = "https://api.cloudflare.com/client/v4";

export class DomainError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 402 | 404 | 409 | 502 = 400,
  ) {
    super(message);
  }
}

// ---------------------------------------------------------------- REST client

interface CfValidationRecord {
  txt_name?: string;
  txt_value?: string;
  http_url?: string;
  http_body?: string;
  cname?: string;
  cname_target?: string;
  status?: string;
}

export interface CfCustomHostname {
  id: string;
  hostname: string;
  status: string;
  ssl?: { status?: string; validation_records?: CfValidationRecord[]; validation_errors?: { message: string }[] };
  ownership_verification?: { type?: string; name?: string; value?: string };
  verification_errors?: string[];
}

interface CfEnvelope<T> {
  success: boolean;
  errors?: { code: number; message: string }[];
  result: T;
}

export function cfConfigured(env: Env): boolean {
  return Boolean(env.CF_API_TOKEN && env.CF_ZONE_ID);
}

async function cf<T>(env: Env, method: string, path: string, body?: unknown): Promise<{ status: number; data: CfEnvelope<T> | null }> {
  const res = await fetch(`${API}/zones/${encodeURIComponent(env.CF_ZONE_ID)}/custom_hostnames${path}`, {
    method,
    headers: { Authorization: `Bearer ${env.CF_API_TOKEN}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => null)) as CfEnvelope<T> | null;
  return { status: res.status, data };
}

function cfErrorMessage(data: CfEnvelope<unknown> | null): string {
  return data?.errors?.map((e) => `${e.code}: ${e.message}`).join("; ") || "unknown error";
}

export async function createCustomHostname(env: Env, hostname: string): Promise<CfCustomHostname> {
  const { status, data } = await cf<CfCustomHostname>(env, "POST", "", { hostname, ssl: { method: "http", type: "dv" } });
  if (!data?.success) {
    console.error("[domains] create custom hostname failed", { hostname, status, error: cfErrorMessage(data) });
    if (status === 409 || data?.errors?.some((e) => e.code === 1406)) {
      throw new DomainError("That domain is already connected to another blog.", 409);
    }
    throw new DomainError("We couldn't register that domain right now. Try again in a minute.", 502);
  }
  return data.result;
}

export async function getCustomHostname(env: Env, id: string): Promise<CfCustomHostname | null> {
  const { status, data } = await cf<CfCustomHostname>(env, "GET", `/${encodeURIComponent(id)}`);
  if (status === 404) return null;
  if (!data?.success) {
    console.error("[domains] get custom hostname failed", { id, status, error: cfErrorMessage(data) });
    throw new DomainError("We couldn't check that domain right now. Try again in a minute.", 502);
  }
  return data.result;
}

export async function deleteCustomHostname(env: Env, id: string): Promise<void> {
  const { status, data } = await cf<{ id: string }>(env, "DELETE", `/${encodeURIComponent(id)}`);
  if (status === 404 || data?.success) return;
  console.error("[domains] delete custom hostname failed", { id, status, error: cfErrorMessage(data) });
  throw new DomainError("We couldn't remove that domain right now. Try again in a minute.", 502);
}

// ---------------------------------------------------------------- verification shape stored in domains.verificationJson

export interface DnsRecord {
  type: "CNAME" | "TXT";
  name: string;
  value: string;
  purpose: "routing" | "ownership" | "certificate";
}

export interface Verification {
  dev?: boolean;
  records?: DnsRecord[];
  hostnameStatus?: string;
  sslStatus?: string;
  errors?: string[];
  checkedAt?: number;
  [k: string]: unknown;
}

/** Maps a custom hostname object to records to show + our status. Pure. */
export function interpretCustomHostname(ch: CfCustomHostname): { status: "pending" | "active" | "failed"; verification: Verification } {
  const records: DnsRecord[] = [];
  const ov = ch.ownership_verification;
  if (ov?.name && ov.value) records.push({ type: "TXT", name: ov.name, value: ov.value, purpose: "ownership" });
  for (const r of ch.ssl?.validation_records ?? []) {
    if (r.txt_name && r.txt_value) records.push({ type: "TXT", name: r.txt_name, value: r.txt_value, purpose: "certificate" });
    else if (r.cname && r.cname_target) records.push({ type: "CNAME", name: r.cname, value: r.cname_target, purpose: "certificate" });
  }
  const errors = [...(ch.verification_errors ?? []), ...(ch.ssl?.validation_errors ?? []).map((e) => e.message)].filter(Boolean);
  const sslStatus = ch.ssl?.status ?? "";
  const hard =
    ["blocked", "moved", "deleted", "pending_deletion", "test_failed", "test_blocked"].includes(ch.status) ||
    /timed_out|expired|deleted/.test(sslStatus);
  const status = ch.status === "active" && sslStatus === "active" ? "active" : hard ? "failed" : "pending";
  return { status, verification: { records, hostnameStatus: ch.status, sslStatus, errors, checkedAt: Date.now() } };
}

// ---------------------------------------------------------------- service (tenant-scoped)

async function siteForOrg(env: Env, orgId: string, siteId: string) {
  const db = getDb(env);
  const site = await db.query.sites.findFirst({ where: and(eq(sites.id, siteId), eq(sites.orgId, orgId)) });
  if (!site) throw new DomainError("Site not found.", 404);
  return site;
}

async function domainForOrg(env: Env, orgId: string, domainId: string) {
  const db = getDb(env);
  const [row] = await db
    .select({ domain: domains, slug: sites.slug })
    .from(domains)
    .innerJoin(sites, eq(domains.siteId, sites.id))
    .where(and(eq(domains.id, domainId), eq(sites.orgId, orgId)))
    .limit(1);
  if (!row) throw new DomainError("Domain not found.", 404);
  return row;
}

export type DomainRow = typeof domains.$inferSelect;

/** A pending (never activated) claim older than this can be taken over by someone else. */
const STALE_PENDING_MS = 72 * 60 * 60 * 1000;

/** TXT record proving the customer controls a path-mode domain: `_autoblog.<host>` = `autoblog-verify=<token>`. */
function ownershipRecord(hostname: string, token: string): DnsRecord {
  return { type: "TXT", name: `_autoblog.${hostname}`, value: `autoblog-verify=${token}`, purpose: "ownership" };
}

async function hasTxt(name: string, expected: string): Promise<boolean> {
  try {
    const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(name)}&type=TXT`, {
      headers: { accept: "application/dns-json" },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return false;
    const body = (await res.json()) as { Answer?: { type: number; data: string }[] };
    return (body.Answer ?? []).some((a) => a.type === 16 && a.data.replace(/^"|"$/g, "").replace(/" "/g, "") === expected);
  } catch {
    return false;
  }
}

export interface DomainView {
  id: string;
  hostname: string;
  mode: "subdomain" | "path";
  status: "pending" | "active" | "failed";
  records: DnsRecord[];
  errors: string[];
  dev: boolean;
  snippets?: ProxySnippet[];
}

export function toView(row: DomainRow, env: Env, slug: string): DomainView {
  const v = (row.verificationJson ?? {}) as Verification;
  const records: DnsRecord[] =
    row.mode === "subdomain"
      ? [{ type: "CNAME", name: row.hostname, value: env.CNAME_TARGET, purpose: "routing" }, ...(v.records ?? [])]
      : typeof v.ownerToken === "string" && row.status !== "active"
        ? [ownershipRecord(row.hostname, v.ownerToken)]
        : [];
  return {
    id: row.id,
    hostname: row.hostname,
    mode: row.mode,
    status: row.status,
    records,
    errors: v.errors ?? [],
    dev: Boolean(v.dev),
    snippets: row.mode === "path" ? proxySnippets(slug, env, row.hostname) : undefined,
  };
}

export async function listDomains(env: Env, orgId: string, siteId: string): Promise<DomainView[]> {
  const site = await siteForOrg(env, orgId, siteId);
  const rows = await getDb(env).select().from(domains).where(eq(domains.siteId, site.id)).orderBy(domains.createdAt);
  return rows.map((r) => toView(r, env, site.slug));
}

export async function addDomain(
  env: Env,
  orgId: string,
  input: { siteId: string; hostname: string; mode: "subdomain" | "path" },
): Promise<DomainView> {
  const db = getDb(env);
  const site = await siteForOrg(env, orgId, input.siteId);
  const org = await db.query.orgs.findFirst({ where: eq(orgs.id, orgId), columns: { plan: true } });
  const plan = planLimits(org?.plan);
  if (!plan.customDomain) throw new DomainError(`Custom domains aren't included in the ${plan.name} plan. Upgrade to connect one.`, 402);
  if (input.mode === "path" && !plan.pathProxy) {
    throw new DomainError(`Hosting at yoursite.com/blog needs the Growth plan or higher.`, 402);
  }

  let appHost = "";
  try {
    appHost = new URL(env.APP_URL).hostname;
  } catch {
    /* ignore */
  }
  const parsed = normalizeHostname(input.hostname, {
    rootDomain: env.BLOG_ROOT_DOMAIN,
    reserved: [env.CNAME_TARGET, appHost].filter((h) => h && h !== "localhost"),
    mode: input.mode,
  });
  if (!parsed.ok) throw new DomainError(parsed.error, 400);
  const hostname = parsed.hostname;
  if (input.mode === "path" && !hostBelongsToSite(hostname, site.domain)) {
    throw new DomainError(`Use your site's own domain (${site.domain}) for yoursite.com/blog.`, 400);
  }

  const taken = await db.query.domains.findFirst({ where: eq(domains.hostname, hostname) });
  if (taken) {
    // Unverified claims expire so nobody can squat a domain they don't control.
    const stale = taken.status !== "active" && Date.now() - taken.createdAt.getTime() > STALE_PENDING_MS;
    if (!stale) throw new DomainError("That domain is already connected to a blog.", 409);
    if (taken.cfHostnameId) await deleteCustomHostname(env, taken.cfHostnameId).catch(() => {});
    await db.delete(domains).where(eq(domains.id, taken.id));
    await purgeHostCache(env, hostname);
  }

  let cfHostnameId: string | null = null;
  let status: DomainRow["status"] = "pending";
  let verification: Verification = {};

  if (input.mode === "path") {
    // Customer's proxy forwards /blog to <slug>.BLOG_ROOT_DOMAIN. Active once they prove DNS control.
    status = "pending";
    verification = { ownerToken: crypto.randomUUID().replace(/-/g, "") };
  } else if (!cfConfigured(env)) {
    console.warn(`[domains] DEV MODE: CF_API_TOKEN/CF_ZONE_ID missing, not provisioning ${hostname}. "Check now" will mark it active.`);
    verification = { dev: true };
  } else {
    const ch = await createCustomHostname(env, hostname);
    cfHostnameId = ch.id;
    const interpreted = interpretCustomHostname(ch);
    status = interpreted.status === "active" ? "active" : "pending";
    verification = interpreted.verification;
  }

  try {
    const [row] = await db
      .insert(domains)
      .values({ siteId: site.id, hostname, mode: input.mode, cfHostnameId, status, verificationJson: verification })
      .returning();
    await purgeHostCache(env, hostname);
    return toView(row!, env, site.slug);
  } catch (e) {
    // Lost a race on the unique index: undo the provisioning we just did.
    if (cfHostnameId) await deleteCustomHostname(env, cfHostnameId).catch(() => {});
    if (String(e).includes("UNIQUE")) throw new DomainError("That domain is already connected to a blog.", 409);
    throw e;
  }
}

export async function refreshDomain(env: Env, orgId: string, domainId: string): Promise<DomainView> {
  const db = getDb(env);
  const { domain, slug } = await domainForOrg(env, orgId, domainId);
  const prev = (domain.verificationJson ?? {}) as Verification;

  let status = domain.status;
  let verification: Verification = prev;

  if (domain.mode === "path") {
    const token = typeof prev.ownerToken === "string" ? prev.ownerToken : null;
    const verified = !token || (await hasTxt(`_autoblog.${domain.hostname}`, `autoblog-verify=${token}`));
    status = verified ? "active" : "pending";
    verification = { ...prev, errors: verified ? [] : ["We couldn't find the TXT record yet. DNS changes can take a few minutes."], checkedAt: Date.now() };
  } else if (!cfConfigured(env)) {
    if (!prev.dev) throw new DomainError("Domain checks aren't available right now. Try again later.", 502);
    console.warn(`[domains] DEV MODE: marking ${domain.hostname} active without checking DNS.`);
    status = "active";
    verification = { ...prev, dev: true, checkedAt: Date.now() };
  } else if (!domain.cfHostnameId) {
    // Added while provisioning was off (dev mode); never registered.
    status = "failed";
    verification = { records: [], errors: ["This domain was never registered. Remove it and add it again."], checkedAt: Date.now() };
  } else {
    const ch = await getCustomHostname(env, domain.cfHostnameId);
    if (!ch) {
      status = "failed";
      verification = { ...prev, errors: ["This domain registration expired. Remove it and add it again."], checkedAt: Date.now() };
    } else {
      const interpreted = interpretCustomHostname(ch);
      status = interpreted.status;
      verification = interpreted.verification;
    }
  }

  await db.update(domains).set({ status, verificationJson: verification }).where(eq(domains.id, domain.id));
  if (status !== domain.status) await purgeHostCache(env, domain.hostname);
  return toView({ ...domain, status, verificationJson: verification }, env, slug);
}

export async function removeDomain(env: Env, orgId: string, domainId: string): Promise<void> {
  const db = getDb(env);
  const { domain } = await domainForOrg(env, orgId, domainId);
  if (domain.cfHostnameId && cfConfigured(env)) await deleteCustomHostname(env, domain.cfHostnameId);
  await db.delete(domains).where(eq(domains.id, domain.id));
  await purgeHostCache(env, domain.hostname);
}
