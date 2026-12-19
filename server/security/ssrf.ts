// Owner: analyze-ai agent. CONTRACT: keep these exported signatures.
//
// SSRF guard for every outbound fetch to a user-supplied URL (crawler, customer LLM base URL).
// Layers: (1) static URL checks (scheme, credentials, port, hostname, IP literals in any encoding),
// (2) DNS-over-HTTPS resolution with every A/AAAA checked, (3) manual redirects re-validated per hop,
// (4) timeout + response size cap.
// Residual risk: DNS rebinding between our DoH lookup and the runtime's own resolution. On Workers the
// platform does not route to RFC1918/loopback anyway, so the DoH check is defense in depth.

export type SsrfErrorCode =
  | "invalid_url"
  | "bad_scheme"
  | "credentials"
  | "bad_port"
  | "blocked_host"
  | "blocked_ip"
  | "dns_failed"
  | "too_many_redirects"
  | "too_large";

/** Thrown for any URL / address / response the guard refuses. */
export class SsrfError extends Error {
  readonly code: SsrfErrorCode;
  constructor(code: SsrfErrorCode, message: string) {
    super(message);
    this.name = "SsrfError";
    this.code = code;
  }
}

export function isSsrfError(e: unknown): e is SsrfError {
  return e instanceof SsrfError;
}

// ---------------------------------------------------------------------------
// IP parsing + classification
// ---------------------------------------------------------------------------

/**
 * Parses an IPv4 address the way inet_aton does: 1–4 dot-separated parts, each decimal, octal (leading 0)
 * or hex (0x). So "2130706433", "0x7f.1", "0177.0.0.1" and "127.1" all mean 127.0.0.1. Returns null if not IPv4.
 */
export function parseIPv4(host: string): number | null {
  if (!host || host.length > 64) return null;
  const parts = host.split(".");
  if (parts.length > 4) return null;
  if (parts[parts.length - 1] === "" && parts.length > 1) parts.pop(); // trailing dot
  const nums: number[] = [];
  for (const p of parts) {
    let n: number;
    if (/^0x[0-9a-f]*$/i.test(p)) n = p.length === 2 ? 0 : parseInt(p.slice(2), 16);
    else if (/^0[0-7]+$/.test(p)) n = parseInt(p.slice(1), 8);
    else if (/^(0|[1-9][0-9]*)$/.test(p)) n = parseInt(p, 10);
    else return null;
    if (!Number.isFinite(n)) return null;
    nums.push(n);
  }
  if (nums.length === 0) return null;
  const last = nums.pop()!;
  for (const n of nums) if (n > 255) return null;
  if (last >= 256 ** (4 - nums.length)) return null;
  let value = 0;
  nums.forEach((n, i) => (value += n * 256 ** (3 - i)));
  return value + last;
}

const v4 = (a: number, b: number, c: number, d: number) => ((a << 24) >>> 0) + (b << 16) + (c << 8) + d;
const BLOCKED_V4: [number, number][] = [
  [v4(0, 0, 0, 0), 8], // "this" network
  [v4(10, 0, 0, 0), 8], // private
  [v4(100, 64, 0, 0), 10], // CGNAT
  [v4(127, 0, 0, 0), 8], // loopback
  [v4(169, 254, 0, 0), 16], // link-local + cloud metadata
  [v4(172, 16, 0, 0), 12], // private
  [v4(192, 0, 0, 0), 24], // IETF protocol assignments
  [v4(192, 0, 2, 0), 24], // TEST-NET-1
  [v4(192, 88, 99, 0), 24], // 6to4 relay anycast
  [v4(192, 168, 0, 0), 16], // private
  [v4(198, 18, 0, 0), 15], // benchmarking
  [v4(198, 51, 100, 0), 24], // TEST-NET-2
  [v4(203, 0, 113, 0), 24], // TEST-NET-3
  [v4(224, 0, 0, 0), 4], // multicast
  [v4(240, 0, 0, 0), 4], // reserved + broadcast
];

export function isPrivateIPv4(ip: number): boolean {
  return BLOCKED_V4.some(([net, bits]) => {
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return ((ip & mask) >>> 0) === ((net & mask) >>> 0);
  });
}

/** Parses an IPv6 address (no brackets, optional zone id) into 8 16-bit groups. Returns null if invalid. */
export function parseIPv6(input: string): number[] | null {
  let s = input.toLowerCase();
  if (s.startsWith("[") && s.endsWith("]")) s = s.slice(1, -1);
  const zone = s.indexOf("%");
  if (zone !== -1) s = s.slice(0, zone);
  if (!s.includes(":")) return null;

  // Embedded dotted IPv4 tail (e.g. ::ffff:127.0.0.1) -> rewrite as two hex groups.
  const lastColon = s.lastIndexOf(":");
  const maybeV4 = s.slice(lastColon + 1);
  if (maybeV4.includes(".")) {
    const m = maybeV4.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (!m) return null;
    const o = m.slice(1).map(Number);
    if (o.some((x) => x > 255)) return null;
    s = s.slice(0, lastColon + 1) + ((o[0] << 8) | o[1]).toString(16) + ":" + ((o[2] << 8) | o[3]).toString(16);
  }

  const halves = s.split("::");
  if (halves.length > 2) return null;
  const parse = (part: string) => (part === "" ? [] : part.split(":"));
  const head = parse(halves[0]);
  const rest = halves.length === 2 ? parse(halves[1]) : [];
  if ([...head, ...rest].some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return null;
  const h = head.map((g) => parseInt(g, 16));
  const r = rest.map((g) => parseInt(g, 16));
  if (halves.length === 2) {
    if (h.length + r.length > 7) return null;
    return [...h, ...new Array(8 - h.length - r.length).fill(0), ...r];
  }
  return h.length === 8 ? h : null;
}

export function isPrivateIPv6(g: number[]): boolean {
  const embeddedV4 = (hi: number, lo: number) => ((hi << 16) >>> 0) + lo;
  const allZero = (from: number, to: number) => g.slice(from, to).every((x) => x === 0);

  if (allZero(0, 8)) return true; // ::
  if (allZero(0, 7) && g[7] === 1) return true; // ::1
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g[0] & 0xffc0) === 0xfec0) return true; // fec0::/10 site-local (deprecated)
  if ((g[0] & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // documentation
  if (g[0] === 0x0100 && allZero(1, 4)) return true; // 100::/64 discard
  if (allZero(0, 5) && g[5] === 0xffff) return isPrivateIPv4(embeddedV4(g[6], g[7])); // ::ffff:a.b.c.d mapped
  if (allZero(0, 6)) return isPrivateIPv4(embeddedV4(g[6], g[7])); // ::a.b.c.d compatible (deprecated)
  if (allZero(0, 4) && g[4] === 0xffff && g[5] === 0) return isPrivateIPv4(embeddedV4(g[6], g[7])); // ::ffff:0:a.b.c.d
  if (g[0] === 0x0064 && g[1] === 0xff9b) return isPrivateIPv4(embeddedV4(g[6], g[7])); // 64:ff9b::/96 NAT64
  if (g[0] === 0x2002) return isPrivateIPv4(embeddedV4(g[1], g[2])); // 6to4
  if (g[0] === 0x2001 && g[1] === 0) return true; // Teredo: embedded addr is obfuscated, just block
  return false;
}

/** True if `addr` is an IP literal (v4 in any encoding, or v6) in a non-public range. False for hostnames. */
export function isPrivateIpLiteral(addr: string): boolean {
  const v6 = parseIPv6(addr);
  if (v6) return isPrivateIPv6(v6);
  const ip4 = parseIPv4(addr);
  if (ip4 !== null) return isPrivateIPv4(ip4);
  return false;
}

export function isIpLiteral(addr: string): boolean {
  return parseIPv6(addr) !== null || parseIPv4(addr) !== null;
}

// ---------------------------------------------------------------------------
// URL validation
// ---------------------------------------------------------------------------

const BLOCKED_SUFFIXES = [".localhost", ".local", ".internal", ".localdomain", ".home.arpa", ".lan", ".intranet", ".corp"];
const BLOCKED_NAMES = new Set(["localhost", "localhost.localdomain", "metadata", "metadata.google.internal", "instance-data"]);

/** Throws unless url is http(s), port 80/443 (or default), and hostname is not private/loopback/link-local/metadata. */
export function assertPublicHttpUrl(input: string | URL): URL {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new SsrfError("invalid_url", "Invalid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new SsrfError("bad_scheme", "Only http and https URLs are allowed");
  if (url.username || url.password) throw new SsrfError("credentials", "URLs with credentials are not allowed");
  if (url.port !== "" && url.port !== "80" && url.port !== "443") throw new SsrfError("bad_port", "Only ports 80 and 443 are allowed");

  let host = url.hostname.toLowerCase();
  if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1);
  while (host.endsWith(".")) host = host.slice(0, -1);
  if (!host) throw new SsrfError("invalid_url", "Missing hostname");

  if (isIpLiteral(host)) {
    if (isPrivateIpLiteral(host)) throw new SsrfError("blocked_ip", "Address is not publicly routable");
    return url;
  }
  if (BLOCKED_NAMES.has(host) || BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) {
    throw new SsrfError("blocked_host", "Hostname is not allowed");
  }
  // Single-label names (intranet hosts like "router") never resolve publicly.
  if (!host.includes(".")) throw new SsrfError("blocked_host", "Hostname is not allowed");
  // A label that is all digits/hex-ish and parsed as IPv4 by some resolvers is already covered by parseIPv4.
  return url;
}

// ---------------------------------------------------------------------------
// DNS check (DNS-over-HTTPS)
// ---------------------------------------------------------------------------

const DOH_ENDPOINT = "https://cloudflare-dns.com/dns-query";

interface DohAnswer {
  type: number;
  data: string;
}

async function dohQuery(hostname: string, type: "A" | "AAAA", fetchImpl: typeof fetch): Promise<DohAnswer[]> {
  const res = await fetchImpl(`${DOH_ENDPOINT}?name=${encodeURIComponent(hostname)}&type=${type}`, {
    headers: { accept: "application/dns-json" },
    signal: AbortSignal.timeout(4000),
  });
  if (!res.ok) throw new SsrfError("dns_failed", `DNS lookup failed (${res.status})`);
  const body = (await res.json()) as { Status?: number; Answer?: DohAnswer[] };
  // Status 3 = NXDOMAIN; treat as "no records" for this type.
  if (body.Status !== 0 && body.Status !== 3) throw new SsrfError("dns_failed", `DNS lookup failed (rcode ${body.Status})`);
  return body.Answer ?? [];
}

/**
 * Resolves A + AAAA via DNS-over-HTTPS and throws SsrfError if the name does not resolve
 * or if ANY address is non-public. IP literals are checked directly with no lookup.
 */
export async function resolveAndCheck(hostname: string, fetchImpl: typeof fetch = fetch): Promise<string[]> {
  let host = hostname.toLowerCase();
  if (host.startsWith("[") && host.endsWith("]")) host = host.slice(1, -1);
  while (host.endsWith(".")) host = host.slice(0, -1);
  if (isIpLiteral(host)) {
    if (isPrivateIpLiteral(host)) throw new SsrfError("blocked_ip", "Address is not publicly routable");
    return [host];
  }
  let answers: DohAnswer[];
  try {
    const [a, aaaa] = await Promise.all([dohQuery(host, "A", fetchImpl), dohQuery(host, "AAAA", fetchImpl)]);
    answers = [...a, ...aaaa];
  } catch (e) {
    if (e instanceof SsrfError) throw e;
    throw new SsrfError("dns_failed", "DNS lookup failed");
  }
  const addrs: string[] = [];
  for (const ans of answers) {
    if (ans.type !== 1 && ans.type !== 28) continue; // ignore CNAME etc.; final A/AAAA records are included
    const addr = ans.data.trim();
    if (!isIpLiteral(addr) || isPrivateIpLiteral(addr)) throw new SsrfError("blocked_ip", "Hostname resolves to a non-public address");
    addrs.push(addr);
  }
  if (addrs.length === 0) throw new SsrfError("dns_failed", "Hostname does not resolve");
  return addrs;
}

// ---------------------------------------------------------------------------
// safeFetch
// ---------------------------------------------------------------------------

export interface SafeFetchInit extends RequestInit {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
}

export interface SafeFetchOptions extends SafeFetchInit {
  /** What to do when the body exceeds maxBytes: throw (default) or return the first maxBytes bytes. */
  onLimit?: "error" | "truncate";
  /** Run the DoH check on every hop (default true). */
  resolveDns?: boolean;
  /** Underlying fetch (tests). Defaults to global fetch. */
  fetchImpl?: typeof fetch;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const NULL_BODY_STATUSES = new Set([101, 204, 205, 304]);
const SENSITIVE_HEADERS = ["authorization", "cookie", "proxy-authorization", "x-api-key", "api-key"];

/** Like safeFetch, but also returns the URL of the final hop (after redirects). */
export async function safeFetchDetailed(input: string | URL, init: SafeFetchOptions = {}): Promise<{ response: Response; url: URL }> {
  const {
    timeoutMs = 10_000,
    maxBytes = 2 * 1024 * 1024,
    maxRedirects = 3,
    onLimit = "error",
    resolveDns = true,
    fetchImpl = fetch,
    signal: callerSignal,
    ...rest
  } = init;

  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = callerSignal ? AbortSignal.any([callerSignal, timeout]) : timeout;

  let url = assertPublicHttpUrl(input);
  let method = (rest.method ?? "GET").toUpperCase();
  let body = rest.body;
  const headers = new Headers(rest.headers);

  for (let hop = 0; ; hop++) {
    if (resolveDns) await resolveAndCheck(url.hostname, fetchImpl);
    const res = await fetchImpl(url.toString(), { ...rest, method, body, headers, signal, redirect: "manual" });

    if (REDIRECT_STATUSES.has(res.status) && res.headers.get("location")) {
      await res.body?.cancel().catch(() => {});
      if (hop >= maxRedirects) throw new SsrfError("too_many_redirects", "Too many redirects");
      const next = assertPublicHttpUrl(new URL(res.headers.get("location")!, url));
      if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === "POST")) {
        method = method === "HEAD" ? "HEAD" : "GET";
        body = undefined;
        headers.delete("content-type");
        headers.delete("content-length");
      }
      if (next.origin !== url.origin) for (const h of SENSITIVE_HEADERS) headers.delete(h);
      url = next;
      continue;
    }

    const declared = Number(res.headers.get("content-length") ?? "");
    if (onLimit === "error" && Number.isFinite(declared) && declared > maxBytes) {
      await res.body?.cancel().catch(() => {});
      throw new SsrfError("too_large", "Response too large");
    }

    const outHeaders = new Headers(res.headers);
    outHeaders.delete("content-length");
    outHeaders.delete("content-encoding"); // body is already decoded by fetch
    if (!res.body || NULL_BODY_STATUSES.has(res.status) || method === "HEAD") {
      await res.body?.cancel().catch(() => {});
      return { response: new Response(null, { status: res.status, statusText: res.statusText, headers: outHeaders }), url };
    }
    const bytes = await readCapped(res.body, maxBytes, onLimit);
    return { response: new Response(bytes, { status: res.status, statusText: res.statusText, headers: outHeaders }), url };
  }
}

async function readCapped(stream: ReadableStream<Uint8Array>, maxBytes: number, onLimit: "error" | "truncate"): Promise<Uint8Array<ArrayBuffer>> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.byteLength > maxBytes) {
        await reader.cancel().catch(() => {});
        if (onLimit === "error") throw new SsrfError("too_large", "Response too large");
        chunks.push(value.subarray(0, maxBytes - size));
        size = maxBytes;
        break;
      }
      chunks.push(value);
      size += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(size);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

/** fetch() for user-supplied URLs: validates every redirect hop, enforces timeout + size cap. */
export async function safeFetch(input: string | URL, init: SafeFetchInit = {}): Promise<Response> {
  return (await safeFetchDetailed(input, init)).response;
}

/**
 * A `fetch`-compatible function that routes through safeFetch. Pass it to SDK clients that talk to
 * customer-supplied endpoints (e.g. BYOK LLM base URLs).
 */
export function createSafeFetch(defaults: SafeFetchOptions = {}): typeof fetch {
  const f = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (input instanceof Request) {
      const req = input;
      const body = req.body ? await req.arrayBuffer() : undefined;
      return safeFetch(req.url, { method: req.method, headers: req.headers, body, signal: req.signal, ...defaults, ...init });
    }
    return safeFetchDetailed(input, { ...defaults, ...init }).then((r) => r.response);
  };
  return f as typeof fetch;
}
