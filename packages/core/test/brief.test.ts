import { describe, expect, it } from "vitest";
import { briefFacts, dayBrief, figuresIn, judgeDay, sampleContract, unsupportedFigures, type Sample } from "../src/index";

const DAY = "2026-12-09";
const NOW = "2026-12-10T06:00:00Z";
const c = { ...sampleContract({ sample: false, id: "EAR-T" }), loan: undefined };
function day(edit: (s: Sample, h: number) => Sample = (s) => s): Sample[] {
  const out: Sample[] = [];
  for (let h = 0; h < 24; h++) for (const m of [7, 27, 47]) {
    const t = `${DAY}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00Z`;
    out.push(edit({
      id: `s-${h}-${m}`, contractId: c.id, t, source: "live",
      cex: c.venues.cex.map((k) => ({ exchangeId: k.exchangeId, found: true, spreadPct: 0.5, depthUpUsd: 40000, depthDownUsd: 40000, isStale: false, isAnomaly: false, lastTradedAt: t, volumeUsd: 1, priceUsd: 0.01 })),
      pools: c.venues.pools.map((p) => ({ address: p.address, reserveUsd: 400000, priceUsd: 0.01, makerLiquidityUsd: 200000, makerShare: 0.5 })),
      market: { solChange1hPct: 0.2, btcChange1hPct: 0.1, tokenChange1hPct: 0 },
    }, h));
  }
  return out;
}
const thin = (s: Sample, h: number) => (h >= 10 && h <= 13 ? { ...s, cex: s.cex.map((r) => (r.exchangeId === "gate" ? { ...r, depthUpUsd: 1000, depthDownUsd: 1000 } : r)) } : s);

describe("dayBrief", () => {
  it("says a clean day was met in every hour", () => {
    const j = judgeDay({ contract: c, day: DAY, samples: day(), now: NOW });
    const b = dayBrief(c, j);
    expect(b.headline).toBe(`TAIL on 9 December: ${c.maker.name} earned $493.15 of $493.15, paid on the agent's next round.`);
    expect(b.points).toEqual(["Every term was met in every hour Earnest read."]);
    expect(b.next).toBeUndefined();
  });
  it("names each breach with its hours and asks the maker to explain it", () => {
    const j = judgeDay({ contract: c, day: DAY, samples: day(thin), now: NOW });
    const b = dayBrief(c, j);
    expect(b.points.some((p) => /depth on Gate missed the term from 10:00 to 14:00 UTC, 4 hours\./.test(p))).toBe(true);
    expect(b.next).toMatch(/can explain the breach on the day's page/);
    // Everything the brief says is in the facts it is checked against.
    expect(unsupportedFigures([b.headline, ...b.points, b.next].join(" "), briefFacts(c, j))).toEqual([]);
  });
});

describe("unsupportedFigures", () => {
  it("normalises amounts and percentages, and leaves out hours and dates", () => {
    expect(figuresIn("Paid $1,234.50 (45.0%) at 14:00 on 9 December, 2026.")).toEqual(["$1234.5", "45%", "2026"]);
  });
  it("finds an amount or percentage the facts don't hold", () => {
    const facts = "Pay $493.15 of $493.15. Score 80%.";
    expect(unsupportedFigures("The maker earned $493.15, a score of 80%.", facts)).toEqual([]);
    expect(unsupportedFigures("The maker earned $493, a score of 80 percent.", facts)).toEqual([]);
    expect(unsupportedFigures("The maker earned $500 and scored 82%.", facts)).toEqual(["$500", "82%"]);
  });
});
