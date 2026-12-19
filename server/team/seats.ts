// Owner: team-account agent. Seat limits per plan (members incl. owners). The integrator may move
// SEAT_LIMITS into shared/plans.ts (PlanLimits.seats) later; keep `seatLimit` as the accessor.
import { PLANS, type PlanId } from "../../shared/plans";

export const SEAT_LIMITS: Record<PlanId, number> = {
  free: PLANS.free.seats,
  starter: PLANS.starter.seats,
  growth: PLANS.growth.seats,
  agency: PLANS.agency.seats,
};

export function seatLimit(plan: PlanId | string | null | undefined): number {
  return SEAT_LIMITS[(plan ?? "free") as PlanId] ?? SEAT_LIMITS.free;
}

/** Pending (unexpired, unaccepted) invites hold a seat so owners can't over-invite. */
export function seatsUsed(members: number, pendingInvites: number): number {
  return members + pendingInvites;
}

export function canInvite(plan: PlanId | string, members: number, pendingInvites: number): boolean {
  return seatsUsed(members, pendingInvites) < seatLimit(plan);
}

/** On accept the invite's own seat is being consumed, so only current members count. */
export function canAcceptSeat(plan: PlanId | string, members: number): boolean {
  return members < seatLimit(plan);
}

export function seatLimitMessage(plan: PlanId | string): string {
  const limit = seatLimit(plan);
  return limit === 1
    ? "Your plan includes 1 seat. Upgrade to invite teammates."
    : `Your plan includes ${limit} seats and they're all taken (pending invites count). Upgrade or revoke an invite.`;
}
