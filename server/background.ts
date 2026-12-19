/**
 * Keep the Worker alive for work that finishes after the response (webhook deliveries etc.).
 * The runtime module is loaded lazily so this file stays importable from plain Node unit tests.
 */
export const background = {
  waitUntil(promise: Promise<unknown>): void {
    const guarded = promise.catch((e) => console.error("background task failed", e));
    import("cloudflare:workers")
      .then((m) => m.waitUntil(guarded))
      .catch(() => {
        /* not on Workers (tests): the promise still runs */
      });
  },
};
