// Owner: scheduler-blog agent. Small D1 helpers.
import type { BatchItem } from "drizzle-orm/batch";
import type { Db } from "../db";

/** Run statements in D1 batches (each batch is one implicit transaction). */
export async function runBatched(db: Db, stmts: BatchItem<"sqlite">[], size = 50): Promise<void> {
  for (let i = 0; i < stmts.length; i += size) {
    const chunk = stmts.slice(i, i + size);
    if (chunk.length) await db.batch(chunk as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
  }
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
