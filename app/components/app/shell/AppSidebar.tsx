import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router";
import {
  ChevronsUpDownIcon,
  CheckIcon,
  CreditCardIcon,
  GlobeIcon,
  LayoutGridIcon,
  LogOutIcon,
  PlusIcon,
  ShieldIcon,
  SparklesIcon,
  UserRoundIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "~/components/ui/sidebar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { Avatar, AvatarFallback } from "~/components/ui/avatar";
import { Progress } from "~/components/ui/progress";
import { useEdition } from "~/lib/edition";

export interface AppSidebarData {
  user: { email: string; name?: string | null };
  org: { planName: string; postsUsed: number; postsLimit: number };
  sites: { id: string; domain: string; awaitingApproval: number }[];
  orgId: string;
  workspaces: { id: string; name: string }[];
  isAdmin: boolean;
}

function NavIcon({ icon: Icon }: { icon: LucideIcon }) {
  return <Icon strokeWidth={1.5} className="text-muted-foreground" />;
}

function NavItem({ to, icon, label, active, external, badge }: { to: string; icon: LucideIcon; label: string; active?: boolean; external?: boolean; badge?: ReactNode }) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={active} title={label}>
        {external ? (
          <a href={to}>
            <NavIcon icon={icon} />
            <span>{label}</span>
          </a>
        ) : (
          <Link to={to}>
            <NavIcon icon={icon} />
            <span>{label}</span>
          </Link>
        )}
      </SidebarMenuButton>
      {badge}
    </SidebarMenuItem>
  );
}

function Wordmark() {
  return (
    <Link to="/dashboard" className="flex h-8 items-center gap-2 px-2 text-sm font-semibold text-sidebar-foreground" aria-label="AutoBlog home">
      <span aria-hidden="true" className="size-4 rounded-sm bg-primary" />
      AutoBlog
    </Link>
  );
}

function WorkspaceSwitcher({ data }: { data: AppSidebarData }) {
  const [busy, setBusy] = useState(false);
  const current = data.workspaces.find((w) => w.id === data.orgId);

  async function switchTo(orgId: string) {
    if (orgId === data.orgId) return;
    setBusy(true);
    const res = await fetch("/api/team/switch", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ orgId }) });
    if (res.ok) window.location.assign("/dashboard");
    else setBusy(false);
  }

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton variant="outline" disabled={busy} aria-label="Switch workspace">
              <span className="flex-1 truncate">{current?.name ?? "Workspace"}</span>
              <ChevronsUpDownIcon strokeWidth={1.5} className="ml-auto text-muted-foreground" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-(--radix-dropdown-menu-trigger-width) min-w-56">
            <DropdownMenuLabel className="text-muted-foreground">Workspaces</DropdownMenuLabel>
            {data.workspaces.map((w) => (
              <DropdownMenuItem key={w.id} onSelect={() => void switchTo(w.id)}>
                <span className="flex-1 truncate">{w.name}</span>
                {w.id === data.orgId ? <CheckIcon strokeWidth={1.5} /> : null}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

function UserMenu({ data, onSignOut }: { data: AppSidebarData; onSignOut: () => void }) {
  const initial = (data.user.name || data.user.email || "?").trim().charAt(0).toUpperCase();
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton size="lg" className="h-10" aria-label="Account menu">
              <Avatar className="size-6">
                <AvatarFallback className="text-xs">{initial}</AvatarFallback>
              </Avatar>
              <span className="flex-1 truncate text-sm" title={data.user.email}>
                {data.user.email}
              </span>
              <ChevronsUpDownIcon strokeWidth={1.5} className="ml-auto text-muted-foreground" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="start" className="w-(--radix-dropdown-menu-trigger-width) min-w-56">
            <DropdownMenuLabel className="truncate font-normal text-muted-foreground">{data.user.email}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link to="/dashboard/account">
                <UserRoundIcon strokeWidth={1.5} />
                Account
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={onSignOut}>
              <LogOutIcon strokeWidth={1.5} />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

export function AppSidebar({ data, onSignOut }: { data: AppSidebarData; onSignOut: () => void }) {
  const { pathname } = useLocation();
  const { setOpenMobile } = useSidebar();
  const pct = Math.min(100, Math.round((data.org.postsUsed / Math.max(1, data.org.postsLimit)) * 100));
  const is = (path: string) => pathname === path || pathname.startsWith(`${path}/`);
  // Billing and the plan meter only exist in the hosted edition.
  const hosted = useEdition() === "cloud";

  // Close the mobile sheet after navigating.
  useEffect(() => setOpenMobile(false), [pathname, setOpenMobile]);

  return (
    <Sidebar aria-label="Dashboard navigation">
      <SidebarHeader className="gap-2">
        <Wordmark />
        {data.workspaces.length > 1 ? <WorkspaceSwitcher data={data} /> : null}
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Overview</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <NavItem to="/dashboard" icon={LayoutGridIcon} label="Overview" active={pathname === "/dashboard" || pathname === "/dashboard/"} />
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup>
          <SidebarGroupLabel>Sites</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {data.sites.map((s) => (
                <NavItem
                  key={s.id}
                  to={`/dashboard/sites/${s.id}`}
                  icon={GlobeIcon}
                  label={s.domain}
                  active={is(`/dashboard/sites/${s.id}`)}
                  badge={
                    s.awaitingApproval > 0 ? (
                      <SidebarMenuBadge className="font-normal text-muted-foreground peer-hover/menu-button:text-muted-foreground peer-data-active/menu-button:text-muted-foreground" aria-label={`${s.awaitingApproval} awaiting approval`}>
                        {s.awaitingApproval}
                      </SidebarMenuBadge>
                    ) : null
                  }
                />
              ))}
              <NavItem to="/onboarding" icon={PlusIcon} label="Add site" />
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup>
          <SidebarGroupLabel>Workspace</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <NavItem to="/dashboard/settings" icon={SparklesIcon} label="AI & settings" active={is("/dashboard/settings")} />
              <NavItem to="/dashboard/team" icon={UsersIcon} label="Team" active={is("/dashboard/team")} />
              {hosted ? <NavItem to="/dashboard/billing" icon={CreditCardIcon} label="Billing" active={is("/dashboard/billing")} /> : null}
              <NavItem to="/dashboard/account" icon={UserRoundIcon} label="Account" active={is("/dashboard/account")} />
              {data.isAdmin ? <NavItem to="/admin" icon={ShieldIcon} label="Admin" external /> : null}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="gap-3">
        {hosted ? (
          <Link to="/dashboard/billing" className="grid gap-2 rounded-md px-2 py-1 text-sm hover:bg-sidebar-accent">
            <span className="flex items-center justify-between gap-2">
              <span className="font-medium text-sidebar-foreground">{data.org.planName}</span>
              <span className="text-muted-foreground tabular-nums">
                {data.org.postsUsed} / {data.org.postsLimit} posts
              </span>
            </span>
            <Progress value={pct} aria-label="Posts used this period" />
          </Link>
        ) : null}
        <UserMenu data={data} onSignOut={onSignOut} />
      </SidebarFooter>
    </Sidebar>
  );
}
