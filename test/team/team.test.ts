import { describe, expect, it } from "vitest";
import { INVITE_TTL_MS, generateInviteToken, hashInviteToken, inviteLink, inviteState, looksLikeInviteToken } from "../../server/team/tokens";
import { SEAT_LIMITS, canAcceptSeat, canInvite, seatLimit, seatsUsed } from "../../server/team/seats";
import { checkRemoval, checkRoleChange, ownerCount, type MemberRef } from "../../server/team/roles";
import { activeOrgCookie, clearActiveOrgCookie, pickActiveOrg, readActiveOrgCookie } from "../../server/team/active-org";
import { planAccountDeletion, type MembershipFacts } from "../../server/account/deletion";

describe("invite tokens", () => {
  it("generates 32-byte base64url tokens that are unique", () => {
    const a = generateInviteToken();
    const b = generateInviteToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
    expect(looksLikeInviteToken(a)).toBe(true);
  });

  it("hashes to SHA-256 hex", async () => {
    // sha256("abc")
    expect(await hashInviteToken("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    const t = generateInviteToken();
    const h = await hashInviteToken(t);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toContain(t);
    expect(await hashInviteToken(t)).toBe(h);
  });

  it("rejects malformed tokens before any lookup", () => {
    for (const bad of ["", "short", "x".repeat(44), "a/b".padEnd(43, "a"), null, 42]) expect(looksLikeInviteToken(bad)).toBe(false);
  });

  it("builds links without double slashes", () => {
    expect(inviteLink("https://app.example/", "tok")).toBe("https://app.example/invite/tok");
  });

  it("classifies invite state", () => {
    const now = 1_000_000;
    expect(inviteState({ expiresAt: now + 1, acceptedAt: null }, now)).toBe("valid");
    expect(inviteState({ expiresAt: now, acceptedAt: null }, now)).toBe("expired");
    expect(inviteState({ expiresAt: now + 1, acceptedAt: now - 5 }, now)).toBe("accepted");
    expect(INVITE_TTL_MS).toBe(7 * 24 * 3600 * 1000);
  });
});

describe("seat limits (self-hosted)", () => {
  it("every plan id gets the self-hosted seat count", () => {
    expect(SEAT_LIMITS).toEqual({ free: 1000, starter: 1000, growth: 1000, agency: 1000 });
    expect(seatLimit("unknown")).toBe(1000);
    expect(seatLimit(null)).toBe(1000);
  });

  it("counts pending invites against seats", () => {
    expect(canInvite("free", 1, 0)).toBe(true);
    expect(canInvite("free", 999, 0)).toBe(true);
    expect(canInvite("free", 999, 1)).toBe(false);
    expect(seatsUsed(3, 2)).toBe(5);
  });

  it("accepting only checks current members", () => {
    expect(canAcceptSeat("free", 999)).toBe(true);
    expect(canAcceptSeat("free", 1000)).toBe(false);
  });
});

describe("last-owner protection", () => {
  const solo: MemberRef[] = [
    { userId: "o1", role: "owner" },
    { userId: "m1", role: "member" },
  ];
  const duo: MemberRef[] = [...solo, { userId: "o2", role: "owner" }];

  it("counts owners", () => {
    expect(ownerCount(solo)).toBe(1);
    expect(ownerCount(duo)).toBe(2);
  });

  it("only owners change roles", () => {
    expect(checkRoleChange(solo, "m1", "m1", "owner")).toMatchObject({ ok: false, status: 403 });
    expect(checkRoleChange(solo, "o1", "m1", "owner")).toEqual({ ok: true });
  });

  it("can't demote the last owner", () => {
    expect(checkRoleChange(solo, "o1", "o1", "member")).toMatchObject({ ok: false, status: 409 });
    expect(checkRoleChange(duo, "o1", "o1", "member")).toEqual({ ok: true });
    expect(checkRoleChange(duo, "o1", "o2", "member")).toEqual({ ok: true });
  });

  it("404s for unknown targets", () => {
    expect(checkRoleChange(solo, "o1", "x", "member")).toMatchObject({ ok: false, status: 404 });
    expect(checkRemoval(solo, "o1", "x")).toMatchObject({ ok: false, status: 404 });
    expect(checkRemoval(solo, "stranger", "m1")).toMatchObject({ ok: false, status: 404 });
  });

  it("members can leave but not remove others", () => {
    expect(checkRemoval(solo, "m1", "m1")).toEqual({ ok: true });
    expect(checkRemoval(duo, "m1", "o1")).toMatchObject({ ok: false, status: 403 });
  });

  it("owners remove members; the last owner can't leave", () => {
    expect(checkRemoval(solo, "o1", "m1")).toEqual({ ok: true });
    expect(checkRemoval(solo, "o1", "o1")).toMatchObject({ ok: false, status: 409 });
    expect(checkRemoval(duo, "o1", "o1")).toEqual({ ok: true });
    expect(checkRemoval(duo, "o1", "o2")).toEqual({ ok: true });
  });
});

describe("active org cookie", () => {
  it("reads ab_org from a cookie header", () => {
    expect(readActiveOrgCookie("a=1; ab_org=org-123; b=2")).toBe("org-123");
    expect(readActiveOrgCookie("ab_orgx=nope")).toBeNull();
    expect(readActiveOrgCookie("ab_org=bad%20value")).toBeNull();
    expect(readActiveOrgCookie(null)).toBeNull();
  });

  it("only honors orgs the user belongs to", () => {
    expect(pickActiveOrg(["a", "b"], "b")).toBe("b");
    expect(pickActiveOrg(["a", "b"], "evil")).toBe("a");
    expect(pickActiveOrg([], "evil")).toBeNull();
  });

  it("sets HttpOnly, Lax, Secure only on https", () => {
    expect(activeOrgCookie("o1", "https://x.app")).toMatch(/^ab_org=o1; Path=\/; .*HttpOnly; SameSite=Lax; Secure$/);
    expect(activeOrgCookie("o1", "http://localhost:5173")).not.toContain("Secure");
    expect(clearActiveOrgCookie("http://localhost")).toContain("Max-Age=0");
  });
});

describe("account deletion plan", () => {
  const base: MembershipFacts = { orgId: "o", orgName: "Acme", role: "owner", memberCount: 1, ownerCount: 1, hasActiveSubscription: false };

  it("deletes solely owned empty orgs and leaves others", () => {
    const plan = planAccountDeletion([
      base,
      { ...base, orgId: "shared", memberCount: 3, ownerCount: 2 },
      { ...base, orgId: "guest", role: "member", memberCount: 4, ownerCount: 1 },
    ]);
    expect(plan).toEqual({ ok: true, deleteOrgIds: ["o"], leaveOrgIds: ["shared", "guest"] });
  });

  it("blocks when sole owner of an org with other members", () => {
    expect(planAccountDeletion([{ ...base, memberCount: 2 }])).toMatchObject({ ok: false, status: 409 });
  });

  it("blocks when the org being deleted has a live subscription", () => {
    const r = planAccountDeletion([{ ...base, hasActiveSubscription: true }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("Cancel your subscription in Billing first");
  });

  it("doesn't block on a subscription for an org that survives", () => {
    expect(planAccountDeletion([{ ...base, ownerCount: 2, memberCount: 2, hasActiveSubscription: true }])).toEqual({ ok: true, deleteOrgIds: [], leaveOrgIds: ["o"] });
  });
});
