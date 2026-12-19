import { redirect } from "react-router";
import { env } from "cloudflare:workers";
import type { Route } from "./+types/login";
import { getAuth, googleEnabled } from "../../server/auth";
import { AuthForm, safeNext } from "../components/dashboard/AuthForm";

export const meta: Route.MetaFunction = () => [{ title: "Sign in · AutoBlog" }, { name: "robots", content: "noindex" }];

export async function loader({ request, url }: Route.LoaderArgs) {
  const next = safeNext(url.searchParams.get("next"), "/dashboard");
  if (await getAuth(request, env)) throw redirect(next);
  return { next, google: googleEnabled(env) };
}

export default function Login({ loaderData }: Route.ComponentProps) {
  return <AuthForm kind="login" next={loaderData.next} google={loaderData.google} />;
}
