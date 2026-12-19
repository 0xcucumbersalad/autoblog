// Owner: analytics agent. Single-series daily views area chart, hand-rolled SVG on theme tokens.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { formatCount, formatDay, formatDayLong, niceTicks } from "./format";

const SERIES = "var(--chart-1)";
const GRID = "var(--border)";
const AXIS_TEXT = "var(--muted-foreground)";
const SURFACE = "var(--card)";

const HEIGHT = 320;
const PAD = { top: 16, right: 16, bottom: 32, left: 48 };

export interface ViewsPoint {
  day: string;
  views: number;
  dailyVisitors: number;
}

export function ViewsChart({ data, label }: { data: ViewsPoint[]; label: string }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [active, setActive] = useState<number | null>(null);
  const titleId = useId();
  const gradId = useId();

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => setWidth(Math.max(280, Math.round(el.clientWidth)));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const n = data.length;
  const max = Math.max(0, ...data.map((d) => d.views));
  const ticks = niceTicks(max);
  const yMax = ticks[ticks.length - 1] || 1;
  const plotW = width - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (n <= 1 ? plotW / 2 : (i / (n - 1)) * plotW);
  const y = (v: number) => PAD.top + plotH - (v / yMax) * plotH;

  const line = data.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(d.views).toFixed(1)}`).join("");
  const area = n ? `${line}L${x(n - 1).toFixed(1)},${y(0)}L${x(0).toFixed(1)},${y(0)}Z` : "";

  // Labels that never collide: every k-th day, always including the last.
  const maxLabels = Math.max(2, Math.floor(plotW / 80));
  const every = Math.max(1, Math.ceil(n / maxLabels));
  const xLabels = data.map((_, i) => i).filter((i) => (n - 1 - i) % every === 0);

  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const rel = (e.clientX - rect.left) / rect.width;
    setActive(Math.max(0, Math.min(n - 1, Math.round(rel * (n - 1)))));
  };
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const d = e.key === "ArrowRight" ? 1 : -1;
      setActive((a) => Math.max(0, Math.min(n - 1, (a ?? (d > 0 ? -1 : n)) + d)));
    } else if (e.key === "Escape") setActive(null);
  };

  const a = active !== null ? data[active] : null;
  const tipLeft = active !== null ? x(active) : 0;
  const tipFlip = tipLeft > width - 180;

  return (
    <div ref={wrapRef} className="relative w-full" style={{ height: HEIGHT }}>
      <svg
        width={width}
        height={HEIGHT}
        role="img"
        aria-labelledby={titleId}
        tabIndex={0}
        onKeyDown={onKey}
        onBlur={() => setActive(null)}
        className="block rounded-md font-sans outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        style={{ touchAction: "pan-y" }}
      >
        <title id={titleId}>{label}. Use left and right arrow keys to read daily values.</title>
        <defs>
          <linearGradient id={gradId} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={SERIES} stopOpacity={0.16} />
            <stop offset="100%" stopColor={SERIES} stopOpacity={0.02} />
          </linearGradient>
        </defs>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} shapeRendering="crispEdges" />
            <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize={12} fill={AXIS_TEXT} className="tabular-nums">
              {formatCount(t)}
            </text>
          </g>
        ))}
        {xLabels.map((i) => (
          <text key={i} x={x(i)} y={HEIGHT - 10} textAnchor={i === n - 1 ? "end" : i === 0 ? "start" : "middle"} fontSize={12} fill={AXIS_TEXT}>
            {formatDay(data[i]!.day)}
          </text>
        ))}
        <path d={area} fill={`url(#${gradId})`} />
        <path d={line} fill="none" stroke={SERIES} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {a && active !== null ? (
          <g pointerEvents="none">
            <line x1={x(active)} x2={x(active)} y1={PAD.top} y2={PAD.top + plotH} stroke={AXIS_TEXT} strokeOpacity={0.4} strokeWidth={1} shapeRendering="crispEdges" />
            <circle cx={x(active)} cy={y(a.views)} r={4.5} fill={SURFACE} stroke={SERIES} strokeWidth={2} />
          </g>
        ) : null}
        <rect
          x={PAD.left - 8}
          y={0}
          width={plotW + 16}
          height={HEIGHT - PAD.bottom}
          fill="transparent"
          onPointerMove={onMove}
          onPointerDown={onMove}
          onPointerLeave={() => setActive(null)}
        />
      </svg>
      {a ? (
        <div
          role="status"
          className="pointer-events-none absolute top-1 z-10 grid gap-0.5 rounded-lg bg-popover px-3 py-2 text-sm whitespace-nowrap text-popover-foreground shadow-md ring-1 ring-foreground/10"
          style={{ left: tipLeft, transform: tipFlip ? "translateX(calc(-100% - 12px))" : "translateX(12px)" }}
        >
          <span className="text-muted-foreground">{formatDayLong(a.day)}</span>
          <span className="tabular-nums">
            <span className="font-medium">{formatCount(a.views)}</span> views
          </span>
          <span className="text-muted-foreground tabular-nums">{formatCount(a.dailyVisitors)} visitors</span>
        </div>
      ) : null}
    </div>
  );
}
