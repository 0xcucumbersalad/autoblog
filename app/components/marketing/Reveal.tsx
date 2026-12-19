import { useEffect, useRef, useState, type CSSProperties, type ElementType, type ReactNode } from "react";

/**
 * Scroll entrance: content fades and rises 12px when it first comes into view.
 * Server render and no-JS show everything; after hydration only elements still below the fold
 * are hidden and then revealed, so nothing on the first screen flashes.
 */
export function useReveal<T extends HTMLElement>(threshold = 0.15) {
  const ref = useRef<T>(null);
  const [shown, setShown] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (el.getBoundingClientRect().top < window.innerHeight * 0.92) return; // already on screen
    setShown(false);
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShown(true);
          io.disconnect();
        }
      },
      { threshold, rootMargin: "0px 0px -8% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [threshold]);
  return { ref, shown };
}

export const revealBase = "transition-[opacity,transform] duration-700 ease-soft motion-reduce:transition-none";
export const revealState = (shown: boolean) => (shown ? "opacity-100 translate-y-0" : "opacity-0 translate-y-3");

/** Wraps children in an element that reveals on scroll. `delay` staggers siblings (ms). */
export function Reveal({ as: Tag = "div", delay = 0, className = "", style, children }: { as?: ElementType; delay?: number; className?: string; style?: CSSProperties; children: ReactNode }) {
  const { ref, shown } = useReveal<HTMLElement>();
  return (
    <Tag ref={ref} className={`${revealBase} ${revealState(shown)} ${className}`} style={{ transitionDelay: shown ? `${delay}ms` : "0ms", ...style }}>
      {children}
    </Tag>
  );
}

/** Group whose children stagger in: pass a render function that receives (shown, delayFor(i)). */
export function RevealGroup({
  as: Tag = "div",
  className = "",
  step = 70,
  children,
}: {
  as?: ElementType;
  className?: string;
  step?: number;
  children: (r: { shown: boolean; item: (i: number) => { className: string; style: CSSProperties } }) => ReactNode;
}) {
  const { ref, shown } = useReveal<HTMLElement>(0.1);
  const item = (i: number) => ({
    className: `${revealBase} ${revealState(shown)}`,
    style: { transitionDelay: shown ? `${Math.min(i, 6) * step}ms` : "0ms" },
  });
  return (
    <Tag ref={ref} className={className}>
      {children({ shown, item })}
    </Tag>
  );
}

/** Tweens a number from 0 to `to` once `run` turns true (600ms, ease-out). Renders `to` on the server. */
export function useCountUp(to: number, run: boolean) {
  const [n, setN] = useState(to);
  const started = useRef(false);
  useEffect(() => {
    if (!run || started.current || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    started.current = true;
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const p = Math.min(1, (t - t0) / 600);
      setN(Math.round(to * (1 - Math.pow(1 - p, 3))));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    setN(0);
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [run, to]);
  return n;
}
