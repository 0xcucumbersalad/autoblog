// Owner: team-account agent. Invite tokens: 32 random bytes, base64url in the link, SHA-256 hex at rest.

export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function base64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Raw token for the invite link. Never stored. */
export function generateInviteToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return base64url(bytes);
}

/** SHA-256 hex of the raw token; this is what `org_invites.token_hash` holds. */
export async function hashInviteToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Cheap shape check before touching the DB (43 base64url chars for 32 bytes). */
export function looksLikeInviteToken(token: unknown): token is string {
  return typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token);
}

export function inviteLink(appUrl: string, token: string): string {
  return `${appUrl.replace(/\/+$/, "")}/invite/${token}`;
}

export type InviteState = "valid" | "expired" | "accepted";

export function inviteState(invite: { expiresAt: Date | number; acceptedAt: Date | number | null }, now = Date.now()): InviteState {
  if (invite.acceptedAt != null) return "accepted";
  return +invite.expiresAt <= now ? "expired" : "valid";
}
