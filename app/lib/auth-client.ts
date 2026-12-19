// Owner: auth-dashboard agent. Browser-side Better Auth client (same origin, /api/auth).
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({
  baseURL: typeof window !== "undefined" ? window.location.origin : undefined,
  basePath: "/api/auth",
});

export const { signIn, signUp, signOut, useSession } = authClient;
