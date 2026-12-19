// Owner: docs-reference agent.
import { useEffect, useRef, useState, type RefObject } from "react";
import { NavLink, Outlet, useLocation } from "react-router";
import type { Route } from "./+types/layout";
import { MarketingShell, SiteFooter, SiteNav } from "~/components/marketing/Chrome";

export const meta: Route.MetaFunction = () => [
  { title: "Developer docs · AutoBlog" },
  { name: "description", content: "Show your AutoBlog posts on your own site: the embed widget, CMS guides, the Content API and webhooks." },
];

const NAV: { title: string; links: { to: string; label: string }[] }[] = [
  {
    title: "Get started",
    links: [
      { to: "/docs", label: "Overview" },
      { to: "/docs/authentication", label: "Authentication" },
    ],
  },
  {
    title: "API reference",
    links: [
      { to: "/docs/posts", label: "Posts" },
      { to: "/docs/webhooks", label: "Webhooks" },
      { to: "/docs/errors", label: "Errors" },
    ],
  },
  {
    title: "Guides",
    links: [
      { to: "/docs/embed", label: "Embed widget" },
      { to: "/docs/wordpress", label: "WordPress" },
      { to: "/docs/webflow", label: "Webflow" },
      { to: "/docs/shopify", label: "Shopify" },
      { to: "/docs/javascript", label: "JavaScript / headless" },
    ],
  },
];

function SideNav() {
  return (
    <nav aria-label="Docs" className="grid gap-7 text-[15px]">
      {NAV.map((g) => (
        <div key={g.title}>
          <p className="mb-2 text-[13px] font-medium text-fg-3">{g.title}</p>
          <ul className="grid">
            {g.links.map((l) => (
              <li key={l.to}>
                <NavLink
                  to={l.to}
                  end
                  prefetch="intent"
                  className={({ isActive }) =>
                    "-ml-px block border-l py-1.5 pl-3.5 no-underline transition-colors duration-150 ease-soft " +
                    (isActive ? "border-ink font-medium text-ink" : "border-line text-fg-2 hover:border-line-strong hover:text-fg")
                  }
                >
                  {l.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

type Heading = { id: string; text: string };

/** "On this page": built on the client from the article's h2[id] headings. */
function useHeadings(articleRef: RefObject<HTMLElement | null>, pathname: string) {
  const [headings, setHeadings] = useState<Heading[]>([]);
  const [current, setCurrent] = useState<string | null>(null);

  useEffect(() => {
    const el = articleRef.current;
    if (!el) return;
    const nodes = Array.from(el.querySelectorAll<HTMLHeadingElement>("h2[id]"));
    // The heading's "#" anchor is marked data-anchor; read the text without it.
    const text = (h: HTMLElement) =>
      Array.from(h.childNodes)
        .filter((n) => !(n instanceof HTMLElement && n.hasAttribute("data-anchor")))
        .map((n) => n.textContent ?? "")
        .join("")
        .trim();
    setHeadings(nodes.map((h) => ({ id: h.id, text: text(h) })));
    setCurrent(nodes[0]?.id ?? null);
    if (!nodes.length || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]) setCurrent(visible[0].target.id);
      },
      { rootMargin: "0px 0px -70% 0px" },
    );
    nodes.forEach((n) => io.observe(n));
    return () => io.disconnect();
  }, [articleRef, pathname]);

  return { headings, current };
}

function OnThisPage({ headings, current }: { headings: Heading[]; current: string | null }) {
  if (headings.length < 2) return null;
  return (
    <nav aria-label="On this page" className="text-[14px]">
      <p className="mb-2 text-[13px] font-medium text-fg-3">On this page</p>
      <ul className="grid">
        {headings.map((h) => (
          <li key={h.id}>
            <a
              href={`#${h.id}`}
              className={"block py-1 leading-[1.4] no-underline transition-colors duration-150 ease-soft " + (current === h.id ? "text-ink" : "text-fg-2 hover:text-fg")}
            >
              {h.text}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function currentLabel(pathname: string) {
  const path = pathname.replace(/\/+$/, "") || "/docs";
  for (const g of NAV) for (const l of g.links) if (l.to === path) return l.label;
  return "Docs";
}

export default function DocsLayout() {
  const { pathname } = useLocation();
  const articleRef = useRef<HTMLElement>(null);
  const { headings, current } = useHeadings(articleRef, pathname);

  return (
    <MarketingShell>
      <div className="border-b border-line">
        <SiteNav />
      </div>
      <div className="mx-auto max-w-[1200px] px-[clamp(16px,4vw,32px)] lg:grid lg:grid-cols-[200px_minmax(0,1fr)] lg:gap-12 xl:grid-cols-[200px_minmax(0,1fr)_190px]">
        <aside className="max-lg:hidden">
          <div className="sticky top-0 max-h-screen overflow-y-auto py-10">
            <SideNav />
          </div>
        </aside>

        {/* Mobile: the sidebar folds into a menu above the content. Keyed by path so it closes on navigation. */}
        <details key={pathname} className="group mt-6 rounded-xl border border-line bg-sheet lg:hidden">
          <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-[15px] [&::-webkit-details-marker]:hidden">
            <span>
              <span className="text-fg-3">Docs: </span>
              <span className="font-medium text-fg">{currentLabel(pathname)}</span>
            </span>
            <span aria-hidden="true" className="text-fg-3 transition-transform duration-150 ease-soft group-open:rotate-180">
              ▾
            </span>
          </summary>
          <div className="border-t border-line px-4 py-5">
            <SideNav />
          </div>
        </details>

        <main
          ref={articleRef}
          className="min-w-0 py-10 lg:py-14 [&_:not(pre)>code]:rounded-[6px] [&_:not(pre)>code]:bg-raised [&_:not(pre)>code]:px-[0.35em] [&_:not(pre)>code]:py-[0.1em] [&_:not(pre)>code]:font-sans [&_:not(pre)>code]:text-[0.92em] [&_:not(pre)>code]:text-fg [&_p_a]:text-ink [&_p_a]:underline [&_p_a]:decoration-ink/30 [&_p_a]:underline-offset-2 [&_p_a:hover]:decoration-ink [&_li_a]:text-ink"
        >
          <article className="max-w-[72ch]">
            <Outlet />
          </article>
        </main>

        <aside className="max-xl:hidden">
          <div className="sticky top-0 py-14">
            <OnThisPage headings={headings} current={current} />
          </div>
        </aside>
      </div>
      <SiteFooter />
    </MarketingShell>
  );
}
