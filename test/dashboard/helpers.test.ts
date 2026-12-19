import { describe, expect, it } from "vitest";
import {
  blogTitleFor,
  defaultSchedule,
  isValidTimezone,
  keyHint,
  slugFromDomain,
  uniqueSlug,
  validateLlmInput,
  validateSchedule,
  writeNowPublishAt,
  APPROVAL_LEAD_MS,
  WRITE_NOW_LEAD_MS,
} from "../../server/sites";
import { orgNameFromEmail } from "../../server/auth";
import { safeNext } from "../../app/lib/safe-next";

describe("slugFromDomain", () => {
  it.each([
    ["brewlab-coffee.com", "brewlab-coffee"],
    ["https://www.brewlab-coffee.com/menu?x=1", "brewlab-coffee"],
    ["BrewLab-Coffee.COM", "brewlab-coffee"],
    ["shop.acme.co.uk", "shop-acme"],
    ["acme.com.br", "acme"],
    ["blog.example.io:8080", "blog-example"],
    ["localhost", "localhost"],
    ["--.com", "blog"],
    ["", "blog"],
    ["café.fr", "cafe"],
  ])("%s -> %s", (input, expected) => {
    expect(slugFromDomain(input)).toBe(expected);
  });

  it("caps length at 40 without a trailing dash", () => {
    const s = slugFromDomain(`${"a".repeat(39)}-bbbb.com`);
    expect(s.length).toBeLessThanOrEqual(40);
    expect(s.endsWith("-")).toBe(false);
  });

  it("only emits subdomain-safe characters", () => {
    expect(slugFromDomain("we!rd_n@me.example.com")).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });
});

describe("uniqueSlug", () => {
  it("returns the base when free", () => expect(uniqueSlug("brewlab", [])).toBe("brewlab"));
  it("adds the first free suffix", () => expect(uniqueSlug("brewlab", ["brewlab", "brewlab-2"])).toBe("brewlab-3"));
  it("suffixes reserved words", () => {
    expect(uniqueSlug("www", [])).toBe("www-2");
    expect(uniqueSlug("api", ["api-2"])).toBe("api-3");
  });
});

describe("validateSchedule", () => {
  const ok = { days: [4, 2], time: "09:00", timezone: "America/Sao_Paulo" };

  it("accepts and sorts days", () => {
    expect(validateSchedule(ok)).toEqual({ ok: true, value: { days: [2, 4], time: "09:00", timezone: "America/Sao_Paulo" } });
  });
  it.each([
    [null, "required"],
    [{ ...ok, days: [] }, "at least one"],
    [{ ...ok, days: [7] }, "0 (Sunday)"],
    [{ ...ok, days: [-1] }, "0 (Sunday)"],
    [{ ...ok, days: [1.5] }, "0 (Sunday)"],
    [{ ...ok, days: ["1"] }, "0 (Sunday)"],
    [{ ...ok, days: [1, 1] }, "unique"],
    [{ ...ok, time: "9:00" }, "HH:MM"],
    [{ ...ok, time: "24:00" }, "HH:MM"],
    [{ ...ok, time: "12:60" }, "HH:MM"],
    [{ ...ok, timezone: "Mars/Olympus" }, "timezone"],
    [{ ...ok, timezone: 5 }, "timezone"],
  ])("rejects %j", (input, msg) => {
    const r = validateSchedule(input);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error.toLowerCase()).toContain(String(msg).toLowerCase());
  });
  it("accepts boundary times", () => {
    expect(validateSchedule({ ...ok, time: "00:00" }).ok).toBe(true);
    expect(validateSchedule({ ...ok, time: "23:59" }).ok).toBe(true);
  });
});

describe("timezones + defaults", () => {
  it("validates IANA names", () => {
    expect(isValidTimezone("UTC")).toBe(true);
    expect(isValidTimezone("Europe/Berlin")).toBe(true);
    expect(isValidTimezone("Nope/Nowhere")).toBe(false);
    expect(isValidTimezone("")).toBe(false);
    expect(isValidTimezone(undefined)).toBe(false);
  });
  it("defaults to Tue/Thu 09:00 and falls back to UTC", () => {
    expect(defaultSchedule("Asia/Tokyo")).toEqual({ days: [2, 4], time: "09:00", timezone: "Asia/Tokyo" });
    expect(defaultSchedule("bogus")).toEqual({ days: [2, 4], time: "09:00", timezone: "UTC" });
  });
});

describe("misc helpers", () => {
  it("blogTitleFor", () => {
    expect(blogTitleFor("Brewlab Coffee")).toBe("Brewlab Coffee Journal");
    expect(blogTitleFor("  ")).toBe("Our Journal");
  });
  it("keyHint shows last 4 only", () => expect(keyHint("sk-1234567890abcd")).toBe("…abcd"));
  it("orgNameFromEmail", () => expect(orgNameFromEmail("jane.doe@acme.com")).toBe("jane.doe"));
  it("writeNowPublishAt", () => {
    expect(writeNowPublishAt("autopilot", 1000)).toBe(1000 + WRITE_NOW_LEAD_MS);
    expect(writeNowPublishAt("approval", 1000)).toBe(1000 + APPROVAL_LEAD_MS);
  });
});

describe("validateLlmInput", () => {
  it("normalizes a valid config", () => {
    expect(validateLlmInput({ baseUrl: "https://api.example.com/v1/", apiKey: " k ", model: " m " })).toEqual({
      ok: true,
      value: { baseUrl: "https://api.example.com/v1", apiKey: "k", model: "m" },
    });
  });
  it.each([
    [{ baseUrl: "http://api.example.com/v1", apiKey: "k", model: "m" }, "https"],
    [{ baseUrl: "not a url", apiKey: "k", model: "m" }, "valid URL"],
    [{ baseUrl: "https://u:p@api.example.com", apiKey: "k", model: "m" }, "credentials"],
    [{ baseUrl: "https://api.example.com", apiKey: "k", model: "" }, "Model"],
    [{ apiKey: "k", model: "m" }, "Base URL"],
  ])("rejects %j", (input, msg) => {
    const r = validateLlmInput(input);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain(msg);
  });
  it("allows a blank key (reuse stored key)", () => {
    expect(validateLlmInput({ baseUrl: "https://a.example.com", apiKey: "", model: "m" }).ok).toBe(true);
  });
});

describe("safeNext", () => {
  it.each([
    ["/dashboard/sites/1", "/dashboard/sites/1"],
    ["//evil.com", "/dashboard"],
    ["/\\evil.com", "/dashboard"],
    ["/\t/evil.com", "/dashboard"],
    ["/\n/evil.com", "/dashboard"],
    ["/a\\..\\/evil.com", "/dashboard"],
    ["https://evil.com", "/dashboard"],
    [null, "/dashboard"],
  ])("%s -> %s", (input, expected) => expect(safeNext(input, "/dashboard")).toBe(expected));
});
