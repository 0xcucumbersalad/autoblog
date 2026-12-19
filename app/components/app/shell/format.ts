// Formatting and status helpers for the dashboard screens (replaces the old components/dashboard/ui.tsx helpers).
import type { StatusTone } from "../primitives";

const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/** Deterministic on server and client because the timezone is explicit. */
export function formatDateTime(ms: number | null | undefined, timeZone = "UTC"): string {
  if (ms == null) return "—";
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(ms);
  } catch {
    return new Date(ms).toISOString().slice(0, 16).replace("T", " ");
  }
}

export function formatDate(ms: number | null | undefined, timeZone = "UTC"): string {
  if (ms == null) return "—";
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric", year: "numeric" }).format(ms);
  } catch {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

export function describeSchedule(s: { days: number[]; time: string; timezone: string } | null | undefined): string {
  if (!s || s.days.length === 0) return "No schedule";
  const days = s.days.map((d) => DAY_SHORT[d]).join(", ");
  return `${days} at ${s.time} (${s.timezone.replace(/_/g, " ")})`;
}

const STATUS: Record<string, [string, StatusTone]> = {
  planned: ["Planned", "neutral"],
  drafting: ["Writing", "active"],
  awaiting_approval: ["Needs approval", "attention"],
  scheduled: ["Scheduled", "neutral"],
  published: ["Published", "neutral"],
  missed: ["Missed", "error"],
  failed: ["Failed", "error"],
  draft: ["Draft", "neutral"],
};

/** Label + tone for a slot or post status, for StatusText. */
export function statusInfo(status: string): { label: string; tone: StatusTone } {
  const [label, tone] = STATUS[status] ?? [status.charAt(0).toUpperCase() + status.slice(1).replace(/_/g, " "), "neutral"];
  return { label, tone };
}

/** Reads `{ error }` out of action data from any of our actions. */
export function actionError(data: unknown): string | null {
  if (data && typeof data === "object" && "error" in data && typeof (data as { error: unknown }).error === "string") return (data as { error: string }).error;
  return null;
}
