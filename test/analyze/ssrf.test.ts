import { describe, expect, it, vi } from "vitest";
import { assertPublicHttpUrl, parseIPv4, parseIPv6, resolveAndCheck, safeFetch, safeFetchDetailed, SsrfError, createSafeFetch } from "../../server/security/ssrf";

const blocked = (u: string) => {
  try {
    assertPublicHttpUrl(u);
    return false;
  } catch (e) {
    expect(e).toBeInstanceOf(SsrfError);
    return true;
  }
};

describe("assertPublicHttpUrl", () => {
  it.each([
    "https://example.com",
    "http://example.com/path?q=1",
    "https://example.com:443/",
    "http://example.com:80/",
    "https://8.8.8.8/",
    "https://[2606:4700:4700::1111]/",
    "https://sub.domain.co.uk",
  ])("allows %s", (u) => {
    expect(blocked(u)).toBe(false);
  });

  it.each([
    "ftp://example.com",
    "file:///etc/passwd",
    "javascript:alert(1)",
    "gopher://example.com",
    "https://user:pass@example.com",
    "https://user@example.com",
    "https://example.com:8080",
    "https://example.com:22",
    "http://localhost",
    "http://localhost.",
    "http://foo.localhost",
    "http://printer.local",
    "http://db.internal",
    "http://metadata.google.internal/computeMetadata/v1/",
    "http://intranet",
    "http://127.0.0.1",
    "http://127.1",
    "http://10.0.0.1",
    "http://172.16.5.4",
    "http://172.31.255.255",
    "http://192.168.1.1",
    "http://169.254.169.254/latest/meta-data/",
    "http://100.64.0.1",
    "http://0.0.0.0",
    "http://0",
    "http://224.0.0.1",
    "http://240.0.0.1",
    "http://255.255.255.255",
    "http://2130706433",
    "http://0x7f.1",
    "http://0x7f000001",
    "http://0177.0.0.1",
    "http://017700000001",
    "http://[::1]",
    "http://[::]",
    "http://[fc00::1]",
    "http://[fd12:3456::1]",
    "http://[fe80::1]",
    "http://[::ffff:127.0.0.1]",
    "http://[::ffff:7f00:1]",
    "http://[::ffff:169.254.169.254]",
    "http://[::ffff:10.0.0.1]",
    "http://[64:ff9b::a9fe:a9fe]",
    "http://[2002:7f00:1::]",
    "http://[ff02::1]",
    "not a url",
  ])("blocks %s", (u) => {
    expect(blocked(u)).toBe(true);
  });

  it("allows public hosts in edge ranges", () => {
    expect(blocked("http://172.32.0.1")).toBe(false);
    expect(blocked("http://100.128.0.1")).toBe(false);
    expect(blocked("http://[::ffff:8.8.8.8]")).toBe(false);
  });
});

describe("parsers", () => {
  it("parses loose IPv4 encodings", () => {
    expect(parseIPv4("2130706433")).toBe(0x7f000001);
    expect(parseIPv4("0x7f.1")).toBe(0x7f000001);
    expect(parseIPv4("0177.0.0.1")).toBe(0x7f000001);
    expect(parseIPv4("127.0.1")).toBe(0x7f000001);
    expect(parseIPv4("256.0.0.1")).toBeNull();
    expect(parseIPv4("example.com")).toBeNull();
    expect(parseIPv4("1.2.3.4.5")).toBeNull();
  });
  it("parses IPv6", () => {
    expect(parseIPv6("::1")).toEqual([0, 0, 0, 0, 0, 0, 0, 1]);
    expect(parseIPv6("::ffff:127.0.0.1")).toEqual([0, 0, 0, 0, 0, 0xffff, 0x7f00, 1]);
    expect(parseIPv6("2001:db8::")).toEqual([0x2001, 0xdb8, 0, 0, 0, 0, 0, 0]);
    expect(parseIPv6("1:2:3:4:5:6:7:8")).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(parseIPv6("1::2::3")).toBeNull();
    expect(parseIPv6("example.com")).toBeNull();
  });
});

function dohFetch(records: Record<string, { A?: string[]; AAAA?: string[] }>): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL) => {
    const u = new URL(String(input));
    const name = u.searchParams.get("name")!;
    const type = u.searchParams.get("type") as "A" | "AAAA";
    const rec = records[name] ?? {};
    const list = rec[type] ?? [];
    return Response.json({ Status: 0, Answer: list.map((data) => ({ type: type === "A" ? 1 : 28, data })) });
  }) as unknown as typeof fetch;
}

describe("resolveAndCheck", () => {
  it("accepts public records", async () => {
    await expect(resolveAndCheck("example.com", dohFetch({ "example.com": { A: ["93.184.216.34"] } }))).resolves.toEqual(["93.184.216.34"]);
  });
  it("rejects a name that resolves to a private A record", async () => {
    await expect(resolveAndCheck("evil.com", dohFetch({ "evil.com": { A: ["8.8.8.8", "127.0.0.1"] } }))).rejects.toMatchObject({ code: "blocked_ip" });
  });
  it("rejects a private AAAA record", async () => {
    await expect(resolveAndCheck("evil6.com", dohFetch({ "evil6.com": { A: ["8.8.8.8"], AAAA: ["::1"] } }))).rejects.toMatchObject({ code: "blocked_ip" });
  });
  it("rejects names that do not resolve", async () => {
    await expect(resolveAndCheck("nx.com", dohFetch({}))).rejects.toMatchObject({ code: "dns_failed" });
  });
  it("checks IP literals without a lookup", async () => {
    const f = dohFetch({});
    await expect(resolveAndCheck("10.1.1.1", f)).rejects.toMatchObject({ code: "blocked_ip" });
    expect(f).not.toHaveBeenCalled();
  });
});

describe("safeFetch", () => {
  const route = (handlers: Record<string, () => Response>): typeof fetch =>
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.redirect).toBe("manual");
      const h = handlers[String(input)];
      if (!h) throw new Error(`unexpected fetch ${String(input)}`);
      return h();
    }) as unknown as typeof fetch;

  it("follows a public redirect and reports the final URL", async () => {
    const fetchImpl = route({
      "https://a.com/": () => new Response(null, { status: 301, headers: { location: "https://www.a.com/" } }),
      "https://www.a.com/": () => new Response("hello"),
    });
    const { response, url } = await safeFetchDetailed("https://a.com/", { fetchImpl, resolveDns: false });
    expect(await response.text()).toBe("hello");
    expect(url.toString()).toBe("https://www.a.com/");
  });

  it("blocks a redirect to a private address", async () => {
    const fetchImpl = route({
      "https://a.com/": () => new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data/" } }),
    });
    await expect(safeFetchDetailed("https://a.com/", { fetchImpl, resolveDns: false })).rejects.toMatchObject({ code: "blocked_ip" });
  });

  it("blocks a redirect to a non-http scheme", async () => {
    const fetchImpl = route({ "https://a.com/": () => new Response(null, { status: 302, headers: { location: "file:///etc/passwd" } }) });
    await expect(safeFetchDetailed("https://a.com/", { fetchImpl, resolveDns: false })).rejects.toMatchObject({ code: "bad_scheme" });
  });

  it("caps redirects", async () => {
    const fetchImpl = route({
      "https://a.com/1": () => new Response(null, { status: 302, headers: { location: "/2" } }),
      "https://a.com/2": () => new Response(null, { status: 302, headers: { location: "/3" } }),
      "https://a.com/3": () => new Response(null, { status: 302, headers: { location: "/4" } }),
      "https://a.com/4": () => new Response(null, { status: 302, headers: { location: "/5" } }),
    });
    await expect(safeFetchDetailed("https://a.com/1", { fetchImpl, resolveDns: false })).rejects.toMatchObject({ code: "too_many_redirects" });
  });

  it("re-checks DNS on every hop", async () => {
    const doh = dohFetch({ "a.com": { A: ["8.8.8.8"] }, "rebind.com": { A: ["10.0.0.5"] } });
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const s = String(input);
      if (s.startsWith("https://cloudflare-dns.com/")) return doh(input, init);
      if (s === "https://a.com/") return new Response(null, { status: 302, headers: { location: "https://rebind.com/" } });
      throw new Error(`unexpected ${s}`);
    }) as unknown as typeof fetch;
    await expect(safeFetchDetailed("https://a.com/", { fetchImpl })).rejects.toMatchObject({ code: "blocked_ip" });
  });

  it("enforces the size cap while streaming", async () => {
    const big = "x".repeat(5000);
    const fetchImpl = route({ "https://a.com/": () => new Response(big) });
    await expect(safeFetchDetailed("https://a.com/", { fetchImpl, resolveDns: false, maxBytes: 1000 })).rejects.toMatchObject({ code: "too_large" });
    const { response } = await safeFetchDetailed("https://a.com/", { fetchImpl, resolveDns: false, maxBytes: 1000, onLimit: "truncate" });
    expect((await response.text()).length).toBe(1000);
  });

  it("rejects an oversized declared content-length", async () => {
    const fetchImpl = route({ "https://a.com/": () => new Response("small", { headers: { "content-length": "99999999" } }) });
    await expect(safeFetchDetailed("https://a.com/", { fetchImpl, resolveDns: false })).rejects.toMatchObject({ code: "too_large" });
  });

  it("times out", async () => {
    const fetchImpl = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason))),
    ) as unknown as typeof fetch;
    await expect(safeFetchDetailed("https://a.com/", { fetchImpl, resolveDns: false, timeoutMs: 50 })).rejects.toMatchObject({ name: "TimeoutError" });
  });

  it("strips credentials on cross-origin redirects", async () => {
    const seen: (string | null)[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      seen.push(new Headers(init?.headers).get("authorization"));
      if (String(input) === "https://api.a.com/v1/chat") return new Response(null, { status: 307, headers: { location: "https://other.com/x" } });
      return new Response("{}");
    }) as unknown as typeof fetch;
    await safeFetchDetailed("https://api.a.com/v1/chat", { fetchImpl, resolveDns: false, method: "POST", body: "{}", headers: { authorization: "Bearer k" } });
    expect(seen).toEqual(["Bearer k", null]);
  });

  it("refuses private URLs before any network call", async () => {
    await expect(safeFetch("http://127.0.0.1:80/")).rejects.toBeInstanceOf(SsrfError);
    const f = createSafeFetch({ resolveDns: false });
    await expect(f("http://localhost/v1/chat/completions")).rejects.toBeInstanceOf(SsrfError);
  });
});
