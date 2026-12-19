import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import type { AppEnv } from "./types";
import { analyzeRoutes } from "./analyze";
import { authRoutes } from "./auth";
import { siteRoutes } from "./sites";
import { postRoutes } from "./posts";
import { settingsRoutes } from "./settings";
import { domainRoutes } from "./domains";
import { analyticsRoutes } from "./analytics";
import { adminRoutes } from "./admin";
import { teamRoutes } from "./team";
import { accountRoutes } from "./account";
import { publicApi } from "../public-api";

/**
 * Mount points (fixed contract):
 *   /api/analyze   public site scan
 *   /api/auth/*    Better Auth handler
 *   /api/sites     sites, topics, schedule
 *   /api/posts     drafts, approve, edit
 *   /api/settings  org settings, bring-your-own LLM
 *   /api/domains   custom hostnames
 *   /api/analytics blog traffic per site
 *   /api/team      members + invites
 *   /api/account   profile, export, delete
 *   /api/admin     platform admin (ADMIN_EMAILS only)
 *   /api/v1        public read-only Content API (API key auth, CORS)
 */
/**
 * CSRF defense in depth on top of SameSite=Lax cookies: state-changing requests must come from our
 * own origin. Exempt: Better Auth (checks trustedOrigins) and the public API (API keys, no cookies).
 */
const sameOrigin = createMiddleware<AppEnv>(async (c, next) => {
  const m = c.req.method;
  if (m === "GET" || m === "HEAD" || m === "OPTIONS") return next();
  if (c.req.path.startsWith("/api/auth/") || c.req.path.startsWith("/api/v1/")) return next();
  const origin = c.req.header("Origin");
  const ok = origin ? origin === new URL(c.env.APP_URL).origin : c.req.header("Sec-Fetch-Site") === "same-origin";
  if (!ok) return c.json({ error: "Cross-origin request blocked" }, 403);
  return next();
});

export const api = new Hono<AppEnv>()
  .basePath("/api")
  .use(sameOrigin)
  .route("/analyze", analyzeRoutes)
  .route("/auth", authRoutes)
  .route("/sites", siteRoutes)
  .route("/posts", postRoutes)
  .route("/settings", settingsRoutes)
  .route("/domains", domainRoutes)
  .route("/analytics", analyticsRoutes)
  .route("/team", teamRoutes)
  .route("/account", accountRoutes)
  .route("/admin", adminRoutes)
  .route("/v1", publicApi);
