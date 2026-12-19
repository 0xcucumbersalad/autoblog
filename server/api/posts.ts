import { Hono } from "hono";
import type { AppEnv } from "./types";
import { requireSession } from "./middleware";
import { apiError, readJson } from "./sites";
import { getDb } from "../db";
import { HttpError, approvePost, getOwnedPost, listPosts, unpublishPost, updatePost, writeNow } from "../sites";
import { renderMarkdown } from "../markdown";

// Owner: auth-dashboard agent. Org id ONLY from c.get("orgId").
export const postRoutes = new Hono<AppEnv>()
  .use(requireSession)
  .get("/", async (c) => {
    try {
      const siteId = c.req.query("siteId");
      if (!siteId) throw new HttpError(400, "siteId is required");
      return c.json({ posts: await listPosts(getDb(c.env), c.get("orgId"), siteId) });
    } catch (e) {
      return apiError(c, e);
    }
  })
  .post("/write-now", async (c) => {
    try {
      const body = await readJson(c);
      const slot = await writeNow(c.env, getDb(c.env), c.get("orgId"), { siteId: body.siteId, topicId: body.topicId });
      return c.json({ slot }, 201);
    } catch (e) {
      return apiError(c, e);
    }
  })
  /** Sanitized preview for the editor. Same renderer as the blog. */
  .post("/preview", async (c) => {
    const body = await readJson(c);
    const md = typeof body.markdown === "string" ? body.markdown.slice(0, 200_000) : "";
    return c.json({ html: renderMarkdown(md) });
  })
  .get("/:id", async (c) => {
    try {
      const { post } = await getOwnedPost(getDb(c.env), c.get("orgId"), c.req.param("id"));
      return c.json({ post });
    } catch (e) {
      return apiError(c, e);
    }
  })
  .patch("/:id", async (c) => {
    try {
      const post = await updatePost(c.env, getDb(c.env), c.get("orgId"), c.req.param("id"), await readJson(c));
      return c.json({ post });
    } catch (e) {
      return apiError(c, e);
    }
  })
  .post("/:id/approve", async (c) => {
    try {
      const slot = await approvePost(c.env, getDb(c.env), c.get("orgId"), c.req.param("id"));
      return c.json({ slot });
    } catch (e) {
      return apiError(c, e);
    }
  })
  .post("/:id/unpublish", async (c) => {
    try {
      const post = await unpublishPost(c.env, getDb(c.env), c.get("orgId"), c.req.param("id"));
      return c.json({ post });
    } catch (e) {
      return apiError(c, e);
    }
  });
