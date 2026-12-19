import { useEffect, useState } from "react";

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** false on the server and on first client render, so SSR markup matches hydration. */
export function useReducedMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduce(mq.matches);
    const on = () => setReduce(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return reduce;
}

/** setTimeout as a promise; resolves immediately under reduced motion. */
export function sleep(ms: number): Promise<void> {
  const reduce = prefersReducedMotion();
  return new Promise((r) => setTimeout(r, reduce ? 0 : ms));
}
