import type { ReactNode } from "react";
import { MarketingShell, SiteFooter, SiteNav } from "./Chrome";
import { leadClass, pageX } from "./Sections";

export const LAST_UPDATED = "December 19, 2026";

export interface DocSection {
  id: string;
  title: string;
  body: ReactNode;
}

/** Page header for long-form pages. `highlight` continues the title (kept for callers). */
export function Band({ eyebrow, title, highlight, lead, children }: { tone?: string; eyebrow: string; title: string; highlight?: string; lead?: string; children?: ReactNode }) {
  return (
    <header id="top" className="border-b border-line">
      <SiteNav />
      <div className={pageX + " grid gap-4 py-[clamp(40px,6vw,80px)]"}>
        <span className="text-sm text-fg-3">{eyebrow}</span>
        <h1 className="font-serif text-[clamp(40px,5vw,56px)] leading-[1.06] font-normal tracking-[-0.02em] text-balance">
          {title}
          {highlight ? ` ${highlight}` : null}
        </h1>
        {lead ? <p className={leadClass}>{lead}</p> : null}
        {children}
      </div>
    </header>
  );
}

/** Readable long-form column. Styles the raw <p>, <ul>, <h3> and links inside section bodies. */
export const proseClass =
  "max-w-[68ch] text-[17px] leading-[1.7] text-fg-2 [&_a]:text-ink [&_a]:underline-offset-[3px] [&_h3]:mt-7 [&_h3]:mb-2 [&_h3]:text-lg [&_h3]:font-semibold [&_h3]:text-fg [&_li]:mb-2 [&_p]:mb-4 [&_strong]:font-semibold [&_strong]:text-fg [&_ul]:mb-4 [&_ul]:list-disc [&_ul]:pl-5";

export const sectionTitleClass = "mt-14 mb-4 scroll-mt-6 font-serif text-[clamp(26px,3vw,32px)] leading-[1.15] font-medium tracking-[-0.01em] text-fg";

export const calloutClass = "mb-8 rounded-xl bg-raised px-5 py-4 text-[15px] text-fg";

/** Long-form legal page: header, table of contents, readable prose column. */
export function LegalPage({ eyebrow, title, highlight, lead, sections }: { tone?: string; eyebrow: string; title: string; highlight?: string; lead: string; sections: DocSection[] }) {
  return (
    <MarketingShell>
      <Band eyebrow={eyebrow} title={title} highlight={highlight} lead={lead}>
        <p className="text-sm text-fg-3">Last updated: {LAST_UPDATED}</p>
      </Band>
      <main className={pageX + " grid gap-[clamp(32px,5vw,80px)] py-[clamp(48px,6vw,96px)] lg:grid-cols-[minmax(0,220px)_minmax(0,68ch)]"}>
        <nav aria-label="On this page" className="grid content-start gap-3 self-start text-sm lg:sticky lg:top-6">
          <span className="text-[13px] text-fg-3">On this page</span>
          <ol className="grid gap-2">
            {sections.map((s, i) => (
              <li key={s.id}>
                <a href={"#" + s.id} className="text-fg-3 no-underline transition-colors duration-150 ease-soft hover:text-fg">
                  {i + 1}. {s.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>
        <article className={proseClass}>
          <p className={calloutClass}>
            This is a draft. It will be reviewed by legal counsel before AutoBlog launches publicly, and the final version may change. If something here is unclear, email{" "}
            <a href="mailto:legal@autoblog.app">legal@autoblog.app</a>.
          </p>
          {sections.map((s, i) => (
            <section key={s.id} aria-labelledby={s.id}>
              <h2 id={s.id} className={sectionTitleClass + (i === 0 ? " mt-0" : "")}>
                {i + 1}. {s.title}
              </h2>
              {s.body}
            </section>
          ))}
        </article>
      </main>
      <SiteFooter />
    </MarketingShell>
  );
}
