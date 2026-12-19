import { useEffect, useRef, useState } from "react";
import type { AnalyzeResponse } from "../../../shared/analysis";
import { Arrow } from "./Chrome";
import {
  type Block,
  type DemoModel,
  type SnipKey,
  SCAN_MS,
  SNIPS,
  article,
  exampleModel,
  exampleScanRows,
  modelFromScan,
  slugify,
  snippetFor,
} from "./data";
import { prefersReducedMotion, sleep } from "./motion";
import { Reveal } from "./Reveal";

/** What the hero asks the demo to do. `real` runs against POST /api/analyze; `example` replays preset data. */
export type DemoRequest =
  | { id: number; kind: "real"; domain: string; result: Promise<AnalyzeResponse> }
  | { id: number; kind: "example"; domain: string };

type Scene = 0 | 1 | 2 | 3;
const DEFAULT_DOMAIN = "brewlab.coffee";

interface ScanView {
  domain: string;
  rows: [string, string][];
  ms: string[];
  done: number;
  running: boolean;
  pages: string[];
  pagesDone: number;
  time: string;
  meta: "rest" | "ready" | "none";
  error: string | null;
}
interface WriteView {
  title: string;
  kw: string;
  blocks: Block[];
  bi: number;
  ci: number;
  typed: number;
  total: number;
  words: number;
  done: boolean;
}
interface PubView {
  mode: "sub" | "path";
  snip: SnipKey;
  dns: "wait" | "check" | "ok";
  scheduled: string[];
  fresh: boolean;
}

const countWords = (b: Block[]) => b.reduce((n, x) => n + x.text.split(/\s+/).length, 0);
const countChars = (b: Block[]) => b.reduce((n, x) => n + x.text.length, 0);

function restScan(m: DemoModel): ScanView {
  return {
    domain: m.domain,
    rows: exampleScanRows(m),
    ms: SCAN_MS.map((x) => x + "ms"),
    done: 8,
    running: false,
    pages: m.pages,
    pagesDone: m.pages.length,
    time: "4.1s",
    meta: "rest",
    error: null,
  };
}
function restWrite(m: DemoModel, title = m.types[0].titles[0]): WriteView {
  const blocks = article(m, title);
  return { title, kw: m.keywords[0] ?? "", blocks, bi: blocks.length, ci: 0, typed: 0, total: countChars(blocks), words: countWords(blocks), done: true };
}
function fmtMs(ms: number): string {
  return ms >= 1000 ? (ms / 1000).toFixed(1) + "s" : Math.round(ms) + "ms";
}
const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

const EXAMPLE = exampleModel(DEFAULT_DOMAIN);

/* ---------- class strings ---------- */
const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink";
const BTN = cx(
  "inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-[10px] border border-transparent bg-ink px-5 text-[15px] font-medium text-white no-underline",
  "transition-[background-color,border-color,transform] duration-150 ease-soft hover:bg-ink-hover active:scale-[.98] motion-reduce:transition-none",
  "disabled:cursor-default disabled:opacity-50 [&_.arr]:hidden",
  FOCUS,
);
const UI = "overflow-hidden rounded-xl border border-line bg-sheet text-fg";
const UI_HEAD = "flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 text-sm font-medium";
const UI_META = "text-[13px] font-normal text-fg-3";
const G2 = "grid grid-cols-[minmax(0,.9fr)_minmax(0,1.1fr)] gap-3 max-[860px]:grid-cols-[minmax(0,1fr)]";
const CHIP = "inline-flex items-center gap-2 text-[13px] whitespace-nowrap text-fg-2";
const KVL = "text-[13px] text-fg-3";
const KVV = "mt-0.5 text-[15px] font-medium";
const KVV_PLAIN = "mt-0.5 text-[13px] font-normal wrap-anywhere text-fg-2";
const SMALL = "text-sm text-fg-2";
const SEG = "inline-flex w-fit flex-wrap gap-1 rounded-[10px] bg-raised p-1";
const SEG_BTN = cx(
  "cursor-pointer rounded-md border-0 bg-transparent px-3 py-1.5 text-sm text-fg-2 transition-colors duration-150 ease-soft motion-reduce:transition-none",
  "aria-selected:bg-sheet aria-selected:text-fg aria-selected:shadow-[0_1px_2px_rgba(31,27,22,.08)]",
  FOCUS,
);
const PUB_MODE = "grid gap-3 [&[hidden]]:hidden";
const sceneCls = (on: boolean) => (on ? "block animate-enter [animation-duration:.3s] motion-reduce:animate-none" : "hidden");

export function Demo({ request }: { request: DemoRequest | null }) {
  const [model, setModel] = useState<DemoModel>(EXAMPLE);
  const [claim, setClaim] = useState<string | null>(null);
  const [scene, setScene] = useState<Scene>(0);
  const [scan, setScan] = useState<ScanView>(() => restScan(EXAMPLE));
  const [write, setWrite] = useState<WriteView>(() => restWrite(EXAMPLE));
  const [pub, setPub] = useState<PubView>({ mode: "sub", snip: "vercel", dns: "wait", scheduled: [], fresh: false });
  const [pending, setPending] = useState(false);
  const [copyLabel, setCopyLabel] = useState("Copy");

  const tok = useRef(0);
  const auto = useRef(true);
  const started = useRef(false);
  const pendingRef = useRef(false);
  const modelRef = useRef<DemoModel>(EXAMPLE);
  const chosen = useRef<string | null>(null);
  const scheduled = useRef<string[]>([]);
  const bars = useRef<(HTMLSpanElement | null)[]>([]);
  const boardRef = useRef<HTMLDivElement>(null);
  const wdocRef = useRef<HTMLElement>(null);
  const snippetRef = useRef<HTMLPreElement>(null);

  /* ---------- tab progress bars (imperative so long linear fills don't re-render) ---------- */
  const syncBars = (sc: Scene) => {
    bars.current.forEach((b, i) => {
      if (!b || i === sc) return;
      b.style.transition = "none";
      b.style.width = i < sc ? "100%" : "0";
    });
  };
  const runBar = (sc: Scene, ms: number) => {
    const b = bars.current[sc];
    if (!b) return;
    b.style.transition = "none";
    b.style.width = "0";
    void b.offsetWidth;
    b.style.transition = prefersReducedMotion() ? "none" : `width ${ms}ms linear`;
    b.style.width = "100%";
  };
  const fullBar = (sc: Scene) => {
    const b = bars.current[sc];
    if (!b) return;
    b.style.transition = prefersReducedMotion() ? "none" : "width .4s cubic-bezier(.23,1,.32,1)";
    b.style.width = "100%";
  };
  const goScene = (sc: Scene) => {
    setScene(sc);
    syncBars(sc);
  };
  const live = (t: number) => t === tok.current;
  const takeOver = () => {
    auto.current = false;
    tok.current++;
  };
  const applyModel = (m: DemoModel) => {
    modelRef.current = m;
    setModel(m);
  };

  /* ---------- scenes ---------- */
  async function playScan(t: number) {
    const m = modelRef.current;
    goScene(0);
    const total = SCAN_MS.reduce((a, b) => a + Math.min(b, 900) * 0.6 + 160, 0);
    runBar(0, total);
    setScan({ ...restScan(m), done: 0, running: true, pagesDone: 0, time: "0.0s", meta: "none" });
    const t0 = performance.now();
    for (let i = 0; i <= 8; i++) {
      if (!live(t)) return false;
      const pagesDone = Math.min(Math.floor((i * m.pages.length) / 7), m.pages.length);
      setScan((p) => ({ ...p, done: i, running: i < 8, pagesDone, time: ((performance.now() - t0) / 1000).toFixed(1) + "s" }));
      if (i < 8) await sleep(Math.min(SCAN_MS[i], 900) * 0.6 + 160);
    }
    setScan((p) => ({ ...p, pagesDone: m.pages.length, meta: "ready" }));
    return true;
  }

  async function playPlan(t: number) {
    goScene(1);
    runBar(1, 5200);
    await sleep(5200);
    return live(t);
  }

  async function playWrite(t: number, title: string) {
    goScene(2);
    chosen.current = title;
    const m = modelRef.current;
    const blocks = article(m, title);
    const total = countChars(blocks);
    if (prefersReducedMotion()) {
      setWrite(restWrite(m, title));
      fullBar(2);
      return auto.current && live(t);
    }
    setWrite({ title, kw: m.keywords[0] ?? "", blocks, bi: 0, ci: 0, typed: 0, total, words: 0, done: false });
    if (auto.current) runBar(2, (total / 9) * 16 + 1400);
    else fullBar(2);
    let typed = 0;
    let words = 0;
    for (let bi = 0; bi < blocks.length; bi++) {
      const text = blocks[bi].text;
      for (let c = 0; c < text.length; c += 9) {
        if (!live(t)) return false;
        typed += 9;
        const tp = typed;
        setWrite((p) => ({ ...p, bi, ci: c + 9, typed: tp }));
        await sleep(16);
      }
      words += text.split(/\s+/).length;
      const wd = words;
      setWrite((p) => ({ ...p, words: wd }));
    }
    setWrite((p) => ({ ...p, bi: blocks.length, typed: total, done: true }));
    if (auto.current) {
      await sleep(1400);
      return live(t);
    }
    return false;
  }

  function checkDns() {
    setPub((p) => ({ ...p, dns: "check" }));
    setTimeout(() => setPub((p) => ({ ...p, dns: "ok" })), prefersReducedMotion() ? 0 : 1100);
  }

  async function playPublish(t: number) {
    goScene(3);
    const c = chosen.current;
    if (c && !scheduled.current.includes(c)) scheduled.current = [c, ...scheduled.current];
    setPub((p) => ({ ...p, dns: "wait", scheduled: scheduled.current, fresh: true }));
    if (!auto.current) {
      fullBar(3);
      return false;
    }
    runBar(3, 6000);
    await sleep(2000);
    if (!live(t)) return false;
    checkDns();
    await sleep(4000);
    return live(t);
  }

  async function autoplay() {
    const t = ++tok.current;
    auto.current = true;
    while (live(t)) {
      if (!(await playScan(t))) return;
      if (!(await playPlan(t))) return;
      if (!(await playWrite(t, modelRef.current.types[0].titles[0]))) return;
      if (!(await playPublish(t))) return;
      scheduled.current = [];
    }
  }

  /** Real scan: animate crawl steps while POST /api/analyze runs, then fill the plan with the real analysis. */
  async function playRealScan(t: number, domain: string, result: Promise<AnalyzeResponse>) {
    auto.current = false;
    goScene(0);
    runBar(0, 30000);
    const rows: [string, string][] = [
      ["Fetch homepage", "https://" + domain],
      ["Read sitemap.xml", "Collecting links"],
      ["Render key pages", "Rendered like a real browser"],
      ["Detect niche and offer", ""],
      ["Profile the audience", ""],
      ["Match brand voice", ""],
      ["Find keyword gaps", ""],
      ["Draft topic plan", ""],
    ];
    const ms: string[] = Array(8).fill("");
    const placeholder = ["/", "…", "…", "…", "…", "…"];
    setScan({ domain, rows, ms: [...ms], done: 0, running: true, pages: placeholder, pagesDone: 0, time: "0.0s", meta: "none", error: null });

    let outcome: { ok: true; data: AnalyzeResponse } | { ok: false; error: string } | null = null;
    const settled = result.then(
      (data) => {
        outcome = { ok: true, data };
      },
      (e: unknown) => {
        outcome = { ok: false, error: e instanceof Error ? e.message : "We could not scan that site. Try again." };
      },
    );
    const t0 = performance.now();
    let last = t0;
    const tick = () => setScan((p) => ({ ...p, time: ((performance.now() - t0) / 1000).toFixed(1) + "s" }));

    for (let i = 0; i < 3; i++) {
      setScan((p) => ({ ...p, done: i, running: true, pagesDone: Math.min(i * 2, 5) }));
      await sleep(600 + i * 250);
      if (!live(t)) return;
      const now = performance.now();
      ms[i] = fmtMs(now - last);
      last = now;
      tick();
    }
    setScan((p) => ({ ...p, done: 3, ms: [...ms], pagesDone: 5 }));
    let k = 0;
    while (!outcome) {
      await Promise.race([settled, delay(400)]);
      if (!live(t)) return;
      tick();
      if (++k % 3 === 0) setScan((p) => ({ ...p, pagesDone: p.pagesDone >= 5 ? 1 : p.pagesDone + 1 }));
    }
    const out = outcome as { ok: true; data: AnalyzeResponse } | { ok: false; error: string };
    if (!out.ok) {
      setScan((p) => ({ ...p, running: false, error: out.error }));
      syncBars(1);
      const b = bars.current[0];
      if (b) {
        b.style.transition = "none";
        b.style.width = "0";
      }
      return;
    }

    const m = modelFromScan(out.data);
    applyModel(m);
    setClaim(out.data.claimToken);
    chosen.current = null;
    scheduled.current = [];
    setWrite(restWrite(m));
    setPub((p) => ({ ...p, scheduled: [], fresh: false, dns: "wait" }));
    const finalRows = exampleScanRows(m);
    finalRows[0] = ["Fetch homepage", "https://" + out.data.domain];
    finalRows[1] = ["Read sitemap.xml", out.data.pagesRead.length + " pages found"];
    finalRows[2] = ["Render key pages", m.pages.length + " pages, rendered like a real browser"];
    setScan((p) => ({ ...p, domain: out.data.domain, rows: finalRows, pages: m.pages, pagesDone: 0 }));
    for (let i = 4; i <= 8; i++) {
      const now = performance.now();
      ms[i - 1] = fmtMs(now - last);
      last = now;
      const pagesDone = Math.min(Math.floor(((i - 3) * m.pages.length) / 5), m.pages.length);
      setScan((p) => ({ ...p, done: i, running: i < 8, ms: [...ms], pagesDone }));
      tick();
      if (i < 8) await sleep(260);
      if (!live(t)) return;
    }
    setScan((p) => ({ ...p, pagesDone: m.pages.length, meta: "ready" }));
    fullBar(0);
    await sleep(1100);
    if (!live(t)) return;
    goScene(1);
    fullBar(1);
  }

  function loadExample(domain: string, play: boolean) {
    takeOver();
    const m = exampleModel(domain);
    applyModel(m);
    setClaim(null);
    chosen.current = null;
    scheduled.current = [];
    setScan(restScan(m));
    setWrite(restWrite(m));
    setPub((p) => ({ ...p, scheduled: [], fresh: false, dns: "wait" }));
    started.current = true;
    if (play && !prefersReducedMotion()) {
      setTimeout(autoplay, 500);
    } else {
      goScene(0);
    }
  }

  /* ---------- hero requests ---------- */
  useEffect(() => {
    if (!request) return;
    if (request.kind === "example") {
      pendingRef.current = false;
      setPending(false);
      loadExample(request.domain, true);
      return;
    }
    takeOver();
    started.current = true;
    const t = ++tok.current;
    pendingRef.current = true;
    setPending(true);
    void playRealScan(t, request.domain, request.result);
    request.result
      .finally(() => {
        pendingRef.current = false;
        setPending(false);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.id]);

  /* ---------- start the self-playing demo when it scrolls into view ---------- */
  useEffect(() => {
    const el = boardRef.current;
    if (!el || prefersReducedMotion()) {
      auto.current = false;
      return;
    }
    const io = new IntersectionObserver(
      (es) => {
        for (const e of es) {
          if (e.isIntersecting && !started.current) {
            started.current = true;
            autoplay();
          }
        }
      },
      { threshold: 0.35 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      tok.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* keep the writer scrolled to the caret */
  useEffect(() => {
    const d = wdocRef.current;
    if (d && !write.done) d.scrollTop = d.scrollHeight;
  }, [write]);

  /* ---------- events ---------- */
  const onTab = (s: Scene) => {
    if (pendingRef.current) return;
    takeOver();
    const t = tok.current;
    if (s === 0) {
      if (claim) {
        goScene(0);
        fullBar(0);
      } else {
        playScan(t).then(() => fullBar(0));
      }
    } else if (s === 1) {
      goScene(1);
      fullBar(1);
    } else if (s === 2) {
      playWrite(t, chosen.current ?? modelRef.current.types[0].titles[0]);
    } else {
      playPublish(t);
    }
  };
  const onIdea = (title: string) => {
    if (pendingRef.current) return;
    takeOver();
    playWrite(tok.current, title);
  };
  const onSchedule = () => {
    takeOver();
    playPublish(tok.current);
  };
  const onMode = (mode: "sub" | "path") => {
    if (auto.current) takeOver();
    setPub((p) => ({ ...p, mode, fresh: false }));
    fullBar(3);
  };
  const onCopy = () => {
    const txt = snippetFor(pub.snip, model.domain);
    const select = () => {
      const el = snippetRef.current;
      if (!el) return;
      const r = document.createRange();
      r.selectNodeContents(el);
      const s = getSelection();
      s?.removeAllRanges();
      s?.addRange(r);
      setCopyLabel("Press Ctrl+C");
    };
    try {
      navigator.clipboard.writeText(txt).then(() => {
        setCopyLabel("Copied");
        setTimeout(() => setCopyLabel("Copy"), 1400);
      }, select);
    } catch {
      select();
    }
  };

  /* ---------- render helpers ---------- */
  const claimHref = claim ? `/signup?claim=${encodeURIComponent(claim)}` : null;
  const ideas = model.types.reduce((n, t) => n + t.titles.length, 0);

  const writeNodes: React.ReactNode[] = [];
  {
    let list: React.ReactNode[] | null = null;
    const flush = (key: number) => {
      if (list) writeNodes.push(<ul key={"ul" + key}>{list}</ul>);
      list = null;
    };
    write.blocks.forEach((b, j) => {
      if (j > write.bi) return;
      const typing = j === write.bi && !write.done;
      const text = j < write.bi ? b.text : b.text.slice(0, write.ci);
      const content = (
        <>
          {text}
          {typing ? <span className="ml-0.5 inline-block h-[0.9em] w-0.5 bg-ink align-[-0.08em]" aria-hidden="true"></span> : null}
        </>
      );
      if (b.tag === "li") {
        (list ??= []).push(<li key={j}>{content}</li>);
        return;
      }
      flush(j);
      const Tag = b.tag;
      writeNodes.push(<Tag key={j}>{content}</Tag>);
    });
    flush(999);
  }
  const meter = write.done ? 100 : Math.min(100, (write.typed / Math.max(1, write.total)) * 100);

  const base = [model.types[0]?.titles[0], model.types[1]?.titles[0], model.types[2]?.titles[0]].filter(Boolean) as string[];
  const posts = pub.scheduled
    .map((t) => ({ t, d: "Scheduled · Tue 09:00", n: true }))
    .concat(base.filter((t) => !pub.scheduled.includes(t)).map((t, i) => ({ t, d: ["Dec 16", "Dec 12", "Dec 9"][i] + " · 6 min read", n: false })))
    .slice(0, 4);

  const tabs: [string, string][] = [
    ["01 · " + scan.domain, "Scan"],
    ["02 · topics", "Plan"],
    ["03 · draft", "Write"],
    ["04 · go live", "Publish"],
  ];

  return (
    <section id="demo" className="scroll-mt-2 border-b border-line py-[clamp(64px,9vw,112px)] text-fg">
      <div className="mx-auto max-w-[1200px] px-[clamp(16px,4vw,32px)]">
        <div className="mb-[clamp(32px,4vw,48px)] grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-end gap-x-16 gap-y-4 max-[860px]:grid-cols-[minmax(0,1fr)]">
          <Reveal as="h2" className="font-serif text-[clamp(32px,3.6vw,44px)] leading-[1.06] font-normal tracking-tight text-balance">
            What happens after you paste your URL
          </Reveal>
          <Reveal delay={90} className="grid gap-2">
            <span className="text-sm font-medium text-fg-3">
              {claim ? "Your scan, real data" : pending ? "Scanning your site" : "Example data"}
            </span>
            <p className="max-w-xl text-[clamp(17px,1.4vw,19px)] leading-[1.55] text-pretty text-fg-2">
              {claim
                ? "This is the plan we built from your site. Click any idea to preview a draft, then save the plan to start."
                : "The same steps your site goes through. It plays on its own; click a step or an idea to take over."}
            </p>
          </Reveal>
        </div>

        <div className="mb-4 grid grid-cols-4 gap-3 max-[700px]:grid-cols-2" role="tablist" aria-label="Demo steps">
          {tabs.map(([n, t], i) => (
            <button
              key={t}
              id={"mk-tab-" + i}
              className={cx("group relative grid cursor-pointer gap-1 border-0 border-t border-line-strong bg-transparent pt-3 pb-1 text-left", FOCUS)}
              role="tab"
              type="button"
              aria-selected={scene === i}
              aria-controls={"mk-scene-" + i}
              aria-disabled={pending || undefined}
              onClick={() => onTab(i as Scene)}
            >
              <span
                className={cx("absolute -top-px left-0 h-0.5 bg-ink", i < scene ? "w-full" : "w-0")}
                ref={(el) => {
                  bars.current[i] = el;
                }}
              ></span>
              <span className="truncate text-[13px] text-fg-3">{n}</span>
              <span className="text-[17px] font-medium text-fg-3 transition-colors duration-150 ease-soft group-hover:text-fg group-aria-selected:text-fg motion-reduce:transition-none">
                {t}
              </span>
            </button>
          ))}
        </div>

        <div className="relative min-h-[560px] rounded-[20px] bg-raised p-[clamp(12px,2vw,20px)]" ref={boardRef}>
          {/* SCAN */}
          <div className={sceneCls(scene === 0)} id="mk-scene-0" role="tabpanel" aria-labelledby="mk-tab-0">
            <div className={G2}>
              <div className={UI}>
                <div className={UI_HEAD}>
                  <span>Reading {scan.domain}</span>
                  <span className={cx(UI_META, "tabular-nums")}>{scan.time}</span>
                </div>
                <ol className="m-0 list-none py-2" aria-live="polite">
                  {scan.rows.map(([label, detail], i) => {
                    const st = i < scan.done ? "ok" : i === scan.done && scan.running ? "run" : "wait";
                    return (
                      <li key={i} className="grid grid-cols-[16px_minmax(0,1fr)_auto] items-start gap-3 px-4 py-2">
                        <span
                          className={cx(
                            "mt-1 size-3 rounded-full border-[1.5px]",
                            st === "ok" && "border-ink bg-ink",
                            st === "run" && "animate-spin-slow border-ink border-r-transparent motion-reduce:animate-none",
                            st === "wait" && "border-line-strong",
                          )}
                          aria-hidden="true"
                        ></span>
                        <span>
                          <span className={cx("text-sm", st === "wait" ? "font-normal text-fg-3" : "font-medium")}>{label}</span>
                          {st === "ok" && detail ? <span className="block text-[13px] wrap-anywhere text-fg-2">{detail}</span> : null}
                        </span>
                        <span className="text-xs text-fg-3 tabular-nums">{st === "ok" ? scan.ms[i] : ""}</span>
                      </li>
                    );
                  })}
                </ol>
                {scan.error ? (
                  <div className="mx-4 mb-3 rounded-lg bg-[#fbecea] px-4 py-3 text-sm text-[#8a1c14]" role="alert">
                    <p>{scan.error}</p>
                    <button type="button" className={cx(BTN, "mt-2.5 min-h-[38px] text-sm")} onClick={() => loadExample(DEFAULT_DOMAIN, true)}>
                      Show the example instead
                    </button>
                  </div>
                ) : null}
              </div>
              <div className={UI}>
                <div className={UI_HEAD}>
                  <span>Pages rendered</span>
                  <span className={UI_META}>rendered like a real browser</span>
                </div>
                <div className="grid grid-cols-3 gap-3 p-4 max-[480px]:grid-cols-2">
                  {scan.pages.map((p, i) => {
                    const ok = i < scan.pagesDone;
                    const scanning = !ok && i === scan.pagesDone && (scan.running || pending);
                    return (
                      <div
                        key={i}
                        className={cx(
                          "relative grid gap-2 rounded-lg border bg-paper p-3 transition-colors duration-200 ease-soft motion-reduce:transition-none",
                          ok ? "border-line-strong" : scanning ? "border-ink" : "border-line",
                        )}
                      >
                        <div className="h-4 rounded-[3px] bg-line-strong"></div>
                        <div className="h-1.5 rounded-[3px] bg-line"></div>
                        <div className="h-1.5 w-3/5 rounded-[3px] bg-line"></div>
                        <div className="h-1.5 rounded-[3px] bg-line"></div>
                        <div className="flex justify-between gap-2 text-xs text-fg-3">
                          <span className="truncate">{p}</span>
                          <span
                            className={cx("text-ok transition-opacity duration-200 ease-soft motion-reduce:transition-none", ok ? "opacity-100" : "opacity-0")}
                            aria-hidden="true"
                          >
                            ✓
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="flex flex-wrap gap-4 px-4 pb-4">
                  {scan.meta !== "none" ? (
                    <>
                      <span className={CHIP}>{model.keywords.length} keyword gaps</span>
                      <span className={CHIP}>{model.types.length} post types</span>
                      {scan.meta === "ready" ? (
                        <span className={cx(CHIP, "font-medium text-fg")}>
                          <span className="size-2 rounded-full bg-ok" aria-hidden="true"></span>plan ready
                        </span>
                      ) : null}
                    </>
                  ) : null}
                </div>
              </div>
            </div>
          </div>

          {/* PLAN */}
          <div className={sceneCls(scene === 1)} id="mk-scene-1" role="tabpanel" aria-labelledby="mk-tab-1">
            {claimHref ? (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-xl border border-line-strong bg-sheet p-4">
                <p className="max-w-[52ch] text-[15px] text-fg-2">
                  <b className="mb-0.5 block text-base font-medium text-fg">Your plan is ready</b>
                  {ideas} post ideas for {model.brand}. Create a free account to keep this plan and start publishing.
                </p>
                <a className={BTN} href={claimHref}>
                  Save this plan and start <Arrow />
                </a>
              </div>
            ) : null}
            <div className={UI}>
              <div className={UI_HEAD}>
                <span>What we learned about {model.brand}</span>
                <span className={UI_META}>{model.cadence} suggested</span>
              </div>
              <div className="grid grid-cols-3 gap-px bg-line max-[640px]:grid-cols-1">
                <div className="bg-sheet px-4 py-3">
                  <div className={KVL}>Niche</div>
                  <div className={KVV}>{model.niche}</div>
                </div>
                <div className="bg-sheet px-4 py-3">
                  <div className={KVL}>Audience</div>
                  <div className={KVV}>{model.audience}</div>
                </div>
                <div className="bg-sheet px-4 py-3">
                  <div className={KVL}>Voice</div>
                  <div className={KVV}>{model.tone}</div>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 border-t border-line px-4 py-3">
                {model.keywords.map((k, i) => (
                  <span key={k + i} className="rounded-md bg-raised px-2 py-1 text-[13px] text-fg-2">
                    {k}
                  </span>
                ))}
              </div>
            </div>
            <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(min(100%,260px),1fr))] gap-3">
              {model.types.map((t, ti) => (
                <div key={t.name + ti} className="flex flex-col gap-2 rounded-xl border border-line bg-sheet p-4">
                  <div className="flex items-baseline justify-between gap-2">
                    <h4 className="text-base font-medium">{t.name}</h4>
                    <span className="text-xs whitespace-nowrap text-fg-3 tabular-nums">~{t.vol}/mo</span>
                  </div>
                  <p className="text-sm text-fg-2">{t.why}</p>
                  {t.titles.map((x, i) => (
                    <button
                      key={i}
                      className={cx(
                        "flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg border-0 bg-paper px-3 py-2 text-left text-sm leading-[1.35] transition-colors duration-150 ease-soft hover:bg-raised motion-reduce:transition-none",
                        FOCUS,
                      )}
                      type="button"
                      onClick={() => onIdea(x)}
                    >
                      <span>{x}</span>
                      <span className="text-xs whitespace-nowrap text-fg-3">preview →</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </div>

          {/* WRITE */}
          <div className={sceneCls(scene === 2)} id="mk-scene-2" role="tabpanel" aria-labelledby="mk-tab-2">
            <div className={cx(UI, "grid grid-cols-[minmax(0,1fr)_240px] max-[760px]:grid-cols-[minmax(0,1fr)]")}>
              <article
                className={cx(
                  "max-h-[520px] min-h-[440px] overflow-y-auto border-r border-line p-[clamp(20px,3vw,32px)]",
                  "max-[760px]:max-h-[420px] max-[760px]:min-h-0 max-[760px]:border-r-0 max-[760px]:border-b",
                  "[&_h3]:mb-4 [&_h3]:font-serif [&_h3]:text-[clamp(26px,3vw,32px)] [&_h3]:leading-[1.15] [&_h3]:font-medium [&_h3]:tracking-[-0.01em] [&_h3]:text-balance",
                  "[&_h4]:mt-5 [&_h4]:mb-2 [&_h4]:text-[17px] [&_h4]:font-semibold",
                  "[&_li]:max-w-[64ch] [&_li]:font-serif [&_li]:text-[17px] [&_li]:leading-[1.65] [&_li]:text-fg-2",
                  "[&_p]:max-w-[64ch] [&_p]:font-serif [&_p]:text-[17px] [&_p]:leading-[1.65] [&_p]:text-fg-2",
                  "[&_ul]:my-1 [&_ul]:list-disc [&_ul]:pl-5",
                )}
                ref={wdocRef}
              >
                {writeNodes}
              </article>
              <aside className="grid content-start gap-4 p-4">
                <div>
                  <div className={KVL}>Status</div>
                  <div className={KVV}>{write.done ? "Draft ready" : "Writing…"}</div>
                  <div className="mt-2 h-1 overflow-hidden rounded-xs bg-raised">
                    <i
                      className="block h-full w-0 bg-ink transition-[width] duration-300 ease-soft motion-reduce:transition-none"
                      style={{ width: meter + "%" }}
                    ></i>
                  </div>
                </div>
                <div>
                  <div className={KVL}>Slug</div>
                  <div className={KVV_PLAIN}>/blog/{slugify(write.title)}</div>
                </div>
                <div>
                  <div className={KVL}>Target keyword</div>
                  <div className={KVV_PLAIN}>{write.kw}</div>
                </div>
                <div>
                  <div className={KVL}>Words</div>
                  <div className={cx(KVV_PLAIN, "tabular-nums")}>{write.words}</div>
                </div>
                <button className={BTN} type="button" disabled={!write.done} onClick={onSchedule}>
                  Schedule <Arrow />
                </button>
                {claimHref ? (
                  <>
                    <p className="text-[13px] leading-[1.45] text-fg-3">This is a preview. Real posts are written from your own pages once you have an account.</p>
                    <a className={BTN} href={claimHref}>
                      Save this plan <Arrow />
                    </a>
                  </>
                ) : null}
              </aside>
            </div>
          </div>

          {/* PUBLISH */}
          <div className={sceneCls(scene === 3)} id="mk-scene-3" role="tabpanel" aria-labelledby="mk-tab-3">
            <div className={cx(UI, "grid grid-cols-[minmax(0,.9fr)_minmax(0,1.1fr)] max-[860px]:grid-cols-[minmax(0,1fr)]")}>
              <div className="grid content-start gap-4 p-4">
                <div className={SEG} role="tablist" aria-label="Where the blog lives">
                  <button type="button" role="tab" className={SEG_BTN} aria-selected={pub.mode === "sub"} onClick={() => onMode("sub")}>
                    blog.yoursite.com
                  </button>
                  <button type="button" role="tab" className={SEG_BTN} aria-selected={pub.mode === "path"} onClick={() => onMode("path")}>
                    yoursite.com/blog
                  </button>
                </div>
                <div className={PUB_MODE} hidden={pub.mode !== "sub"}>
                  <p className={SMALL}>Add one record where your domain lives. We issue SSL and serve the blog from a global edge network.</p>
                  <div className="overflow-x-auto rounded-lg border border-line">
                    <table className="w-full border-collapse text-[13px] [&_td]:px-3 [&_td]:py-2 [&_td]:text-left [&_td]:whitespace-nowrap [&_th]:border-b [&_th]:border-line [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:text-xs [&_th]:font-medium [&_th]:whitespace-nowrap [&_th]:text-fg-3">
                      <thead>
                        <tr>
                          <th>Type</th>
                          <th>Name</th>
                          <th>Target</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td>CNAME</td>
                          <td>blog</td>
                          <td>edge.autoblog.app</td>
                          <td>
                            <span
                              className={cx(
                                "inline-flex items-center gap-1.5 text-[13px] before:size-1.5 before:rounded-full before:content-['']",
                                pub.dns === "ok" ? "text-fg before:bg-ok" : "text-fg-2 before:bg-fg-3",
                              )}
                            >
                              {pub.dns === "ok" ? "Active · SSL" : pub.dns === "check" ? "Checking…" : "Waiting"}
                            </span>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <button className={cx(BTN, "min-h-9")} type="button" onClick={checkDns}>
                      Check DNS
                    </button>
                    <span className={SMALL}>{pub.dns === "ok" ? `blog.${model.domain} is live.` : "DNS changes usually show up within minutes."}</span>
                  </div>
                </div>
                <div className={PUB_MODE} hidden={pub.mode !== "path"}>
                  <p className={SMALL}>Best for SEO. Add a proxy rule on your host:</p>
                  <div className={SEG} role="tablist" aria-label="Your host">
                    {SNIPS.map((s) => (
                      <button key={s.key} type="button" role="tab" className={SEG_BTN} aria-selected={pub.snip === s.key} onClick={() => setPub((p) => ({ ...p, snip: s.key }))}>
                        {s.label}
                      </button>
                    ))}
                  </div>
                  <div className="relative rounded-lg bg-raised text-fg">
                    <button
                      className={cx("absolute top-2 right-2 cursor-pointer rounded-md border border-line-strong bg-sheet px-2 py-1 text-xs text-fg-2", FOCUS)}
                      type="button"
                      onClick={onCopy}
                    >
                      {copyLabel}
                    </button>
                    <pre ref={snippetRef} className="m-0 overflow-x-auto p-4 pr-[76px] font-sans text-[13px] leading-[1.6] whitespace-pre">
                      {snippetFor(pub.snip, model.domain)}
                    </pre>
                  </div>
                </div>
              </div>
              <div className="m-4 overflow-hidden rounded-xl border border-line bg-white">
                <div className="flex items-center gap-3 bg-raised px-3 py-2">
                  <div className="flex gap-1" aria-hidden="true">
                    <i className="size-2 rounded-full bg-line-strong"></i>
                    <i className="size-2 rounded-full bg-line-strong"></i>
                    <i className="size-2 rounded-full bg-line-strong"></i>
                  </div>
                  <div className="min-w-0 flex-1 truncate rounded-md bg-sheet px-3 py-1 text-xs text-fg-2">
                    {pub.mode === "sub" ? "blog." + model.domain : model.domain + "/blog"}
                  </div>
                </div>
                <div className="grid gap-3 p-5">
                  <div className="flex items-baseline justify-between gap-3 border-b border-line-strong pb-3">
                    <b className="font-serif text-xl font-medium">{model.brand} Journal</b>
                    <span className="text-xs whitespace-nowrap text-fg-3">RSS · sitemap.xml</span>
                  </div>
                  {posts.map((p) => {
                    const fresh = p.n && pub.fresh;
                    return (
                      <div
                        key={p.t}
                        className={cx("grid gap-0.5 border-b border-line pb-3 last:border-b-0", fresh && "animate-enter motion-reduce:animate-none")}
                      >
                        <small className={cx("text-xs", fresh ? "text-ink" : "text-fg-3")}>{p.d}</small>
                        <strong className="font-serif text-base leading-[1.3] font-medium">{p.t}</strong>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
