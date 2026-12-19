// Owner: integrations-ui agent. "Webhooks" section: list, create (secret shown once), test, rotate, pause/resume, delete.
import { useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { useFetcher } from "react-router";
import type { WebhookView } from "../../../server/integrations/webhooks";
import type { WebhookEvent } from "../../../server/db/schema";
import { Section, StatusText } from "~/components/app/primitives";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Checkbox } from "~/components/ui/checkbox";
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "~/components/ui/field";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "~/components/ui/tooltip";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "~/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "~/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "~/components/ui/empty";
import { RevealDialog, ResultAlert, relativeTime, useOnResult, type IntegrationActionData, type RevealedSecret } from "./shared";

const MAX_WEBHOOKS = 5;

const EVENTS: { id: WebhookEvent; label: string; hint: string }[] = [
  { id: "post.published", label: "Post published", hint: "A new post goes live" },
  { id: "post.updated", label: "Post updated", hint: "You edit a live post" },
  { id: "post.unpublished", label: "Post unpublished", hint: "A post is taken down" },
];

const EVENT_WORD: Record<WebhookEvent, string> = { "post.published": "published", "post.updated": "updated", "post.unpublished": "unpublished" };

function eventsText(events: WebhookEvent[]): string {
  const words = events.map((e) => EVENT_WORD[e]);
  const s = words.join(", ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function DeliveryStatus({ w }: { w: WebhookView }) {
  if (!w.active) return <StatusText>Paused</StatusText>;
  if (w.lastStatus === null) return <StatusText>Never delivered</StatusText>;
  const when = w.lastDeliveredAt ? relativeTime(w.lastDeliveredAt) : null;
  if (w.lastStatus >= 200 && w.lastStatus < 300) {
    return (
      <StatusText>
        <span suppressHydrationWarning>Delivered{when ? ` ${when}` : ""}</span>
      </StatusText>
    );
  }
  const detail = w.lastError ?? (w.lastStatus ? `Your endpoint responded with ${w.lastStatus}.` : "We couldn't reach your endpoint.");
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" className="cursor-default rounded-sm text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
          <StatusText tone="error">Failed{w.lastStatus ? ` (${w.lastStatus})` : ""}</StatusText>
        </button>
      </TooltipTrigger>
      <TooltipContent className="max-w-72">{detail}</TooltipContent>
    </Tooltip>
  );
}

function CreateWebhookDialog({ disabled, onCreated }: { disabled: boolean; onCreated: (r: RevealedSecret) => void }) {
  const [open, setOpen] = useState(false);
  const fetcher = useFetcher<IntegrationActionData>();
  const busy = fetcher.state !== "idle";
  const error = fetcher.data && !fetcher.data.ok ? fetcher.data.error : null;

  useOnResult(fetcher.data, (d) => {
    if (d.ok && d.reveal) {
      setOpen(false);
      onCreated(d.reveal);
    }
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button type="button" variant="outline" disabled={disabled}>
          Add webhook
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <fetcher.Form method="post" className="grid gap-4">
          <input type="hidden" name="intent" value="create-webhook" />
          <DialogHeader>
            <DialogTitle>Add webhook</DialogTitle>
            <DialogDescription>We send a signed POST request to this URL when posts change.</DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="webhook-url">Endpoint URL</FieldLabel>
              <Input id="webhook-url" name="url" type="url" required placeholder="https://yoursite.com/api/autoblog" autoComplete="off" spellCheck={false} />
              <FieldDescription>Must be a public https address.</FieldDescription>
            </Field>
            <FieldSet>
              <FieldLegend variant="label">Events</FieldLegend>
              <FieldGroup className="gap-3">
                {EVENTS.map((e) => (
                  <Field key={e.id} orientation="horizontal">
                    <Checkbox id={`event-${e.id}`} name="events" value={e.id} defaultChecked />
                    <FieldLabel htmlFor={`event-${e.id}`} className="font-normal">
                      {e.label}
                      <span className="text-muted-foreground">{e.hint}</span>
                    </FieldLabel>
                  </Field>
                ))}
              </FieldGroup>
            </FieldSet>
          </FieldGroup>
          {error ? (
            <Alert variant="destructive" role="alert">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          <DialogFooter>
            <Button type="submit" disabled={busy}>
              {busy ? "Adding…" : "Add webhook"}
            </Button>
          </DialogFooter>
        </fetcher.Form>
      </DialogContent>
    </Dialog>
  );
}

type Pending = { intent: string; id: string } | null;

function WebhookRow({ w, pending, submit, onDelete }: { w: WebhookView; pending: Pending; submit: (fields: Record<string, string>) => void; onDelete: (w: WebhookView) => void }) {
  const busy = pending?.id === w.id;
  const label = busy
    ? { "test-webhook": "Sending…", "rotate-secret": "Rotating…", "toggle-webhook": w.active ? "Pausing…" : "Resuming…", "delete-webhook": "Deleting…" }[pending!.intent]
    : null;
  return (
    <TableRow className="hover:bg-transparent">
      <TableCell className="max-w-80 px-3 whitespace-normal">
        <span className="break-all text-foreground">{w.url}</span>
      </TableCell>
      <TableCell className="px-3 text-muted-foreground">{eventsText(w.events)}</TableCell>
      <TableCell className="px-3">{label ? <StatusText>{label}</StatusText> : <DeliveryStatus w={w} />}</TableCell>
      <TableCell className="w-10 px-3 text-right">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={`Actions for ${w.url}`} disabled={busy}>
              <MoreHorizontal className="size-4 text-muted-foreground" strokeWidth={1.5} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => submit({ intent: "test-webhook", id: w.id })}>
              Send test event
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => submit({ intent: "rotate-secret", id: w.id })}>Rotate secret</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => submit({ intent: "toggle-webhook", id: w.id, active: String(!w.active) })}>{w.active ? "Pause" : "Resume"}</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => onDelete(w)}>
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </TableCell>
    </TableRow>
  );
}

export function WebhooksSection({ webhooks }: { webhooks: WebhookView[] }) {
  const fetcher = useFetcher<IntegrationActionData>();
  const [reveal, setReveal] = useState<RevealedSecret | null>(null);
  const [confirm, setConfirm] = useState<WebhookView | null>(null);
  const [result, setResult] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const pending: Pending = fetcher.state !== "idle" && fetcher.formData ? { intent: String(fetcher.formData.get("intent")), id: String(fetcher.formData.get("id")) } : null;

  useOnResult(fetcher.data, (d) => {
    if (d.ok && d.reveal) {
      setResult(null);
      setReveal(d.reveal);
      return;
    }
    setResult(d.ok ? { kind: "ok", text: d.message ?? "Done." } : { kind: "error", text: d.error });
  });

  const submit = (fields: Record<string, string>) => {
    setResult(null);
    fetcher.submit(fields, { method: "post" });
  };
  const atLimit = webhooks.length >= MAX_WEBHOOKS;

  return (
    <Section
      title="Webhooks"
      description={
        atLimit
          ? `You have ${MAX_WEBHOOKS} webhooks, the most a site can have. Delete one to add another.`
          : "Sync posts into your CMS. We notify your endpoint when a post is published, updated or unpublished."
      }
      actions={
        <CreateWebhookDialog
          disabled={atLimit}
          onCreated={(r) => {
            setResult(null);
            setReveal(r);
          }}
        />
      }
    >
      <ResultAlert result={result} />
      {webhooks.length === 0 ? (
        <Empty className="rounded-lg border">
          <EmptyHeader>
            <EmptyTitle>No webhooks yet</EmptyTitle>
            <EmptyDescription>Add an endpoint to get each new post as JSON the moment it goes live.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table className="min-w-[560px]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="px-3 text-muted-foreground">URL</TableHead>
                <TableHead className="px-3 text-muted-foreground">Events</TableHead>
                <TableHead className="px-3 text-muted-foreground">Last delivery</TableHead>
                <TableHead className="px-3">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {webhooks.map((w) => (
                <WebhookRow key={w.id} w={w} pending={pending} submit={submit} onDelete={setConfirm} />
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <AlertDialog open={confirm !== null} onOpenChange={(o) => (o ? null : setConfirm(null))}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this webhook?</AlertDialogTitle>
            <AlertDialogDescription>
              We stop sending events to <span className="break-all text-foreground">{confirm?.url}</span>. This can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              className="w-full sm:w-auto"
              onClick={() => {
                if (confirm) submit({ intent: "delete-webhook", id: confirm.id });
                setConfirm(null);
              }}
            >
              Delete webhook
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <RevealDialog reveal={reveal} onClose={() => setReveal(null)} />
    </Section>
  );
}
