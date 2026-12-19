// Owner: analytics agent. Ranked list with thin neutral magnitude bars (sources, countries).
import type { ReactNode } from "react";
import { formatCount } from "./format";

export interface BarItem {
  key: string;
  label: ReactNode;
  sub?: ReactNode;
  value: number;
}

export function BarList({ items, total, empty }: { items: BarItem[]; total: number; empty: string }) {
  if (!items.length) return <p className="text-sm text-muted-foreground">{empty}</p>;
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ol className="grid gap-3">
      {items.map((item) => {
        const share = total > 0 ? Math.round((item.value / total) * 100) : 0;
        return (
          <li key={item.key} title={`${formatCount(item.value)} views (${share}%)`} className="grid gap-1">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate">
                <span className="text-foreground">{item.label}</span>
                {item.sub ? <span className="ml-2 text-muted-foreground">{item.sub}</span> : null}
              </span>
              <span className="shrink-0 tabular-nums">
                <span className="font-medium text-foreground">{formatCount(item.value)}</span>
                <span className="ml-2 inline-block w-10 text-right text-muted-foreground">{share}%</span>
              </span>
            </div>
            <div className="h-1 w-full overflow-hidden rounded-sm bg-muted" aria-hidden="true">
              <div className="h-full rounded-sm bg-foreground/20" style={{ width: `${Math.max(2, (item.value / max) * 100)}%` }} />
            </div>
          </li>
        );
      })}
    </ol>
  );
}
