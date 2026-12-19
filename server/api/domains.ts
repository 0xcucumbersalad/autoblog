// Owner: billing-domains agent. Every route is session-scoped; sites/domains are checked against c.get("orgId").
import { Hono } from "hono";
import type { AppEnv } from "./types";
import { requireSession } from "./middleware";
import { DomainError, addDomain, listDomains, refreshDomain, removeDomain } from "../domains/cloudflare";

function fail(e: unknown) {
  if (e instanceof DomainError) return { body: { error: e.message }, status: e.status };
  console.error("[domains]", e);
  return { body: { error: "Something went wrong. Try again." }, status: 500 as const };
}

export const domainRoutes = new Hono<AppEnv>()
  .use(requireSession)
  .get("/", async (c) => {
    const siteId = c.req.query("siteId");
    if (!siteId) return c.json({ error: "siteId is required" }, 400);
    try {
      return c.json({ domains: await listDomains(c.env, c.get("orgId"), siteId) });
    } catch (e) {
      const { body, status } = fail(e);
      return c.json(body, status);
    }
  })
  .post("/", async (c) => {
    const body = await c.req.json<Record<string, unknown>>().catch(() => ({}) as Record<string, unknown>);
    const { siteId, hostname, mode } = body;
    if (typeof siteId !== "string" || typeof hostname !== "string" || (mode !== "subdomain" && mode !== "path")) {
      return c.json({ error: "siteId, hostname and mode (subdomain | path) are required" }, 400);
    }
    try {
      const domain = await addDomain(c.env, c.get("orgId"), { siteId, hostname, mode });
      return c.json({ domain }, 201);
    } catch (e) {
      const { body: b, status } = fail(e);
      return c.json(b, status);
    }
  })
  .post("/:id/refresh", async (c) => {
    try {
      return c.json({ domain: await refreshDomain(c.env, c.get("orgId"), c.req.param("id")) });
    } catch (e) {
      const { body, status } = fail(e);
      return c.json(body, status);
    }
  })
  .delete("/:id", async (c) => {
    try {
      await removeDomain(c.env, c.get("orgId"), c.req.param("id"));
      return c.json({ ok: true });
    } catch (e) {
      const { body, status } = fail(e);
      return c.json(body, status);
    }
  });
