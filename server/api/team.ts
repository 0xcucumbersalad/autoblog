// Owner: team-account agent. Org id ONLY from c.get("orgId"); every lookup is scoped by it.
import { Hono } from "hono";
import type { AppEnv } from "./types";
import { requireSession } from "./middleware";
import { apiError, readJson } from "./sites";
import { getDb } from "../db";
import { activeOrgCookie, clearActiveOrgCookie } from "../team/active-org";
import {
  assertMembership,
  changeMemberRole,
  createInvite,
  getTeam,
  removeMember,
  renameOrg,
  resendInvite,
  revokeInvite,
} from "../team/service";

export const teamRoutes = new Hono<AppEnv>()
  .use(requireSession)
  .get("/", async (c) => {
    try {
      return c.json(await getTeam(getDb(c.env), c.get("orgId"), c.get("user").id));
    } catch (e) {
      return apiError(c, e);
    }
  })
  .patch("/org", async (c) => {
    try {
      const body = await readJson(c);
      return c.json(await renameOrg(getDb(c.env), c.get("orgId"), c.get("user").id, body.name));
    } catch (e) {
      return apiError(c, e);
    }
  })
  .post("/invites", async (c) => {
    try {
      const body = await readJson(c);
      return c.json(await createInvite(c.env, getDb(c.env), c.get("orgId"), c.get("user"), { email: body.email, role: body.role }), 201);
    } catch (e) {
      return apiError(c, e);
    }
  })
  .delete("/invites/:id", async (c) => {
    try {
      await revokeInvite(getDb(c.env), c.get("orgId"), c.get("user").id, c.req.param("id"));
      return c.json({ ok: true });
    } catch (e) {
      return apiError(c, e);
    }
  })
  .post("/invites/:id/resend", async (c) => {
    try {
      return c.json(await resendInvite(c.env, getDb(c.env), c.get("orgId"), c.get("user"), c.req.param("id")));
    } catch (e) {
      return apiError(c, e);
    }
  })
  .patch("/members/:userId", async (c) => {
    try {
      const body = await readJson(c);
      await changeMemberRole(getDb(c.env), c.get("orgId"), c.get("user").id, c.req.param("userId"), body.role);
      return c.json({ ok: true });
    } catch (e) {
      return apiError(c, e);
    }
  })
  .delete("/members/:userId", async (c) => {
    try {
      const { left } = await removeMember(getDb(c.env), c.get("orgId"), c.get("user").id, c.req.param("userId"));
      if (left) c.header("Set-Cookie", clearActiveOrgCookie(c.env.APP_URL));
      return c.json({ ok: true, left });
    } catch (e) {
      return apiError(c, e);
    }
  })
  .post("/switch", async (c) => {
    try {
      const body = await readJson(c);
      const orgId = await assertMembership(getDb(c.env), c.get("user").id, body.orgId);
      c.header("Set-Cookie", activeOrgCookie(orgId, c.env.APP_URL));
      return c.json({ ok: true, orgId });
    } catch (e) {
      return apiError(c, e);
    }
  });
