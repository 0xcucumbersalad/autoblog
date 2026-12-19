// Turnstile bot check for the public site scan. The site key is public; it is rendered into
// <meta name="turnstile-site-key"> by root.tsx. Widget runs on demand and only shows UI when
// the visitor must interact.

type TurnstileApi = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  execute: (id: string) => void;
  reset: (id: string) => void;
  remove: (id: string) => void;
};
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let scriptPromise: Promise<TurnstileApi> | null = null;

function loadScript(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  scriptPromise ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
    s.async = true;
    s.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("Verification failed to load.")));
    s.onerror = () => {
      scriptPromise = null;
      reject(new Error("Verification failed to load. Check your connection and try again."));
    };
    document.head.appendChild(s);
  });
  return scriptPromise;
}

/** Returns a fresh token, or undefined when Turnstile isn't configured. */
export async function getTurnstileToken(): Promise<string | undefined> {
  const siteKey = document.querySelector<HTMLMetaElement>('meta[name="turnstile-site-key"]')?.content;
  if (!siteKey) return undefined;
  const api = await loadScript();
  let host = document.getElementById("turnstile-host");
  if (!host) {
    host = document.createElement("div");
    host.id = "turnstile-host";
    host.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:60";
    document.body.appendChild(host);
  }
  return new Promise((resolve, reject) => {
    const id = api.render(host!, {
      sitekey: siteKey,
      execution: "execute",
      appearance: "interaction-only",
      callback: (token: string) => {
        resolve(token);
        setTimeout(() => api.remove(id), 0);
      },
      "error-callback": () => {
        reject(new Error("Verification failed. Refresh the page and try again."));
        setTimeout(() => api.remove(id), 0);
      },
    });
    api.execute(id);
  });
}
