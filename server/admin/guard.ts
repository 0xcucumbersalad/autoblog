// Owner: admin agent. Admin gate for loaders/actions and the /api/admin router.
import { createMiddleware } from "hono/factory";
import { requireAuth, type AuthContext } from "../auth";
import type { AppEnv } from "../api/types";
import { isAdminUser } from "./helpers";

export { isAdminEmail, isAdminUser } from "./helpers";

const notFound = () => new Response("Not Found", { status: 404, headers: { "Content-Type": "text/plain" } });

/** Rejects state-changing requests whose Origin is another site (defense in depth on top of SameSite cookies). */
function sameOrigin(request: Request): boolean {
  if (request.method === "GET" || request.method === "HEAD") return true;
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  return origin === new URL(request.url).origin;
}

/**
 * For React Router loaders/actions. Signed out -> redirect to /login (via requireAuth).
 * Signed in but not an admin -> 404, so the panel's existence isn't revealed.
 */
export async function requireAdmin(request: Request, env: Env): Promise<AuthContext> {
  const auth = await requireAuth(request, env);
  if (!isAdminUser(env, auth.user)) throw notFound();
  if (!sameOrigin(request)) throw new Response("Forbidden", { status: 403 });
  return auth;
}

/** Hono middleware. Mount after `requireSession` (which sets c.var.user). */
export const adminOnly = createMiddleware<AppEnv>(async (c, next) => {
  const user = c.get("user");
  if (!isAdminUser(c.env, user)) return c.json({ error: "Not found" }, 404);
  if (!sameOrigin(c.req.raw)) return c.json({ error: "Forbidden" }, 403);
  await next();
});
