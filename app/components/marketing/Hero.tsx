import { useState, type FormEvent } from "react";
import { SiteNav, URL_INPUT_ID, btnPrimary } from "./Chrome";
import { HeroDraft } from "./HeroDraft";
import { useEdition } from "~/lib/edition";

export const URL_FORM_ID = "mk-url-form";
const EXAMPLE = "brewlab.coffee";

export interface HeroProps {
  /** Called with the raw input; returns an error message to show, or null when the scan started. */
  onAnalyze: (raw: string) => string | null;
  onExample: (domain: string) => void;
  busy: boolean;
  message: { text: string; error: boolean } | null;
}

export function Hero({ onAnalyze, onExample, busy, message }: HeroProps) {
  const [value, setValue] = useState("");
  const [localErr, setLocalErr] = useState<string | null>(null);

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const err = onAnalyze(value);
    setLocalErr(err);
    if (err) document.getElementById(URL_INPUT_ID)?.focus();
  };

  const msg = localErr ? { text: localErr, error: true } : message;
  const demo = useEdition() === "demo";

  return (
    <header id="top" className="border-b border-line">
      <SiteNav onHome />
      <div className="mx-auto grid max-w-[1200px] items-center gap-[clamp(32px,5vw,64px)] px-[clamp(16px,4vw,32px)] py-[clamp(48px,7vw,96px)] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
        <div className="flex flex-col gap-6 *:animate-enter *:motion-reduce:animate-none [&>*:nth-child(2)]:[animation-delay:90ms] [&>*:nth-child(3)]:[animation-delay:180ms] [&>*:nth-child(4)]:[animation-delay:270ms]">
          <h1 className="font-serif text-[clamp(40px,5.4vw,64px)] leading-[1.06] font-normal tracking-[-0.02em] text-balance">
            Your site's blog, written from your own pages
          </h1>
          <p className="max-w-[36rem] text-[clamp(17px,1.4vw,19px)] leading-[1.55] text-pretty text-fg-2">
            Paste your URL. AutoBlog reads your pages, plans the topics your customers search for, drafts each post for you to review and publishes it to{" "}
            <span className="font-medium whitespace-nowrap text-fg">blog.yoursite.com</span> on the days you pick.
          </p>
          <form
            id={URL_FORM_ID}
            noValidate
            onSubmit={submit}
            className="flex max-w-[520px] items-center gap-2 rounded-xl border border-line-strong bg-sheet py-1 pr-1 pl-4 transition-[border-color,box-shadow] duration-150 ease-soft focus-within:border-ink focus-within:shadow-[0_0_0_3px_var(--color-ink-soft)] max-[520px]:flex-wrap max-[520px]:p-2"
          >
            <span aria-hidden="true" className="text-[15px] text-fg-3 max-[520px]:hidden">
              https://
            </span>
            <input
              id={URL_INPUT_ID}
              type="text"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              placeholder="yourwebsite.com"
              aria-label="Your website address"
              aria-describedby="mk-form-msg"
              aria-invalid={msg?.error || undefined}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              className="min-w-0 flex-1 border-0 bg-transparent py-2.5 text-base text-fg outline-none placeholder:text-fg-3 max-[520px]:basis-full max-[520px]:px-2"
            />
            <button type="submit" disabled={busy} className={btnPrimary + " min-h-10 rounded-lg max-[520px]:w-full"}>
              {busy ? "Scanning" : "Scan my site"}
            </button>
          </form>
          <div className="-mt-2 grid gap-2">
            <p id="mk-form-msg" role={msg?.error ? "alert" : "status"} className={"min-h-5 text-sm " + (msg?.error ? "text-bad" : "text-fg-2")}>
              {msg?.text ?? ""}
            </p>
            <p className="text-sm text-fg-3">
              {demo ? "This demo shows example data, no real scan." : "Free scan, no account needed."}{" "}
              <button
                type="button"
                onClick={() => {
                  setLocalErr(null);
                  onExample(EXAMPLE);
                }}
                className="cursor-pointer border-0 bg-transparent p-0 text-fg-2 underline decoration-line-strong underline-offset-[3px] transition-colors duration-150 ease-soft hover:text-fg hover:decoration-current"
              >
                Watch an example
              </button>
            </p>
          </div>
        </div>
        <HeroDraft />
      </div>
    </header>
  );
}
