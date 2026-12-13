import { describe, expect, it } from "vitest";
import { judgeDay, NO_TICKER, sampleContract, type MakerExplanation, type Sample } from "../src/index";

// The two cases from the 13 December review that paid the maker more than the readings support.
const DAY = "2026-12-09";
const NOW = "2026-12-10T06:00:00Z";
const c = { ...sampleContract({ sample: false, id: "EAR-T" }), loan: undefined };

/** Three readings an hour, all within terms. `edit` changes one sample. */
function day(edit: (s: Sample, h: number, i: number) => Sample = (s) => s): Sample[] {
  const out: Sample[] = [];
  for (let h = 0; h < 24; h++) [7, 27, 47].forEach((m, i) => {
    const t = `${DAY}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00Z`;
    out.push(edit({
      id: `s-${h}-${m}`, contractId: c.id, t, source: "live",
      cex: c.venues.cex.map((k) => ({ exchangeId: k.exchangeId, found: true, spreadPct: 0.5, depthUpUsd: 40000, depthDownUsd: 40000, isStale: false, isAnomaly: false, lastTradedAt: t, volumeUsd: 1, priceUsd: 0.01 })),
      pools: c.venues.pools.map((p) => ({ address: p.address, reserveUsd: 400000, priceUsd: 0.01, makerLiquidityUsd: 200000, makerShare: 0.5 })),
      market: { solChange1hPct: 0.2, btcChange1hPct: 0.1, tokenChange1hPct: 0 },
    }, h, i));
  });
  return out;
}
const judge = (samples: Sample[], explanations: MakerExplanation[] = []) => judgeDay({ contract: c, day: DAY, samples, now: NOW, explanations });
const ex = (over: Partial<MakerExplanation>): MakerExplanation =>
  ({ id: "e", contractId: c.id, breachId: "", day: DAY, at: NOW, category: "market_move", fromHour: 0, toHour: 23, statement: "x", ...over });
const inHours = (h: number) => h >= 5 && h <= 19;
const gate = (s: Sample, edit: (r: Sample["cex"][number]) => Sample["cex"][number]) => ({ ...s, cex: s.cex.map((r) => (r.exchangeId === "gate" ? edit(r) : r)) });

describe("a ticker missing from CoinGecko's answer", () => {
  // Gate's ticker is absent for 15 hours: CoinGecko answered, the venue wasn't in it.
  const gone = day((s, h) => (inHours(h) ? gate(s, (r) => ({ ...r, found: false, spreadPct: null, depthUpUsd: null, depthDownUsd: null })) : s));

  it("is not paid as met: the hours are held and the day waits for the founder", () => {
    const full = judge(day());
    const j = judge(gone);
    expect(full.payUsd).toBe(493.15);
    expect(j.payUsd).toBeLessThan(full.payUsd);
    expect(j.needsFounder).toBe(true);
    expect(j.status).toBe("awaiting_founder");
    const cells = j.cells.filter((x) => x.venue === "gate" && inHours(x.hour));
    expect(cells.every((x) => x.status === "missed" && x.reason === NO_TICKER)).toBe(true);
    const f = j.findings.find((x) => x.kind === "missing_ticker");
    expect(f).toMatchObject({ severity: "serious", venue: "gate", title: "No Gate ticker in 15 hours" });
    expect(f?.hours).toHaveLength(15);
  });
  it("doesn't flag snapshot gaming from hours nobody could see", () => {
    expect(judge(gone).findings.some((x) => x.kind === "snapshot_gaming")).toBe(false);
  });
  it("holds an hour only when the ticker was missing from at least half its readings", () => {
    const once = day((s, h, i) => (inHours(h) && i === 0 ? gate(s, (r) => ({ ...r, found: false, spreadPct: null, depthUpUsd: null, depthDownUsd: null })) : s));
    const j = judge(once);
    expect(j.payUsd).toBe(493.15);
    expect(j.findings.some((x) => x.kind === "missing_ticker")).toBe(false);
  });
  it("still counts Earnest's own gaps for the maker: no sample, or the venue not read", () => {
    const noSamples = day().filter((s) => !inHours(Number(s.t.slice(11, 13))) || Number(s.t.slice(11, 13)) % 2);
    expect(judge(noSamples).payUsd).toBe(493.15);
    const notRead = day((s, h) => (inHours(h) ? { ...s, cex: s.cex.filter((r) => r.exchangeId !== "gate") } : s));
    const j = judge(notRead);
    expect(j.payUsd).toBe(493.15);
    expect(j.findings.some((x) => x.kind === "missing_ticker")).toBe(false);
  });
  it("is excused by a market-wide crash, like any other miss", () => {
    const crash = gone.map((s) => ({ ...s, market: { ...s.market, solChange1hPct: -6 } }));
    expect(judge(crash).findings.some((x) => x.kind === "missing_ticker")).toBe(false);
  });
  it("is not proof of an exchange outage", () => {
    const j = judge(gone, [ex({ category: "exchange_outage", venue: "gate", statement: "Gate was down all day." })]);
    const f = j.findings.find((x) => x.kind.startsWith("explanation_"))!;
    expect(f.kind).toBe("explanation_rejected");
    expect(f.detail).toContain("A missing ticker is also what a desk that stopped quoting looks like");
    expect(j.payUsd).toBe(judge(gone).payUsd);
    expect(j.status).toBe("awaiting_founder");
  });
  it("still accepts a stale ticker as an outage", () => {
    const stale = day((s, h) => (inHours(h) ? gate(s, (r) => ({ ...r, isStale: true, depthUpUsd: 100, depthDownUsd: 100 })) : s));
    const j = judge(stale, [ex({ category: "exchange_outage", venue: "gate", statement: "Gate was down." })]);
    expect(j.payUsd).toBe(493.15);
  });
});

describe("a market move short of a crash", () => {
  // The review's case: the maker pulls its pool position for 15 hours, SOL falls 2.6% in one reading each hour,
  // and the maker says the market moved all day. Before the fix this paid $493.15.
  const pulled = day((s, h, i) => {
    if (!inHours(h)) return s;
    const x = { ...s, pools: s.pools.map((p) => ({ ...p, makerLiquidityUsd: 0 })) };
    return i === 0 ? { ...x, market: { ...x.market, solChange1hPct: -2.6 } } : x;
  });

  it("doesn't excuse a pool pulled to nothing", () => {
    const without = judge(pulled);
    const j = judge(pulled, [ex({ statement: "The market moved against us all day." })]);
    expect(without.payUsd).toBe(385.3);
    expect(j.payUsd).toBe(385.3);
    expect(j.findings.find((x) => x.kind === "explanation_rejected")?.detail).toContain("SOL or BTC fell 2.6% at most, too little to explain readings that far short");
  });
  it("excuses a pool no further short than SOL fell", () => {
    const dipped = pulled.map((s) => ({ ...s, pools: s.pools.map((p) => ({ ...p, makerLiquidityUsd: p.makerLiquidityUsd === 0 ? 147_000 : p.makerLiquidityUsd })) }));
    const j = judge(dipped, [ex({ statement: "SOL fell and our position's value with it." })]);
    expect(j.findings.some((x) => x.kind === "explanation_accepted")).toBe(true);
    expect(j.payUsd).toBe(493.15);
  });
  it("never excuses a wide spread", () => {
    const wide = day((s, h, i) => {
      if (!inHours(h)) return s;
      const x = gate(s, (r) => ({ ...r, spreadPct: 3 }));
      return i === 0 ? { ...x, market: { ...x.market, btcChange1hPct: -4 } } : x;
    });
    const j = judge(wide, [ex({ venue: "gate", statement: "BTC dropped." })]);
    expect(j.findings.find((x) => x.kind === "explanation_rejected")?.detail).toContain("doesn't widen a market maker's spread");
    expect(j.payUsd).toBe(judge(wide).payUsd);
  });
});
