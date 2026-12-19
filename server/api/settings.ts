import { Hono } from "hono";
import type { AppEnv } from "./types";
import { requireSession } from "./middleware";
import { apiError, readJson } from "./sites";
import { getDb } from "../db";
import { deleteLlmConfig, getSettings, saveLlmConfig, testLlmConfig } from "../sites";

// Owner: auth-dashboard agent. The stored API key is never returned, only a last-4 hint.
export const settingsRoutes = new Hono<AppEnv>()
  .use(requireSession)
  .get("/", async (c) => {
    try {
      return c.json(await getSettings(c.env, getDb(c.env), c.get("orgId")));
    } catch (e) {
      return apiError(c, e);
    }
  })
  .post("/llm/test", async (c) => {
    try {
      const res = await testLlmConfig(c.env, getDb(c.env), c.get("orgId"), await readJson(c));
      return res.ok ? c.json({ ok: true }) : c.json({ ok: false, error: res.error }, 422);
    } catch (e) {
      return apiError(c, e);
    }
  })
  .put("/llm", async (c) => {
    try {
      const llm = await saveLlmConfig(c.env, getDb(c.env), c.get("orgId"), await readJson(c));
      return c.json({ llm });
    } catch (e) {
      return apiError(c, e);
    }
  })
  .delete("/llm", async (c) => {
    try {
      await deleteLlmConfig(getDb(c.env), c.get("orgId"));
      return c.json({ ok: true });
    } catch (e) {
      return apiError(c, e);
    }
  });
