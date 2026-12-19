import { Hono, type Context } from "hono";
import type { AppEnv } from "./types";
import { requireSession } from "./middleware";
import { getDb } from "../db";
import {
  HttpError,
  addTopic,
  claimSite,
  deleteSite,
  deleteTopic,
  getOwnedSite,
  listSites,
  listTopics,
  updateSite,
} from "../sites";

// Owner: auth-dashboard agent. Org id ONLY from c.get("orgId"); every lookup is scoped by it (404 otherwise).

/** Maps HttpError to `{ error }` JSON; rethrows anything else. Shared by the dashboard routers. */
export function apiError(c: Context<AppEnv>, e: unknown) {
  if (e instanceof HttpError) return c.json({ error: e.message }, e.status);
  console.error(e);
  return c.json({ error: "Something went wrong" }, 500);
}

export async function readJson(c: Context<AppEnv>): Promise<Record<string, unknown>> {
  try {
    const body = await c.req.json();
    return body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export const siteRoutes = new Hono<AppEnv>()
  .use(requireSession)
  .get("/", async (c) => {
    try {
      return c.json({ sites: await listSites(getDb(c.env), c.get("orgId")) });
    } catch (e) {
      return apiError(c, e);
    }
  })
  .post("/claim", async (c) => {
    try {
      const body = await readJson(c);
      const site = await claimSite(c.env, getDb(c.env), c.get("orgId"), { claimToken: body.claimToken, timezone: body.timezone });
      return c.json({ site }, 201);
    } catch (e) {
      return apiError(c, e);
    }
  })
  .get("/:id", async (c) => {
    try {
      return c.json({ site: await getOwnedSite(getDb(c.env), c.get("orgId"), c.req.param("id")) });
    } catch (e) {
      return apiError(c, e);
    }
  })
  .patch("/:id", async (c) => {
    try {
      const site = await updateSite(c.env, getDb(c.env), c.get("orgId"), c.req.param("id"), await readJson(c));
      return c.json({ site });
    } catch (e) {
      return apiError(c, e);
    }
  })
  .delete("/:id", async (c) => {
    try {
      await deleteSite(c.env, getDb(c.env), c.get("orgId"), c.req.param("id"));
      return c.json({ ok: true });
    } catch (e) {
      return apiError(c, e);
    }
  })
  .get("/:id/topics", async (c) => {
    try {
      return c.json({ topics: await listTopics(getDb(c.env), c.get("orgId"), c.req.param("id")) });
    } catch (e) {
      return apiError(c, e);
    }
  })
  .post("/:id/topics", async (c) => {
    try {
      const topic = await addTopic(getDb(c.env), c.get("orgId"), c.req.param("id"), await readJson(c));
      return c.json({ topic }, 201);
    } catch (e) {
      return apiError(c, e);
    }
  })
  .delete("/:id/topics/:topicId", async (c) => {
    try {
      await deleteTopic(getDb(c.env), c.get("orgId"), c.req.param("id"), c.req.param("topicId"));
      return c.json({ ok: true });
    } catch (e) {
      return apiError(c, e);
    }
  });
