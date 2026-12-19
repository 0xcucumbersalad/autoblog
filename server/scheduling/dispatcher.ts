// Owner: scheduler-blog agent. Called by the hourly cron.
import { and, asc, eq, inArray, isNotNull, lte, gt } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { getDb, type Db } from "../db";
import { sites, slots, topics, type Schedule, type SlotStatus } from "../db/schema";
import { chunk, runBatched } from "./db-utils";
import { nextSlotTimes } from "./slots";
import { orderTopicsRoundRobin } from "./topics";

const HOUR = 3_600_000;
export const HORIZON_DAYS = 14;
export const START_WINDOW_MS = 48 * HOUR;
/** Planned slots this far in the past (cron outage) are marked missed instead of started. */
const STALE_MS = 6 * HOUR;
const MAX_WORKFLOWS_PER_RUN = 200;
const CREATE_CONCURRENCY = 10;
/** Slot statuses that hold a topic reservation. */
const ACTIVE_STATUSES: SlotStatus[] = ["planned", "drafting", "awaiting_approval", "scheduled"];

export async function runDispatcher(env: Env, scheduledTime: number): Promise<void> {
  const now = Number.isFinite(scheduledTime) && scheduledTime > 0 ? scheduledTime : Date.now();
  const db = getDb(env);
  try {
    await planSlots(db, now);
  } catch (err) {
    console.error(JSON.stringify({ event: "dispatcher.plan_failed", error: String(err) }));
  }
  try {
    await startDueWorkflows(env, db, now);
  } catch (err) {
    console.error(JSON.stringify({ event: "dispatcher.start_failed", error: String(err) }));
  }
}

interface SlotRow {
  id: string;
  siteId: string;
  publishAt: Date;
  status: SlotStatus;
  topicId: string | null;
  workflowStarted: boolean;
}

/** Top up slots for the next 14 days, drop stale planned slots after schedule edits, and reserve topics. */
export async function planSlots(db: Db, now: number): Promise<{ inserted: number; deleted: number; assigned: number }> {
  const nowDate = new Date(now);
  const [activeSites, futureSlots, reservedRows, freeTopics] = await db.batch([
    db.select({ id: sites.id, schedule: sites.scheduleJson }).from(sites).where(eq(sites.status, "active")),
    db
      .select({
        id: slots.id,
        siteId: slots.siteId,
        publishAt: slots.publishAt,
        status: slots.status,
        topicId: slots.topicId,
        workflowStarted: slots.workflowStarted,
      })
      .from(slots)
      .innerJoin(sites, eq(sites.id, slots.siteId))
      .where(and(eq(sites.status, "active"), gt(slots.publishAt, nowDate))),
    db
      .select({ id: slots.id, siteId: slots.siteId, topicId: slots.topicId })
      .from(slots)
      .innerJoin(sites, eq(sites.id, slots.siteId))
      .where(and(eq(sites.status, "active"), isNotNull(slots.topicId), inArray(slots.status, ACTIVE_STATUSES))),
    db
      .select({ id: topics.id, siteId: topics.siteId, blogType: topics.blogType, createdAt: topics.createdAt })
      .from(topics)
      .innerJoin(sites, eq(sites.id, topics.siteId))
      .where(and(eq(sites.status, "active"), eq(topics.used, false))),
  ]);

  const slotsBySite = groupBy(futureSlots as SlotRow[], (s) => s.siteId);
  const reservedBySite = groupBy(reservedRows, (r) => r.siteId);
  const topicsBySite = groupBy(freeTopics, (t) => t.siteId);

  const stmts: BatchItem<"sqlite">[] = [];
  let inserted = 0;
  let deleted = 0;
  let assigned = 0;

  for (const site of activeSites) {
    let expected: number[];
    try {
      expected = site.schedule ? nextSlotTimes(site.schedule as Schedule, nowDate, HORIZON_DAYS).map((d) => d.getTime()) : [];
    } catch (err) {
      console.warn(JSON.stringify({ event: "dispatcher.bad_schedule", siteId: site.id, error: String(err) }));
      continue;
    }
    const expectedSet = new Set(expected);
    const existing = slotsBySite.get(site.id) ?? [];
    const existingTimes = new Set(existing.map((s) => s.publishAt.getTime()));

    const removed = existing.filter((s) => s.status === "planned" && !s.workflowStarted && !expectedSet.has(s.publishAt.getTime()));
    const removedIds = new Set(removed.map((s) => s.id));
    if (removed.length) {
      deleted += removed.length;
      for (const ids of chunk([...removedIds], 90)) {
        stmts.push(
          db.delete(slots).where(and(inArray(slots.id, ids), eq(slots.status, "planned"), eq(slots.workflowStarted, false))),
        );
      }
    }

    // Topic reservations held by slots we keep.
    const reserved = new Set(
      (reservedBySite.get(site.id) ?? []).filter((r) => !removedIds.has(r.id)).map((r) => r.topicId as string),
    );
    const kept = existing.filter((s) => !removedIds.has(s.id)).sort((a, b) => a.publishAt.getTime() - b.publishAt.getTime());
    const available = (topicsBySite.get(site.id) ?? []).filter((t) => !reserved.has(t.id));
    const typeById = new Map((topicsBySite.get(site.id) ?? []).map((t) => [t.id, t.blogType]));
    const lastWithTopic = [...kept].reverse().find((s) => s.topicId && typeById.has(s.topicId));
    const queue = orderTopicsRoundRobin(available, lastWithTopic ? typeById.get(lastWithTopic.topicId!) : null);

    const work: ({ kind: "existing"; id: string; at: number } | { kind: "new"; at: number })[] = [];
    for (const s of kept) if (s.status === "planned" && !s.topicId) work.push({ kind: "existing", id: s.id, at: s.publishAt.getTime() });
    for (const at of expected) if (!existingTimes.has(at)) work.push({ kind: "new", at });
    work.sort((a, b) => a.at - b.at);

    const newRows: { siteId: string; publishAt: Date; status: SlotStatus; topicId: string | null }[] = [];
    for (const w of work) {
      const topic = queue.shift();
      if (topic) assigned++;
      if (w.kind === "new") {
        newRows.push({ siteId: site.id, publishAt: new Date(w.at), status: "planned", topicId: topic?.id ?? null });
      } else if (topic) {
        stmts.push(
          db.update(slots).set({ topicId: topic.id }).where(and(eq(slots.id, w.id), eq(slots.status, "planned"))),
        );
      }
    }
    inserted += newRows.length;
    for (const rows of chunk(newRows, 10)) {
      stmts.push(db.insert(slots).values(rows).onConflictDoNothing({ target: [slots.siteId, slots.publishAt] }));
    }
  }

  await runBatched(db, stmts);
  if (inserted || deleted || assigned) {
    console.log(JSON.stringify({ event: "dispatcher.planned", inserted, deleted, assigned }));
  }
  return { inserted, deleted, assigned };
}

/** Start GeneratePostWorkflow (instance id = slot id) for planned slots publishing within 48h. */
export async function startDueWorkflows(env: Env, db: Db, now: number): Promise<{ started: number; missed: number; failed: number }> {
  const due = await db
    .select({ id: slots.id, publishAt: slots.publishAt })
    .from(slots)
    .innerJoin(sites, eq(sites.id, slots.siteId))
    .where(
      and(
        eq(sites.status, "active"),
        eq(slots.status, "planned"),
        eq(slots.workflowStarted, false),
        lte(slots.publishAt, new Date(now + START_WINDOW_MS)),
      ),
    )
    .orderBy(asc(slots.publishAt))
    .limit(MAX_WORKFLOWS_PER_RUN);

  const stale = due.filter((s) => s.publishAt.getTime() < now - STALE_MS).map((s) => s.id);
  const toStart = due.filter((s) => s.publishAt.getTime() >= now - STALE_MS).map((s) => s.id);

  const started: string[] = [];
  let failed = 0;
  for (const group of chunk(toStart, CREATE_CONCURRENCY)) {
    const results = await Promise.allSettled(group.map((slotId) => env.POST_WORKFLOW.create({ id: slotId, params: { slotId } })));
    results.forEach((r, i) => {
      const slotId = group[i]!;
      if (r.status === "fulfilled" || isAlreadyExists(r.reason)) started.push(slotId);
      else {
        failed++;
        console.error(JSON.stringify({ event: "dispatcher.create_failed", slotId, error: String(r.reason) }));
      }
    });
  }

  const stmts: BatchItem<"sqlite">[] = [];
  for (const ids of chunk(started, 90)) {
    stmts.push(db.update(slots).set({ workflowStarted: true }).where(inArray(slots.id, ids)));
    stmts.push(db.update(slots).set({ status: "drafting" }).where(and(inArray(slots.id, ids), eq(slots.status, "planned"))));
  }
  for (const ids of chunk(stale, 90)) {
    stmts.push(
      db
        .update(slots)
        .set({ status: "missed", error: "Scheduler did not start this post in time" })
        .where(and(inArray(slots.id, ids), eq(slots.status, "planned"), eq(slots.workflowStarted, false))),
    );
  }
  await runBatched(db, stmts);
  if (due.length) {
    console.log(JSON.stringify({ event: "dispatcher.started", started: started.length, missed: stale.length, failed }));
  }
  return { started: started.length, missed: stale.length, failed };
}

export function isAlreadyExists(err: unknown): boolean {
  const msg = err instanceof Error ? `${err.name} ${err.message}` : String(err);
  return /already[\s._-]*exists/i.test(msg);
}

function groupBy<T>(items: T[], key: (t: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const it of items) {
    const k = key(it);
    const g = m.get(k);
    if (g) g.push(it);
    else m.set(k, [it]);
  }
  return m;
}
