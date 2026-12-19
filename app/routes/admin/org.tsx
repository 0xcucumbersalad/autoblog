// Owner: admin agent. Org detail + admin actions (usage reset, pause/resume, retry, delete).
import { Link, data, useSubmit } from "react-router";
import { env } from "cloudflare:workers";
import type { Route } from "./+types/org";
import { requireAdmin } from "../../../server/admin/guard";
import { AdminError, runAdminAction } from "../../../server/admin/actions";
import { PLAN_IDS } from "../../../server/admin/helpers";
import { getOrgDetail } from "../../../server/admin/queries";
import { getDb } from "../../../server/db";
import { PLANS } from "../../../shared/plans";
import { useState } from "react";
import { Info, MoreHorizontal } from "lucide-react";
import { Field, PageHeader, Section, StatusText } from "~/components/app/primitives";
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "~/components/ui/breadcrumb";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "~/components/ui/dropdown-menu";
import { Progress } from "~/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "~/components/ui/select";
import { Separator } from "~/components/ui/separator";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "~/components/ui/tooltip";
import { ActionButton, ConfirmAction, ConfirmDialog, EmptyRow, IdText, Note, Status, fmtDate, fmtDateTime, fmtNum, useBusy } from "../../components/admin/ui";

export const meta: Route.MetaFunction = ({ loaderData }) => [
  { title: `${loaderData?.org.name ?? "Org"} · Admin · AutoBlog` },
  { name: "robots", content: "noindex, nofollow" },
];

export async function loader({ request, params }: Route.LoaderArgs) {
  await requireAdmin(request, env);
  const detail = await getOrgDetail(getDb(env), params.orgId);
  if (!detail) throw data("Org not found", { status: 404 });
  return detail;
}

export async function action({ request, params }: Route.ActionArgs) {
  const auth = await requireAdmin(request, env);
  const form = await request.formData();
  const input = {
    intent: form.get("intent"),
    // The org always comes from the URL; site/slot targets are checked against it.
    orgId: params.orgId,
    siteId: form.get("siteId"),
    slotId: form.get("slotId"),
    plan: form.get("plan"),
  };
  try {
    const res = await runAdminAction(env, getDb(env), auth.user.id, input);
    return { ok: true as const, message: res.message };
  } catch (err) {
    if (err instanceof AdminError) return data({ ok: false as const, message: err.message }, { status: err.status });
    throw err;
  }
}

function describeAudit(a: { action: string; detail: Record<string, unknown> | null }): string {
  const d = a.detail ?? {};
  switch (a.action) {
    case "override-plan":
      return `Plan ${String(d.from ?? "?")} → ${String(d.to ?? "?")}`;
    case "reset-usage":
      return `Posts used reset (was ${String(d.previous ?? "?")})`;
    case "pause-site":
      return `Paused ${String(d.domain ?? "site")}`;
    case "resume-site":
      return `Resumed ${String(d.domain ?? "site")}`;
    case "retry-slot":
      return `Retried ${String(d.previousStatus ?? "")} slot on ${String(d.domain ?? "site")}`;
    case "delete-site":
      return `Deleted ${String(d.domain ?? "site")}`;
    default:
      return a.action;
  }
}

type LoaderData = Route.ComponentProps["loaderData"];
type SiteRow = LoaderData["sites"][number];

function CountLabel({ label, n }: { label: string; n: number }) {
  return (
    <>
      {label} <span className="tabular-nums text-muted-foreground">{n}</span>
    </>
  );
}

function SiteActions({ site, orgId }: { site: SiteRow; orgId: string }) {
  const [dialog, setDialog] = useState<null | "pause" | "delete">(null);
  const submit = useSubmit();
  const fields = { orgId, siteId: site.id };
  const resuming = useBusy("resume-site", site.id);
  const close = (open: boolean) => (open ? undefined : setDialog(null));
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${site.domain}`} disabled={resuming}>
            <MoreHorizontal className="size-4 text-muted-foreground" strokeWidth={1.5} />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-40">
          {site.status === "active" ? (
            <DropdownMenuItem onSelect={() => setDialog("pause")}>Pause site</DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => submit({ intent: "resume-site", ...fields }, { method: "post", preventScrollReset: true })}>
              Resume site
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setDialog("delete")}>
            Delete site
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <ConfirmDialog
        open={dialog === "pause"}
        onOpenChange={close}
        intent="pause-site"
        fields={fields}
        title={`Pause ${site.domain}?`}
        description="Pausing drops the site's planned slots."
        confirmLabel="Pause"
      />
      <ConfirmDialog
        open={dialog === "delete"}
        onOpenChange={close}
        intent="delete-site"
        fields={fields}
        title={`Delete ${site.domain}?`}
        description="This deletes the site and all its posts. This can't be undone."
        confirmLabel="Delete site"
        destructive
      />
    </>
  );
}

export default function AdminOrg({ loaderData, actionData }: Route.ComponentProps) {
  const { org, usage, members, sites, domains, slots, audit } = loaderData;
  const fields = { orgId: org.id };
  const usagePct = Math.min(100, Math.round((usage.postsUsed / Math.max(1, usage.postsLimit)) * 100));
  const siteDomain = new Map(sites.map((s) => [s.id, s.domain]));
  const full = usage.postsUsed >= usage.postsLimit;

  return (
    <>
      <div className="grid gap-4">
        <Breadcrumb>
          <BreadcrumbList>
            <BreadcrumbItem>
              <BreadcrumbLink asChild>
                <Link to="/admin">Overview</Link>
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage className="max-w-64 truncate">{org.name}</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
        <PageHeader
          className="pb-0"
          title={<span className="break-words [overflow-wrap:anywhere]">{org.name}</span>}
          description={
            <>
              Created {fmtDate(org.createdAt)}
              <span className="mt-1 block">
                <IdText>{org.id}</IdText>
              </span>
            </>
          }
        />
      </div>

      {actionData ? <Note kind={actionData.ok ? "ok" : "error"}>{actionData.message}</Note> : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_400px]">
        <Card>
          <CardHeader>
            <CardTitle>Usage</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-6 sm:grid-cols-2 xl:grid-cols-3">
            <Field label="Posts this period">
              <span className={full ? "font-medium tabular-nums text-destructive" : "tabular-nums"}>
                {usage.postsUsed} / {usage.postsLimit}
              </span>
              <Progress value={usagePct} className="mt-2" aria-hidden="true" />
            </Field>
            <Field label="Period ends">
              <span className="tabular-nums">{fmtDate(usage.periodEnd)}</span>
              {usage.periodStale ? <span className="block text-muted-foreground">Past, resets on next quota check</span> : null}
            </Field>
            <Field label="Sites">
              <span className="tabular-nums">
                {usage.sitesUsed} / {usage.sitesLimit}
              </span>
            </Field>
            <Field label="Blog views">
              <span className="tabular-nums">{usage.views30 == null ? "—" : `${fmtNum(usage.views30)} in 30 days`}</span>
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Actions</CardTitle>
            <CardDescription>Every action is recorded in the audit log.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <div className="grid gap-2">
              <span className="text-sm font-medium">Usage</span>
              <div>
                <ConfirmAction
                  label="Reset posts used"
                  intent="reset-usage"
                  fields={fields}
                  title={`Reset ${usage.postsUsed} posts used to 0?`}
                  description="The org's post quota for this period starts over."
                  confirmLabel="Reset"
                  size="default"
                />
              </div>
            </div>
            {sites.length > 0 ? (
              <>
                <Separator />
                <div className="grid gap-2">
                  <span className="text-sm font-medium">Sites</span>
                  <div className="grid gap-2">
                    {sites.map((s) => (
                      <div key={s.id} className="flex items-center justify-between gap-2">
                        <span className="min-w-0 truncate text-sm">{s.domain}</span>
                        {s.status === "active" ? (
                          <ConfirmAction
                            label="Pause"
                            intent="pause-site"
                            fields={{ ...fields, siteId: s.id }}
                            title={`Pause ${s.domain}?`}
                            description="Pausing drops the site's planned slots."
                            confirmLabel="Pause"
                          />
                        ) : (
                          <ActionButton intent="resume-site" fields={{ ...fields, siteId: s.id }} label="Resume" />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </>
            ) : null}
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="members" className="gap-4">
        <TabsList variant="line">
          <TabsTrigger value="members">
            <CountLabel label="Members" n={members.length} />
          </TabsTrigger>
          <TabsTrigger value="sites">
            <CountLabel label="Sites" n={sites.length} />
          </TabsTrigger>
          <TabsTrigger value="slots">
            <CountLabel label="Slots" n={slots.length} />
          </TabsTrigger>
          <TabsTrigger value="audit">
            <CountLabel label="Audit" n={audit.length} />
          </TabsTrigger>
        </TabsList>

        <TabsContent value="members">
          <Card size="sm" className="py-0">
            {members.length === 0 ? (
              <EmptyRow>No members.</EmptyRow>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">Email</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead className="pr-4">
                      <span className="inline-flex items-center gap-1">
                        Signed up
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <button type="button" className="inline-flex" aria-label="About this date">
                              <Info className="size-4 text-muted-foreground" strokeWidth={1.5} />
                            </button>
                          </TooltipTrigger>
                          <TooltipContent>Membership has no timestamp; this is when the user signed up</TooltipContent>
                        </Tooltip>
                      </span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {members.map((m) => (
                    <TableRow key={m.userId}>
                      <TableCell className="pl-4 whitespace-normal">
                        <div className="[overflow-wrap:anywhere]">{m.email}</div>
                        {m.name && m.name !== m.email ? <div className="text-xs text-muted-foreground">{m.name}</div> : null}
                      </TableCell>
                      <TableCell>
                        <StatusText tone={m.role === "owner" ? "active" : "neutral"}>{m.role.charAt(0).toUpperCase() + m.role.slice(1)}</StatusText>
                      </TableCell>
                      <TableCell className="pr-4 tabular-nums text-muted-foreground">{fmtDate(m.userCreatedAt)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="sites" className="grid gap-8">
          <Card size="sm" className="py-0">
            {sites.length === 0 ? (
              <EmptyRow>No sites.</EmptyRow>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">Site</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Mode</TableHead>
                    <TableHead className="text-right">Published</TableHead>
                    <TableHead className="text-right">Views 30d</TableHead>
                    <TableHead>Next slot</TableHead>
                    <TableHead className="w-12 pr-4">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sites.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell className="pl-4">
                        <div className="font-medium">{s.domain}</div>
                        <IdText>
                          {s.slug} · {s.id}
                        </IdText>
                      </TableCell>
                      <TableCell>
                        <Status k={s.status} />
                      </TableCell>
                      <TableCell className="text-muted-foreground">{s.mode}</TableCell>
                      <TableCell className="text-right tabular-nums">{s.published}</TableCell>
                      <TableCell className="text-right tabular-nums">{fmtNum(s.views30)}</TableCell>
                      <TableCell className="tabular-nums text-muted-foreground">{fmtDateTime(s.nextSlot)}</TableCell>
                      <TableCell className="pr-4 text-right">
                        <SiteActions site={s} orgId={org.id} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>

          <Section title={<CountLabel label="Custom domains" n={domains.length} />}>
            <Card size="sm" className="py-0">
              {domains.length === 0 ? (
                <EmptyRow>No custom domains.</EmptyRow>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-4">Hostname</TableHead>
                      <TableHead>Site</TableHead>
                      <TableHead>Mode</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="pr-4">Added</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {domains.map((d) => (
                      <TableRow key={d.id}>
                        <TableCell className="pl-4 whitespace-normal [overflow-wrap:anywhere]">{d.hostname}</TableCell>
                        <TableCell>{siteDomain.get(d.siteId) ?? "—"}</TableCell>
                        <TableCell className="text-muted-foreground">{d.mode === "path" ? "/blog path" : "Subdomain"}</TableCell>
                        <TableCell>
                          <Status k={d.status} />
                        </TableCell>
                        <TableCell className="pr-4 tabular-nums text-muted-foreground">{fmtDate(d.createdAt)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </Card>
          </Section>
        </TabsContent>

        <TabsContent value="slots" className="grid gap-2">
          <p className="text-sm text-muted-foreground">Last 50, up to 48h ahead</p>
          <Card size="sm" className="py-0">
            {slots.length === 0 ? (
              <EmptyRow>No slots yet.</EmptyRow>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">Publish at</TableHead>
                    <TableHead>Site</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Error</TableHead>
                    <TableHead className="w-20 pr-4">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {slots.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell className="pl-4 tabular-nums text-muted-foreground">{fmtDateTime(s.publishAt)}</TableCell>
                      <TableCell>{s.domain}</TableCell>
                      <TableCell>
                        <Status k={s.status} />
                      </TableCell>
                      <TableCell className="whitespace-normal">
                        {s.error ? (
                          <p className="line-clamp-2 max-w-xl break-words text-muted-foreground" title={s.error}>
                            {s.error}
                          </p>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell className="pr-4 text-right">
                        {s.status === "failed" || s.status === "missed" ? (
                          <ActionButton intent="retry-slot" fields={{ ...fields, slotId: s.id }} label="Retry" />
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="audit">
          <Card size="sm" className="py-0">
            {audit.length === 0 ? (
              <EmptyRow>No admin actions on this org yet.</EmptyRow>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="pl-4">When</TableHead>
                    <TableHead>Admin</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead className="pr-4">Target</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {audit.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell className="pl-4 tabular-nums text-muted-foreground">{fmtDateTime(a.createdAt)}</TableCell>
                      <TableCell className="whitespace-normal [overflow-wrap:anywhere]">{a.adminEmail ?? <IdText>{a.adminUserId}</IdText>}</TableCell>
                      <TableCell>{describeAudit(a)}</TableCell>
                      <TableCell className="pr-4">
                        <IdText>
                          {a.targetType} {a.targetId}
                        </IdText>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </Card>
        </TabsContent>
      </Tabs>
    </>
  );
}
