// Owner: admin agent. Platform admin JSON API (ADMIN_EMAILS only; non-admins get 404).
import { Hono } from "hono";
import type { AppEnv } from "./types";
import { requireSession } from "./middleware";
import { adminOnly } from "../admin/guard";
import { AdminError, runAdminAction } from "../admin/actions";
import { parsePage } from "../admin/helpers";
import { getOrgDetail, getOverview, listOrgs, listRecentFailures } from "../admin/queries";
import { getDb } from "../db";

/**
 *   GET  /api/admin/overview          KPIs
 *   GET  /api/admin/failures          failed slots, last 7 days, all orgs
 *   GET  /api/admin/orgs?q=&plan=&page=
 *   GET  /api/admin/orgs/:id          org detail
 *   POST /api/admin/actions           { intent, orgId, siteId?, slotId?, plan? }
 *        intent: override-plan | reset-usage | pause-site | resume-site | retry-slot | delete-site
 */
export const adminRoutes = new Hono<AppEnv>()
  .use("*", requireSession, adminOnly)
  .get("/overview", async (c) => c.json(await getOverview(getDb(c.env))))
  .get("/failures", async (c) => c.json({ failures: await listRecentFailures(getDb(c.env)) }))
  .get("/orgs", async (c) =>
    c.json(await listOrgs(getDb(c.env), { q: c.req.query("q"), plan: c.req.query("plan"), page: parsePage(c.req.query("page")) })),
  )
  .get("/orgs/:id", async (c) => {
    const detail = await getOrgDetail(getDb(c.env), c.req.param("id"));
    if (!detail) return c.json({ error: "Org not found" }, 404);
    return c.json(detail);
  })
  .post("/actions", async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== "object") return c.json({ error: "Expected a JSON body" }, 400);
    try {
      return c.json(await runAdminAction(c.env, getDb(c.env), c.get("user").id, body as Record<string, unknown>));
    } catch (err) {
      if (err instanceof AdminError) return c.json({ error: err.message }, err.status);
      throw err;
    }
  });
