// Owner: scheduler-blog agent. CONTRACT.
// KV keys: `host:<hostname>` -> siteId, `page:<siteId>:<path>` -> rendered HTML.
export const PAGE_TTL_SECONDS = 3600;
export const HOST_TTL_SECONDS = 3600;
/** Negative host lookups are cached briefly so random hostnames don't hit D1 on every request. */
export const HOST_MISS_TTL_SECONDS = 300;
export const HOST_MISS = "-";

export interface PageMeta {
  ct: string;
  postId: string | null;
}

export const pageKey = (siteId: string, path: string) => `page:${siteId}:${path}`;
export const hostKey = (hostname: string) => `host:${hostname.toLowerCase()}`;

export async function purgeSiteCache(env: Env, siteId: string): Promise<void> {
  const prefix = `page:${siteId}:`;
  let cursor: string | undefined;
  do {
    const res = await env.CACHE.list({ prefix, cursor, limit: 1000 });
    const names = res.keys.map((k) => k.name);
    for (let i = 0; i < names.length; i += 50) {
      await Promise.all(names.slice(i, i + 50).map((n) => env.CACHE.delete(n)));
    }
    cursor = res.list_complete ? undefined : res.cursor;
  } while (cursor);
}

export async function purgeHostCache(env: Env, hostname: string): Promise<void> {
  await env.CACHE.delete(hostKey(hostname));
}
