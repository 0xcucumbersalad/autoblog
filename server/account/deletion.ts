// Owner: team-account agent. Pure account-deletion planner (unit-tested in test/team).

export interface MembershipFacts {
  orgId: string;
  orgName: string;
  role: "owner" | "member";
  memberCount: number;
  ownerCount: number;
  hasActiveSubscription: boolean;
}

export type DeletionPlan =
  | { ok: true; deleteOrgIds: string[]; leaveOrgIds: string[] }
  | { ok: false; status: 409; error: string };

/**
 * Sole owner of a workspace with other people -> must transfer ownership first.
 * Sole owner of a workspace with a live subscription -> must cancel it first.
 * Otherwise: workspaces they solely own are deleted, everything else they just leave.
 */
export function planAccountDeletion(memberships: MembershipFacts[]): DeletionPlan {
  const deleteOrgIds: string[] = [];
  const leaveOrgIds: string[] = [];
  for (const m of memberships) {
    const soleOwner = m.role === "owner" && m.ownerCount <= 1;
    if (!soleOwner) {
      leaveOrgIds.push(m.orgId);
      continue;
    }
    if (m.memberCount > 1) {
      return { ok: false, status: 409, error: `You're the only owner of "${m.orgName}", which has other members. Make one of them an owner in Team first.` };
    }
    if (m.hasActiveSubscription) {
      return { ok: false, status: 409, error: `Cancel your subscription in Billing first ("${m.orgName}" still has an active plan).` };
    }
    deleteOrgIds.push(m.orgId);
  }
  return { ok: true, deleteOrgIds, leaveOrgIds };
}

export const DELETE_CONFIRMATION = "DELETE";
