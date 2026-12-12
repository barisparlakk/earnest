import { describe, expect, it } from "vitest";
import { changeOver } from "../src/index";

const at = Date.parse("2026-12-12T16:30:00Z");
const min = 60_000;
/** Five-minute points from 80 minutes before `at` to `at`, price rising 1 per step from 100. */
const series = Array.from({ length: 17 }, (_, i) => [at - (80 - i * 5) * min, 100 + i] as [number, number]);

describe("changeOver", () => {
  it("measures the last hour from five-minute points", () => {
    // 60 minutes before `at` is step 4 (price 104); `at` is step 16 (price 116).
    expect(changeOver(series, at)).toBeCloseTo((116 / 104 - 1) * 100, 3);
  });

  it("uses the nearest points when the times don't line up exactly", () => {
    const shifted = series.map(([t, p]) => [t + 2 * min, p] as [number, number]);
    // the end point at at+2min is in the future and ignored; at-3min (115) and at-58min (104) are nearest
    expect(changeOver(shifted, at)).toBeCloseTo((115 / 104 - 1) * 100, 3);
  });

  it("returns null when the data doesn't reach back an hour, or is stale", () => {
    expect(changeOver(series.slice(10), at)).toBeNull();
    expect(changeOver(series.slice(0, 5), at)).toBeNull();
    expect(changeOver([], at)).toBeNull();
  });

  it("reports a drop as a negative change", () => {
    const crash = series.map(([t], i) => [t, i <= 4 ? 100 : 93] as [number, number]);
    expect(changeOver(crash, at)).toBeCloseTo(-7, 3);
  });
});
