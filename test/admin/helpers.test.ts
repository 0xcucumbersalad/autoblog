import { PLANS } from "../../shared/plans";
import { describe, expect, it } from "vitest";
import {
  ORGS_PAGE_SIZE,
  RETRY_LEAD_MS,
  estimateMrr,
  isAdminEmail,
  isAdminUser,
  isPlanId,
  likePattern,
  pageCount,
  pageOffset,
  parseAdminEmails,
  parsePage,
  retryPublishAt,
} from "../../server/admin/helpers";

describe("isAdminEmail", () => {
  const env = { ADMIN_EMAILS: " Boss@Example.com, ,ops@example.com,," };

  it("matches case-insensitively and trims both sides", () => {
    expect(isAdminEmail(env, "boss@example.com")).toBe(true);
    expect(isAdminEmail(env, "  BOSS@EXAMPLE.COM ")).toBe(true);
    expect(isAdminEmail(env, "ops@example.com")).toBe(true);
  });

  it("rejects non-admins, empty and missing emails", () => {
    expect(isAdminEmail(env, "someone@example.com")).toBe(false);
    expect(isAdminEmail(env, "")).toBe(false);
    expect(isAdminEmail(env, "   ")).toBe(false);
    expect(isAdminEmail(env, null)).toBe(false);
    expect(isAdminEmail(env, undefined)).toBe(false);
  });

  it("ignores empty entries so ',,' never grants access", () => {
    expect(parseAdminEmails(" a@x.com ,, ,B@y.com,")).toEqual(["a@x.com", "b@y.com"]);
    expect(isAdminEmail({ ADMIN_EMAILS: ",, ," }, "")).toBe(false);
  });

  it("denies everyone when ADMIN_EMAILS is unset or empty", () => {
    expect(isAdminEmail({}, "boss@example.com")).toBe(false);
    expect(isAdminEmail({ ADMIN_EMAILS: "" }, "boss@example.com")).toBe(false);
  });

  it("does not do substring matching", () => {
    expect(isAdminEmail(env, "boss@example.co")).toBe(false);
    expect(isAdminEmail(env, "xboss@example.com")).toBe(false);
    expect(isAdminEmail(env, "boss@example.com,ops@example.com")).toBe(false);
  });
});

describe("isAdminUser", () => {
  const env = { ADMIN_EMAILS: "boss@example.com" };

  it("requires a verified email on the list", () => {
    expect(isAdminUser(env, { email: "boss@example.com", emailVerified: true })).toBe(true);
  });

  it("rejects an unverified sign-up that claims an admin address", () => {
    expect(isAdminUser(env, { email: "boss@example.com", emailVerified: false })).toBe(false);
    expect(isAdminUser(env, { email: "boss@example.com" })).toBe(false);
  });

  it("rejects verified non-admins and missing users", () => {
    expect(isAdminUser(env, { email: "other@example.com", emailVerified: true })).toBe(false);
    expect(isAdminUser(env, null)).toBe(false);
  });
});

describe("estimateMrr", () => {
  it("sums plan prices times org counts, ignoring free and unknown plans", () => {
    expect(
      estimateMrr([
        { plan: "free", n: 100 },
        { plan: "starter", n: 2 },
        { plan: "growth", n: 1 },
        { plan: "agency", n: 3 },
        { plan: "enterprise", n: 5 },
      ]),
    ).toBe(2 * PLANS.starter.priceUsd + PLANS.growth.priceUsd + 3 * PLANS.agency.priceUsd);
  });
  it("is 0 with no paid orgs and never negative", () => {
    expect(estimateMrr([])).toBe(0);
    expect(estimateMrr([{ plan: "starter", n: -4 }])).toBe(0);
  });
});

describe("pagination", () => {
  it("parses page params defensively", () => {
    expect(parsePage(null)).toBe(1);
    expect(parsePage("")).toBe(1);
    expect(parsePage("abc")).toBe(1);
    expect(parsePage("0")).toBe(1);
    expect(parsePage("-3")).toBe(1);
    expect(parsePage("2.7")).toBe(2);
    expect(parsePage("4")).toBe(4);
    expect(parsePage("1e9")).toBe(100_000);
  });
  it("computes page count and offset with 25 per page", () => {
    expect(ORGS_PAGE_SIZE).toBe(25);
    expect(pageCount(0)).toBe(1);
    expect(pageCount(25)).toBe(1);
    expect(pageCount(26)).toBe(2);
    expect(pageOffset(1)).toBe(0);
    expect(pageOffset(3)).toBe(50);
    expect(pageOffset(0)).toBe(0);
  });
});

describe("likePattern", () => {
  it("returns null for blank input", () => {
    expect(likePattern("  ")).toBeNull();
    expect(likePattern(undefined)).toBeNull();
  });
  it("lowercases, trims and escapes wildcards", () => {
    expect(likePattern(" Acme ")).toBe("%acme%");
    expect(likePattern("50%_off\\")).toBe("%50\\%\\_off\\\\%");
  });
});

describe("retryPublishAt", () => {
  const now = 1_800_000_000_000;
  it("moves past or imminent times to now + 10 min", () => {
    expect(retryPublishAt(now - 86_400_000, now)).toBe(now + RETRY_LEAD_MS);
    expect(retryPublishAt(now + 60_000, now)).toBe(now + RETRY_LEAD_MS);
  });
  it("keeps future times", () => {
    expect(retryPublishAt(now + 3_600_000, now)).toBe(now + 3_600_000);
  });
});

describe("misc", () => {
  it("validates plan ids", () => {
    expect(isPlanId("growth")).toBe(true);
    expect(isPlanId("toString")).toBe(false);
    expect(isPlanId(3)).toBe(false);
  });
});
