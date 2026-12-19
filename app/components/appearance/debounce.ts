// Owner: appearance-ui agent. Tiny trailing-edge debouncer (unit-tested in test/appearance).

export interface Debouncer {
  /** Runs `fn` after `ms` of quiet; a newer call replaces the pending one. */
  schedule(fn: () => void): void;
  cancel(): void;
  readonly pending: boolean;
}

export function createDebouncer(ms: number): Debouncer {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return {
    schedule(fn) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        fn();
      }, ms);
    },
    cancel() {
      if (timer) clearTimeout(timer);
      timer = null;
    },
    get pending() {
      return timer !== null;
    },
  };
}

export const PREVIEW_DEBOUNCE_MS = 300;
