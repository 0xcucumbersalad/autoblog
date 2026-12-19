import { useEffect, useRef, useState } from "react";
import { ExternalLinkIcon } from "lucide-react";
import { useFetcher } from "react-router";
import { env } from "cloudflare:workers";
import type { Route } from "./+types/post";
import { requireAuth } from "../../../server/auth";
import { getDb } from "../../../server/db";
import { renderMarkdown } from "../../../server/markdown";
import { HttpError, actionFailure, approvePost, getOwnedPost, getPostSlot, rethrowAsResponse, unpublishPost, updatePost } from "../../../server/sites";
import { PageHeader, StatusText } from "~/components/app/primitives";
import { Notice, Spinner, proseClass } from "~/components/app/shell/notice";
import { formatDateTime, statusInfo } from "~/components/app/shell/format";
import { Button } from "~/components/ui/button";
import { Card, CardContent } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { Textarea } from "~/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "~/components/ui/tooltip";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "~/components/ui/alert-dialog";

export const meta: Route.MetaFunction = ({ loaderData }) => [{ title: `${loaderData?.post.title ?? "Post"} · AutoBlog` }];

export async function loader({ request, params }: Route.LoaderArgs) {
  const auth = await requireAuth(request, env);
  const db = getDb(env);
  try {
    const { post, site } = await getOwnedPost(db, auth.orgId, params.postId);
    if (site.id !== params.siteId) throw new HttpError(404, "Post not found");
    const slot = await getPostSlot(db, post);
    return {
      post: { id: post.id, title: post.title, description: post.description, markdown: post.markdown, html: post.html, slug: post.slug, status: post.status, publishedAt: post.publishedAt?.getTime() ?? null },
      slot: slot ? { status: slot.status, publishAt: slot.publishAt.getTime() } : null,
      site: { id: site.id, domain: site.domain, blogTitle: site.blogTitle, timezone: site.scheduleJson?.timezone ?? "UTC" },
      blogUrl: `https://${site.slug}.${env.BLOG_ROOT_DOMAIN}`,
    };
  } catch (e) {
    rethrowAsResponse(e);
  }
}

type PostAction = { ok: true; intent: string; html?: string; message?: string } | { ok: false; intent: string; error: string };

export async function action({ request, params }: Route.ActionArgs): Promise<PostAction> {
  const auth = await requireAuth(request, env);
  const db = getDb(env);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  try {
    // Ownership + route consistency check for every intent.
    const { site } = await getOwnedPost(db, auth.orgId, params.postId);
    if (site.id !== params.siteId) throw new HttpError(404, "Post not found");
    switch (intent) {
      case "preview": {
        const md = String(form.get("markdown") ?? "").slice(0, 200_000);
        return { ok: true, intent, html: renderMarkdown(md) };
      }
      case "save": {
        const post = await updatePost(env, db, auth.orgId, params.postId, {
          title: form.get("title"),
          description: form.get("description") ?? "",
          markdown: form.get("markdown"),
        });
        return { ok: true, intent, html: post.html, message: post.status === "published" ? "Saved. The live post is updated." : "Saved." };
      }
      case "approve":
        await approvePost(env, db, auth.orgId, params.postId);
        return { ok: true, intent, message: "Approved. It will publish on schedule." };
      case "unpublish":
        await unpublishPost(env, db, auth.orgId, params.postId);
        return { ok: true, intent, message: "Unpublished. The post is back in drafts." };
      default:
        return { ok: false, intent, error: "Unknown action" };
    }
  } catch (e) {
    return { ok: false, intent, error: actionFailure(e).error };
  }
}

export default function PostEditor({ loaderData }: Route.ComponentProps) {
  const { post, slot, site, blogUrl } = loaderData;
  const save = useFetcher<PostAction>();
  const preview = useFetcher<PostAction>();
  const [markdown, setMarkdown] = useState(post.markdown);
  const [description, setDescription] = useState(post.description);
  const [dirty, setDirty] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewSubmit = preview.submit;

  // Server-rendered (sanitized) preview, debounced.
  useEffect(() => {
    if (markdown === post.markdown) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void previewSubmit({ intent: "preview", markdown }, { method: "post" });
    }, 450);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [markdown, post.markdown, previewSubmit]);

  useEffect(() => {
    if (save.state === "idle" && save.data?.ok && save.data.intent === "save") setDirty(false);
  }, [save.state, save.data]);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const previewHtml = (preview.data?.ok && preview.data.html) || (save.data?.ok && save.data.html) || post.html;
  const busyIntent = save.state !== "idle" ? save.formData?.get("intent") : null;
  const canApprove = slot?.status === "awaiting_approval";
  const result = save.state === "idle" ? save.data : undefined;

  const shownStatus = statusInfo(slot && post.status !== "published" ? slot.status : post.status);
  const when =
    post.status === "published"
      ? `Live since ${formatDateTime(post.publishedAt, site.timezone)}`
      : slot
        ? `Publishes ${formatDateTime(slot.publishAt, site.timezone)}`
        : null;

  const approveButton = (
    <Button type="submit" name="intent" value="approve" formNoValidate variant="outline" disabled={!!busyIntent || dirty}>
      {busyIntent === "approve" ? <Spinner /> : null}
      Approve
    </Button>
  );

  return (
    <save.Form method="post" className="grid gap-6" onChange={() => setDirty(true)}>
      <PageHeader
        className="pb-0"
        title={<span className="line-clamp-2">{post.title}</span>}
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <StatusText tone={shownStatus.tone}>{shownStatus.label}</StatusText>
            {when ? (
              <>
                <span aria-hidden="true">·</span>
                <span>{when}</span>
              </>
            ) : null}
          </span>
        }
        actions={
          <>
            {post.status === "published" ? (
              <>
                <Button asChild variant="ghost">
                  <a href={`${blogUrl}/${post.slug}`} target="_blank" rel="noreferrer">
                    View live
                    <ExternalLinkIcon strokeWidth={1.5} className="text-muted-foreground" />
                  </a>
                </Button>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button type="button" variant="outline" disabled={!!busyIntent}>
                      {busyIntent === "unpublish" ? <Spinner /> : null}
                      Unpublish
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Unpublish this post?</AlertDialogTitle>
                      <AlertDialogDescription>It comes off {site.domain}'s blog and goes back to drafts. You can publish it again later.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction variant="destructive" onClick={() => void save.submit({ intent: "unpublish" }, { method: "post" })}>
                        Unpublish
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </>
            ) : null}
            {canApprove ? (
              dirty ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span tabIndex={0}>{approveButton}</span>
                  </TooltipTrigger>
                  <TooltipContent>Save your changes first</TooltipContent>
                </Tooltip>
              ) : (
                approveButton
              )
            ) : null}
            <Button type="submit" name="intent" value="save" disabled={!!busyIntent}>
              {busyIntent === "save" ? <Spinner /> : null}
              Save
            </Button>
          </>
        }
      />

      {result ? result.ok ? result.message ? <Notice kind="ok">{result.message}</Notice> : null : <Notice kind="error">{result.error}</Notice> : null}
      {dirty && canApprove ? <p className="text-sm text-muted-foreground">Save your changes before approving</p> : null}

      <Card>
        <CardContent className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="post-title">Title</Label>
            <Input id="post-title" className="h-10 text-base font-medium" name="title" defaultValue={post.title} required maxLength={200} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="post-description">Meta description</Label>
            <Textarea id="post-description" name="description" rows={2} maxLength={320} value={description} onChange={(e) => setDescription(e.target.value)} />
            <span className="text-sm text-muted-foreground tabular-nums">{description.length} / 160 recommended for search results</span>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="grid content-start gap-2">
          <Label htmlFor="post-markdown">Post (Markdown)</Label>
          <Textarea id="post-markdown" className="min-h-[560px] text-sm leading-6" name="markdown" value={markdown} onChange={(e) => setMarkdown(e.target.value)} required spellCheck />
        </div>
        <div className="grid content-start gap-2">
          <span className="flex h-5 items-center gap-2 text-sm font-medium text-foreground">
            Preview {preview.state !== "idle" ? <Spinner className="text-muted-foreground" /> : null}
          </span>
          <Card className="min-h-[560px]">
            <CardContent className={`${proseClass} overflow-auto`}>
              <h1>{post.title}</h1>
              {/* HTML comes from the server-side sanitizer (server/markdown.ts), never from the client. */}
              <div dangerouslySetInnerHTML={{ __html: previewHtml }} />
            </CardContent>
          </Card>
        </div>
      </div>
    </save.Form>
  );
}
