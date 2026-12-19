import { Hono } from "hono";
import type { AppEnv } from "./types";
import { auth } from "../auth";

// Credential endpoints get a per-IP limit (Better Auth's built-in limiter is per-isolate memory only).
const LIMITED = /\/(sign-in|sign-up|request-password-reset|reset-password|send-verification-email|change-password)\b/;

// Better Auth owns everything under /api/auth/*.
export const authRoutes = new Hono<AppEnv>();

authRoutes.on(["GET", "POST"], "/*", async (c) => {
  if (c.req.method === "POST" && LIMITED.test(c.req.path)) {
    const ip = c.req.header("CF-Connecting-IP") ?? "unknown";
    const { success } = await c.env.AUTH_LIMITER.limit({ key: `${ip}:${c.req.path}` });
    if (!success) return c.json({ message: "Too many attempts. Wait a minute and try again." }, 429);
  }
  return auth(c.env).handler(c.req.raw);
});
