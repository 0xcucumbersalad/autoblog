// Minimal fakes for the Drizzle db and KV used by server/site-theme.
import { SQLiteSyncDialect } from "drizzle-orm/sqlite-core";
import type { SQL } from "drizzle-orm";
import type { SiteTheme } from "../../shared/theme";
import type { Db } from "../../server/db";

const dialect = new SQLiteSyncDialect();

export interface FakeSite {
  id: string;
  orgId: string;
  domain: string;
  slug: string;
  blogTitle: string;
  themeJson: SiteTheme | null;
}

export interface FakePostRow {
  siteId: string;
  slug: string;
  title: string;
  description: string;
  publishedAt: Date | null;
  chars: number;
}

/**
 * findFirst honours the where clause by checking both bound params (site id + org id) match a row.
 * `select().from().where().orderBy().limit()` returns the post rows whose siteId is bound in the where clause.
 */
export function fakeDb(sites: FakeSite[], extra: { orgs?: Array<{ id: string; plan: string }>; posts?: FakePostRow[] } = {}) {
  const writes: Array<{ siteId: string; themeJson: SiteTheme }> = [];
  const selects: Array<{ siteParams: unknown[]; limit: number }> = [];
  const db = {
    query: {
      sites: {
        findFirst: async ({ where }: { where: SQL }) => {
          const { params } = dialect.sqlToQuery(where);
          return sites.find((s) => params.includes(s.id) && params.includes(s.orgId)) ?? undefined;
        },
      },
      orgs: {
        findFirst: async ({ where }: { where: SQL }) => {
          const { params } = dialect.sqlToQuery(where);
          return (extra.orgs ?? []).find((o) => params.includes(o.id)) ?? undefined;
        },
      },
    },
    select: () => ({
      from: () => ({
        where: (where: SQL) => ({
          orderBy: () => ({
            limit: async (n: number) => {
              const { params } = dialect.sqlToQuery(where);
              selects.push({ siteParams: params, limit: n });
              return (extra.posts ?? []).filter((p) => params.includes(p.siteId)).slice(0, n);
            },
          }),
        }),
      }),
    }),
    update: () => ({
      set: (patch: { themeJson: SiteTheme }) => ({
        where: async (where: SQL) => {
          const { params } = dialect.sqlToQuery(where);
          const site = sites.find((s) => params.includes(s.id));
          if (site) {
            site.themeJson = patch.themeJson;
            writes.push({ siteId: site.id, themeJson: patch.themeJson });
          }
        },
      }),
    }),
  };
  return { db: db as unknown as Db, writes, selects };
}

export function fakeEnv(seed: Record<string, string> = {}) {
  const store = new Map(Object.entries(seed));
  const puts: Array<{ key: string; value: string; ttl?: number }> = [];
  const CACHE = {
    get: async (k: string) => store.get(k) ?? null,
    put: async (k: string, v: string, opts?: { expirationTtl?: number }) => {
      store.set(k, v);
      puts.push({ key: k, value: v, ttl: opts?.expirationTtl });
    },
    delete: async (k: string) => void store.delete(k),
    list: async ({ prefix }: { prefix: string }) => ({ keys: [...store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true, cursor: "" }),
  };
  return { env: { CACHE, BLOG_ROOT_DOMAIN: "autoblog.test" } as unknown as Env, store, puts };
}
