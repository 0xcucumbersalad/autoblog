import { useEffect, useMemo, useState } from "react";
import { DRAFTS } from "./data";
import { prefersReducedMotion, sleep } from "./motion";

interface DraftState {
  ix: number;
  titleLen: number;
  wordsIn: number;
  marksOn: number;
  notesIn: number;
  typing: boolean;
}

const FULL = 1e9;
/** SSR and reduced motion: the first draft, fully written. */
const RESTING: DraftState = { ix: 0, titleLen: FULL, wordsIn: FULL, marksOn: FULL, notesIn: FULL, typing: false };

type Token = { text: string; mk: boolean };

function tokenize(paras: string[]): Token[][] {
  return paras.map((p) => p.split(" ").map((w) => (w.startsWith("*") ? { text: w.slice(1), mk: true } : { text: w, mk: false })));
}

/**
 * The hero moment: a manuscript page. A post is written word by word (that motion is the product),
 * the target keyword gets the highlighter, and the editor's margin notes fill in.
 */
export function HeroDraft() {
  const [s, setS] = useState<DraftState>(RESTING);
  const d = DRAFTS[s.ix % DRAFTS.length];
  const paras = useMemo(() => tokenize(d.paras), [d]);

  useEffect(() => {
    if (prefersReducedMotion()) return;
    let alive = true;
    const blank = (ix: number): DraftState => ({ ix, titleLen: 0, wordsIn: 0, marksOn: 0, notesIn: 0, typing: true });

    (async () => {
      await sleep(5000); // let people read the resting draft first
      for (let ix = 1; alive; ix++) {
        const draft = DRAFTS[ix % DRAFTS.length];
        setS(blank(ix));
        for (let c = 1; c <= draft.title.length && alive; c++) {
          setS((p) => ({ ...p, titleLen: c }));
          await sleep(24);
        }
        setS((p) => ({ ...p, typing: false }));
        const tokens = tokenize(draft.paras).flat();
        for (let i = 0; i < tokens.length && alive; i += 3) {
          setS((p) => ({ ...p, wordsIn: i + 3 }));
          await sleep(50);
        }
        setS((p) => ({ ...p, wordsIn: FULL }));
        const marks = tokens.filter((t) => t.mk).length;
        for (let m = 1; m <= marks && alive; m++) {
          setS((p) => ({ ...p, marksOn: m }));
          await sleep(120);
        }
        for (let n = 1; n <= draft.notes.length && alive; n++) {
          setS((p) => ({ ...p, notesIn: n }));
          await sleep(220);
        }
        await sleep(6000);
      }
    })();

    return () => {
      alive = false;
    };
  }, []);

  let w = 0;
  let m = 0;

  return (
    <div aria-label="A post being drafted by AutoBlog" className="animate-enter [animation-delay:200ms] [animation-duration:800ms] motion-reduce:animate-none">
      <div className="overflow-hidden rounded-[20px] border border-line bg-sheet shadow-[0_1px_2px_rgb(31_27_22/0.04),0_24px_48px_-24px_rgb(31_27_22/0.18)]">
        <div className="grid min-h-[480px] grid-rows-[auto_1fr_auto] gap-5 p-[clamp(20px,3vw,32px)]">
          <div className="flex flex-wrap items-center justify-between gap-3 text-[13px] text-fg-3">
            <span className="inline-flex items-center gap-2 font-medium text-fg">
              <span aria-hidden="true" className="grid size-5 flex-none place-items-center rounded-[5px] bg-ink text-[11px] font-semibold text-white">
                {d.site[0].toUpperCase()}
              </span>
              {d.site}
            </span>
            <span className="tabular-nums">{d.meta}</span>
          </div>

          <div className="grid content-start gap-6 sm:grid-cols-[minmax(0,1fr)_176px]">
            <div>
              <h3 className="mb-4 min-h-[2.3em] font-serif text-[clamp(24px,2.4vw,30px)] leading-[1.15] font-medium tracking-[-0.01em] text-balance">
                {d.title.slice(0, s.titleLen)}
                {s.typing ? <span aria-hidden="true" className="ml-0.5 inline-block h-[0.9em] w-0.5 translate-y-[0.08em] bg-ink" /> : null}
              </h3>
              {paras.map((tokens, pi) => (
                <p key={pi} className="mb-3 max-w-[52ch] font-serif text-[17px] leading-[1.6] text-fg-2">
                  {tokens.map((t, ti) => {
                    const wi = w++;
                    const mi = t.mk ? m++ : -1;
                    const shown = wi < s.wordsIn;
                    return (
                      <span key={ti}>
                        {ti > 0 ? " " : null}
                        <span
                          className={
                            "transition-opacity duration-200 ease-soft motion-reduce:opacity-100 " +
                            (shown ? "opacity-100" : "opacity-0") +
                            (t.mk ? " mark-keyword text-fg" + (mi < s.marksOn ? " on" : "") : "")
                          }
                        >
                          {t.text}
                        </span>
                      </span>
                    );
                  })}
                </p>
              ))}
            </div>
            {/* margin notes, like an editor's pencil column */}
            <div aria-hidden="true" className="flex flex-col gap-4 border-l border-line pl-4 max-sm:hidden">
              {d.notes.map(([k, v], i) => (
                <div
                  key={k + s.ix}
                  className={
                    "text-[13px] leading-[1.45] text-fg-2 transition-[opacity,transform] duration-300 ease-soft motion-reduce:translate-y-0 motion-reduce:opacity-100 " +
                    (i < s.notesIn ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0")
                  }
                >
                  <span className="mb-0.5 block font-medium text-fg">{k}</span>
                  {v}
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4 text-[13px]">
            <span className="text-fg-2">
              Keyword: <span className="text-fg">{d.kw}</span>
            </span>
            <span className="inline-flex items-center gap-2 font-medium text-fg">
              <span aria-hidden="true" className="size-2 rounded-full bg-ok" />
              {d.when}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
