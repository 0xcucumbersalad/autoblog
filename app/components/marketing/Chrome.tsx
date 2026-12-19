import type { ReactNode } from "react";
import { Link } from "react-router";
import { SOURCE_REPO, useEdition } from "~/lib/edition";

export const URL_INPUT_ID = "mk-url";

/** Shared button looks for marketing pages. */
export const btnPrimary =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] bg-ink px-5 text-[15px] font-medium whitespace-nowrap text-white no-underline transition-[background-color,transform] duration-150 ease-soft hover:bg-ink-hover active:scale-[.98] disabled:cursor-default disabled:opacity-50";
export const btnSecondary =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] border border-line-strong bg-sheet px-5 text-[15px] font-medium whitespace-nowrap text-fg no-underline transition-[background-color,transform] duration-150 ease-soft hover:bg-raised active:scale-[.98]";

/** Page shell: paper background and body type. Marks the page as marketing for html:has(). */
export function MarketingShell({ children }: { children: ReactNode }) {
  return <div className="mk-page min-h-screen overflow-x-clip bg-paper font-sans text-base leading-normal text-fg antialiased">{children}</div>;
}

/** Focuses the hero URL field after the smooth scroll to the top settles. */
export function focusUrlInput(delay = 500) {
  window.setTimeout(() => {
    document.getElementById(URL_INPUT_ID)?.focus({ preventScroll: true });
  }, delay);
}

/** "#top" link that drops the cursor in the hero URL field. */
export function FocusLink({ className, children, tabIndex }: { className: string; children: ReactNode; tabIndex?: number }) {
  return (
    <a className={className} href="#top" tabIndex={tabIndex} onClick={() => focusUrlInput()}>
      {children}
    </a>
  );
}

/** Kept for callers; arrows were dropped from buttons in the redesign. */
export function Arrow() {
  return null;
}

/** Wordmark: product name plus a flat ink mark with a highlighter stroke (the signature). */
export function Logo() {
  return (
    <Link to="/" aria-label="AutoBlog home" className="inline-flex items-center gap-2 text-[17px] leading-none font-semibold text-fg no-underline">
      <span aria-hidden="true" className="size-5 rounded-[5px] bg-ink shadow-[inset_0_-6px_0_var(--color-mark)]" />
      AutoBlog
    </Link>
  );
}

/** Top navigation. On the homepage the section links are in-page anchors. */
export function SiteNav({ onHome = false }: { onHome?: boolean; light?: boolean }) {
  const p = onHome ? "" : "/";
  const edition = useEdition();
  const hosted = edition === "cloud";
  const link = "text-fg-2 no-underline transition-colors duration-150 ease-soft hover:text-fg";
  return (
    <nav aria-label="Main" className="relative z-10 mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-4 px-[clamp(16px,4vw,32px)]">
      <Logo />
      <div className="flex gap-7 text-[15px] max-[860px]:hidden">
        <a className={link} href={`${p}#demo`}>
          How it works
        </a>
        <Link className={link} to="/showcase">
          Showcase
        </Link>
        <a className={link} href={`${p}#pricing`}>
          {hosted ? "Pricing" : "Self-host"}
        </a>
        <Link className={link} to="/docs">
          Docs
        </Link>
        <Link className={link} to="/faq">
          FAQ
        </Link>
      </div>
      <div className="flex items-center gap-5 text-sm">
        {hosted ? (
          <>
            <Link className={link} to="/login">
              Sign in
            </Link>
            {onHome ? (
              <FocusLink className={btnPrimary + " min-h-9 px-4 text-sm"}>Start free</FocusLink>
            ) : (
              <Link className={btnPrimary + " min-h-9 px-4 text-sm"} to="/signup">
                Start free
              </Link>
            )}
          </>
        ) : (
          <a className={btnPrimary + " min-h-9 px-4 text-sm"} href={SOURCE_REPO} target="_blank" rel="noreferrer">
            View on GitHub
          </a>
        )}
      </div>
    </nav>
  );
}

export function SiteFooter() {
  const link = "text-fg-2 no-underline transition-colors duration-150 ease-soft hover:text-fg";
  return (
    <footer className="border-t border-line py-6 text-sm text-fg-3">
      <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-[clamp(16px,4vw,32px)]">
        <span>© 2026 AutoBlog</span>
        <nav aria-label="Footer" className="flex flex-wrap gap-5">
          <Link className={link} to="/faq">
            FAQ
          </Link>
          <Link className={link} to="/docs">
            API docs
          </Link>
          <Link className={link} to="/terms">
            Terms
          </Link>
          <Link className={link} to="/privacy">
            Privacy
          </Link>
          <a className={link} href="mailto:hello@autoblog.app">
            Contact
          </a>
        </nav>
      </div>
    </footer>
  );
}
