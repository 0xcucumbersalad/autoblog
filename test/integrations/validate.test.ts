import { describe, expect, it } from "vitest";
import {
  API_KEY_RE,
  IntegrationError,
  MAX_ACTIVE_KEYS,
  MAX_WEBHOOKS,
  assertKeyLimit,
  assertWebhookLimit,
  deserializeOrigins,
  generateApiKey,
  generateWebhookSecret,
  hashApiKey,
  keyPrefix,
  normalizeOrigin,
  parseAllowedOrigins,
  randomBase62,
  serializeOrigins,
  validateEvents,
  validateKeyName,
  validateWebhookUrl,
} from "../../server/integrations/validate";

describe("API key generation", () => {
  it("is ab_pk_ + 32 base62 chars", () => {
    for (let i = 0; i < 200; i++) {
      const k = generateApiKey();
      expect(k).toMatch(API_KEY_RE);
      expect(k).toHaveLength(38);
    }
  });

  it("is unique and uses the whole alphabet roughly uniformly", () => {
    const keys = new Set(Array.from({ length: 2000 }, generateApiKey));
    expect(keys.size).toBe(2000);
    const counts = new Map<string, number>();
    for (const k of keys) for (const c of k.slice(6)) counts.set(c, (counts.get(c) ?? 0) + 1);
    expect(counts.size).toBe(62);
    const expected = (2000 * 32) / 62;
    for (const n of counts.values()) {
      expect(n).toBeGreaterThan(expected * 0.75);
      expect(n).toBeLessThan(expected * 1.25);
    }
  });

  it("rejects bytes >= 248 (no modulo bias)", () => {
    // Feed 248..255 first: all must be skipped, then 0 -> "0", 61 -> "z", 62 -> "0".
    let call = 0;
    const s = randomBase62(3, (buf) => {
      const src = call++ === 0 ? [248, 249, 255, 0, 61, 62] : [];
      buf.fill(250);
      buf.set(src.slice(0, buf.length));
      return buf;
    });
    expect(s).toBe("0z0");
  });

  it("prefix is the first 12 chars", () => {
    const k = generateApiKey();
    expect(keyPrefix(k)).toBe(k.slice(0, 12));
    expect(keyPrefix(k).startsWith("ab_pk_")).toBe(true);
  });

  it("stores a SHA-256 hex hash, not the key", async () => {
    expect(await hashApiKey("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    const k = generateApiKey();
    const h = await hashApiKey(k);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
    expect(h).not.toContain(k.slice(6));
    expect(await hashApiKey(k)).toBe(h);
  });

  it("webhook secrets are whsec_ + 32 base62", () => {
    const s = generateWebhookSecret();
    expect(s).toMatch(/^whsec_[0-9A-Za-z]{32}$/);
    expect(generateWebhookSecret()).not.toBe(s);
  });
});

describe("key name", () => {
  it("trims and accepts 1-60 chars", () => {
    expect(validateKeyName("  Main   site ")).toBe("Main site");
    expect(validateKeyName("x".repeat(60))).toHaveLength(60);
  });
  it("rejects empty, too long and non-strings", () => {
    for (const bad of ["", "   ", "x".repeat(61), null, 5]) expect(() => validateKeyName(bad)).toThrow(IntegrationError);
  });
});

describe("allowed origins", () => {
  it("accepts https hosts with optional port and http://localhost:port", () => {
    expect(normalizeOrigin("https://Example.com")).toBe("https://example.com");
    expect(normalizeOrigin("https://example.com/")).toBe("https://example.com");
    expect(normalizeOrigin("https://shop.example.com:8443")).toBe("https://shop.example.com:8443");
    expect(normalizeOrigin("https://example.com:443")).toBe("https://example.com");
    expect(normalizeOrigin("http://localhost:3000")).toBe("http://localhost:3000");
  });

  it("rejects paths, queries, credentials, http hosts, bare localhost and junk", () => {
    for (const bad of [
      "example.com",
      "http://example.com",
      "http://localhost",
      "http://127.0.0.1:3000",
      "https://example.com/blog",
      "https://example.com?x=1",
      "https://example.com#a",
      "https://user:pw@example.com",
      "https://localhost",
      "ftp://example.com",
      "javascript:alert(1)",
      "*",
    ]) {
      expect(() => normalizeOrigin(bad), bad).toThrow(IntegrationError);
    }
  });

  it("parses textarea input, dedupes, and allows empty (= any site)", () => {
    expect(parseAllowedOrigins("")).toEqual([]);
    expect(parseAllowedOrigins(" https://a.com\nhttps://A.com/ , https://b.com ")).toEqual(["https://a.com", "https://b.com"]);
    expect(serializeOrigins([])).toBeNull();
    expect(deserializeOrigins(serializeOrigins(["https://a.com", "https://b.com"]))).toEqual(["https://a.com", "https://b.com"]);
  });

  it("allows at most 10 origins", () => {
    const ten = Array.from({ length: 10 }, (_, i) => `https://s${i}.example.com`).join("\n");
    expect(parseAllowedOrigins(ten)).toHaveLength(10);
    expect(() => parseAllowedOrigins(`${ten}\nhttps://extra.example.com`)).toThrow(IntegrationError);
  });
});

describe("webhook URL", () => {
  it("accepts public https URLs", () => {
    expect(validateWebhookUrl(" https://example.com/hooks/autoblog?x=1 ")).toBe("https://example.com/hooks/autoblog?x=1");
  });

  it("rejects http, private / local / metadata addresses, credentials, odd ports", () => {
    for (const bad of [
      "",
      "not a url",
      "http://example.com/hook",
      "https://127.0.0.1/hook",
      "https://10.0.0.5/hook",
      "https://192.168.1.1/hook",
      "https://169.254.169.254/latest/meta-data",
      "https://[::1]/hook",
      "https://localhost/hook",
      "https://router/hook",
      "https://foo.internal/hook",
      "https://user:pw@example.com/hook",
      "https://example.com:8443/hook",
      "https://0x7f000001/hook",
      `https://example.com/${"a".repeat(2100)}`,
      null,
    ]) {
      expect(() => validateWebhookUrl(bad), String(bad).slice(0, 60)).toThrow(IntegrationError);
    }
  });
});

describe("webhook events", () => {
  it("returns a canonical, de-duplicated subset", () => {
    expect(validateEvents(["post.unpublished", "post.published", "post.published"])).toEqual(["post.published", "post.unpublished"]);
    expect(validateEvents("post.updated")).toEqual(["post.updated"]);
  });
  it("rejects empty lists and unknown events", () => {
    for (const bad of [[], undefined, ["post.deleted"], ["post.published", "x"], [1]]) expect(() => validateEvents(bad)).toThrow(IntegrationError);
  });
});

describe("limits", () => {
  it("allows up to 10 active keys per site", () => {
    expect(() => assertKeyLimit(MAX_ACTIVE_KEYS - 1)).not.toThrow();
    expect(() => assertKeyLimit(MAX_ACTIVE_KEYS)).toThrow(IntegrationError);
    expect(MAX_ACTIVE_KEYS).toBe(10);
  });
  it("allows up to 5 webhooks per site", () => {
    expect(() => assertWebhookLimit(MAX_WEBHOOKS - 1)).not.toThrow();
    expect(() => assertWebhookLimit(MAX_WEBHOOKS)).toThrow(IntegrationError);
    expect(MAX_WEBHOOKS).toBe(5);
  });
});

describe("public API compatibility", () => {
  it("hash, format and stored origins match what the public API reads", async () => {
    const pub = await import("../../server/public-api/keys");
    const k = generateApiKey();
    expect(pub.isValidApiKeyFormat(k)).toBe(true);
    expect(await pub.hashApiKey(k)).toBe(await hashApiKey(k));
    const stored = serializeOrigins(parseAllowedOrigins("https://a.com\nhttp://localhost:3000"));
    expect(pub.parseAllowedOrigins(stored)).toEqual(["https://a.com", "http://localhost:3000"]);
  });
});
