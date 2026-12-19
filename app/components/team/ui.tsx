// Owner: team-account agent. Small pieces shared by the team, account and settings pages.
import { useRef, useState, type ReactNode } from "react";
import { Check, Copy, Loader2 } from "lucide-react";
import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "~/components/ui/alert-dialog";
import { cn } from "~/lib/utils";

export type FetcherResult = { ok: boolean; intent: string; error?: string; link?: string; name?: string };

export function errorOf(f: { data?: FetcherResult; state: string }): string | null {
  return f.state === "idle" && f.data && !f.data.ok ? (f.data.error ?? "Something went wrong") : null;
}

export function okOf(f: { data?: FetcherResult; state: string }, intent: string): boolean {
  return f.state === "idle" && Boolean(f.data?.ok) && f.data?.intent === intent;
}

export function formatDate(ms: number | null | undefined, timeZone = "UTC"): string {
  if (ms == null) return "—";
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric", year: "numeric" }).format(ms);
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

/** Inline spinner for busy buttons. */
export function Spinner({ className }: { className?: string }) {
  return <Loader2 aria-hidden="true" strokeWidth={1.5} className={cn("size-4 animate-spin", className)} />;
}

/** Quiet inline error line under a form or row. */
export function ErrorText({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p role="alert" className={cn("text-sm text-destructive", className)}>
      {children}
    </p>
  );
}

/** Read-only link field with a copy button. Falls back to selecting the text if the clipboard is blocked. */
export function CopyLink({ value, label = "Invite link" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      inputRef.current?.select();
    }
  }
  return (
    <div className="flex w-full gap-2">
      <Input ref={inputRef} className="min-w-0 flex-1" readOnly value={value} aria-label={label} onFocus={(e) => e.currentTarget.select()} />
      <Button type="button" variant="outline" onClick={copy}>
        {copied ? <Check strokeWidth={1.5} className="text-muted-foreground" /> : <Copy strokeWidth={1.5} className="text-muted-foreground" />}
        {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  );
}

/** Controlled destructive confirmation (no window.confirm). Confirm closes the dialog and runs `onConfirm`. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  confirmLabel: ReactNode;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {description ? <AlertDialogDescription>{description}</AlertDialogDescription> : null}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onConfirm}>
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
