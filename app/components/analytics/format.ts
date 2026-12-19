// Owner: analytics agent. Display helpers (pure; safe on server and client).

const intFmt = new Intl.NumberFormat("en-US");
const compactFmt = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

export function formatCount(n: number): string {
  return Math.abs(n) >= 10_000 ? compactFmt.format(n) : intFmt.format(Math.round(n));
}

export function formatAvg(n: number): string {
  if (n === 0) return "0";
  return n >= 100 ? intFmt.format(Math.round(n)) : n.toFixed(1).replace(/\.0$/, "");
}

/** Percent change, or null when there is no baseline to compare with. */
export function pctChange(cur: number, prev: number): number | null {
  if (prev <= 0) return null;
  return ((cur - prev) / prev) * 100;
}

const dayFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const dayLongFmt = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

export const formatDay = (day: string) => dayFmt.format(new Date(`${day}T00:00:00Z`));
export const formatDayLong = (day: string) => dayLongFmt.format(new Date(`${day}T00:00:00Z`));

const SOURCE_NAMES: Record<string, string> = {
  google: "Google",
  bing: "Bing",
  duckduckgo: "DuckDuckGo",
  yahoo: "Yahoo",
  ecosia: "Ecosia",
  baidu: "Baidu",
  yandex: "Yandex",
  chatgpt: "ChatGPT",
  perplexity: "Perplexity",
  claude: "Claude",
  gemini: "Gemini",
  copilot: "Copilot",
  x: "X (Twitter)",
  facebook: "Facebook",
  linkedin: "LinkedIn",
  reddit: "Reddit",
  hackernews: "Hacker News",
};
const SOURCE_KIND: Record<string, string> = { search: "Search", ai: "AI assistant", social: "Social" };

/** "search:google" -> { name: "Google", kind: "Search" }; "direct" -> "Direct / unknown". */
export function describeSource(source: string): { name: string; kind: string | null } {
  if (source === "direct") return { name: "Direct or unknown", kind: null };
  const m = /^(search|ai|social):(.+)$/.exec(source);
  if (m) return { name: SOURCE_NAMES[m[2]!] ?? m[2]!, kind: SOURCE_KIND[m[1]!] ?? null };
  return { name: source, kind: "Link" };
}

let regionNames: Intl.DisplayNames | null | undefined;
export function countryName(code: string): string {
  if (code === "XX") return "Unknown";
  if (code === "T1") return "Anonymous network";
  if (regionNames === undefined) {
    try {
      regionNames = new Intl.DisplayNames(["en"], { type: "region" });
    } catch {
      regionNames = null;
    }
  }
  try {
    return regionNames?.of(code) ?? code;
  } catch {
    return code;
  }
}

/** Regional-indicator flag emoji for an ISO 3166 alpha-2 code ("" when not a real code). */
export function countryFlag(code: string): string {
  if (!/^[A-Z]{2}$/.test(code) || code === "XX") return "";
  return String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

/** Clean y-axis ticks: 0..niceMax in 3-5 steps of 1/2/5 x 10^n. */
export function niceTicks(max: number, target = 4): number[] {
  if (max <= 0) return [0, 1, 2, 3, 4];
  const raw = max / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? 10 * mag;
  const stepInt = Math.max(1, step);
  const ticks: number[] = [];
  for (let v = 0; v < max + stepInt; v += stepInt) {
    ticks.push(v);
    if (v >= max) break;
  }
  return ticks;
}
