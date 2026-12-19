// Owner: integrations-ui agent. "API keys" section: list, create (reveal once), revoke.
import { useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { useFetcher } from "react-router";
import type { ApiKeyView } from "../../../server/integrations/keys";
import { Section } from "~/components/app/primitives";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { Textarea } from "~/components/ui/textarea";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "~/components/ui/field";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "~/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "~/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "~/components/ui/dropdown-menu";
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
import { RevealDialog, ResultAlert, formatDate, relativeTime, useOnResult, type IntegrationActionData, type RevealedSecret } from "./shared";

const MAX_KEYS = 10;

function CreateKeyDialog({ disabled, onCreated }: { disabled: boolean; onCreated: (reveal: RevealedSecret) => void }) {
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
        <Button type="button" disabled={disabled}>
          Create key
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <fetcher.Form method="post" className="grid gap-4">
          <input type="hidden" name="intent" value="create-key" />
          <DialogHeader>
            <DialogTitle>Create API key</DialogTitle>
            <DialogDescription>Keys only read posts that are already public on your blog.</DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="key-name">Name</FieldLabel>
              <Input id="key-name" name="name" required maxLength={60} placeholder="Main website" autoComplete="off" />
            </Field>
            <Field>
              <FieldLabel htmlFor="key-origins">Allowed sites (optional)</FieldLabel>
              <Textarea id="key-origins" name="allowedOrigins" rows={3} placeholder={"https://yoursite.com\nhttps://www.yoursite.com"} spellCheck={false} />
              <FieldDescription>One per line, up to 10. Leave empty to allow any site. Use http://localhost:3000 for local testing.</FieldDescription>
            </Field>
          </FieldGroup>
          {error ? (
            <Alert variant="destructive" role="alert">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}
          <DialogFooter>
            <Button type="submit" disabled={busy}>
              {busy ? "Creating…" : "Create key"}
            </Button>
          </DialogFooter>
        </fetcher.Form>
      </DialogContent>
    </Dialog>
  );
}

function KeyRow({ k, onRevoke, revoking }: { k: ApiKeyView; onRevoke: (k: ApiKeyView) => void; revoking: boolean }) {
  return (
    <TableRow className="hover:bg-transparent">
      <TableCell className="px-3 font-medium">{k.name}</TableCell>
      <TableCell className="px-3 text-muted-foreground">{k.prefix}…</TableCell>
      <TableCell className="max-w-64 px-3 whitespace-normal text-muted-foreground">
        {k.allowedOrigins.length ? <span className="break-all">{k.allowedOrigins.map((o) => o.replace(/^https:\/\//, "")).join(", ")}</span> : "Any site"}
      </TableCell>
      <TableCell className="px-3 text-muted-foreground">
        <span suppressHydrationWarning>{k.lastUsedAt ? relativeTime(k.lastUsedAt) : "Never"}</span>
      </TableCell>
      <TableCell className="px-3 text-muted-foreground">{formatDate(k.createdAt)}</TableCell>
      <TableCell className="w-10 px-3 text-right">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={`Actions for ${k.name}`} disabled={revoking}>
              <MoreHorizontal className="size-4 text-muted-foreground" strokeWidth={1.5} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem variant="destructive" onSelect={() => onRevoke(k)}>
              Revoke
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </TableCell>
    </TableRow>
  );
}

export function ApiKeysSection({ keys, onKeyCreated }: { keys: ApiKeyView[]; onKeyCreated: (id: string, key: string) => void }) {
  const fetcher = useFetcher<IntegrationActionData>();
  const [reveal, setReveal] = useState<RevealedSecret | null>(null);
  const [confirm, setConfirm] = useState<ApiKeyView | null>(null);
  const [result, setResult] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const revokingId = fetcher.state !== "idle" ? String(fetcher.formData?.get("id") ?? "") : null;

  useOnResult(fetcher.data, (d) => setResult(d.ok ? { kind: "ok", text: d.message ?? "Done." } : { kind: "error", text: d.error }));

  const atLimit = keys.length >= MAX_KEYS;

  return (
    <Section
      title="API keys"
      description={atLimit ? `You have ${MAX_KEYS} active keys, the most a site can have. Revoke one to create another.` : "Each key reads this site's published posts. Revoke a key any time."}
      actions={
        <CreateKeyDialog
          disabled={atLimit}
          onCreated={(r) => {
            setResult(null);
            setReveal(r);
            onKeyCreated(r.id, r.value);
          }}
        />
      }
    >
      <ResultAlert result={result} />
      {keys.length === 0 ? (
        <Empty className="rounded-lg border">
          <EmptyHeader>
            <EmptyTitle>No API keys yet</EmptyTitle>
            <EmptyDescription>Create a key to embed your posts on your site or pull them into your CMS.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <Table className="min-w-[640px]">
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="px-3 text-muted-foreground">Name</TableHead>
                <TableHead className="px-3 text-muted-foreground">Key</TableHead>
                <TableHead className="px-3 text-muted-foreground">Allowed sites</TableHead>
                <TableHead className="px-3 text-muted-foreground">Last used</TableHead>
                <TableHead className="px-3 text-muted-foreground">Created</TableHead>
                <TableHead className="px-3">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {keys.map((k) => (
                <KeyRow key={k.id} k={k} onRevoke={setConfirm} revoking={revokingId === k.id} />
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <AlertDialog open={confirm !== null} onOpenChange={(o) => (o ? null : setConfirm(null))}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revoke {confirm?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Embeds, plugins and scripts using this key stop loading posts right away. This can't be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <fetcher.Form method="post" onSubmit={() => setConfirm(null)}>
              <input type="hidden" name="intent" value="revoke-key" />
              <input type="hidden" name="id" value={confirm?.id ?? ""} />
              <Button type="submit" variant="destructive" className="w-full sm:w-auto">
                Revoke key
              </Button>
            </fetcher.Form>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <RevealDialog reveal={reveal} onClose={() => setReveal(null)} />
    </Section>
  );
}
