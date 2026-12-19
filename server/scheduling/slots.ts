// Owner: scheduler-blog agent. Pure schedule -> UTC slot expansion (DST-safe, no deps).
import type { Schedule } from "../db/schema";

const DAY_MS = 86_400_000;
const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    formatters.set(timeZone, f);
  }
  return f;
}

interface LocalParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  second: number;
}

export function localParts(ms: number, timeZone: string): LocalParts {
  const out: Record<string, number> = {};
  for (const p of formatter(timeZone).formatToParts(new Date(ms))) {
    if (p.type !== "literal") out[p.type] = Number(p.value);
  }
  return {
    year: out.year!,
    month: out.month!,
    day: out.day!,
    hour: out.hour === 24 ? 0 : out.hour!,
    minute: out.minute!,
    second: out.second!,
  };
}

/** Offset (local - UTC) in ms of `timeZone` at instant `ms`. */
export function tzOffsetMs(ms: number, timeZone: string): number {
  const p = localParts(ms, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(ms / 1000) * 1000;
}

/**
 * Wall-clock time in `timeZone` -> UTC epoch ms.
 * Nonexistent times (spring-forward gap) shift forward by the gap; ambiguous times (fall-back) pick the later instant.
 */
export function zonedTimeToUtc(year: number, month: number, day: number, hour: number, minute: number, timeZone: string): number {
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  const off1 = tzOffsetMs(guess, timeZone);
  let t = guess - off1;
  const off2 = tzOffsetMs(t, timeZone);
  if (off2 !== off1) {
    t = guess - off2;
    const off3 = tzOffsetMs(t, timeZone);
    if (off3 !== off2) t = guess - Math.min(off2, off3); // inside a gap: move forward
  }
  return t;
}

export function parseTime(time: string): { hour: number; minute: number } {
  const m = /^(\d{1,2}):(\d{2})$/.exec(time?.trim() ?? "");
  if (!m) throw new Error(`Invalid schedule time "${time}"`);
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (hour > 23 || minute > 59) throw new Error(`Invalid schedule time "${time}"`);
  return { hour, minute };
}

export function isValidTimeZone(tz: string): boolean {
  try {
    formatter(tz);
    return true;
  } catch {
    return false;
  }
}

/**
 * Publish instants (UTC) for `schedule` strictly after `from` and no later than `from + horizonDays`.
 * Throws on an invalid time or timezone.
 */
export function nextSlotTimes(schedule: Schedule, from: Date, horizonDays: number): Date[] {
  const { hour, minute } = parseTime(schedule.time);
  const days = new Set((schedule.days ?? []).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6));
  if (days.size === 0 || horizonDays <= 0) return [];
  if (!isValidTimeZone(schedule.timezone)) throw new Error(`Invalid timezone "${schedule.timezone}"`);

  const start = from.getTime();
  const end = start + horizonDays * DAY_MS;
  const today = localParts(start, schedule.timezone);
  const out: Date[] = [];
  // Start one local day early and end one late so offsets near midnight never drop a slot; range filter below.
  for (let i = -1; i <= horizonDays + 1; i++) {
    const d = new Date(Date.UTC(today.year, today.month - 1, today.day + i));
    if (!days.has(d.getUTCDay())) continue;
    const t = zonedTimeToUtc(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), hour, minute, schedule.timezone);
    if (t > start && t <= end) out.push(new Date(t));
  }
  return out.sort((a, b) => a.getTime() - b.getTime());
}
