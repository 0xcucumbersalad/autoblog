import { Fragment, useState } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router";
import { env } from "cloudflare:workers";
import type { Route } from "./+types/layout";
import { requireAuth } from "../../../server/auth";
import { getDb } from "../../../server/db";
import { getOrg, listSites, planFor, postLimitForOrg } from "../../../server/sites";
import { listMemberships } from "../../../server/team/active-org";
import { isAdminUser } from "../../../server/admin/guard";
import { authClient } from "../../lib/auth-client";
import { AppSidebar } from "~/components/app/shell/AppSidebar";
import { Notice } from "~/components/app/shell/notice";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "~/components/ui/sidebar";
import { Separator } from "~/components/ui/separator";
import { TooltipProvider } from "~/components/ui/tooltip";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "~/components/ui/breadcrumb";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";

export const meta: Route.MetaFunction = () => [{ title: "Dashboard · AutoBlog" }, { name: "robots", content: "noindex" }];

export async function loader({ request }: Route.LoaderArgs) {
  const auth = await requireAuth(request, env);
  const db = getDb(env);
  const [org, sites, memberships] = await Promise.all([getOrg(db, auth.orgId), listSites(db, auth.orgId), listMemberships(db, auth.user.id)]);
  const plan = planFor(org);
  const postsLimit = await postLimitForOrg(db, auth.orgId, plan);
  return {
    user: auth.user,
    org: { name: org.name, plan: org.plan, planName: plan.name, postsUsed: org.postsUsedThisPeriod, postsLimit, requiresOwnModel: plan.requiresOwnModel },
    sites: sites.map((s) => ({ id: s.id, domain: s.domain, awaitingApproval: s.awaitingApproval })),
    blogRootDomain: env.BLOG_ROOT_DOMAIN,
    orgId: auth.orgId,
    workspaces: memberships.map((m) => ({ id: m.orgId, name: m.name })),
    isAdmin: isAdminUser(env, auth.user),
  };
}

export type DashboardLayoutData = Awaited<ReturnType<typeof loader>>;

type Crumb = { label: string; to?: string };

const SECTION_LABELS: Record<string, string> = {
  settings: "AI & settings",
  team: "Team",
  account: "Account",
};

const SITE_SUB_LABELS: Record<string, string> = {
  posts: "Post",
  analytics: "Analytics",
  domains: "Domains",
  appearance: "Appearance",
  integrations: "Integrations",
};

/** Breadcrumbs derived from the URL and the sites already in the layout data. */
function crumbsFor(pathname: string, sites: DashboardLayoutData["sites"]): Crumb[] {
  const parts = pathname.replace(/^\/dashboard\/?/, "").split("/").filter(Boolean);
  if (parts.length === 0) return [{ label: "Overview" }];
  const root: Crumb = { label: "Overview", to: "/dashboard" };
  if (parts[0] === "sites" && parts[1]) {
    const site = sites.find((s) => s.id === parts[1]);
    const siteCrumb: Crumb = { label: site?.domain ?? "Site", to: `/dashboard/sites/${parts[1]}` };
    const sub = parts[2] ? SITE_SUB_LABELS[parts[2]] : undefined;
    return sub ? [root, siteCrumb, { label: sub }] : [root, { label: siteCrumb.label }];
  }
  const label = SECTION_LABELS[parts[0]];
  return label ? [{ label }] : [root];
}

export default function DashboardLayout({ loaderData }: Route.ComponentProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const [signOutError, setSignOutError] = useState(false);
  const crumbs = crumbsFor(location.pathname, loaderData.sites);

  async function onSignOut() {
    const res = await authClient.signOut();
    if (res.error) {
      setSignOutError(true);
      return;
    }
    navigate("/login", { replace: true });
  }

  return (
    <TooltipProvider delayDuration={300}>
      <SidebarProvider>
        <AppSidebar data={loaderData} onSignOut={onSignOut} />
        <SidebarInset className="min-w-0">
          <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b border-border bg-background px-4 md:px-6">
            <SidebarTrigger className="-ml-1 text-muted-foreground" />
            <Separator orientation="vertical" className="mr-1 data-[orientation=vertical]:h-4" />
            <Breadcrumb className="min-w-0">
              <BreadcrumbList className="flex-nowrap">
                {crumbs.map((c, i) => (
                  <Fragment key={`${c.label}-${i}`}>
                    {i > 0 ? <BreadcrumbSeparator /> : null}
                    <BreadcrumbItem className="min-w-0">
                      {c.to && i < crumbs.length - 1 ? (
                        <BreadcrumbLink asChild>
                          <Link to={c.to} className="truncate">
                            {c.label}
                          </Link>
                        </BreadcrumbLink>
                      ) : (
                        <BreadcrumbPage className="truncate">{c.label}</BreadcrumbPage>
                      )}
                    </BreadcrumbItem>
                  </Fragment>
                ))}
              </BreadcrumbList>
            </Breadcrumb>
          </header>
          <div className="mx-auto w-full max-w-[1200px] flex-1 px-4 py-6 md:px-8 md:py-8">
            {signOutError ? <Notice kind="error" className="mb-6">Couldn't sign out. Try again</Notice> : null}
            <Outlet />
          </div>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  );
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  const status = error && typeof error === "object" && "status" in error ? Number((error as { status: unknown }).status) : 500;
  return (
    <div className="flex min-h-svh items-center justify-center bg-background p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle className="text-lg">{status === 404 ? "Not found" : "Something broke"}</CardTitle>
          <CardDescription>{status === 404 ? "This page doesn't exist or isn't yours." : "Reload the page. If it keeps happening, contact support."}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild>
            <a href="/dashboard">Back to dashboard</a>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
