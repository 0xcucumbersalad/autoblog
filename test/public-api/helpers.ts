import { makeD1 } from "../analytics/d1-shim";
import { hashApiKey } from "../../server/public-api/keys";

export const KEY = "ab_pk_" + "A".repeat(16) + "b".repeat(8) + "01234567";
export const KEY2 = "ab_pk_" + "Z".repeat(32);
export const REVOKED = "ab_pk_" + "r".repeat(32);
export const PAUSED = "ab_pk_" + "p".repeat(32);
export const RESTRICTED = "ab_pk_" + "o".repeat(32);

export function makeKV() {
  const store = new Map<string, string>();
  const kv = {
    store,
    async get(k: string) {
      return store.get(k) ?? null;
    },
    async put(k: string, v: string) {
      store.set(k, v);
    },
    async delete(k: string) {
      store.delete(k);
    },
  };
  return kv as unknown as KVNamespace & { store: Map<string, string> };
}

export function makeLimiter(max = Infinity) {
  const counts = new Map<string, number>();
  return {
    counts,
    async limit({ key }: { key: string }) {
      const n = (counts.get(key) ?? 0) + 1;
      counts.set(key, n);
      return { success: n <= max };
    },
  };
}

export async function setup(opts: { limit?: number } = {}) {
  const { d1, sqlite } = makeD1();
  const kv = makeKV();
  const limiter = makeLimiter(opts.limit);
  const encKey = Buffer.from(new Uint8Array(32).fill(7)).toString("base64");
  const env = {
    DB: d1,
    CACHE: kv,
    API_LIMITER: limiter,
    BLOG_ROOT_DOMAIN: "autoblog.app",
    APP_URL: "https://autoblog.app",
    ENCRYPTION_KEY: encKey,
  } as unknown as Env;

  sqlite.exec(`INSERT INTO orgs (id, name) VALUES ('o1','Org')`);
  sqlite.exec(`INSERT INTO sites (id, org_id, domain, slug, blog_title, analysis_json) VALUES
    ('s1','o1','https://Acme.com/','acme','Acme Blog','{"brand":"Acme","niche":"rockets","audience":"","tone":"","keywords":[],"cadence":"","blogTypes":[]}'),
    ('s2','o1','beta.com','beta','Beta',NULL),
    ('s3','o1','paused.com','paused','Paused',NULL)`);
  sqlite.exec(`UPDATE sites SET status='paused' WHERE id='s3'`);
  sqlite.exec(`INSERT INTO domains (id, site_id, hostname, mode, status) VALUES ('d1','s1','blog.acme.com','subdomain','active')`);

  const base = Date.UTC(2026, 0, 1);
  const rows: string[] = [];
  for (let i = 1; i <= 12; i++) {
    rows.push(
      `('p${i}','s1','Post ${i}','post-${i}','desc ${i}','kw${i}','how-to','${"word ".repeat(300 * i)}','<p>Post ${i}</p>','[{"q":"Q${i}?","a":"A${i}"}]','published',${base + i * 86400000},${base + i * 86400000 + 1000})`,
    );
  }
  rows.push(`('d1','s1','Draft','draft-post','','','',  'x','<p>x</p>',NULL,'draft',NULL,${base})`);
  rows.push(`('o1p','s2','Other','other-post','','','','x','<p>x</p>',NULL,'published',${base},${base})`);
  sqlite.exec(
    `INSERT INTO posts (id, site_id, title, slug, description, keyword, blog_type, markdown, html, faq_json, status, published_at, updated_at) VALUES ${rows.join(",")}`,
  );
  sqlite.exec(`UPDATE posts SET keyword=NULL, blog_type=NULL WHERE id='p1'`);

  const insKey = sqlite.prepare(
    `INSERT INTO api_keys (id, site_id, name, prefix, key_hash, allowed_origins, created_by, revoked_at) VALUES (?,?,?,?,?,?,?,?)`,
  );
  insKey.run("k1", "s1", "main", KEY.slice(0, 12), await hashApiKey(KEY), null, "u1", null);
  insKey.run("k2", "s2", "beta", KEY2.slice(0, 12), await hashApiKey(KEY2), null, "u1", null);
  insKey.run("k3", "s1", "old", REVOKED.slice(0, 12), await hashApiKey(REVOKED), null, "u1", Date.now());
  insKey.run("k4", "s3", "paused", PAUSED.slice(0, 12), await hashApiKey(PAUSED), null, "u1", null);
  insKey.run("k5", "s1", "embed", RESTRICTED.slice(0, 12), await hashApiKey(RESTRICTED), "https://acme.com, https://www.acme.com/", "u1", null);

  return { env, kv, limiter, sqlite };
}

export function ctx() {
  const pending: Promise<unknown>[] = [];
  return {
    pending,
    waitUntil: (p: Promise<unknown>) => void pending.push(p),
    passThroughOnException() {},
    props: {},
    flush: () => Promise.all(pending),
  };
}
