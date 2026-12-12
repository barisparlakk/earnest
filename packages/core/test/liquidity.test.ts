import { describe, expect, it } from "vitest";
import { makerPosition, type LiquidityEvent } from "../src/index";

const POOL = "pool1";
const ev = (t: string, kind: "add" | "remove", base: number, quote: number, wallet = "maker", prices: [number, number] = [0, 0]): LiquidityEvent => ({
  id: `${t}:${kind}:${wallet}`, pool: POOL, t, kind, wallet, txHash: t, baseAmount: base, quoteAmount: quote,
  basePriceUsd: prices[0], quotePriceUsd: prices[1], volumeUsd: 0,
});

describe("makerPosition", () => {
  it("values an open position at current prices", () => {
    const p = makerPosition([ev("2026-12-01T00:00:00Z", "add", 1000, 500)], ["maker"], POOL, "2026-12-02T00:00:00Z", 0.5, 1);
    expect(p.usd).toBeCloseTo(1000, 6);
  });

  it("revalues the position when the price moves, the way the pool does", () => {
    // Price halves: a full-range position keeps its units and is worth 1/√2 as much.
    const p = makerPosition([ev("2026-12-01T00:00:00Z", "add", 1000, 500)], ["maker"], POOL, "2026-12-02T00:00:00Z", 0.25, 1);
    expect(p.usd).toBeCloseTo(1000 / Math.SQRT2, 6);
    expect(p.base).toBeCloseTo(1414.21, 1);
    expect(p.quote).toBeCloseTo(353.55, 1);
  });

  it("puts a wallet that fully left after a price move at zero, not at its leftover leg", () => {
    // Added 10,000 base + 5,000 quote at $0.50. The price halved, so the exit returned more base and less quote.
    const events = [ev("2026-09-13T00:00:00Z", "add", 10_000, 5_000), ev("2026-09-14T00:00:00Z", "remove", 14_142.1356, 3_535.5339)];
    const p = makerPosition(events, ["maker"], POOL, "2026-12-12T00:00:00Z", 0.25, 1);
    expect(p.usd).toBeLessThan(0.01);
  });

  it("counts a single-sided add by its value at the event's prices", () => {
    const p = makerPosition([ev("2026-12-01T00:00:00Z", "add", 0, 1000, "maker", [0.5, 1])], ["maker"], POOL, "2026-12-02T00:00:00Z", 0.5, 1);
    expect(p.usd).toBeCloseTo(1000, 6);
  });

  it("ignores other wallets, other pools and events after the reading", () => {
    const events = [
      ev("2026-12-01T00:00:00Z", "add", 100, 100),
      ev("2026-12-01T00:00:00Z", "add", 100, 100, "someone"),
      { ...ev("2026-12-01T00:00:00Z", "add", 100, 100), pool: "other" },
      ev("2026-12-03T00:00:00Z", "add", 100, 100),
    ];
    expect(makerPosition(events, ["maker"], POOL, "2026-12-02T00:00:00Z", 1, 1).usd).toBeCloseTo(200, 6);
  });
});
