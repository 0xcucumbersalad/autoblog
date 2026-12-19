import { useState } from "react";
import { Form, Link, redirect, useFetcher, useNavigation, useSearchParams, useSubmit } from "react-router";
import { env } from "cloudflare:workers";
import { ChevronDownIcon, ExternalLinkIcon, MoreHorizontalIcon, Trash2Icon } from "lucide-react";
import type { Route } from "./+types/site";
import { requireAuth } from "../../../server/auth";
import { getDb } from "../../../server/db";
import {
  actionFailure,
  addTopic,
  approvePost,
  deleteSite,
  deleteTopic,
  getOrg,
  getOwnedSite,
  listPosts,
  listTopics,
  listUpcoming,
  planFor,
  rethrowAsResponse,
  updateSite,
  writeNow,
} from "../../../server/sites";
import { ScheduleFields, readScheduleForm } from "../../components/dashboard/ScheduleFields";
import { PageHeader, Section, StatusText } from "~/components/app/primitives";
import { Notice, Spinner } from "~/components/app/shell/notice";
import { actionError, describeSchedule, formatDate, formatDateTime, statusInfo } from "~/components/app/shell/format";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Switch } from "~/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "~/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "~/components/ui/alert-dialog";

const TABS = [
  ["upcoming", "Upcoming"],
  ["published", "Published"],
  ["topics", "Topics"],
  ["schedule", "Schedule"],
  ["blog", "Blog"],
] as const;
type Tab = (typeof TABS)[number][0];

export const meta: Route.MetaFunction = ({ loaderData }) => [{ title: `${loaderData?.site.domain ?? "Site"} · AutoBlog` }];

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request, env);
  const db = getDb(env);
  try {
    const site = await getOwnedSite(db, auth.orgId, params.siteId);
    const [org, upcoming, posts, topics] = await Promise.all([
      getOrg(db, auth.orgId),
      listUpcoming(db, auth.orgId, site.id),
      listPosts(db, auth.orgId, site.id),
      listTopics(db, auth.orgId, site.id),
    ]);
    const plan = planFor(org);
    return {
      site: {
        id: site.id,
        domain: site.domain,
        slug: site.slug,
        blogTitle: site.blogTitle,
        mode: site.mode,
        status: site.status,
        schedule: site.scheduleJson ?? { days: [2, 4], time: "09:00", timezone: "UTC" },
        niche: site.analysisJson?.niche ?? null,
      },
      upcoming,
      drafts: posts.filter((p) => p.status !== "published"),
      published: posts.filter((p) => p.status === "published"),
      topics: topics.map((t) => ({ id: t.id, title: t.title, blogType: t.blogType, used: t.used, estMonthlySearches: t.estMonthlySearches })),
      plan: { autopilot: plan.autopilot, postsPerMonth: plan.postsPerMonth },
      blogUrl: `https://${site.slug}.${env.BLOG_ROOT_DOMAIN}`,
    };
  } catch (e) {
    rethrowAsResponse(e);
  }
}

type SiteAction = { ok: true; intent: string; message?: string } | { ok: false; intent: string; error: string };

export async function action({ request, params }: Route.ActionArgs): Promise<SiteAction | Response> {
  const auth = await requireAuth(request, env);
  const db = getDb(env);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const siteId = params.siteId;
  try {
    switch (intent) {
      case "write-now": {
        const slot = await writeNow(env, db, auth.orgId, { siteId, topicId: form.get("topicId") || undefined });
        const site = await getOwnedSite(db, auth.orgId, siteId);
        const when = formatDateTime(slot.publishAt.getTime(), site.scheduleJson?.timezone ?? "UTC");
        return { ok: true, intent, message: site.mode === "approval" ? `Writing now. The draft will be ready to review; it's set to publish ${when} once you approve.` : `Writing now. It publishes ${when}.` };
      }
      case "approve":
        await approvePost(env, db, auth.orgId, String(form.get("postId") ?? ""));
        return { ok: true, intent, message: "Approved. It will publish on schedule." };
      case "add-topic":
        await addTopic(db, auth.orgId, siteId, { title: form.get("title"), keyword: form.get("keyword") });
        return { ok: true, intent };
      case "delete-topic":
        await deleteTopic(db, auth.orgId, siteId, String(form.get("topicId") ?? ""));
        return { ok: true, intent };
      case "save-schedule": {
        const { schedule, mode } = readScheduleForm(form);
        await updateSite(env, db, auth.orgId, siteId, { schedule, mode });
        return { ok: true, intent, message: "Schedule saved." };
      }
      case "save-blog":
        await updateSite(env, db, auth.orgId, siteId, { blogTitle: form.get("blogTitle") });
        return { ok: true, intent, message: "Saved." };
      case "set-status":
        await updateSite(env, db, auth.orgId, siteId, { status: form.get("status") });
        return { ok: true, intent };
      case "delete-site":
        if (form.get("confirm") !== "delete") return { ok: false, intent, error: 'Type "delete" to confirm.' };
        await deleteSite(env, db, auth.orgId, siteId);
        return redirect("/dashboard");
      default:
        return { ok: false, intent, error: "Unknown action" };
    }
  } catch (e) {
    return { ok: false, intent, error: actionFailure(e).error };
  }
}

function ActionNote({ data, intent, className }: { data: SiteAction | undefined; intent?: string; className?: string }) {
  if (!data || (intent && data.intent !== intent)) return null;
  if (!data.ok) return <Notice kind="error" className={className}>{data.error}</Notice>;
  return data.message ? <Notice kind="ok" className={className}>{data.message}</Notice> : null;
}

function Status({ status }: { status: string }) {
  const { label, tone } = statusInfo(status);
  return <StatusText tone={tone}>{label}</StatusText>;
}

function WriteNowButton({ topicId }: { topicId: string }) {
  const fetcher = useFetcher<SiteAction>();
  const busy = fetcher.state !== "idle";
  const d = fetcher.state === "idle" ? fetcher.data : undefined;
  return (
    <fetcher.Form method="post" className="flex items-center justify-end gap-2">
      <input type="hidden" name="intent" value="write-now" />
      <input type="hidden" name="topicId" value={topicId} />
      {d ? (
        <span className={d.ok ? "text-sm text-muted-foreground" : "text-sm text-destructive"} role={d.ok ? "status" : "alert"}>
          {d.ok ? "Writing…" : d.error}
        </span>
      ) : null}
      <Button type="submit" variant="ghost" size="sm" disabled={busy || d?.ok}>
        {busy ? <Spinner /> : null}
        Write now
      </Button>
    </fetcher.Form>
  );
}

function ApproveButton({ postId }: { postId: string }) {
  const fetcher = useFetcher<SiteAction>();
  const busy = fetcher.state !== "idle";
  const err = fetcher.data && !fetcher.data.ok ? fetcher.data.error : null;
  return (
    <fetcher.Form method="post" className="flex items-center gap-2">
      <input type="hidden" name="intent" value="approve" />
      <input type="hidden" name="postId" value={postId} />
      {err ? (
        <span className="text-sm text-destructive" role="alert">
          {err}
        </span>
      ) : null}
      <Button type="submit" variant="outline" size="sm" disabled={busy}>
        {busy ? <Spinner /> : null}
        Approve
      </Button>
    </fetcher.Form>
  );
}

function EditLink({ to }: { to: string }) {
  return (
    <Button asChild variant="ghost" size="sm">
      <Link to={to}>Edit</Link>
    </Button>
  );
}

type Data = Route.ComponentProps["loaderData"];

function UpcomingTab({ data }: { data: Data }) {
  const tz = data.site.schedule.timezone;
  const loose = data.drafts.filter((d) => !data.upcoming.some((u) => u.post?.id === d.id));
  const postUrl = (id: string) => `/dashboard/sites/${data.site.id}/posts/${id}`;
  return (
    <div className="grid gap-8">
      <Section title="Upcoming posts" description={describeSchedule(data.site.schedule)}>
        {data.site.status === "paused" ? <Notice>Publishing is paused for this site. Resume it in the Schedule tab.</Notice> : null}
        {data.upcoming.length === 0 ? (
          <Empty className="border border-border">
            <EmptyHeader>
              <EmptyTitle>Nothing planned yet</EmptyTitle>
              <EmptyDescription>Slots for the next two weeks appear within the hour, or write one now.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-[180px] pl-4">Publishes</TableHead>
                  <TableHead>Post</TableHead>
                  <TableHead className="w-[140px]">Status</TableHead>
                  <TableHead className="w-[1%] pr-4">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.upcoming.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="py-3 pl-4 text-muted-foreground">{formatDateTime(s.publishAt, tz)}</TableCell>
                    <TableCell className="max-w-[420px] py-3 whitespace-normal">
                      <div className="grid gap-0.5">
                        <span className="font-medium text-foreground">{s.post?.title ?? s.topicTitle ?? "Topic picked when writing starts"}</span>
                        {s.error ? <span className="text-sm text-muted-foreground">{s.error}</span> : null}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Status status={s.status} />
                    </TableCell>
                    <TableCell className="pr-4">
                      <div className="flex items-center justify-end gap-2">
                        {s.post && s.status === "awaiting_approval" ? <ApproveButton postId={s.post.id} /> : null}
                        {s.post ? <EditLink to={postUrl(s.post.id)} /> : null}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        )}
      </Section>

      {loose.length ? (
        <Section title="Other drafts">
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Title</TableHead>
                  <TableHead className="w-[160px]">Edited</TableHead>
                  <TableHead className="w-[140px]">Status</TableHead>
                  <TableHead className="w-[1%] pr-4">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loose.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="max-w-[420px] py-3 pl-4 font-medium whitespace-normal text-foreground">{p.title}</TableCell>
                    <TableCell className="text-muted-foreground">{formatDate(p.updatedAt, tz)}</TableCell>
                    <TableCell>
                      <Status status={p.status} />
                    </TableCell>
                    <TableCell className="pr-4 text-right">
                      <EditLink to={postUrl(p.id)} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Card>
        </Section>
      ) : null}
    </div>
  );
}

function PublishedTab({ data }: { data: Data }) {
  if (data.published.length === 0)
    return (
      <Empty className="border border-border">
        <EmptyHeader>
          <EmptyTitle>Nothing published yet</EmptyTitle>
          <EmptyDescription>Your first post appears here once it goes live.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  return (
    <Card className="py-0">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-4">Title</TableHead>
            <TableHead className="w-[160px]">Published</TableHead>
            <TableHead className="w-[1%] pr-4">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.published.map((p) => (
            <TableRow key={p.id}>
              <TableCell className="max-w-[480px] py-3 pl-4 font-medium whitespace-normal text-foreground">{p.title}</TableCell>
              <TableCell className="text-muted-foreground">{formatDate(p.publishedAt, data.site.schedule.timezone)}</TableCell>
              <TableCell className="pr-4">
                <div className="flex items-center justify-end gap-1">
                  <Button asChild variant="ghost" size="sm">
                    <a href={`${data.blogUrl}/${p.slug}`} target="_blank" rel="noreferrer">
                      View
                      <ExternalLinkIcon strokeWidth={1.5} className="text-muted-foreground" />
                    </a>
                  </Button>
                  <EditLink to={`/dashboard/sites/${data.site.id}/posts/${p.id}`} />
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Card>
  );
}

function TopicsTab({ data }: { data: Data }) {
  const add = useFetcher<SiteAction>();
  const unused = data.topics.filter((t) => !t.used);
  const used = data.topics.filter((t) => t.used);
  return (
    <div className="grid gap-8">
      <Card>
        <CardHeader>
          <CardTitle>Add a topic</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          <add.Form
            method="post"
            className="flex flex-col gap-2 sm:flex-row"
            onSubmit={(e) => {
              const f = e.currentTarget;
              requestAnimationFrame(() => f.reset());
            }}
          >
            <input type="hidden" name="intent" value="add-topic" />
            <Input className="sm:flex-[2]" name="title" placeholder="Post idea or working title" required maxLength={300} aria-label="Topic title" />
            <Input className="sm:flex-1" name="keyword" placeholder="Target keyword (optional)" maxLength={120} aria-label="Target keyword" />
            <Button type="submit" variant="outline" disabled={add.state !== "idle"}>
              {add.state !== "idle" ? <Spinner /> : null}
              Add topic
            </Button>
          </add.Form>
          <ActionNote data={add.data} />
        </CardContent>
      </Card>

      <Section title="Backlog" description={`${unused.length} waiting`}>
        {unused.length === 0 ? (
          <Empty className="border border-border">
            <EmptyHeader>
              <EmptyTitle>The backlog is empty</EmptyTitle>
              <EmptyDescription>Add topics above and they'll be written in order.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-4">Topic</TableHead>
                  <TableHead className="w-[160px]">Type</TableHead>
                  <TableHead className="w-[140px] text-right">Searches / mo</TableHead>
                  <TableHead className="w-[1%] pr-4">
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {unused.map((t) => (
                  <TopicRow key={t.id} topic={t} />
                ))}
              </TableBody>
            </Table>
          </Card>
        )}
      </Section>

      {used.length ? (
        <details>
          <summary className="cursor-pointer text-base font-medium text-foreground">Already written ({used.length})</summary>
          <Card className="mt-3 py-0">
            <ul className="divide-y divide-border">
              {used.map((t) => (
                <li key={t.id} className="px-4 py-3 text-sm text-muted-foreground">
                  {t.title}
                </li>
              ))}
            </ul>
          </Card>
        </details>
      ) : null}
    </div>
  );
}

function TopicRow({ topic }: { topic: Data["topics"][number] }) {
  const del = useFetcher<SiteAction>();
  if (del.state !== "idle") return null;
  return (
    <TableRow>
      <TableCell className="max-w-[420px] py-3 pl-4 font-medium whitespace-normal text-foreground" title={topic.title}>
        {topic.title}
      </TableCell>
      <TableCell className="text-muted-foreground">{topic.blogType}</TableCell>
      <TableCell className="text-right text-muted-foreground tabular-nums">{topic.estMonthlySearches ? `~${topic.estMonthlySearches}` : "—"}</TableCell>
      <TableCell className="pr-4">
        <div className="flex items-center justify-end gap-1">
          <WriteNowButton topicId={topic.id} />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`More actions for ${topic.title}`}>
                <MoreHorizontalIcon strokeWidth={1.5} className="text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem variant="destructive" onSelect={() => void del.submit({ intent: "delete-topic", topicId: topic.id }, { method: "post" })}>
                <Trash2Icon strokeWidth={1.5} />
                Remove topic
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </TableCell>
    </TableRow>
  );
}

function ScheduleTab({ data, actionData }: { data: Data; actionData: SiteAction | undefined }) {
  const nav = useNavigation();
  const submit = useSubmit();
  const saving = nav.state !== "idle" && nav.formData?.get("intent") === "save-schedule";
  const togglingStatus = nav.state !== "idle" && nav.formData?.get("intent") === "set-status";
  const paused = data.site.status === "paused";
  return (
    <div className="grid gap-8">
      <Card>
        <CardHeader>
          <CardTitle>Schedule</CardTitle>
          <CardDescription>{describeSchedule(data.site.schedule)}</CardDescription>
        </CardHeader>
        <CardContent>
          <Form method="post" className="grid gap-6">
            <input type="hidden" name="intent" value="save-schedule" />
            <ScheduleFields key={JSON.stringify(data.site.schedule) + data.site.mode} initial={data.site.schedule} mode={data.site.mode} autopilotAllowed={data.plan.autopilot} postsPerMonth={data.plan.postsPerMonth} />
            <ActionNote data={actionData} intent="save-schedule" />
            <div>
              <Button type="submit" disabled={saving}>
                {saving ? <Spinner /> : null}
                Save schedule
              </Button>
            </div>
          </Form>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex items-center justify-between gap-4">
          <div className="grid gap-1">
            <Label htmlFor="publishing-switch" className="text-base font-medium">
              Publishing
            </Label>
            <p className="text-sm text-muted-foreground">{paused ? "Paused. No new posts are planned until you resume" : "On. Pausing stops new posts; scheduled drafts stay where they are"}</p>
          </div>
          <Switch
            id="publishing-switch"
            checked={!paused}
            disabled={togglingStatus}
            onCheckedChange={(on) => submit({ intent: "set-status", status: on ? "active" : "paused" }, { method: "post", preventScrollReset: true })}
            aria-label={paused ? "Resume publishing" : "Pause publishing"}
          />
        </CardContent>
      </Card>
    </div>
  );
}

function DeleteSiteDialog({ data, actionData }: { data: Data; actionData: SiteAction | undefined }) {
  const [confirm, setConfirm] = useState("");
  const nav = useNavigation();
  const deleting = nav.state !== "idle" && nav.formData?.get("intent") === "delete-site";
  return (
    <AlertDialog onOpenChange={(open) => !open && setConfirm("")}>
      <AlertDialogTrigger asChild>
        <Button variant="destructive">Delete site</Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <Form method="post" className="grid gap-4">
          <input type="hidden" name="intent" value="delete-site" />
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {data.site.domain}?</AlertDialogTitle>
            <AlertDialogDescription>This removes the blog, all posts and the schedule. It can't be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="delete-confirm">Type "delete" to confirm</Label>
            <Input id="delete-confirm" name="confirm" autoComplete="off" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </div>
          <ActionNote data={actionData} intent="delete-site" />
          <AlertDialogFooter>
            <AlertDialogCancel type="button">Cancel</AlertDialogCancel>
            <Button type="submit" variant="destructive" disabled={confirm !== "delete" || deleting}>
              {deleting ? <Spinner /> : null}
              Delete site
            </Button>
          </AlertDialogFooter>
        </Form>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function BlogTab({ data, actionData }: { data: Data; actionData: SiteAction | undefined }) {
  const nav = useNavigation();
  const saving = nav.state !== "idle" && nav.formData?.get("intent") === "save-blog";
  return (
    <div className="grid gap-8">
      <Card>
        <CardHeader>
          <CardTitle>Blog address</CardTitle>
          <CardDescription>Live now, no setup needed</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4">
          <a href={data.blogUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-base font-medium break-all text-foreground underline underline-offset-4">
            {data.blogUrl.replace(/^https:\/\//, "")}
            <ExternalLinkIcon strokeWidth={1.5} className="size-4 shrink-0 text-muted-foreground" />
          </a>
          <div className="flex flex-wrap items-center gap-3">
            <Button asChild variant="outline">
              <Link to={`/dashboard/sites/${data.site.id}/domains`}>Use your own domain</Link>
            </Button>
            <span className="text-sm text-muted-foreground">
              blog.{data.site.domain} or {data.site.domain}/blog
            </span>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Blog details</CardTitle>
        </CardHeader>
        <CardContent>
          <Form method="post" className="grid gap-4">
            <input type="hidden" name="intent" value="save-blog" />
            <div className="grid max-w-md gap-2">
              <Label htmlFor="blog-title">Blog title</Label>
              <Input id="blog-title" name="blogTitle" defaultValue={data.site.blogTitle} required maxLength={120} />
            </div>
            <ActionNote data={actionData} intent="save-blog" />
            <div>
              <Button type="submit" disabled={saving}>
                {saving ? <Spinner /> : null}
                Save
              </Button>
            </div>
          </Form>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-4">
          <div className="grid gap-1">
            <h3 className="text-base font-medium text-foreground">Delete this site</h3>
            <p className="text-sm text-muted-foreground">Removes the blog, all posts and the schedule. This can't be undone</p>
          </div>
          <DeleteSiteDialog data={data} actionData={actionData} />
        </CardContent>
      </Card>
    </div>
  );
}

export default function SitePage({ loaderData, actionData }: Route.ComponentProps) {
  const data = loaderData;
  const [params, setParams] = useSearchParams();
  const raw = params.get("tab");
  const tab: Tab = TABS.some(([k]) => k === raw) ? (raw as Tab) : "upcoming";
  const writeNowFetcher = useFetcher<SiteAction>({ key: `write-now-${data.site.id}` });
  const awaiting = data.upcoming.filter((u) => u.status === "awaiting_approval").length;
  const ad = actionData as SiteAction | undefined;
  const writing = writeNowFetcher.state !== "idle";

  return (
    <div className="grid gap-6">
      <PageHeader
        className="pb-0"
        title={data.site.blogTitle}
        description={data.site.niche ? `${data.site.domain} · ${data.site.niche}` : data.site.domain}
        actions={
          <>
            <Button asChild variant="outline">
              <Link to={`/dashboard/sites/${data.site.id}/analytics`}>Analytics</Link>
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline">
                  Blog settings
                  <ChevronDownIcon strokeWidth={1.5} className="text-muted-foreground" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem asChild>
                  <Link to={`/dashboard/sites/${data.site.id}/appearance`}>Appearance</Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link to={`/dashboard/sites/${data.site.id}/domains`}>Domains</Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link to={`/dashboard/sites/${data.site.id}/integrations`}>Integrations and API</Link>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <writeNowFetcher.Form method="post">
              <input type="hidden" name="intent" value="write-now" />
              <Button type="submit" disabled={writing}>
                {writing ? <Spinner /> : null}
                Write a post now
              </Button>
            </writeNowFetcher.Form>
          </>
        }
      />
      {writeNowFetcher.data && writeNowFetcher.state === "idle" ? <ActionNote data={writeNowFetcher.data} /> : null}

      <Tabs value={tab} onValueChange={(v) => setParams(v === "upcoming" ? {} : { tab: v }, { preventScrollReset: true })} className="gap-6">
        <div className="overflow-x-auto border-b border-border">
          <TabsList variant="line" aria-label="Site sections" className="h-10">
            {TABS.map(([key, label]) => (
              <TabsTrigger key={key} value={key} className="px-2">
                {label}
                {key === "upcoming" && awaiting ? (
                  <span className="text-muted-foreground tabular-nums" aria-label={`${awaiting} need approval`}>
                    {awaiting}
                  </span>
                ) : null}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        <TabsContent value="upcoming">
          <UpcomingTab data={data} />
        </TabsContent>
        <TabsContent value="published">
          <PublishedTab data={data} />
        </TabsContent>
        <TabsContent value="topics">
          <TopicsTab data={data} />
        </TabsContent>
        <TabsContent value="schedule">
          <ScheduleTab data={data} actionData={ad} />
        </TabsContent>
        <TabsContent value="blog">
          <BlogTab data={data} actionData={ad} />
        </TabsContent>
      </Tabs>

      {actionError(ad) && ad && !["save-schedule", "save-blog", "delete-site"].includes(ad.intent) ? <Notice kind="error">{actionError(ad)}</Notice> : null}
    </div>
  );
}
