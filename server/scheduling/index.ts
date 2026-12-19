// Owner: scheduler-blog agent. Helpers for the dashboard API (caller must already have checked the slot belongs to the session org).
import { eq } from "drizzle-orm";
import { getDb } from "../db";
import { slots } from "../db/schema";

export { runDispatcher } from "./dispatcher";
export { nextSlotTimes } from "./slots";

/** Event type GeneratePostWorkflow waits on in approval mode. */
export const APPROVAL_EVENT = "approved";

/** Approve the draft for a slot: resumes its workflow (instance id = slot id). Safe to call before the workflow reaches the wait. */
export async function approveSlot(env: Env, slotId: string): Promise<void> {
  const instance = await env.POST_WORKFLOW.get(slotId);
  await instance.sendEvent({ type: APPROVAL_EVENT, payload: { approvedAt: Date.now() } });
}

/**
 * "Write now": start a workflow for a slot the caller just inserted (status planned, publishAt = now or later).
 * Returns false if a workflow for that slot already exists.
 */
export async function startSlotWorkflow(env: Env, slotId: string): Promise<boolean> {
  let created = true;
  try {
    await env.POST_WORKFLOW.create({ id: slotId, params: { slotId } });
  } catch (err) {
    if (!/already[\s._-]*exists/i.test(String(err))) throw err;
    created = false;
  }
  await getDb(env).update(slots).set({ workflowStarted: true }).where(eq(slots.id, slotId));
  return created;
}
