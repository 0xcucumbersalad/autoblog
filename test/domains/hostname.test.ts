import { describe, expect, it } from "vitest";
import { hostBelongsToSite, normalizeHostname } from "../../server/domains/hostname";
import { proxySnippets } from "../../server/domains/snippets";
import { interpretCustomHostname } from "../../server/domains/cloudflare";

const sub = { rootDomain: "autoblog.app", reserved: ["edge.autoblog.app"], mode: "subdomain" as const };
const path = { ...sub, mode: "path" as const };
const ok = (input: string, rules = sub) => {
  const r = normalizeHostname(input, rules);
  return r.ok ? r.hostname : null;
};

describe("normalizeHostname", () => {
  it("normalizes", () => {
    expect(ok("Blog.Example.COM")).toBe("blog.example.com");
    expect(ok("https://blog.example.com/posts?x=1")).toBe("blog.example.com");
    expect(ok("blog.example.com.")).toBe("blog.example.com");
    expect(ok("  blog.example.com:443 ")).toBe("blog.example.com");
    expect(ok("blog.bücher.de")).toBe("blog.xn--bcher-kva.de");
  });
  it("rejects IPs", () => {
    expect(ok("127.0.0.1")).toBeNull();
    expect(ok("10.0.0.1", path)).toBeNull();
    expect(ok("[::1]")).toBeNull();
    expect(ok("::1")).toBeNull();
    expect(ok("0x7f.0.0.1")).toBeNull();
  });
  it("rejects our own domains", () => {
    expect(ok("autoblog.app", path)).toBeNull();
    expect(ok("acme.autoblog.app")).toBeNull();
    expect(ok("edge.autoblog.app")).toBeNull();
    expect(ok("x.AUTOBLOG.app")).toBeNull();
  });
  it("rejects invalid labels and junk", () => {
    expect(ok("")).toBeNull();
    expect(ok("-blog.example.com")).toBeNull();
    expect(ok("blog_.example.com")).toBeNull();
    expect(ok("blog..example.com")).toBeNull();
    expect(ok(`${"a".repeat(64)}.example.com`)).toBeNull();
    expect(ok("user@blog.example.com")).toBeNull();
    expect(ok("localhost", path)).toBeNull();
    expect(ok("blog.localhost")).toBeNull();
  });
  it("requires a subdomain for CNAME mode but allows apex for path mode", () => {
    expect(ok("example.com")).toBeNull();
    expect(ok("example.com", path)).toBe("example.com");
    expect(ok("www.example.com", path)).toBe("www.example.com");
  });
});

describe("hostBelongsToSite", () => {
  it("matches apex/www/subdomains only", () => {
    expect(hostBelongsToSite("example.com", "www.example.com")).toBe(true);
    expect(hostBelongsToSite("www.example.com", "https://example.com/")).toBe(true);
    expect(hostBelongsToSite("shop.example.com", "example.com")).toBe(true);
    expect(hostBelongsToSite("evil-example.com", "example.com")).toBe(false);
    expect(hostBelongsToSite("example.com.evil.io", "example.com")).toBe(false);
  });
});

describe("proxySnippets", () => {
  it("points every snippet at the slug host /blog/", () => {
    const s = proxySnippets("acme", { BLOG_ROOT_DOMAIN: "autoblog.app" }, "acme.com");
    expect(s.map((x) => x.id)).toEqual(["cloudflare", "vercel", "netlify", "nginx"]);
    for (const x of s) expect(x.code).toContain("acme.autoblog.app");
    expect(s.find((x) => x.id === "nginx")!.code).toContain("proxy_pass https://acme.autoblog.app/blog/;");
    expect(s.find((x) => x.id === "netlify")!.code).toContain("https://acme.autoblog.app/blog/:splat");
  });
});

describe("interpretCustomHostname", () => {
  it("collects ownership + certificate records and maps status", () => {
    const r = interpretCustomHostname({
      id: "x",
      hostname: "blog.example.com",
      status: "pending",
      ownership_verification: { type: "txt", name: "_cf-custom-hostname.blog.example.com", value: "abc" },
      ssl: { status: "pending_validation", validation_records: [{ txt_name: "_acme-challenge.blog.example.com", txt_value: "def" }] },
    });
    expect(r.status).toBe("pending");
    expect(r.verification.records).toHaveLength(2);
    expect(interpretCustomHostname({ id: "x", hostname: "h", status: "active", ssl: { status: "active" } }).status).toBe("active");
    expect(interpretCustomHostname({ id: "x", hostname: "h", status: "blocked", ssl: { status: "pending_validation" } }).status).toBe("failed");
    expect(interpretCustomHostname({ id: "x", hostname: "h", status: "pending", ssl: { status: "validation_timed_out" } }).status).toBe("failed");
  });
});
