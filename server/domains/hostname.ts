// Owner: billing-domains agent. Hostname normalization + validation (pure, unit tested).

const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export type HostnameResult = { ok: true; hostname: string } | { ok: false; error: string };

export interface HostnameRules {
  /** Our blog root, e.g. "autoblog.app". Customers can't claim it or anything under it. */
  rootDomain: string;
  /** Other hosts we own (app host, CNAME target). */
  reserved?: string[];
  /** "subdomain" needs at least 3 labels: an apex can't hold a CNAME. */
  mode: "subdomain" | "path";
}

/** Accepts "Blog.Example.com", "https://blog.example.com/", "blog.example.com." and returns "blog.example.com". */
export function normalizeHostname(input: string, rules: HostnameRules): HostnameResult {
  let raw = (input ?? "").trim().toLowerCase();
  if (!raw) return { ok: false, error: "Enter a domain, like blog.yoursite.com." };
  if (raw.length > 300) return { ok: false, error: "That domain is too long." };
  raw = raw.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
  raw = raw.split(/[/?#]/, 1)[0] ?? "";
  if (raw.includes("@")) return { ok: false, error: "Enter just the domain, like blog.yoursite.com." };
  if (raw.startsWith("[") || (raw.match(/:/g)?.length ?? 0) > 1) return { ok: false, error: "IP addresses can't be used. Enter a domain name." };
  raw = raw.replace(/:\d+$/, "");
  if (raw.includes(":")) return { ok: false, error: "Enter just the domain, without a port." };
  raw = raw.replace(/\.$/, "");

  let host: string;
  try {
    // Converts internationalized names to punycode (xn--) and rejects junk.
    host = new URL(`http://${raw}`).hostname;
  } catch {
    return { ok: false, error: "That doesn't look like a valid domain." };
  }
  host = host.replace(/\.$/, "");

  if (host.length > 253) return { ok: false, error: "That domain is too long." };
  const labels = host.split(".");
  if (labels.length < 2) return { ok: false, error: "Enter a full domain, like blog.yoursite.com." };
  if (!labels.every((l) => LABEL.test(l))) return { ok: false, error: "That doesn't look like a valid domain." };
  if (/^\d+$/.test(labels[labels.length - 1]!) || /^(\d{1,3}\.){3}\d{1,3}$/.test(host)) {
    return { ok: false, error: "IP addresses can't be used. Enter a domain name." };
  }
  if (/^[0-9]+$/.test(labels.join(""))) return { ok: false, error: "IP addresses can't be used. Enter a domain name." };

  const root = rules.rootDomain.toLowerCase().replace(/\.$/, "");
  const reserved = [root, ...(rules.reserved ?? []).map((r) => r.toLowerCase())];
  if (reserved.some((r) => r && (host === r || host.endsWith(`.${r}`)))) {
    return { ok: false, error: "That address is already your free blog address. Use a domain you own." };
  }
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    return { ok: false, error: "Use a public domain you own." };
  }
  if (rules.mode === "subdomain" && labels.length < 3) {
    return { ok: false, error: `Use a subdomain such as blog.${host}. A bare domain can't point to your blog this way.` };
  }
  return { ok: true, hostname: host };
}

/** Registrable-ish base of a host: drops a leading "www.". */
function bare(host: string): string {
  return host.replace(/^www\./, "");
}

/** Path mode: the host must be the site's own domain (or its www / apex twin, or a subdomain of it). */
export function hostBelongsToSite(hostname: string, siteDomain: string): boolean {
  const site = bare(siteDomain.toLowerCase().replace(/^https?:\/\//, "").split("/")[0]!.replace(/:\d+$/, ""));
  const host = bare(hostname);
  return host === site || host.endsWith(`.${site}`);
}
