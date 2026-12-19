import { describe, expect, it } from "vitest";
import { addDays, countryOf, dayKey, isBotRequest, isPrefetch, referrerSource, shouldSkip, siteHostsFor } from "../../server/analytics/classify";
import { periodRange, parseDays } from "../../server/analytics/query";
import { countryName, describeSource, niceTicks, pctChange } from "../../app/components/analytics/format";

const CHROME = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const req = (headers: Record<string, string> = {}, init: RequestInit & { cf?: unknown } = {}) => {
  const r = new Request("https://acme.autoblog.app/hello", { headers: { "user-agent": CHROME, ...headers }, ...init });
  if (init.cf) Object.defineProperty(r, "cf", { value: init.cf });
  return r;
};

describe("referrerSource", () => {
  const hosts = ["acme.autoblog.app"];
  it("direct when missing or invalid", () => {
    expect(referrerSource(null, hosts)).toBe("direct");
    expect(referrerSource("", hosts)).toBe("direct");
    expect(referrerSource("not a url", hosts)).toBe("direct");
  });
  it("skips same-site", () => {
    expect(referrerSource("https://acme.autoblog.app/other", hosts)).toBeNull();
    expect(referrerSource("https://www.acme.autoblog.app/", hosts)).toBeNull();
  });
  it("search engines incl. country TLDs", () => {
    expect(referrerSource("https://www.google.com/", hosts)).toBe("search:google");
    expect(referrerSource("https://www.google.co.uk/", hosts)).toBe("search:google");
    expect(referrerSource("https://www.google.com.br/search?q=x", hosts)).toBe("search:google");
    expect(referrerSource("https://www.bing.com/", hosts)).toBe("search:bing");
    expect(referrerSource("https://duckduckgo.com/", hosts)).toBe("search:duckduckgo");
    expect(referrerSource("https://search.yahoo.com/", hosts)).toBe("search:yahoo");
    expect(referrerSource("https://www.ecosia.org/", hosts)).toBe("search:ecosia");
    expect(referrerSource("https://www.baidu.com/", hosts)).toBe("search:baidu");
    expect(referrerSource("https://yandex.ru/", hosts)).toBe("search:yandex");
  });
  it("does not treat lookalikes as search", () => {
    expect(referrerSource("https://google.evil-site.com/", hosts)).toBe("google.evil-site.com");
    expect(referrerSource("https://mygoogle.com/", hosts)).toBe("mygoogle.com");
  });
  it("AI assistants (before search)", () => {
    expect(referrerSource("https://chatgpt.com/", hosts)).toBe("ai:chatgpt");
    expect(referrerSource("https://www.perplexity.ai/", hosts)).toBe("ai:perplexity");
    expect(referrerSource("https://claude.ai/chat/1", hosts)).toBe("ai:claude");
    expect(referrerSource("https://gemini.google.com/app", hosts)).toBe("ai:gemini");
    expect(referrerSource("https://copilot.microsoft.com/", hosts)).toBe("ai:copilot");
  });
  it("social", () => {
    expect(referrerSource("https://t.co/abc", hosts)).toBe("social:x");
    expect(referrerSource("https://x.com/", hosts)).toBe("social:x");
    expect(referrerSource("https://twitter.com/", hosts)).toBe("social:x");
    expect(referrerSource("https://l.facebook.com/", hosts)).toBe("social:facebook");
    expect(referrerSource("https://www.linkedin.com/", hosts)).toBe("social:linkedin");
    expect(referrerSource("https://old.reddit.com/r/x", hosts)).toBe("social:reddit");
    expect(referrerSource("https://news.ycombinator.com/item?id=1", hosts)).toBe("social:hackernews");
  });
  it("other hosts without www", () => {
    expect(referrerSource("https://www.example.org/post", hosts)).toBe("example.org");
    expect(referrerSource("https://Blog.Example.org/", hosts)).toBe("blog.example.org");
  });
  it("same-site via forwarded host", () => {
    const r = req({ "x-forwarded-host": "theirsite.com" });
    expect(referrerSource("https://theirsite.com/blog/x", siteHostsFor(r))).toBeNull();
  });
});

describe("bot and prefetch detection", () => {
  it("real browser passes", () => {
    expect(isBotRequest(req())).toBe(false);
    expect(shouldSkip(req())).toBe(false);
  });
  it("bots and empty UA are skipped", () => {
    expect(isBotRequest(req({ "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" }))).toBe(true);
    expect(isBotRequest(req({ "user-agent": "curl/8.4.0" }))).toBe(true);
    expect(isBotRequest(req({ "user-agent": "" }))).toBe(true);
  });
  it("verified bot flag from edge", () => {
    expect(isBotRequest(req({}, { cf: { botManagement: { verifiedBot: true } } }))).toBe(true);
    expect(isBotRequest(req({}, { cf: { botManagement: { verifiedBot: false } } }))).toBe(false);
  });
  it("HEAD and prefetch", () => {
    expect(isPrefetch(req({}, { method: "HEAD" }))).toBe(true);
    expect(isPrefetch(req({ "sec-purpose": "prefetch" }))).toBe(true);
    expect(isPrefetch(req({ "sec-purpose": "prefetch;prerender" }))).toBe(true);
    expect(isPrefetch(req({ purpose: "prefetch" }))).toBe(true);
    expect(isPrefetch(req())).toBe(false);
    expect(shouldSkip(req({}, { method: "HEAD" }))).toBe(true);
  });
});

describe("day keys and periods", () => {
  it("dayKey is UTC", () => {
    expect(dayKey(new Date("2026-03-01T23:59:59-05:00"))).toBe("2026-03-02");
    expect(dayKey(new Date("2026-03-01T00:00:00Z"))).toBe("2026-03-01");
  });
  it("addDays crosses months and leap days", () => {
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(addDays("2026-01-01", -1)).toBe("2025-12-31");
  });
  it("periodRange is inclusive and back-to-back", () => {
    expect(periodRange(7, "2026-12-19")).toEqual({ start: "2026-12-13", end: "2026-12-19", prevStart: "2026-12-06", prevEnd: "2026-12-12" });
  });
  it("parseDays", () => {
    expect(parseDays("7")).toBe(7);
    expect(parseDays("90")).toBe(90);
    expect(parseDays("31")).toBe(30);
    expect(parseDays(null)).toBe(30);
  });
  it("country fallback", () => {
    expect(countryOf(req())).toBe("XX");
    expect(countryOf(req({}, { cf: { country: "BR" } }))).toBe("BR");
  });
});

describe("format helpers", () => {
  it("niceTicks", () => {
    expect(niceTicks(3)).toEqual([0, 1, 2, 3]);
    expect(niceTicks(1234)).toEqual([0, 500, 1000, 1500]);
    expect(niceTicks(0)).toEqual([0, 1, 2, 3, 4]);
  });
  it("pctChange", () => {
    expect(pctChange(150, 100)).toBe(50);
    expect(pctChange(5, 0)).toBeNull();
  });
  it("labels", () => {
    expect(describeSource("search:google")).toEqual({ name: "Google", kind: "Search" });
    expect(describeSource("direct").kind).toBeNull();
    expect(countryName("XX")).toBe("Unknown");
    expect(countryName("BR")).toBe("Brazil");
  });
});
