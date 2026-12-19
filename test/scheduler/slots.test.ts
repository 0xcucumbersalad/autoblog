import { describe, expect, it } from "vitest";
import { nextSlotTimes, zonedTimeToUtc } from "../../server/scheduling/slots";
import { orderTopicsRoundRobin } from "../../server/scheduling/topics";

const iso = (d: Date[]) => d.map((x) => x.toISOString());

describe("zonedTimeToUtc", () => {
  it("handles UTC", () => {
    expect(new Date(zonedTimeToUtc(2026, 6, 1, 9, 0, "UTC")).toISOString()).toBe("2026-06-01T09:00:00.000Z");
  });
  it("handles America/Sao_Paulo (UTC-3, no DST)", () => {
    expect(new Date(zonedTimeToUtc(2026, 1, 15, 9, 0, "America/Sao_Paulo")).toISOString()).toBe("2026-01-15T12:00:00.000Z");
    expect(new Date(zonedTimeToUtc(2026, 7, 15, 9, 0, "America/Sao_Paulo")).toISOString()).toBe("2026-07-15T12:00:00.000Z");
  });
  it("handles Asia/Kolkata (+5:30)", () => {
    expect(new Date(zonedTimeToUtc(2026, 3, 10, 9, 0, "Asia/Kolkata")).toISOString()).toBe("2026-03-10T03:30:00.000Z");
    expect(new Date(zonedTimeToUtc(2026, 3, 10, 2, 0, "Asia/Kolkata")).toISOString()).toBe("2026-03-09T20:30:00.000Z");
  });
  it("handles Europe/Berlin across DST", () => {
    expect(new Date(zonedTimeToUtc(2026, 3, 28, 9, 0, "Europe/Berlin")).toISOString()).toBe("2026-03-28T08:00:00.000Z");
    expect(new Date(zonedTimeToUtc(2026, 3, 29, 9, 0, "Europe/Berlin")).toISOString()).toBe("2026-03-29T07:00:00.000Z");
    expect(new Date(zonedTimeToUtc(2026, 10, 25, 9, 0, "Europe/Berlin")).toISOString()).toBe("2026-10-25T08:00:00.000Z");
  });
  it("shifts nonexistent spring-forward times forward", () => {
    // 02:30 does not exist in Berlin on 2026-03-29 -> 03:30 CEST
    expect(new Date(zonedTimeToUtc(2026, 3, 29, 2, 30, "Europe/Berlin")).toISOString()).toBe("2026-03-29T01:30:00.000Z");
  });
  it("picks one instant for ambiguous fall-back times", () => {
    const t = zonedTimeToUtc(2026, 10, 25, 2, 30, "Europe/Berlin");
    expect(["2026-10-25T00:30:00.000Z", "2026-10-25T01:30:00.000Z"]).toContain(new Date(t).toISOString());
  });
});

describe("nextSlotTimes", () => {
  it("expands Tue/Thu 09:00 Sao Paulo over a week", () => {
    const from = new Date("2026-12-19T12:00:00Z"); // Saturday
    const out = nextSlotTimes({ days: [2, 4], time: "09:00", timezone: "America/Sao_Paulo" }, from, 7);
    expect(iso(out)).toEqual(["2026-12-22T12:00:00.000Z", "2026-12-24T12:00:00.000Z"]);
  });

  it("keeps local wall time across the Berlin DST switch", () => {
    const from = new Date("2026-03-25T00:00:00Z"); // Wednesday
    const out = nextSlotTimes({ days: [0, 1], time: "10:00", timezone: "Europe/Berlin" }, from, 7);
    // Sun 29 Mar (CEST, UTC+2) and Mon 30 Mar
    expect(iso(out)).toEqual(["2026-03-29T08:00:00.000Z", "2026-03-30T08:00:00.000Z"]);
    const before = nextSlotTimes({ days: [6], time: "10:00", timezone: "Europe/Berlin" }, from, 7);
    expect(iso(before)).toEqual(["2026-03-28T09:00:00.000Z"]); // Sat 28 Mar still CET
  });

  it("uses the local weekday for half-hour offsets (Kolkata)", () => {
    // 2026-12-21 is a Monday. 01:00 IST Monday = Sunday 19:30 UTC.
    const from = new Date("2026-12-19T00:00:00Z");
    const out = nextSlotTimes({ days: [1], time: "01:00", timezone: "Asia/Kolkata" }, from, 7);
    expect(iso(out)).toEqual(["2026-12-20T19:30:00.000Z"]);
  });

  it("never returns past or out-of-horizon slots", () => {
    const from = new Date("2026-12-21T09:00:00Z"); // Monday 09:00 UTC exactly
    const out = nextSlotTimes({ days: [1], time: "09:00", timezone: "UTC" }, from, 14);
    expect(iso(out)).toEqual(["2026-12-28T09:00:00.000Z", "2027-01-04T09:00:00.000Z"]);
    for (const d of out) {
      expect(d.getTime()).toBeGreaterThan(from.getTime());
      expect(d.getTime()).toBeLessThanOrEqual(from.getTime() + 14 * 86400000);
    }
  });

  it("daily schedule over 14 days yields 14 slots", () => {
    const out = nextSlotTimes({ days: [0, 1, 2, 3, 4, 5, 6], time: "23:30", timezone: "America/Sao_Paulo" }, new Date("2026-12-19T12:00:00Z"), 14);
    expect(out).toHaveLength(14);
  });

  it("returns [] for no days and throws for bad input", () => {
    expect(nextSlotTimes({ days: [], time: "09:00", timezone: "UTC" }, new Date(), 14)).toEqual([]);
    expect(() => nextSlotTimes({ days: [1], time: "25:00", timezone: "UTC" }, new Date(), 14)).toThrow();
    expect(() => nextSlotTimes({ days: [1], time: "09:00", timezone: "Mars/Olympus" }, new Date(), 14)).toThrow();
  });
});

describe("orderTopicsRoundRobin", () => {
  const t = (id: string, blogType: string, createdAt: number) => ({ id, blogType, createdAt });
  it("interleaves blog types, oldest first", () => {
    const out = orderTopicsRoundRobin([t("a2", "how-to", 3), t("b1", "listicle", 2), t("a1", "how-to", 1), t("c1", "news", 4)]);
    expect(out.map((x) => x.id)).toEqual(["a1", "b1", "c1", "a2"]);
  });
  it("rotates after the last used type", () => {
    const out = orderTopicsRoundRobin([t("a1", "how-to", 1), t("b1", "listicle", 2)], "how-to");
    expect(out.map((x) => x.id)).toEqual(["b1", "a1"]);
  });
});
