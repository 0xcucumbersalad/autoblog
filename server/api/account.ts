// Owner: team-account agent. Everything here acts on the session user only.
import { Hono } from "hono";
import type { AppEnv } from "./types";
import { requireSession } from "./middleware";
import { apiError, readJson } from "./sites";
import { getDb } from "../db";
import { buildExport, buildMarkdownExport, changePassword, deleteAccount, exportFilename, getProfile, updateName } from "../account/service";

export const accountRoutes = new Hono<AppEnv>()
  .use(requireSession)
  .get("/", async (c) => {
    try {
      return c.json({ profile: await getProfile(getDb(c.env), c.get("user").id) });
    } catch (e) {
      return apiError(c, e);
    }
  })
  .patch("/", async (c) => {
    try {
      const body = await readJson(c);
      return c.json(await updateName(c.env, c.req.raw.headers, body.name));
    } catch (e) {
      return apiError(c, e);
    }
  })
  .post("/password", async (c) => {
    try {
      const body = await readJson(c);
      const { setCookies } = await changePassword(c.env, c.req.raw.headers, { currentPassword: body.currentPassword, newPassword: body.newPassword });
      for (const sc of setCookies) c.header("Set-Cookie", sc, { append: true });
      return c.json({ ok: true });
    } catch (e) {
      return apiError(c, e);
    }
  })
  .get("/export", async (c) => {
    try {
      const data = await buildExport(getDb(c.env), c.get("user").id);
      return new Response(JSON.stringify(data, null, 2), {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="${exportFilename("json", "autoblog-export")}"`,
          "Cache-Control": "no-store",
        },
      });
    } catch (e) {
      return apiError(c, e);
    }
  })
  .get("/export/markdown", async (c) => {
    try {
      const { filename, body } = await buildMarkdownExport(getDb(c.env), c.get("orgId"), c.req.query("siteId") ?? "");
      return new Response(body, {
        headers: {
          "Content-Type": "text/markdown; charset=utf-8",
          "Content-Disposition": `attachment; filename="${filename}"`,
          "Cache-Control": "no-store",
        },
      });
    } catch (e) {
      return apiError(c, e);
    }
  })
  .post("/delete", async (c) => {
    try {
      const body = await readJson(c);
      const { setCookies } = await deleteAccount(c.env, getDb(c.env), c.get("user").id, c.req.raw.headers, body.confirm);
      for (const sc of setCookies) c.header("Set-Cookie", sc, { append: true });
      return c.json({ ok: true });
    } catch (e) {
      return apiError(c, e);
    }
  });
