// Owner: integrations-ui agent. Small pieces shared by the Integrations page sections.
import { useEffect, useRef, useState } from "react";
import { Check, Copy, TriangleAlert } from "lucide-react";
import type { IntegrationActionData, RevealedSecret } from "../../../server/integrations/actions";
import { Button } from "~/components/ui/button";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { Tooltip, TooltipContent, TooltipTrigger } from "~/components/ui/tooltip";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "~/components/ui/dialog";

export type { IntegrationActionData, RevealedSecret };

const ICON = "size-4 text-muted-foreground";

/** Copy to clipboard. Icon-only (with tooltip) unless `label` is given. */
export function CopyButton({ text, label, what = "value", variant = "outline" }: { text: string; label?: string; what?: string; variant?: "outline" | "default" }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard?.writeText(text).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      },
      () => {},
    );
  };
  const icon = copied ? <Check className={variant === "default" ? "size-4" : ICON} strokeWidth={1.5} /> : <Copy className={variant === "default" ? "size-4" : ICON} strokeWidth={1.5} />;
  if (label) {
    return (
      <Button type="button" variant={variant} size="sm" onClick={copy} aria-label={`Copy ${what}`}>
        {icon}
        {copied ? "Copied" : label}
      </Button>
    );
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button type="button" variant="ghost" size="icon-sm" onClick={copy} aria-label={`Copy ${what}`}>
          {icon}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{copied ? "Copied" : "Copy"}</TooltipContent>
    </Tooltip>
  );
}

/** Code sample: body font on a muted panel (no monospace, per the design rules). */
export function CodeBlock({ code, label, copyLabel = "Copy", what = "snippet" }: { code: string; label?: string; copyLabel?: string; what?: string }) {
  return (
    <div className="grid gap-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm text-muted-foreground">{label}</span>
        <CopyButton text={code} label={copyLabel} what={what} />
      </div>
      <pre className="overflow-x-auto whitespace-pre rounded-lg bg-muted p-4 font-sans text-sm leading-relaxed text-foreground">{code}</pre>
    </div>
  );
}

/** Shows a key or signing secret once, with copy and a warning. */
export function RevealDialog({ reveal, onClose }: { reveal: RevealedSecret | null; onClose: () => void }) {
  const isKey = reveal?.kind === "key";
  return (
    <Dialog open={reveal !== null} onOpenChange={(o) => (o ? null : onClose())}>
      <DialogContent className="sm:max-w-lg" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{isKey ? "Copy your API key" : "Copy your signing secret"}</DialogTitle>
          <DialogDescription>
            {isKey
              ? `This is the ${reveal?.label ?? ""} key. Use it in the embed snippet, a plugin, or the Content API.`
              : "Use it to verify the AutoBlog-Signature header on each delivery."}
          </DialogDescription>
        </DialogHeader>
        {reveal ? (
          <div className="grid gap-3">
            <div className="flex items-center gap-2 rounded-lg bg-muted p-3">
              <span className="min-w-0 flex-1 font-sans text-sm break-all text-foreground select-all">{reveal.value}</span>
              <CopyButton text={reveal.value} what={isKey ? "API key" : "signing secret"} />
            </div>
            <Alert>
              <TriangleAlert strokeWidth={1.5} />
              <AlertDescription>
                {isKey
                  ? "We won't show this key again. Store it somewhere safe. If you lose it, revoke it and create a new one."
                  : "We won't show this secret again. If you lose it, rotate the secret and update your endpoint."}
              </AlertDescription>
            </Alert>
          </div>
        ) : null}
        <DialogFooter>
          <Button type="button" onClick={onClose}>
            I've saved it
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Result banner for a section's last action. */
export function ResultAlert({ result }: { result: { kind: "ok" | "error"; text: string } | null }) {
  if (!result) return null;
  return (
    <Alert variant={result.kind === "error" ? "destructive" : "default"} role={result.kind === "error" ? "alert" : "status"}>
      <AlertDescription>{result.text}</AlertDescription>
    </Alert>
  );
}

/** Runs `fn` once per new fetcher result (fetcher.data keeps its value across renders). */
export function useOnResult(data: IntegrationActionData | undefined, fn: (d: IntegrationActionData) => void) {
  const seen = useRef<IntegrationActionData | undefined>(undefined);
  const cb = useRef(fn);
  cb.current = fn;
  useEffect(() => {
    if (data && data !== seen.current) {
      seen.current = data;
      cb.current(data);
    }
  }, [data]);
}

const RTF = typeof Intl !== "undefined" ? new Intl.RelativeTimeFormat("en", { numeric: "auto" }) : null;

/** "3 minutes ago", "yesterday". */
export function relativeTime(ms: number, now = Date.now()): string {
  const diff = (ms - now) / 1000;
  const abs = Math.abs(diff);
  const steps: [number, Intl.RelativeTimeFormatUnit][] = [
    [60, "second"],
    [3600, "minute"],
    [86400, "hour"],
    [86400 * 30, "day"],
    [86400 * 365, "month"],
  ];
  if (!RTF) return new Date(ms).toLocaleDateString();
  if (abs < 45) return "just now";
  let unitSeconds = 1;
  for (const [limit, unit] of steps) {
    if (abs < limit) return RTF.format(Math.round(diff / unitSeconds), unit);
    unitSeconds = limit;
  }
  return RTF.format(Math.round(diff / (86400 * 365)), "year");
}

export function formatDate(ms: number): string {
  return new Date(ms).toLocaleDateString("en", { year: "numeric", month: "short", day: "numeric" });
}
