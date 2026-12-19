export interface SessionUser {
  id: string;
  email: string;
  name: string;
  /** Better Auth `user.emailVerified`. Email/password sign-ups are unverified (no verification flow is wired). */
  emailVerified?: boolean;
}

/** Hono env shared by every API router. `requireAuth` (server/api/middleware.ts, auth agent) sets user + orgId. */
export type AppEnv = {
  Bindings: Env;
  Variables: {
    user: SessionUser;
    orgId: string;
  };
};
