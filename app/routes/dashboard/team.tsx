// Owner: team-account agent.
import { redirect } from "react-router";
import { env } from "cloudflare:workers";
import type { Route } from "./+types/team";
import { requireAuth } from "../../../server/auth";
import { getDb } from "../../../server/db";
import { runAction, str } from "../../../server/team/action";
import { clearActiveOrgCookie } from "../../../server/team/active-org";
import { changeMemberRole, createInvite, getTeam, removeMember, renameOrg, resendInvite, revokeInvite } from "../../../server/team/service";
import { PageHeader } from "~/components/app/primitives";
import { InviteCard, InvitesCard, MembersCard, OrgCard } from "../../components/team/TeamSections";

export const meta: Route.MetaFunction = () => [{ title: "Team · AutoBlog" }];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request, env);
  return getTeam(getDb(env), auth.orgId, auth.user.id);
}

export async function action({ request }: Route.ActionArgs) {
  const auth = await requireAuth(request, env);
  const db = getDb(env);
  const form = await request.formData();
  const intent = str(form, "intent");
  switch (intent) {
    case "rename":
      return runAction(intent, () => renameOrg(db, auth.orgId, auth.user.id, str(form, "name")));
    case "invite":
      return runAction(intent, () => createInvite(env, db, auth.orgId, auth.user, { email: str(form, "email"), role: str(form, "role") }));
    case "resend":
      return runAction(intent, () => resendInvite(env, db, auth.orgId, auth.user, str(form, "id")));
    case "revoke":
      return runAction(intent, async () => {
        await revokeInvite(db, auth.orgId, auth.user.id, str(form, "id"));
        return {};
      });
    case "role":
      return runAction(intent, async () => {
        await changeMemberRole(db, auth.orgId, auth.user.id, str(form, "userId"), str(form, "role"));
        return {};
      });
    case "remove": {
      const res = await runAction(intent, () => removeMember(db, auth.orgId, auth.user.id, str(form, "userId")));
      if (res.ok && res.left) throw redirect("/dashboard", { headers: { "Set-Cookie": clearActiveOrgCookie(env.APP_URL) } });
      return res;
    }
    default:
      return { ok: false as const, intent, error: "Unknown action", status: 400 };
  }
}

export type TeamAction = Awaited<ReturnType<typeof action>>;
export type TeamData = Awaited<ReturnType<typeof loader>>;

export default function Team({ loaderData }: Route.ComponentProps) {
  const data = loaderData;
  const isOwner = data.me.role === "owner";
  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        className="pb-0"
        title="Team"
        description={isOwner ? "Invite people to plan, review and publish posts with you." : "People who can work on this workspace."}
      />
      <OrgCard data={data} />
      <MembersCard data={data} />
      {isOwner ? <InviteCard data={data} /> : null}
      {data.invites.length > 0 ? <InvitesCard data={data} /> : null}
    </div>
  );
}
