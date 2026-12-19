// Owner: team-account agent. Workspace + team logic shared by /api/team and the dashboard routes.
// Every function takes orgId from the caller's session (never from the request) and scopes by it.
import { and, desc, eq, gt, isNull, ne, sql } from "drizzle-orm";
import { PLANS } from "../../shared/plans";
import { schema, type Db } from "../db";
import { sendEmail } from "../email";
import { HttpError } from "../sites";
import { checkRemoval, checkRoleChange, isRole, type MemberRef, type Role } from "./roles";
import { canAcceptSeat, canInvite, seatLimit, seatLimitMessage, seatsUsed } from "./seats";
import { INVITE_TTL_MS, generateInviteToken, hashInviteToken, inviteLink, inviteState, looksLikeInviteToken, type InviteState } from "./tokens";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_ORG_NAME = 80;

export function normalizeEmail(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const e = v.trim().toLowerCase();
  return e.length <= 254 && EMAIL_RE.test(e) ? e : null;
}

export function validateOrgName(v: unknown): string {
  const name = typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "";
  if (!name) throw new HttpError(400, "Enter a workspace name");
  if (name.length > MAX_ORG_NAME) throw new HttpError(400, `Keep it under ${MAX_ORG_NAME} characters`);
  return name;
}

async function loadOrg(db: Db, orgId: string) {
  const org = await db.query.orgs.findFirst({ where: eq(schema.orgs.id, orgId) });
  if (!org) throw new HttpError(404, "Workspace not found");
  return org;
}

async function memberRefs(db: Db, orgId: string): Promise<MemberRef[]> {
  return db.select({ userId: schema.orgMembers.userId, role: schema.orgMembers.role }).from(schema.orgMembers).where(eq(schema.orgMembers.orgId, orgId));
}

/** True when the user is an owner of the org. Billing and team admin are owner-only. */
export async function isOrgOwner(db: Db, orgId: string, userId: string): Promise<boolean> {
  const row = await db.query.orgMembers.findFirst({ where: and(eq(schema.orgMembers.orgId, orgId), eq(schema.orgMembers.userId, userId)) });
  return row?.role === "owner";
}

async function requireOwner(db: Db, orgId: string, userId: string): Promise<void> {
  const row = await db.query.orgMembers.findFirst({ where: and(eq(schema.orgMembers.orgId, orgId), eq(schema.orgMembers.userId, userId)) });
  if (row?.role !== "owner") throw new HttpError(403, "Only workspace owners can do that");
}

async function countMembers(db: Db, orgId: string): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)` }).from(schema.orgMembers).where(eq(schema.orgMembers.orgId, orgId));
  return Number(r?.n ?? 0);
}

async function countPendingInvites(db: Db, orgId: string, excludeId?: string): Promise<number> {
  const conds = [eq(schema.orgInvites.orgId, orgId), isNull(schema.orgInvites.acceptedAt), gt(schema.orgInvites.expiresAt, new Date())];
  if (excludeId) conds.push(ne(schema.orgInvites.id, excludeId));
  const [r] = await db.select({ n: sql<number>`count(*)` }).from(schema.orgInvites).where(and(...conds));
  return Number(r?.n ?? 0);
}

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

export interface TeamMember {
  userId: string;
  name: string;
  email: string;
  role: Role;
  joinedAt: number;
}

export interface PendingInvite {
  id: string;
  email: string;
  role: Role;
  createdAt: number;
  expiresAt: number;
  expired: boolean;
}

export interface TeamOverview {
  org: { id: string; name: string; plan: string; planName: string };
  me: { userId: string; role: Role };
  seats: { used: number; limit: number };
  members: TeamMember[];
  invites: PendingInvite[];
}

export async function getTeam(db: Db, orgId: string, userId: string): Promise<TeamOverview> {
  const org = await loadOrg(db, orgId);
  const [memberRows, inviteRows] = await Promise.all([
    db
      .select({ userId: schema.orgMembers.userId, role: schema.orgMembers.role, name: schema.user.name, email: schema.user.email })
      .from(schema.orgMembers)
      .innerJoin(schema.user, eq(schema.user.id, schema.orgMembers.userId))
      .where(eq(schema.orgMembers.orgId, orgId)),
    db.select().from(schema.orgInvites).where(eq(schema.orgInvites.orgId, orgId)).orderBy(desc(schema.orgInvites.createdAt)),
  ]);
  const me = memberRows.find((m) => m.userId === userId);
  if (!me) throw new HttpError(404, "Workspace not found");

  // org_members has no created_at; use the accepted invite for that email, else the workspace's creation date.
  const acceptedAt = new Map<string, number>();
  for (const i of inviteRows) if (i.acceptedAt) acceptedAt.set(i.email.toLowerCase(), Math.max(acceptedAt.get(i.email.toLowerCase()) ?? 0, +i.acceptedAt));

  const now = Date.now();
  const pending = inviteRows.filter((i) => !i.acceptedAt);
  const activePending = pending.filter((i) => +i.expiresAt > now).length;
  const ROLE_ORDER: Record<Role, number> = { owner: 0, member: 1 };

  return {
    org: { id: org.id, name: org.name, plan: org.plan, planName: (PLANS[org.plan] ?? PLANS.free).name },
    me: { userId, role: me.role },
    seats: { used: seatsUsed(memberRows.length, activePending), limit: seatLimit(org.plan) },
    members: memberRows
      .map((m) => ({ userId: m.userId, name: m.name, email: m.email, role: m.role, joinedAt: acceptedAt.get(m.email.toLowerCase()) ?? +org.createdAt }))
      .sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.joinedAt - b.joinedAt),
    invites: pending.map((i) => ({ id: i.id, email: i.email, role: i.role, createdAt: +i.createdAt, expiresAt: +i.expiresAt, expired: +i.expiresAt <= now })),
  };
}

export async function renameOrg(db: Db, orgId: string, userId: string, name: unknown): Promise<{ name: string }> {
  await requireOwner(db, orgId, userId);
  const clean = validateOrgName(name);
  await db.update(schema.orgs).set({ name: clean }).where(eq(schema.orgs.id, orgId));
  return { name: clean };
}

// ---------------------------------------------------------------------------
// Invites
// ---------------------------------------------------------------------------

export interface InviteCreated {
  invite: PendingInvite;
  /** Raw link, returned once so the owner can copy it (the email provider may not be wired). */
  link: string;
}

async function emailInvite(env: Env, to: string, orgName: string, inviterName: string, link: string): Promise<void> {
  try {
    await sendEmail(env, {
      to,
      subject: `${inviterName} invited you to ${orgName} on AutoBlog`,
      text: `${inviterName} invited you to join the ${orgName} workspace on AutoBlog.\n\nAccept the invite: ${link}\n\nThis link expires in 7 days. If you weren't expecting it, you can ignore this email.`,
    });
  } catch (e) {
    // The owner still gets the link in the response; don't fail the invite on email errors.
    console.error(JSON.stringify({ event: "team.invite_email_failed", error: String(e) }));
  }
}

export async function createInvite(
  env: Env,
  db: Db,
  orgId: string,
  inviter: { id: string; name: string; email: string },
  input: { email?: unknown; role?: unknown },
): Promise<InviteCreated> {
  await requireOwner(db, orgId, inviter.id);
  const email = normalizeEmail(input.email);
  if (!email) throw new HttpError(400, "Enter a valid email address");
  const rawRole = input.role === undefined || input.role === "" ? "member" : input.role;
  if (!isRole(rawRole)) throw new HttpError(400, "Role must be owner or member");
  const role: Role = rawRole;

  const org = await loadOrg(db, orgId);
  const existingMember = await db
    .select({ userId: schema.orgMembers.userId })
    .from(schema.orgMembers)
    .innerJoin(schema.user, eq(schema.user.id, schema.orgMembers.userId))
    .where(and(eq(schema.orgMembers.orgId, orgId), sql`lower(${schema.user.email}) = ${email}`))
    .limit(1);
  if (existingMember[0]) throw new HttpError(409, "That person is already in this workspace");

  const pendingSame = await db.query.orgInvites.findFirst({
    where: and(eq(schema.orgInvites.orgId, orgId), isNull(schema.orgInvites.acceptedAt), sql`lower(${schema.orgInvites.email}) = ${email}`),
  });
  if (pendingSame) throw new HttpError(409, "There's already an invite for that email. Resend it instead.");

  const [members, pending] = await Promise.all([countMembers(db, orgId), countPendingInvites(db, orgId)]);
  if (!canInvite(org.plan, members, pending)) throw new HttpError(402, seatLimitMessage(org.plan));

  const token = generateInviteToken();
  const row = {
    id: crypto.randomUUID(),
    orgId,
    email,
    role,
    tokenHash: await hashInviteToken(token),
    invitedBy: inviter.id,
    expiresAt: new Date(Date.now() + INVITE_TTL_MS),
    createdAt: new Date(),
  };
  await db.insert(schema.orgInvites).values(row);
  const link = inviteLink(env.APP_URL, token);
  await emailInvite(env, email, org.name, inviter.name || inviter.email, link);
  return {
    invite: { id: row.id, email, role, createdAt: +row.createdAt, expiresAt: +row.expiresAt, expired: false },
    link,
  };
}

async function loadPendingInvite(db: Db, orgId: string, inviteId: string) {
  const inv = await db.query.orgInvites.findFirst({ where: and(eq(schema.orgInvites.id, inviteId), eq(schema.orgInvites.orgId, orgId)) });
  if (!inv || inv.acceptedAt) throw new HttpError(404, "Invite not found");
  return inv;
}

export async function revokeInvite(db: Db, orgId: string, userId: string, inviteId: string): Promise<void> {
  await requireOwner(db, orgId, userId);
  await loadPendingInvite(db, orgId, inviteId);
  await db.delete(schema.orgInvites).where(and(eq(schema.orgInvites.id, inviteId), eq(schema.orgInvites.orgId, orgId)));
}

/** New token + fresh 7-day expiry; the old link stops working. */
export async function resendInvite(env: Env, db: Db, orgId: string, inviter: { id: string; name: string; email: string }, inviteId: string): Promise<InviteCreated> {
  await requireOwner(db, orgId, inviter.id);
  const inv = await loadPendingInvite(db, orgId, inviteId);
  const org = await loadOrg(db, orgId);
  if (+inv.expiresAt <= Date.now()) {
    // An expired invite no longer holds a seat; re-check before reviving it.
    const [members, pending] = await Promise.all([countMembers(db, orgId), countPendingInvites(db, orgId, inv.id)]);
    if (!canInvite(org.plan, members, pending)) throw new HttpError(402, seatLimitMessage(org.plan));
  }
  const token = generateInviteToken();
  const expiresAt = new Date(Date.now() + INVITE_TTL_MS);
  await db
    .update(schema.orgInvites)
    .set({ tokenHash: await hashInviteToken(token), expiresAt })
    .where(and(eq(schema.orgInvites.id, inv.id), eq(schema.orgInvites.orgId, orgId)));
  const link = inviteLink(env.APP_URL, token);
  await emailInvite(env, inv.email, org.name, inviter.name || inviter.email, link);
  return { invite: { id: inv.id, email: inv.email, role: inv.role, createdAt: +inv.createdAt, expiresAt: +expiresAt, expired: false }, link };
}

// ---------------------------------------------------------------------------
// Members
// ---------------------------------------------------------------------------

export async function changeMemberRole(db: Db, orgId: string, actorId: string, targetId: string, role: unknown): Promise<void> {
  if (!isRole(role)) throw new HttpError(400, "Role must be owner or member");
  const verdict = checkRoleChange(await memberRefs(db, orgId), actorId, targetId, role);
  if (!verdict.ok) throw new HttpError(verdict.status, verdict.error);
  await db.update(schema.orgMembers).set({ role }).where(and(eq(schema.orgMembers.orgId, orgId), eq(schema.orgMembers.userId, targetId)));
}

/** Owner removes someone, or a member removes themselves (leave). Returns whether the actor left. */
export async function removeMember(db: Db, orgId: string, actorId: string, targetId: string): Promise<{ left: boolean }> {
  const verdict = checkRemoval(await memberRefs(db, orgId), actorId, targetId);
  if (!verdict.ok) throw new HttpError(verdict.status, verdict.error);
  await db.delete(schema.orgMembers).where(and(eq(schema.orgMembers.orgId, orgId), eq(schema.orgMembers.userId, targetId)));
  return { left: actorId === targetId };
}

// ---------------------------------------------------------------------------
// Accept (public lookup by token)
// ---------------------------------------------------------------------------

export interface InviteLookup {
  state: InviteState | "invalid";
  invite?: { id: string; orgId: string; orgName: string; email: string; role: Role; inviterName: string | null };
}

export async function lookupInvite(db: Db, token: string): Promise<InviteLookup> {
  if (!looksLikeInviteToken(token)) return { state: "invalid" };
  const tokenHash = await hashInviteToken(token);
  const rows = await db
    .select({ invite: schema.orgInvites, orgName: schema.orgs.name, inviterName: schema.user.name })
    .from(schema.orgInvites)
    .innerJoin(schema.orgs, eq(schema.orgs.id, schema.orgInvites.orgId))
    .leftJoin(schema.user, eq(schema.user.id, schema.orgInvites.invitedBy))
    .where(eq(schema.orgInvites.tokenHash, tokenHash))
    .limit(1);
  const r = rows[0];
  if (!r) return { state: "invalid" };
  return {
    state: inviteState(r.invite),
    invite: { id: r.invite.id, orgId: r.invite.orgId, orgName: r.orgName, email: r.invite.email, role: r.invite.role, inviterName: r.inviterName },
  };
}

export async function acceptInvite(db: Db, token: string, user: { id: string; email: string }): Promise<{ orgId: string }> {
  const found = await lookupInvite(db, token);
  if (found.state === "invalid" || !found.invite) throw new HttpError(404, "This invite link isn't valid");
  if (found.state === "expired") throw new HttpError(409, "This invite has expired. Ask the workspace owner to resend it.");
  if (found.state === "accepted") throw new HttpError(409, "This invite has already been used");
  const inv = found.invite;
  if (inv.email.toLowerCase() !== user.email.trim().toLowerCase()) {
    throw new HttpError(403, `This invite was sent to ${inv.email}. Sign in with that email to accept it.`);
  }

  const already = await db.query.orgMembers.findFirst({ where: and(eq(schema.orgMembers.orgId, inv.orgId), eq(schema.orgMembers.userId, user.id)) });
  const markAccepted = db
    .update(schema.orgInvites)
    .set({ acceptedAt: new Date() })
    .where(and(eq(schema.orgInvites.id, inv.id), isNull(schema.orgInvites.acceptedAt)));
  if (already) {
    await markAccepted;
    return { orgId: inv.orgId };
  }
  const org = await loadOrg(db, inv.orgId);
  if (!canAcceptSeat(org.plan, await countMembers(db, inv.orgId))) {
    throw new HttpError(402, "This workspace has no free seats. Ask the owner to upgrade their plan.");
  }
  await db.batch([markAccepted, db.insert(schema.orgMembers).values({ orgId: inv.orgId, userId: user.id, role: inv.role }).onConflictDoNothing()]);
  return { orgId: inv.orgId };
}

// ---------------------------------------------------------------------------
// Workspace switcher
// ---------------------------------------------------------------------------

export async function assertMembership(db: Db, userId: string, orgId: unknown): Promise<string> {
  if (typeof orgId !== "string" || !orgId) throw new HttpError(400, "Pick a workspace");
  const row = await db.query.orgMembers.findFirst({ where: and(eq(schema.orgMembers.orgId, orgId), eq(schema.orgMembers.userId, userId)) });
  if (!row) throw new HttpError(404, "Workspace not found");
  return orgId;
}
