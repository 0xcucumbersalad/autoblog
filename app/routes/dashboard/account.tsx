// Owner: team-account agent.
import { data, redirect } from "react-router";
import { env } from "cloudflare:workers";
import type { Route } from "./+types/account";
import { requireAuth } from "../../../server/auth";
import { getDb } from "../../../server/db";
import { changePassword, deleteAccount, deletionPreview, exportableSites, getProfile, updateName } from "../../../server/account/service";
import { runAction, str } from "../../../server/team/action";
import { PageHeader } from "~/components/app/primitives";
import { DangerZone, DataCard, PasswordCard, ProfileCard } from "../../components/team/AccountSections";

export const meta: Route.MetaFunction = () => [{ title: "Account · AutoBlog" }];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request, env);
  const db = getDb(env);
  const [profile, sites, deletion] = await Promise.all([getProfile(db, auth.user.id), exportableSites(db, auth.orgId), deletionPreview(db, auth.user.id)]);
  return { profile, sites: sites.map((s) => ({ ...s, posts: Number(s.posts) })), deletion };
}

export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request, env);
  const form = await request.formData();
  const intent = str(form, "intent");
  switch (intent) {
    case "name":
      return runAction(intent, () => updateName(env, request.headers, str(form, "name")));
    case "password": {
      if (str(form, "newPassword") !== str(form, "confirmPassword")) {
        return { ok: false as const, intent, error: "The new passwords don't match", status: 400 };
      }
      let cookies: string[] = [];
      const res = await runAction(intent, async () => {
        cookies = (await changePassword(env, request.headers, { currentPassword: str(form, "currentPassword"), newPassword: str(form, "newPassword") })).setCookies;
        return {};
      });
      const headers = new Headers();
      for (const c of cookies) headers.append("Set-Cookie", c);
      return data(res, { headers });
    }
    case "delete": {
      let cookies: string[] = [];
      const res = await runAction(intent, async () => {
        cookies = (await deleteAccount(env, getDb(env), auth.user.id, request.headers, str(form, "confirm"))).setCookies;
        return {};
      });
      if (!res.ok) return res;
      const headers = new Headers();
      for (const c of cookies) headers.append("Set-Cookie", c);
      throw redirect("/?account=deleted", { headers });
    }
    default:
      return { ok: false as const, intent, error: "Unknown action", status: 400 };
  }
}

export default function Account({ loaderData }: Route.ComponentProps) {
  const { profile, sites, deletion } = loaderData;
  return (
    <div className="flex flex-col gap-8">
      <PageHeader className="pb-0" title="Account" description="Your sign-in details and your data." />
      <ProfileCard profile={profile} />
      <PasswordCard hasPassword={profile.hasPassword} />
      <DataCard sites={sites} />
      <DangerZone deletion={deletion} />
    </div>
  );
}
