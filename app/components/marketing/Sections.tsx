import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { PLANS, planFeatures } from "../../../shared/plans";
import { FocusLink, btnPrimary, btnSecondary } from "./Chrome";
import type { FaqItem } from "./faqContent";
import { Reveal, RevealGroup, useCountUp, useReveal } from "./Reveal";

export const pageX = "mx-auto max-w-[1200px] px-[clamp(16px,4vw,32px)]";
const section = "border-b border-line py-[clamp(64px,9vw,112px)]";
export const h2Class = "font-serif text-[clamp(32px,3.6vw,44px)] leading-[1.06] font-normal tracking-[-0.02em] text-balance";
export const leadClass = "max-w-[36rem] text-[clamp(17px,1.4vw,19px)] leading-[1.55] text-pretty text-fg-2";
const card = "rounded-2xl border border-line bg-sheet";
/** Hover response for cards: a quiet border step, nothing that moves. */
const cardHover = "transition-[border-color,opacity,transform] duration-200 ease-soft hover:border-line-strong";

export function SectionHead({ title, lead, children }: { title: string; lead?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-[clamp(32px,4vw,48px)] grid items-end gap-x-16 gap-y-4 md:grid-cols-2">
      <Reveal as="h2" className={h2Class}>
        {title}
      </Reveal>
      <Reveal delay={90} className="grid gap-2">
        {lead ? <p className={leadClass}>{lead}</p> : null}
        {children}
      </Reveal>
    </div>
  );
}

/* ---------- How a publishing week runs ---------- */
const WEEK: { when: string; title: string; text: string }[] = [
  { when: "Sunday 09:00", title: "Draft arrives", text: "Two days before each slot, the next post lands in your dashboard and inbox, written from your pages." },
  { when: "Sunday to Tuesday", title: "You review", text: "Edit anything, approve it, or skip it. On autopilot it goes out without waiting for you." },
  { when: "Tuesday 09:00", title: "Published", text: "The post goes live on your domain at the time you picked, in your timezone." },
  { when: "Right after", title: "Search engines notified", text: "Your sitemap and RSS feed update, and the post links back to the pages it mentions." },
];

export function Way() {
  const { ref, shown } = useReveal<HTMLOListElement>(0.3);
  const [active, setActive] = useState(2);
  const [playing, setPlaying] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const io = new IntersectionObserver((es) => setPlaying(es.some((e) => e.isIntersecting)), { threshold: 0.4 });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  useEffect(() => {
    if (!playing) return;
    setActive(0);
    const id = window.setInterval(() => setActive((i) => (i + 1) % WEEK.length), 2400);
    return () => window.clearInterval(id);
  }, [playing]);

  return (
    <section className={section}>
      <div className={pageX}>
        <SectionHead title="How a publishing week runs" lead="You pick the days and the time once. Every post after that follows the same calendar, with time to review before anything goes live." />
        <ol ref={ref} className={card + " grid overflow-hidden md:grid-cols-4"}>
          {WEEK.map((s, i) => {
            const on = i === active;
            return (
              <li
                key={s.title}
                className={
                  "relative grid content-start gap-2 border-line p-6 transition-[opacity,transform] duration-700 ease-soft max-md:border-t max-md:first:border-t-0 md:border-l md:first:border-l-0 motion-reduce:transition-none " +
                  (shown ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0")
                }
                style={{ transitionDelay: shown ? `${i * 70}ms` : "0ms" }}
              >
                {/* progress through the week: the current step's bar fills while it is active */}
                <span aria-hidden="true" className="absolute inset-x-0 top-0 h-0.5 bg-line">
                  <span
                    className={"block h-full origin-left bg-ink motion-reduce:transition-none " + (on && playing ? "scale-x-100 transition-transform duration-[2400ms] ease-linear" : on ? "scale-x-100" : "scale-x-0 transition-none")}
                  />
                </span>
                <span className={"text-[13px] tabular-nums transition-colors duration-300 ease-soft " + (on ? "font-medium text-ink" : "text-fg-3")}>{s.when}</span>
                <h3 className={"text-[17px] font-medium transition-colors duration-300 ease-soft " + (on ? "text-fg" : "text-fg-2")}>{s.title}</h3>
                <p className="text-[15px] leading-normal text-fg-2">{s.text}</p>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}

/* ---------- Post types ---------- */
const KINDS: { title: string; text: string; ex: string }[] = [
  { title: "How-to guides", text: "Answers the questions your support inbox already gets.", ex: "How to dial in espresso at home in 5 shots" },
  { title: "Comparisons", text: "Shows up when buyers shortlist you against others.", ex: "QuickBooks vs Xero vs Ledgerly for small teams" },
  { title: "Urgent answers", text: "High-intent searches that turn into bookings the same day.", ex: "My dog ate chocolate: what to do in the next hour" },
  { title: "Roundups", text: "Gift seasons, lists and the posts people share.", ex: "12 coffee gifts for people who own everything" },
  { title: "Cost explainers", text: "People check prices before they call. Be the page they find.", ex: "What a cat dental cleaning costs in 2026" },
];

export function Kinds() {
  return (
    <section className={section} id="kinds">
      <div className={pageX}>
        <SectionHead title="The posts your customers search for" lead="AutoBlog picks the formats that fit your business and mixes them by search demand. You can turn any type off." />
        <RevealGroup className="grid gap-3 md:grid-cols-6">
          {({ item }) =>
            KINDS.map((k, i) => (
            <article key={k.title} style={item(i).style} className={card + " " + cardHover + " " + item(i).className + " flex flex-col gap-2 p-6 " + (i < 3 ? "md:col-span-2" : "md:col-span-3")}>
              <h3 className="text-[17px] font-medium">{k.title}</h3>
              <p className="text-[15px] text-fg-2">{k.text}</p>
              <p className="mt-auto pt-4 font-serif text-[17px] leading-[1.35] text-fg">
                <span className="mb-1 block font-sans text-[13px] text-fg-3">Example title</span>
                {k.ex}
              </p>
            </article>
            ))
          }
        </RevealGroup>
      </div>
    </section>
  );
}

/* ---------- Plan facts ---------- */
export function Facts() {
  const g = PLANS.growth;
  const facts: [number, string, string?][] = [
    [g.postsPerMonth, `posts a month with our AI on ${g.name}, unlimited with your own key`],
    [1, "DNS record to put the blog on your domain"],
    [48, "to review each draft before it goes live", "h"],
  ];
  return (
    <section className={section}>
      <div className={pageX}>
        <SectionHead title={`What a month on ${g.name} looks like`} lead="Plan numbers, not promises. Rankings depend on your niche and how long the blog has been live." />
        <RevealGroup className="grid gap-3 md:grid-cols-3">
          {({ shown, item }) =>
            facts.map(([n, label, unit], i) => (
              <div key={i} style={item(i).style} className={card + " " + item(i).className + " grid content-start gap-2 p-6"}>
                <b className="font-serif text-5xl leading-none font-normal tracking-[-0.02em] tabular-nums">
                  <CountUp to={n} run={shown} />
                  {unit ? <small className="ml-0.5 text-[0.5em] text-fg-2">{unit}</small> : null}
                </b>
                <span className="text-[15px] text-fg-2">{label}</span>
              </div>
            ))
          }
        </RevealGroup>
      </div>
    </section>
  );
}

function CountUp({ to, run }: { to: number; run: boolean }) {
  return <>{useCountUp(to, run)}</>;
}

/* ---------- Pricing ---------- */

export function Pricing() {
  const order = [PLANS.free, PLANS.starter, PLANS.growth, PLANS.agency];
  return (
    <section className={section} id="pricing">
      <div className={pageX}>
        <SectionHead title="Pricing" lead="Every plan includes hosting, SSL, the site scan and a blog matched to your site. Bring your own AI key on any plan and posts are unlimited." />
        <RevealGroup className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {({ item }) =>
            order.map((p, i) => {
            const featured = p.id === "growth";
            return (
              <div key={p.id} style={item(i).style} className={item(i).className + " flex flex-col gap-4 rounded-2xl border bg-sheet p-6 " + (featured ? "border-ink shadow-[0_0_0_1px_var(--color-ink)]" : "border-line hover:border-line-strong")}>
                <div className="text-base font-medium">{p.name}</div>
                <div className="font-serif text-[44px] leading-none font-normal tracking-[-0.02em] tabular-nums">
                  ${p.priceUsd}
                  {p.priceUsd > 0 ? <small className="font-sans text-[15px] tracking-normal text-fg-3"> /mo</small> : null}
                </div>
                <p className="-mt-2 text-sm text-fg-3">{p.requiresOwnModel ? "Your AI provider bills you for usage" : "Billed monthly, cancel any time"}</p>
                <ul className="grid flex-1 content-start gap-2 border-t border-line pt-4 text-sm text-fg-2">
                  {planFeatures(p).map((f) => (
                    <li key={f} className="flex gap-2 before:mt-1.5 before:h-[5px] before:w-2.5 before:flex-none before:-rotate-45 before:border-b-[1.5px] before:border-l-[1.5px] before:border-fg-3 before:content-['']">
                      {f}
                    </li>
                  ))}
                </ul>
                {p.id === "free" ? (
                  <FocusLink className={btnSecondary + " w-full"}>Start free</FocusLink>
                ) : (
                  <Link className={(featured ? btnPrimary : btnSecondary) + " w-full"} to={`/signup?plan=${p.id}`}>
                    Choose {p.name}
                  </Link>
                )}
              </div>
            );
            })
          }
        </RevealGroup>
        <p className="mt-6 max-w-[80ch] text-sm text-fg-2">
          On Free you connect your own AI key and your provider bills you directly.{" "}
          <Link className="text-fg" to="/faq#own-ai-provider">
            How that works
          </Link>
        </p>
      </div>
    </section>
  );
}

/* ---------- Self-host (open-source and demo editions) ---------- */
const SELF_HOST_STEPS: [string, string][] = [
  ["Clone", "git clone https://github.com/0xcucumbersalad/autoblog && cd autoblog && npm install"],
  ["Configure", "cp .dev.vars.example .dev.vars   # add your AI key, auth secret and encryption key"],
  ["Run locally", "npm run db:migrate:local && npm run dev"],
  ["Deploy", "npx wrangler login && npm run deploy && npm run db:migrate:remote"],
];

export function SelfHost() {
  return (
    <section className={section} id="pricing">
      <div className={pageX}>
        <SectionHead
          title="Free and open source"
          lead="Run AutoBlog on your own Cloudflare account. Bring any OpenAI-compatible AI key. No plans, no post limits, AGPL-3.0."
        />
        <RevealGroup className="grid gap-3 md:grid-cols-2">
          {({ item }) =>
            SELF_HOST_STEPS.map(([title, cmd], i) => (
              <div key={title} style={item(i).style} className={card + " " + item(i).className + " grid content-start gap-3 p-6"}>
                <span className="text-[13px] text-fg-3">Step {i + 1}</span>
                <h3 className="text-[17px] font-medium">{title}</h3>
                <code className="block overflow-x-auto rounded-lg bg-raised px-4 py-3 font-sans text-sm whitespace-pre text-fg-2">{cmd}</code>
              </div>
            ))
          }
        </RevealGroup>
        <p className="mt-6 flex flex-wrap items-center gap-4 text-sm text-fg-2">
          <a className={btnPrimary} href="https://github.com/0xcucumbersalad/autoblog" target="_blank" rel="noreferrer">
            View on GitHub
          </a>
          <Link className="text-fg" to="/docs">
            Read the docs
          </Link>
        </p>
      </div>
    </section>
  );
}

/* ---------- FAQ ---------- */
export function FaqList({ items, openFirst = false }: { items: FaqItem[]; openFirst?: boolean }) {
  /* open the item a link points at, e.g. /faq#own-ai-provider */
  useEffect(() => {
    const open = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (!id || !items.some((it) => it.id === id)) return;
      const el = document.getElementById(id);
      if (el instanceof HTMLDetailsElement) el.open = true;
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, [items]);
  return (
    <div className="max-w-[800px] border-t border-line-strong">
      {items.map((it, i) => (
        <details key={it.id} id={it.id} open={openFirst && i === 0} className="group border-b border-line-strong">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-5 py-5 text-[17px] font-medium [&::-webkit-details-marker]:hidden">
            {it.q}
            <span
              aria-hidden="true"
              className="relative size-4 flex-none text-fg-3 transition-transform duration-200 ease-soft group-open:rotate-45 before:absolute before:top-1/2 before:left-1/2 before:-mt-[0.75px] before:-ml-1.5 before:h-[1.5px] before:w-3 before:bg-current before:content-[''] after:absolute after:top-1/2 after:left-1/2 after:-mt-[0.75px] after:-ml-1.5 after:h-[1.5px] after:w-3 after:rotate-90 after:bg-current after:content-['']"
            />
          </summary>
          <div className="pb-5 text-base text-fg-2 [&_a]:text-fg [&_p]:max-w-[62ch] [&_p+p]:mt-3">
            {it.a.map((p, j) => (
              <p key={j}>{p}</p>
            ))}
          </div>
        </details>
      ))}
    </div>
  );
}

export function FaqSection({ items }: { items: FaqItem[] }) {
  return (
    <section className={section} id="faq">
      <div className={pageX}>
        <SectionHead title="Questions" lead="What people ask before they paste their URL." />
        <Reveal>
          <FaqList items={items} openFirst />
        </Reveal>
        <p className="mt-6 text-[15px]">
          <Link className="text-fg" to="/faq">
            More questions and answers
          </Link>
        </p>
      </div>
    </section>
  );
}

/* ---------- Final CTA ---------- */
export function Final() {
  return (
    <section className="py-[clamp(64px,9vw,112px)]">
      <div className={pageX + " grid items-end gap-x-16 gap-y-6 md:grid-cols-[minmax(0,1fr)_auto]"}>
        <Reveal className="grid gap-4">
          <h2 className={h2Class}>See your blog before you pay</h2>
          <p className={leadClass}>The scan and topic plan are free. It takes about a minute.</p>
        </Reveal>
        <Reveal delay={90}>
          <FocusLink className={btnPrimary + " min-h-12 px-6 text-base"}>Scan my site</FocusLink>
        </Reveal>
      </div>
    </section>
  );
}
