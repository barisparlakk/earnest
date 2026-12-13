import { describe, expect, it } from "vitest";
import { fitReading, hoursIn, readExplanation, type Breach } from "../src/index";

const b = (over: Partial<Breach>): Breach => ({
  id: "x", contractId: "EAR-T", day: "2026-12-11", component: "depth", venue: "gate", venueName: "Gate", fromHour: 10, toHour: 13, hours: 4, worstValue: 1000, threshold: 25000, ...over,
});
const gate = b({ id: "gate-depth" });
const pool = b({ id: "pool", component: "pool", venue: "pool-addr", venueName: "PumpSwap TAIL/SOL", fromHour: 2, toHour: 3, hours: 2 });
const breaches = [gate, pool];

describe("readExplanation", () => {
  it("reads an exchange outage and the venue it names", () => {
    const r = readExplanation("Gate's API went down, we couldn't quote there from 10:00 to 14:00 UTC.", breaches);
    expect(r).toMatchObject({ category: "exchange_outage", breachId: "gate-depth", fromHour: 10, toHour: 13, venue: "gate", source: "keywords" });
    expect(r.matched).toContain("went down");
  });
  it("reads a market move and the pool it names, with no venue for the pool", () => {
    const r = readExplanation("SOL crashed and we pulled the pool position to cut losses.", breaches);
    expect(r).toMatchObject({ category: "market_move", breachId: "pool", fromHour: 2, toHour: 3 });
    expect(r.venue).toBeUndefined();
  });
  it("puts the maker's own mistake ahead of the market it blames alongside", () => {
    expect(readExplanation("Our bot crashed when the market fell.", breaches).category).toBe("mistake");
  });
  it("reads the maker's maintenance, but an exchange's maintenance as an outage", () => {
    expect(readExplanation("Planned maintenance on our quoting servers.", breaches).category).toBe("maintenance");
    expect(readExplanation("Gate had scheduled maintenance and halted the market.", breaches).category).toBe("exchange_outage");
  });
  it("says other, over the longest breach, when nothing fits", () => {
    expect(readExplanation("We'd rather not say.", breaches)).toMatchObject({ category: "other", breachId: "gate-depth", fromHour: 10, toHour: 13 });
    expect(readExplanation("Nothing to add.", [])).toMatchObject({ category: "other", breachId: undefined, fromHour: 0, toHour: 23 });
  });
});

describe("hoursIn", () => {
  it("reads ranges as the ledger writes them, ending the hour before", () => {
    expect(hoursIn("from 10:00 to 14:00 UTC")).toEqual({ fromHour: 10, toHour: 13 });
    expect(hoursIn("between 2pm and 4pm")).toEqual({ fromHour: 14, toHour: 15 });
    expect(hoursIn("around 09:00 utc")).toEqual({ fromHour: 9, toHour: 9 });
  });
  it("doesn't read amounts as hours", () => {
    expect(hoursIn("the spread was 2 to 3 wide")).toBeNull();
    expect(hoursIn("no time given")).toBeNull();
  });
});

describe("fitReading", () => {
  const fallback = readExplanation("Gate was down 10:00-14:00 UTC", breaches);
  it("keeps a reading that fits the day", () => {
    expect(fitReading({ category: "maintenance", breachId: "pool", fromHour: 2, toHour: 3, source: "claude" }, breaches, fallback))
      .toMatchObject({ category: "maintenance", breachId: "pool", fromHour: 2, toHour: 3, venue: undefined, source: "claude" });
  });
  it("replaces what doesn't: an unknown reason, a breach that isn't there, hours out of range, hours backwards", () => {
    const r = fitReading({ category: "aliens" as never, breachId: "nope", fromHour: 30, toHour: 5, source: "claude" }, breaches, fallback);
    expect(r).toMatchObject({ category: "exchange_outage", breachId: "gate-depth", fromHour: 5, toHour: 10, venue: "gate" });
  });
});
