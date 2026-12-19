// Owner: team-account agent. Pure membership rules (unit-tested in test/team).

export type Role = "owner" | "member";
export const ROLES: readonly Role[] = ["owner", "member"];

export function isRole(v: unknown): v is Role {
  return v === "owner" || v === "member";
}

export interface MemberRef {
  userId: string;
  role: Role;
}

export type RuleResult = { ok: true } | { ok: false; status: 403 | 404 | 409; error: string };

const OK: RuleResult = { ok: true };

export function ownerCount(members: MemberRef[]): number {
  return members.filter((m) => m.role === "owner").length;
}

export function checkRoleChange(members: MemberRef[], actorId: string, targetId: string, newRole: Role): RuleResult {
  const actor = members.find((m) => m.userId === actorId);
  if (actor?.role !== "owner") return { ok: false, status: 403, error: "Only owners can change roles" };
  const target = members.find((m) => m.userId === targetId);
  if (!target) return { ok: false, status: 404, error: "Member not found" };
  if (target.role === newRole) return OK;
  if (target.role === "owner" && newRole === "member" && ownerCount(members) <= 1) {
    return { ok: false, status: 409, error: "Every workspace needs an owner. Make someone else an owner first." };
  }
  return OK;
}

/** Owners may remove anyone; members may only remove themselves (leave). The last owner can't go. */
export function checkRemoval(members: MemberRef[], actorId: string, targetId: string): RuleResult {
  const actor = members.find((m) => m.userId === actorId);
  if (!actor) return { ok: false, status: 404, error: "Member not found" };
  const target = members.find((m) => m.userId === targetId);
  if (!target) return { ok: false, status: 404, error: "Member not found" };
  if (actorId !== targetId && actor.role !== "owner") return { ok: false, status: 403, error: "Only owners can remove members" };
  if (target.role === "owner" && ownerCount(members) <= 1) {
    return {
      ok: false,
      status: 409,
      error: actorId === targetId ? "You're the only owner. Make someone else an owner before leaving." : "Every workspace needs an owner.",
    };
  }
  return OK;
}
