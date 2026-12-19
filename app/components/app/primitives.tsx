import type { ReactNode } from "react";
import { cn } from "~/lib/utils";

/**
 * Shared product-UI primitives (dashboard, onboarding, admin). Built on the shadcn theme in app/app.css.
 * Direction: quiet neutral chrome, one ink accent (primary), Instrument Sans, sizes on a 4px grid,
 * sentence case, no pills or dots for status, no uppercase tracked labels.
 */

/** Page title row: title on the left, at most one primary and one secondary action on the right. */
export function PageHeader({ title, description, actions, className }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-end justify-between gap-4 pb-6", className)}>
      <div className="grid gap-1">
        <h1 className="text-2xl font-medium tracking-tight text-foreground">{title}</h1>
        {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

/** Section inside a page: small title, optional description, content. */
export function Section({ title, description, actions, children, className }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("grid gap-4", className)}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-1">
          <h2 className="text-base font-medium text-foreground">{title}</h2>
          {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
        </div>
        {actions}
      </div>
      {children}
    </section>
  );
}

export type StatusTone = "neutral" | "active" | "attention" | "error";

/**
 * Status as quiet text. No pill, no dot. Only errors get colour; "attention" (e.g. awaiting approval)
 * uses the primary text colour and weight so it reads first; everything else is muted.
 */
export function StatusText({ tone = "neutral", children, className }: { tone?: StatusTone; children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "text-sm whitespace-nowrap",
        tone === "neutral" && "text-muted-foreground",
        tone === "active" && "text-foreground",
        tone === "attention" && "font-medium text-foreground",
        tone === "error" && "font-medium text-destructive",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Label + value pair for detail panels. */
export function Field({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="grid gap-1">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-sm text-foreground">{children}</span>
    </div>
  );
}

/** Big number for stat cards: label, figure, optional comparison line. */
export function Stat({ label, value, note }: { label: ReactNode; value: ReactNode; note?: ReactNode }) {
  return (
    <div className="grid gap-1">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-3xl font-medium tracking-tight tabular-nums text-foreground">{value}</span>
      {note ? <span className="text-sm text-muted-foreground">{note}</span> : null}
    </div>
  );
}
