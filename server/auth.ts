// Owner: auth-dashboard agent. CONTRACT: keep `getAuth` / `requireAuth` signatures.
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { asc, eq } from "drizzle-orm";
import type { SessionUser } from "./api/types";
import { resolveActiveOrgId } from "./team/active-org";
import { sendEmail } from "./email";
import { getDb, schema, type Db } from "./db";

export interface AuthContext {
  user: SessionUser;
  orgId: string;
}

export const MIN_PASSWORD_LENGTH = 10;

/** Workspace name derived from an email: "jane.doe@acme.com" -> "jane.doe". */
export function orgNameFromEmail(email: string): string {
  const local = email.split("@")[0]?.trim();
  return (local || email).slice(0, 80);
}

/** Creates the user's personal org + owner membership. Idempotent: returns the existing org if there is one. */
export async function ensureOrgForUser(db: Db, userId: string, email: string): Promise<string> {
  const existing = await db
    .select({ orgId: schema.orgMembers.orgId })
    .from(schema.orgMembers)
    .where(eq(schema.orgMembers.userId, userId))
    .limit(1);
  if (existing[0]) return existing[0].orgId;
  const orgId = crypto.randomUUID();
  await db.batch([
    db.insert(schema.orgs).values({ id: orgId, name: orgNameFromEmail(email), plan: "free" }),
    db.insert(schema.orgMembers).values({ orgId, userId, role: "owner" }),
  ]);
  return orgId;
}

function buildAuth(env: Env) {
  const db = getDb(env);
  return betterAuth({
    appName: "AutoBlog",
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.APP_URL,
    basePath: "/api/auth",
    trustedOrigins: [env.APP_URL],
    database: drizzleAdapter(db, {
      provider: "sqlite",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
      },
    }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: MIN_PASSWORD_LENGTH,
      maxPasswordLength: 128,
      autoSignIn: true,
      resetPasswordTokenExpiresIn: 60 * 60,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        await sendEmail(env, {
          to: user.email,
          subject: "Reset your AutoBlog password",
          text: `Someone asked to reset the password for your AutoBlog account.\n\nChoose a new password here (the link expires in 1 hour):\n${url}\n\nIf this wasn't you, ignore this email. Your password stays the same.`,
        });
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: true,
      sendVerificationEmail: async ({ user, url }) => {
        await sendEmail(env, {
          to: user.email,
          subject: "Confirm your email for AutoBlog",
          text: `Welcome to AutoBlog.\n\nConfirm your email address so we can send you draft approvals and account notices:\n${url}\n\nIf you didn't sign up, ignore this email.`,
        });
      },
    },
    socialProviders: env.GOOGLE_CLIENT_ID
      ? { google: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } }
      : {},
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            await ensureOrgForUser(db, user.id, user.email);
          },
        },
      },
    },
  });
}

export type Auth = ReturnType<typeof buildAuth>;

const cache = new WeakMap<Env, Auth>();

/** Better Auth instance bound to this request's env (D1 binding). */
export function auth(env: Env): Auth {
  let a = cache.get(env);
  if (!a) {
    a = buildAuth(env);
    cache.set(env, a);
  }
  return a;
}

export function googleEnabled(env: Env): boolean {
  return Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
}

/** For React Router loaders/actions. Returns null when signed out. */
export async function getAuth(request: Request, env: Env): Promise<AuthContext | null> {
  const session = await auth(env).api.getSession({ headers: request.headers });
  if (!session) return null;
  const db = getDb(env);
  // Active workspace: `ab_org` cookie when it names one of the user's orgs, else their oldest org.
  // The create hook should have made one; recover if it failed mid-signup.
  const orgId = (await resolveActiveOrgId(db, session.user.id, request)) ?? (await ensureOrgForUser(db, session.user.id, session.user.email));
  return {
    user: { id: session.user.id, email: session.user.email, name: session.user.name, emailVerified: session.user.emailVerified === true },
    orgId,
  };
}

/** For loaders/actions. Throws a redirect to /login when signed out. */
export async function requireAuth(request: Request, env: Env): Promise<AuthContext> {
  const ctx = await getAuth(request, env);
  if (!ctx) {
    const url = new URL(request.url);
    const next = url.pathname + url.search;
    throw new Response(null, { status: 302, headers: { Location: `/login?next=${encodeURIComponent(next)}` } });
  }
  return ctx;
}
