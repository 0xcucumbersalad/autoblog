// Owner: docs-reference agent (styling). CONTRACT: keep these component names and props; guides use them.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link } from "react-router";

/* Shared looks. No monospace anywhere: code uses the body face on a raised panel. */
const codePanel = "overflow-hidden rounded-xl border border-line bg-raised";
const preClass = "overflow-x-auto px-4 py-3.5 font-sans text-[14px] leading-[1.65] whitespace-pre text-fg [tab-size:2]";
const barClass = "flex min-h-10 items-center justify-between gap-3 border-b border-line px-4 text-[13px] text-fg-2";
/** Inline code inside prose: same face, quiet raised background. */
export const inlineCodeClass = "rounded-[6px] bg-raised px-[0.35em] py-[0.1em] font-sans text-[0.92em] text-fg";

/** Page title + one-line lead at the top of every docs page. */
export function DocTitle({ title, lead }: { title: string; lead?: ReactNode }) {
  return (
    <header className="mb-10 border-b border-line pb-8">
      <h1 className="font-serif text-[clamp(36px,4.4vw,50px)] leading-[1.06] font-normal tracking-[-0.02em] text-balance text-fg">{title}</h1>
      {lead ? <p className="mt-4 text-[clamp(17px,1.4vw,19px)] leading-[1.55] text-pretty text-fg-2">{lead}</p> : null}
    </header>
  );
}

function Anchor({ id, label }: { id: string; label: string }) {
  return (
    <a
      href={`#${id}`}
      data-anchor=""
      aria-label={`Link to ${label}`}
      className="ml-2 text-fg-3 no-underline opacity-0 transition-opacity duration-150 ease-soft group-hover:opacity-100 hover:text-ink focus-visible:opacity-100"
    >
      #
    </a>
  );
}

function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  return "section";
}

/** Section heading with an anchor id (shows in the "On this page" list). */
export function H2({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2 id={id} className="group mt-14 mb-4 scroll-mt-24 font-serif text-[clamp(26px,2.6vw,32px)] leading-[1.15] font-medium tracking-[-0.01em] text-fg first:mt-0">
      {children}
      <Anchor id={id} label={textOf(children)} />
    </h2>
  );
}

export function H3({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <h3 id={id} className="group mt-9 mb-3 scroll-mt-24 text-[18px] leading-[1.35] font-semibold text-fg">
      {children}
      {id ? <Anchor id={id} label={textOf(children)} /> : null}
    </h3>
  );
}

export function P({ children }: { children: ReactNode }) {
  return <p className="my-4 text-[16px] leading-[1.7] text-pretty text-fg-2">{children}</p>;
}

/** Inline code (an identifier, header, or value inside a sentence). */
export function C({ children }: { children: ReactNode }) {
  return <code className={inlineCodeClass}>{children}</code>;
}

/** Bulleted list for prose. */
export function List({ children }: { children: ReactNode }) {
  return <ul className="my-4 grid list-disc gap-2 pl-5 text-[16px] leading-[1.65] text-fg-2 marker:text-fg-3">{children}</ul>;
}

function CopyButton({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1600);
    } catch {
      /* clipboard blocked: leave the label as is */
    }
  }
  return (
    <button
      type="button"
      onClick={copy}
      className="-mr-2 rounded-[8px] px-2 py-1 text-[13px] text-fg-2 transition-colors duration-150 ease-soft hover:bg-sheet hover:text-fg focus-visible:outline-2 focus-visible:outline-ink"
    >
      <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
    </button>
  );
}

/** Code sample with a copy button. `title` is a filename or label, e.g. "functions.php" or "cURL". */
export function CodeBlock({ code, lang, title }: { code: string; lang?: string; title?: string }) {
  return (
    <figure className={codePanel + " my-6"}>
      <div className={barClass}>
        <figcaption className="truncate">{title ?? lang ?? "Example"}</figcaption>
        <CopyButton code={code} />
      </div>
      <pre className={preClass} tabIndex={0}>
        <code>{code}</code>
      </pre>
    </figure>
  );
}

/** Several code samples for the same thing, shown as tabs (e.g. cURL / JavaScript / PHP). */
export function CodeTabs({ tabs }: { tabs: { label: string; code: string; lang?: string }[] }) {
  const [active, setActive] = useState(0);
  const base = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const current = tabs[active] ?? tabs[0];
  if (!current) return null;

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    let next = active;
    if (e.key === "ArrowRight") next = (active + 1) % tabs.length;
    else if (e.key === "ArrowLeft") next = (active - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    else return;
    e.preventDefault();
    setActive(next);
    refs.current[next]?.focus();
  }

  return (
    <div className={codePanel + " my-6"}>
      <div className={barClass + " pl-1.5"}>
        <div role="tablist" aria-label="Code language" className="flex min-w-0 gap-1 overflow-x-auto" onKeyDown={onKey}>
          {tabs.map((t, i) => {
            const on = i === active;
            return (
              <button
                key={t.label}
                ref={(el) => {
                  refs.current[i] = el;
                }}
                type="button"
                role="tab"
                id={`${base}-tab-${i}`}
                aria-selected={on}
                aria-controls={`${base}-panel`}
                tabIndex={on ? 0 : -1}
                onClick={() => setActive(i)}
                className={
                  "relative my-1 rounded-[8px] px-2.5 py-1 text-[13px] whitespace-nowrap transition-colors duration-150 ease-soft focus-visible:outline-2 focus-visible:outline-ink " +
                  (on ? "bg-sheet font-medium text-ink" : "text-fg-2 hover:text-fg")
                }
              >
                {t.label}
              </button>
            );
          })}
        </div>
        <CopyButton code={current.code} />
      </div>
      <pre id={`${base}-panel`} role="tabpanel" aria-labelledby={`${base}-tab-${active}`} className={preClass} tabIndex={0}>
        <code>{current.code}</code>
      </pre>
    </div>
  );
}

/** Quiet note box. `tone="warning"` for things that can break a site. */
export function Callout({ tone = "note", title, children }: { tone?: "note" | "warning"; title?: string; children: ReactNode }) {
  const look = tone === "warning" ? "border-[#e6d28a] bg-[#fbf4dc]" : "border-line bg-sheet";
  return (
    <aside data-tone={tone} className={"my-6 rounded-xl border px-5 py-4 text-[15px] leading-[1.65] text-fg-2 [&_a]:text-ink [&_p]:my-2 " + look}>
      {title ? <strong className="mb-1 block font-semibold text-fg">{title}</strong> : null}
      {children}
    </aside>
  );
}

/** "GET /api/v1/posts" style endpoint header. */
export function Endpoint({ method, path, children }: { method: "GET" | "POST" | "DELETE"; path: string; children?: ReactNode }) {
  return (
    <div className="my-6 rounded-xl border border-line bg-sheet px-5 py-4">
      <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[16px] [overflow-wrap:anywhere]">
        <span className="text-[14px] font-semibold text-fg-3">{method}</span>
        <span className="font-medium text-fg">{path}</span>
      </p>
      {children ? <div className="mt-2 text-[15px] leading-[1.6] text-fg-2">{children}</div> : null}
    </div>
  );
}

/** Parameter / field table. */
export function ParamTable({ rows }: { rows: { name: string; type: string; required?: boolean; description: ReactNode }[] }) {
  return (
    <div className="my-6 overflow-hidden rounded-xl border border-line bg-sheet">
      <table className="w-full border-collapse text-left text-[15px] leading-[1.55]">
        <thead className="max-md:sr-only">
          <tr className="border-b border-line text-[13px] text-fg-3">
            <th scope="col" className="px-4 py-2.5 font-medium">
              Name
            </th>
            <th scope="col" className="px-4 py-2.5 font-medium">
              Type
            </th>
            <th scope="col" className="px-4 py-2.5 font-medium">
              Description
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.name} className="border-b border-line align-top last:border-b-0 max-md:block max-md:px-4 max-md:py-3">
              <td className="px-4 py-3 max-md:block max-md:p-0 md:w-[30%]">
                <span className="font-medium text-fg [overflow-wrap:anywhere]">{r.name}</span>
                <span className={"block text-[13px] " + (r.required ? "text-ink" : "text-fg-3")}>{r.required ? "Required" : "Optional"}</span>
              </td>
              <td className="px-4 py-3 text-fg-2 max-md:block max-md:p-0 max-md:pt-1 max-md:text-[14px] md:w-[18%]">{r.type}</td>
              <td className="px-4 py-3 text-fg-2 max-md:block max-md:p-0 max-md:pt-1.5 [&_code]:rounded-[6px] [&_code]:bg-raised [&_code]:px-[0.35em] [&_code]:font-sans [&_code]:text-[0.92em] [&_code]:text-fg">
                {r.description}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Numbered setup steps. */
export function Steps({ children }: { children: ReactNode }) {
  return <ol className="my-8 grid [counter-reset:step]">{children}</ol>;
}
export function Step({ title, children }: { title: string; children: ReactNode }) {
  return (
    <li className="relative grid grid-cols-[28px_minmax(0,1fr)] gap-x-4 pb-8 [counter-increment:step] last:pb-0 [&:last-child>.step-line]:hidden">
      <span
        aria-hidden="true"
        className="flex size-7 items-center justify-center rounded-[8px] border border-line-strong bg-sheet text-[13px] font-semibold text-fg tabular-nums before:content-[counter(step)]"
      />
      <span aria-hidden="true" className="step-line absolute top-9 bottom-1 left-[13.5px] w-px bg-line-strong" />
      <div className="min-w-0 pt-0.5 [&>p:first-of-type]:mt-1">
        <strong className="block text-[17px] leading-[1.4] font-semibold text-fg">{title}</strong>
        {children}
      </div>
    </li>
  );
}

/** Linked card (used on the overview for the ways to integrate). */
export function CardLink({ to, title, children }: { to: string; title: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      className="group grid content-start gap-1.5 rounded-2xl border border-line bg-sheet p-5 no-underline transition-[border-color] duration-200 ease-soft hover:border-line-strong focus-visible:outline-2 focus-visible:outline-ink"
    >
      <span className="text-[17px] font-semibold text-fg group-hover:text-ink">{title}</span>
      <span className="text-[15px] leading-[1.55] text-fg-2">{children}</span>
    </Link>
  );
}

export function CardGrid({ children }: { children: ReactNode }) {
  return <div className="my-6 grid gap-3 sm:grid-cols-2">{children}</div>;
}

/** Simple table for short reference data (error codes, headers). */
export function RefTable({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="my-6 overflow-x-auto rounded-xl border border-line bg-sheet">
      <table className="w-full min-w-[560px] border-collapse text-left text-[15px] leading-[1.55]">
        <thead>
          <tr className="border-b border-line text-[13px] text-fg-3">
            {head.map((h) => (
              <th key={h} scope="col" className="px-4 py-2.5 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-line align-top last:border-b-0">
              {r.map((cell, j) => (
                <td key={j} className={"px-4 py-3 " + (j === 0 ? "font-medium text-fg" : "text-fg-2")}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
