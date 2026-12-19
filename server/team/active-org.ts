// Owner: team-account agent. Active workspace selection via the `ab_org` cookie.
// The cookie is only a preference: it is always validated against the user's memberships.
import { asc, eq } from "drizzle-orm";
import { schema, type Db } from "../db";

export const ACTIVE_ORG_COOKIE = "ab_org";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

export function readActiveOrgCookie(cookieHeader: string | null | undefined): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() !== ACTIVE_ORG_COOKIE) continue;
    const raw = part.slice(i + 1).trim();
    try {
      const v = decodeURIComponent(raw);
      return /^[A-Za-z0-9-]{1,64}$/.test(v) ? v : null;
    } catch {
      return null;
    }
  }
  return null;
}

/** Pure: the cookie's org if the user belongs to it, else the first (oldest) membership. */
export function pickActiveOrg(memberOrgIds: string[], preferred: string | null): string | null {
  if (preferred && memberOrgIds.includes(preferred)) return preferred;
  return memberOrgIds[0] ?? null;
}

/** User's memberships, oldest org first. */
export async function listMemberships(db: Db, userId: string) {
  return db
    .select({ orgId: schema.orgMembers.orgId, role: schema.orgMembers.role, name: schema.orgs.name, plan: schema.orgs.plan })
    .from(schema.orgMembers)
    .innerJoin(schema.orgs, eq(schema.orgs.id, schema.orgMembers.orgId))
    .where(eq(schema.orgMembers.userId, userId))
    .orderBy(asc(schema.orgs.createdAt));
}

/** For getAuth: the org this request should act as, or null when the user has no membership. */
export async function resolveActiveOrgId(db: Db, userId: string, request: Request): Promise<string | null> {
  const rows = await listMemberships(db, userId);
  return pickActiveOrg(
    rows.map((r) => r.orgId),
    readActiveOrgCookie(request.headers.get("Cookie")),
  );
}

function isSecure(appUrl: string): boolean {
  return appUrl.startsWith("https://");
}

export function activeOrgCookie(orgId: string, appUrl: string): string {
  return `${ACTIVE_ORG_COOKIE}=${encodeURIComponent(orgId)}; Path=/; Max-Age=${MAX_AGE_SECONDS}; HttpOnly; SameSite=Lax${isSecure(appUrl) ? "; Secure" : ""}`;
}

export function clearActiveOrgCookie(appUrl: string): string {
  return `${ACTIVE_ORG_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${isSecure(appUrl) ? "; Secure" : ""}`;
}
