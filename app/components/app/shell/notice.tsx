import type { ReactNode } from "react";
import { CircleAlertIcon, CircleCheckIcon, InfoIcon, LoaderCircleIcon } from "lucide-react";
import { Alert, AlertDescription } from "~/components/ui/alert";
import { cn } from "~/lib/utils";

/** Inline message for action results. Neutral chrome; only errors are coloured. */
export function Notice({ kind = "info", children, className }: { kind?: "info" | "error" | "ok"; children: ReactNode; className?: string }) {
  const Icon = kind === "error" ? CircleAlertIcon : kind === "ok" ? CircleCheckIcon : InfoIcon;
  return (
    <Alert variant={kind === "error" ? "destructive" : "default"} role={kind === "error" ? "alert" : "status"} className={className}>
      <Icon strokeWidth={1.5} />
      <AlertDescription className={cn(kind !== "error" && "text-foreground")}>{children}</AlertDescription>
    </Alert>
  );
}

export function Spinner({ className }: { className?: string }) {
  return <LoaderCircleIcon aria-hidden="true" strokeWidth={1.5} className={cn("size-4 animate-spin", className)} />;
}

/** Typography for rendered post HTML (sanitized on the server). Theme tokens only. */
export const proseClass = cn(
  "text-[15px] leading-7 text-foreground [overflow-wrap:anywhere]",
  "[&_h1]:mt-0 [&_h1]:mb-4 [&_h1]:text-2xl [&_h1]:leading-tight [&_h1]:font-semibold",
  "[&_h2]:mt-8 [&_h2]:mb-2 [&_h2]:text-xl [&_h2]:leading-snug [&_h2]:font-semibold",
  "[&_h3]:mt-6 [&_h3]:mb-2 [&_h3]:text-base [&_h3]:font-semibold",
  "[&_p]:mb-4 [&_ul]:mb-4 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:mb-4 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:mb-1",
  "[&_blockquote]:mb-4 [&_blockquote]:border-l-2 [&_blockquote]:border-border [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground",
  "[&_a]:underline [&_a]:underline-offset-4",
  "[&_code]:rounded-sm [&_code]:bg-muted [&_code]:px-1 [&_pre]:mb-4 [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-muted [&_pre]:p-3 [&_pre]:whitespace-pre-wrap",
  "[&_img]:h-auto [&_img]:max-w-full [&_img]:rounded-md",
  "[&_table]:mb-4 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-border [&_td]:px-2 [&_td]:py-1.5 [&_th]:border [&_th]:border-border [&_th]:px-2 [&_th]:py-1.5 [&_th]:text-left [&_th]:font-medium",
);
