// Minimal D1Database + KVNamespace stand-ins over node:sqlite, for running analytics SQL in node tests.
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

type Param = string | number | bigint | null | Uint8Array;

class Stmt {
  constructor(private db: DatabaseSync, readonly sql: string, private params: Param[] = []) {}
  bind(...p: unknown[]) {
    return new Stmt(this.db, this.sql, p.map((v) => (typeof v === "boolean" ? Number(v) : (v as Param))));
  }
  private exec(arrays = false) {
    const st = this.db.prepare(this.sql);
    if (arrays) st.setReturnArrays(true);
    if (st.columns().length === 0) {
      st.run(...this.params);
      return [];
    }
    return st.all(...this.params) as unknown[];
  }
  async all() {
    return { results: this.exec(), success: true, meta: {} };
  }
  async raw() {
    return this.exec(true);
  }
  async first() {
    return (this.exec()[0] ?? null) as unknown;
  }
  async run() {
    this.exec();
    return { results: [], success: true, meta: {} };
  }
}

export function makeD1(): { d1: D1Database; sqlite: DatabaseSync } {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON");
  const dir = join(process.cwd(), "drizzle");
  for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    for (const s of readFileSync(join(dir, f), "utf8").split("--> statement-breakpoint")) if (s.trim()) sqlite.exec(s);
  }
  const d1 = {
    prepare: (sql: string) => new Stmt(sqlite, sql),
    async batch(stmts: Stmt[]) {
      sqlite.exec("BEGIN");
      try {
        const out = [];
        for (const s of stmts) out.push(await s.all());
        sqlite.exec("COMMIT");
        return out;
      } catch (e) {
        sqlite.exec("ROLLBACK");
        throw e;
      }
    },
  };
  return { d1: d1 as unknown as D1Database, sqlite };
}

export function makeKV(): KVNamespace & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    async get(k: string) {
      return store.get(k) ?? null;
    },
    async put(k: string, v: string) {
      store.set(k, v);
    },
  } as unknown as KVNamespace & { store: Map<string, string> };
}
