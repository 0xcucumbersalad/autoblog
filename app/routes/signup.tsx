import { redirect } from "react-router";
import { safeNext } from "../components/dashboard/AuthForm";
import { env } from "cloudflare:workers";
import type { Route } from "./+types/signup";
import { getAuth, googleEnabled } from "../../server/auth";
import { AuthForm } from "../components/dashboard/AuthForm";

export const meta: Route.MetaFunction = () => [{ title: "Create your account · AutoBlog" }, { name: "robots", content: "noindex" }];

/** Keeps `?claim=` (a scan from the homepage) through signup so onboarding can turn it into a site. */
export async function loader({ request, url }: Route.LoaderArgs) {
  const raw = url.searchParams.get("claim");
  const claim = raw && /^[A-Za-z0-9_-]{1,200}$/.test(raw) ? raw : null;
  const planParam = url.searchParams.get("plan");
  const plan = planParam === "starter" || planParam === "growth" || planParam === "agency" ? planParam : null;
  const onboarding = new URLSearchParams();
  if (claim) onboarding.set("claim", claim);
  if (plan) onboarding.set("plan", plan);
  // `next` (e.g. an invite link) wins when there's no scan or plan to carry through onboarding.
  const next = !claim && !plan && url.searchParams.get("next") ? safeNext(url.searchParams.get("next"), "/onboarding") : `/onboarding${onboarding.size ? `?${onboarding}` : ""}`;
  if (await getAuth(request, env)) throw redirect(next);
  return { next, claim, google: googleEnabled(env) };
}

export default function Signup({ loaderData }: Route.ComponentProps) {
  return <AuthForm kind="signup" next={loaderData.next} google={loaderData.google} claim={loaderData.claim} />;
}
