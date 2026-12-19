// Owner: admin agent. Presentational pieces for the admin panel, built on shadcn/ui.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Form, useNavigation } from "react-router";
import { ExternalLink } from "lucide-react";
import { StatusText, type StatusTone } from "~/components/app/primitives";
import { Alert, AlertDescription } from "~/components/ui/alert";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { Button } from "~/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader } from "~/components/ui/empty";
import { cn } from "~/lib/utils";

/** Fixed UTC formatting so server and client render the same text. */
export function fmtDate(ms: number | null | undefined): string {
  if (ms == null) return "—";
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }).format(ms);
}

export function fmtDateTime(ms: number | null | undefined): string {
  if (ms == null) return "—";
  return `${new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(ms)} UTC`;
}

export const fmtNum = (n: number) => new Intl.NumberFormat("en-US").format(n);
export const fmtUsd = (n: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);

const LABEL: Record<string, string> = {
  awaiting_approval: "Needs approval",
};

const TONE: Record<string, StatusTone> = {
  failed: "error",
  missed: "error",
  error: "error",
  awaiting_approval: "attention",
  pending: "attention",
  active: "active",
  published: "active",
  scheduled: "active",
};

function sentence(k: string) {
  const s = k.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Site / slot / domain status as quiet text. Failed and missed read as errors. */
export function Status({ k }: { k: string }) {
  return <StatusText tone={TONE[k] ?? "neutral"}>{LABEL[k] ?? sentence(k)}</StatusText>;
}

/** Small muted id text, optionally linking out. */
export function IdText({ children, href, className }: { children: ReactNode; href?: string; className?: string }) {
  if (!href) return <span className={cn("text-xs text-muted-foreground break-all", className)}>{children}</span>;
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer noopener"
      className={cn("inline-flex items-center gap-1 text-xs text-muted-foreground break-all hover:text-foreground hover:underline underline-offset-4", className)}
    >
      {children}
      <ExternalLink className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.5} aria-hidden="true" />
    </a>
  );
}

export function EmptyRow({ children }: { children: ReactNode }) {
  return (
    <Empty className="py-8">
      <EmptyHeader>
        <EmptyDescription>{children}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

export function Note({ kind, children }: { kind: "ok" | "error" | "warn"; children: ReactNode }) {
  return (
    <Alert variant={kind === "error" ? "destructive" : "default"} role={kind === "error" ? "alert" : "status"}>
      <AlertDescription className={kind === "ok" ? "text-foreground" : undefined}>{children}</AlertDescription>
    </Alert>
  );
}

/** Hidden inputs for one admin intent. `fields` become hidden inputs. */
export function ActionForm({ intent, fields, children, className }: { intent: string; fields: Record<string, string>; children: ReactNode; className?: string }) {
  return (
    <Form method="post" className={className ?? "flex flex-wrap items-center gap-2"} preventScrollReset>
      <input type="hidden" name="intent" value={intent} />
      {Object.entries(fields).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      {children}
    </Form>
  );
}

export function useBusy(intent: string, key: string) {
  const nav = useNavigation();
  const f = nav.formData;
  return nav.state !== "idle" && f?.get("intent") === intent && (f.get("siteId") ?? f.get("slotId") ?? f.get("orgId")) === key;
}

const keyOf = (fields: Record<string, string>) => fields.siteId ?? fields.slotId ?? fields.orgId ?? "";

/** Plain one-click action. */
export function ActionButton({
  intent,
  fields,
  label,
  variant = "outline",
  size = "sm",
}: {
  intent: string;
  fields: Record<string, string>;
  label: string;
  variant?: "outline" | "ghost" | "default";
  size?: "sm" | "default" | "xs";
}) {
  const busy = useBusy(intent, keyOf(fields));
  return (
    <ActionForm intent={intent} fields={fields}>
      <Button type="submit" variant={variant} size={size} disabled={busy}>
        {busy ? "Working…" : label}
      </Button>
    </ActionForm>
  );
}

/**
 * Controlled confirmation dialog that posts one admin intent. The form lives inside the dialog
 * (portal), so everything it submits must be in `fields`. Closes once the submission settles.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  intent,
  fields,
  title,
  description,
  confirmLabel,
  destructive = false,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  intent: string;
  fields: Record<string, string>;
  title: ReactNode;
  description?: ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  children?: ReactNode;
}) {
  const busy = useBusy(intent, keyOf(fields));
  const wasBusy = useRef(false);
  useEffect(() => {
    if (wasBusy.current && !busy) onOpenChange(false);
    wasBusy.current = busy;
  }, [busy, onOpenChange]);
  return (
    <AlertDialog open={open} onOpenChange={(o) => (busy ? undefined : onOpenChange(o))}>
      <AlertDialogContent>
        <ActionForm intent={intent} fields={fields} className="grid gap-4">
          <AlertDialogHeader>
            <AlertDialogTitle>{title}</AlertDialogTitle>
            {description ? <AlertDialogDescription>{description}</AlertDialogDescription> : null}
          </AlertDialogHeader>
          {children}
          <AlertDialogFooter>
            <AlertDialogCancel type="button" disabled={busy}>
              Cancel
            </AlertDialogCancel>
            <Button type="submit" variant={destructive ? "destructive" : "default"} disabled={busy} autoFocus>
              {busy ? "Working…" : confirmLabel}
            </Button>
          </AlertDialogFooter>
        </ActionForm>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Trigger button + confirmation dialog, for actions that live outside a menu. */
export function ConfirmAction({
  label,
  variant = "outline",
  size = "sm",
  disabled,
  ...dialog
}: Omit<Parameters<typeof ConfirmDialog>[0], "open" | "onOpenChange"> & {
  label: string;
  variant?: "outline" | "ghost" | "default" | "destructive";
  size?: "sm" | "default";
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button type="button" variant={variant} size={size} disabled={disabled} onClick={() => setOpen(true)}>
        {label}
      </Button>
      <ConfirmDialog open={open} onOpenChange={setOpen} {...dialog} />
    </>
  );
}
