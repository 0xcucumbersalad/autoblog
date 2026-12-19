// Owner: auth-dashboard agent. CONTRACT: `requireSession` sets c.var.user and c.var.orgId or returns 401.
import { createMiddleware } from "hono/factory";
import type { AppEnv } from "./types";
import { getAuth } from "../auth";

export const requireSession = createMiddleware<AppEnv>(async (c, next) => {
  const auth = await getAuth(c.req.raw, c.env);
  if (!auth) return c.json({ error: "Sign in required" }, 401);
  c.set("user", auth.user);
  c.set("orgId", auth.orgId);
  await next();
});
