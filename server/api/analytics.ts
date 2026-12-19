// Owner: analytics agent. GET /api/analytics/:siteId?days=7|30|90
import { Hono } from "hono";
import type { AppEnv } from "./types";
import { requireSession } from "./middleware";
import { getDb } from "../db";
import { getAnalyticsSite, getSiteAnalytics, parseDays } from "../analytics/query";

export const analyticsRoutes = new Hono<AppEnv>().use("*", requireSession).get("/:siteId", async (c) => {
  const db = getDb(c.env);
  const site = await getAnalyticsSite(db, c.get("orgId"), c.req.param("siteId"));
  if (!site) return c.json({ error: "Site not found" }, 404);
  const analytics = await getSiteAnalytics(db, site.id, { days: parseDays(c.req.query("days")) });
  c.header("Cache-Control", "private, no-store");
  return c.json({ site, ...analytics });
});
