import { describe, expect, it } from "vitest";
import { buildLedger, canonicalJson, dailyFeeUsd, judgeDay, parseMemo, sampleContract, sha256Hex, type MakerExplanation, type Sample, type WalletTrade } from "../src/index";

const c = sampleContract({ sample: false, id: "EAR-T" });
const DAY = "2026-12-09";
const NOW = "2026-12-10T06:00:00Z";

type Tweak = { gateDepth?: number; gateSpread?: number; gateStale?: boolean; pool?: number; sol?: number };
/** Three readings an hour (minutes 7, 27, 47), all within terms unless tweak(hour, minute) says otherwise. */
function day(tweak: (h: number, m: number) => Tweak = () => ({}), minutes = [7, 27, 47]): Sample[] {
  const out: Sample[] = [];
  for (let h = 0; h < 24; h++) for (const m of minutes) {
    const t = `${DAY}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00Z`;
    const w = tweak(h, m);
    out.push({
      id: `s-${h}-${m}`, contractId: c.id, t, source: "live",
      cex: c.venues.cex.map((k) => ({
        exchangeId: k.exchangeId, found: true,
        spreadPct: k.exchangeId === "gate" ? w.gateSpread ?? 0.5 : 0.5,
        depthUpUsd: k.exchangeId === "gate" ? w.gateDepth ?? 40000 : 40000,
        depthDownUsd: k.exchangeId === "gate" ? w.gateDepth ?? 40000 : 40000,
        isStale: k.exchangeId === "gate" && !!w.gateStale, isAnomaly: false,
        lastTradedAt: t, volumeUsd: 100000, priceUsd: 0.01,
      })),
      pools: c.venues.pools.map((p) => ({ address: p.address, reserveUsd: 400000, priceUsd: 0.01, makerLiquidityUsd: w.pool ?? 200000, makerShare: 0.5 })),
      market: { solChange1hPct: w.sol ?? 0.2, btcChange1hPct: 0.1, tokenChange1hPct: 0 },
    });
  }
  return out;
}

const judge = (samples: Sample[], extra: Partial<Parameters<typeof judgeDay>[0]> = {}) =>
  judgeDay({ contract: c, day: DAY, samples, now: NOW, ...extra });

describe("judgeDay", () => {
  it("pays the full daily fee when every term is met", () => {
    const j = judge(day());
    expect(j.score).toBe(1);
    expect(j.payUsd).toBeCloseTo(dailyFeeUsd(c), 2);
    expect(j.breaches).toHaveLength(0);
    expect(j.status).toBe("ready");
  });

  it("finds a breach after two missed hours in a row and pays less", () => {
    const j = judge(day((h) => (h >= 14 && h <= 17 ? { gateDepth: 5000 } : {})));
    expect(j.breaches).toHaveLength(1);
    expect(j.breaches[0]).toMatchObject({ component: "depth", venue: "gate", fromHour: 14, toHour: 17, hours: 4 });
    expect(j.score).toBeLessThan(1);
    expect(j.payUsd + j.heldUsd).toBeCloseTo(dailyFeeUsd(c), 2);
  });

  it("does not call one missed hour a breach", () => {
    expect(judge(day((h) => (h === 9 ? { gateDepth: 5000 } : {}))).breaches).toHaveLength(0);
  });

  it("meets an hour when at least half its readings met", () => {
    const j = judge(day((h, m) => (h === 3 && m === 47 ? { gateDepth: 5000 } : {})));
    const cell = j.cells.find((x) => x.component === "depth" && x.venue === "gate" && x.hour === 3)!;
    expect(cell.status).toBe("met");
  });

  it("excuses hours with a market-wide crash", () => {
    const j = judge(day((h) => (h >= 14 && h <= 17 ? { gateDepth: 5000, sol: -7 } : {})));
    expect(j.breaches).toHaveLength(0);
    expect(j.score).toBe(1);
    expect(j.findings.some((f) => f.kind === "market_crash")).toBe(true);
  });

  it("excuses an exchange that looks down for up to two hours", () => {
    const j = judge(day((h) => (h >= 2 && h <= 3 ? { gateDepth: 5000, gateStale: true } : {})));
    expect(j.score).toBe(1);
    expect(j.findings.some((f) => f.kind === "exchange_outage" && f.venue === "gate")).toBe(true);
  });

  it("counts hours with no readings in the maker's favour", () => {
    const samples = day().filter((s) => !s.t.includes("T05:") && !s.t.includes("T06:"));
    const j = judge(samples);
    expect(j.score).toBe(1);
    expect(j.findings.some((f) => f.kind === "agent_offline")).toBe(true);
  });

  it("catches depth that only shows up near the top of the hour", () => {
    const j = judge(day((_, m) => (m === 2 || m === 58 ? {} : { gateDepth: 5000 }), [2, 20, 40, 58]));
    expect(j.findings.some((f) => f.kind === "snapshot_gaming" && f.venue === "gate")).toBe(true);
    const gate = j.cells.filter((x) => x.component === "depth" && x.venue === "gate");
    expect(gate.every((x) => x.status === "missed")).toBe(true);
  });

  it("holds the whole day when loaned tokens are sold past the allowance", () => {
    const trades: WalletTrade[] = [{
      id: "tr1", wallet: c.maker.wallets[0], t: `${DAY}T12:00:00Z`, side: "sell", tokenAmount: 900_000, volumeUsd: 9000, txHash: "x", pool: c.venues.pools[0].address,
    } as WalletTrade];
    const j = judge(day(), { trades });
    expect(j.score).toBe(0);
    expect(j.needsFounder).toBe(true);
    expect(j.status).toBe("awaiting_founder");
  });

  it("waits for the founder above the hold threshold, then applies the decision", () => {
    const samples = day((h) => (h >= 8 && h <= 19 ? { gateDepth: 5000, pool: 50000 } : {}));
    const j = judge(samples);
    expect(j.status).toBe("awaiting_founder");
    const released = judge(samples, { founder: { id: "fd", contractId: c.id, day: DAY, at: NOW, choice: "release_full", statement: "Release it." } });
    expect(released.status).toBe("ready");
    expect(released.payUsd).toBeCloseTo(dailyFeeUsd(c), 2);
  });

  it("accepts a maintenance explanation only while grace hours remain", () => {
    const samples = day((h) => (h >= 14 && h <= 15 ? { gateDepth: 5000 } : {}));
    const ex = { id: "ex", contractId: c.id, day: DAY, at: NOW, category: "maintenance" as const, breachId: "", fromHour: 14, toHour: 15, venue: "gate", statement: "Rebalancing." };
    expect(judge(samples, { explanations: [ex] }).score).toBe(1);
    const spent = judge(samples, { explanations: [ex], graceUsedBefore: c.rules.graceHoursPerMonth });
    expect(spent.score).toBeLessThan(1);
    expect(spent.findings.some((f) => f.kind === "explanation_rejected")).toBe(true);
  });

  it("rejects an outage claim when the exchange was trading normally", () => {
    const samples = day((h) => (h >= 14 && h <= 17 ? { gateDepth: 5000 } : {}));
    const ex = { id: "ex", contractId: c.id, day: DAY, at: NOW, category: "exchange_outage" as const, breachId: "", fromHour: 14, toHour: 17, venue: "gate", statement: "Gate was down." };
    const j = judge(samples, { explanations: [ex] });
    expect(j.findings.some((f) => f.kind === "explanation_rejected")).toBe(true);
    expect(j.score).toBe(judge(samples).score);
  });
});

describe("maker explanations reach only the breach, hour by hour", () => {
  const ex = (over: Partial<MakerExplanation>): MakerExplanation => ({ id: "ex", contractId: c.id, day: DAY, at: NOW, category: "exchange_outage", breachId: "", fromHour: 0, toHour: 23, statement: "It wasn't us.", ...over });
  const said = (j: ReturnType<typeof judge>) => j.findings.find((f) => f.kind.startsWith("explanation_"))!;
  const row = (j: ReturnType<typeof judge>, component: string, venue: string, from: number, to: number) =>
    Object.fromEntries(j.cells.filter((x) => x.component === component && x.venue === venue && x.hour >= from && x.hour <= to).map((x) => [x.hour, x.status]));

  it("doesn't let one stale Gate reading excuse a pool pulled for 15 hours", () => {
    // The pool position sits at $50,000 against $150,000 from 05:00 to 20:00; Gate's ticker was stale once, at 10:27.
    const samples = day((h, m) => ({ ...(h >= 5 && h <= 19 ? { pool: 50_000 } : {}), ...(h === 10 && m === 27 ? { gateStale: true } : {}) }));
    const plain = judge(samples);
    expect(plain.breaches).toMatchObject([{ component: "pool", fromHour: 5, toHour: 19 }]);
    for (const breachId of [plain.breaches[0].id, ""]) {
      const j = judge(samples, { explanations: [ex({ breachId, statement: "Gate was down." })] });
      expect(said(j).kind).toBe("explanation_rejected");
      expect(said(j).detail).toContain("doesn't move liquidity in an onchain pool");
      expect(j.score).toBe(plain.score);
    }
  });

  it("excuses only the hours the exchange looked down in at least half the readings", () => {
    // Gate depth is short 14:00–18:00. Two of three readings are stale at 15:00, one of three at 16:00.
    const samples = day((h, m) => (h >= 14 && h <= 17 ? { gateDepth: 5000, gateStale: (h === 15 && m < 40) || (h === 16 && m === 7) } : {}));
    expect(judge(samples).breaches).toMatchObject([{ venue: "gate", fromHour: 14, toHour: 17 }]);
    const j = judge(samples, { explanations: [ex({ venue: "gate", fromHour: 14, toHour: 17, statement: "Gate was down." })] });
    expect(said(j)).toMatchObject({ kind: "explanation_accepted", hours: [14, 15, 16, 17], evidence: { excusedHours: [15] } });
    expect(said(j).detail).toContain("In 14:00–15:00, 16:00–18:00 UTC most readings were fresh");
    expect(row(j, "depth", "gate", 14, 17)).toEqual({ 14: "missed", 15: "excused", 16: "missed", 17: "missed" });
  });

  it("clamps the hours claimed to the breach, so a whole-day claim spends only the breach's grace hours", () => {
    // A two-hour breach at 14:00 and a lone missed hour at 20:00, which is no breach.
    const samples = day((h) => (h === 14 || h === 15 || h === 20 ? { gateDepth: 5000 } : {}));
    const j = judge(samples, { explanations: [ex({ category: "maintenance", venue: "gate", statement: "Rebalancing." })] });
    expect(said(j)).toMatchObject({ kind: "explanation_accepted", hours: [14, 15] });
    expect(j.graceHoursUsed).toBe(2);
    expect(row(j, "depth", "gate", 14, 20)).toMatchObject({ 14: "excused", 15: "excused", 20: "missed" });
  });

  it("keeps to the breach it was given for, and excuses nothing outside its hours", () => {
    const samples = day((h) => ([14, 15, 18, 19].includes(h) ? { gateDepth: 5000 } : {}));
    const [first, second] = judge(samples).breaches;
    expect([first.fromHour, second.fromHour]).toEqual([14, 18]);
    const j = judge(samples, { explanations: [ex({ category: "maintenance", breachId: first.id, venue: "gate", statement: "Rebalancing." })] });
    expect(row(j, "depth", "gate", 14, 19)).toMatchObject({ 14: "excused", 15: "excused", 18: "missed", 19: "missed" });
    const outside = judge(samples, { explanations: [ex({ category: "maintenance", breachId: first.id, venue: "gate", fromHour: 16, toHour: 17, statement: "Rebalancing." })] });
    expect(said(outside).kind).toBe("explanation_rejected");
    expect(said(outside).detail).toContain("It names no hour of the breach (14:00–16:00 UTC)");
    expect(outside.graceHoursUsed).toBe(0);
  });
});

describe("ledger and evidence", () => {
  it("hashes the evidence into the memo, and the hash changes when a reading does", async () => {
    const samples = day();
    const input = { contract: c, samples, events: [], trades: [], explanations: [], founder: [], calls: [], settlements: [], now: NOW };
    const a = await buildLedger(input);
    const d = a.days.find((x) => x.judgment.day === DAY)!;
    expect(d.sha256).toBe(await sha256Hex(d.canonical));
    expect(parseMemo(d.memo)).toMatchObject({ contractId: c.id, day: DAY, payBps: 10000, sha256: d.sha256 });

    const changed = samples.map((s, i) => (i === 10 ? { ...s, cex: s.cex.map((r) => ({ ...r, spreadPct: 0.51 })) } : s));
    const b = await buildLedger({ ...input, samples: changed });
    expect(b.days.find((x) => x.judgment.day === DAY)!.sha256).not.toBe(d.sha256);
  });

  it("marks a day settled once a payment is confirmed", async () => {
    const samples = day();
    const input = { contract: c, samples, events: [], trades: [], explanations: [], founder: [], calls: [], settlements: [], now: NOW };
    const a = await buildLedger(input);
    const d = a.days.find((x) => x.judgment.day === DAY)!;
    const b = await buildLedger({ ...input, settlements: [{ contractId: c.id, day: DAY, at: NOW, evidenceSha256: d.sha256, payUsd: d.judgment.payUsd, heldUsd: 0, payUnits: "1", memo: d.memo, network: "devnet", status: "confirmed", signature: "sig" }] });
    expect(b.days.find((x) => x.judgment.day === DAY)!.judgment.status).toBe("settled");
    expect(b.totals.paidUsd).toBeCloseTo(d.judgment.payUsd, 2);
  });

  it("canonical JSON ignores key order", () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe(canonicalJson({ a: { c: 3, d: 2 }, b: 1 }));
  });
});

describe("coverage", () => {
  it("doesn't count hours before the contract opened, either way", () => {
    const opened = { ...c, createdAt: `${DAY}T18:02:00Z` };
    const j = judgeDay({ contract: opened, day: DAY, samples: day().filter((s) => s.t >= `${DAY}T18`), now: NOW });
    expect(j.coverage).toEqual({ hours: 6, recorded: 6 });
    expect(j.findings.some((f) => f.kind === "agent_offline")).toBe(false);
    expect(j.cells.find((x) => x.hour === 3)?.reason).toBe("Before the contract opened");
    expect(j.status).toBe("ready");
  });

  it("holds a day with readings in under half its hours for the founder", () => {
    const j = judge(day().filter((s) => s.t.slice(11, 13) < "10"));
    expect(j.coverage).toEqual({ hours: 24, recorded: 10 });
    expect(j.findings.find((f) => f.kind === "agent_offline")?.severity).toBe("warn");
    expect(j.needsFounder).toBe(true);
    expect(j.status).toBe("awaiting_founder");
  });

  it("holds a day with no readings at all instead of paying it in full", () => {
    const j = judge([]);
    expect(j.coverage).toEqual({ hours: 24, recorded: 0 });
    expect(j.status).toBe("awaiting_founder");
  });

  it("notes a small recording gap but still pays it in the maker's favour", () => {
    const j = judge(day().filter((s) => !["04", "05"].includes(s.t.slice(11, 13))));
    expect(j.coverage).toEqual({ hours: 24, recorded: 22 });
    expect(j.findings.find((f) => f.kind === "agent_offline")).toMatchObject({ severity: "info", hours: [4, 5] });
    expect(j.score).toBe(1);
    expect(j.status).toBe("ready");
  });

  it("doesn't excuse a thin book whose last trade is old while the ticker is fresh", () => {
    const s = day((h) => (h >= 10 && h <= 12 ? { gateDepth: 5000 } : {})).map((x) => ({
      ...x, cex: x.cex.map((r) => ({ ...r, lastTradedAt: `${DAY}T00:00:00Z`, lastFetchAt: x.t })),
    }));
    const j = judge(s);
    expect(j.findings.some((f) => f.kind === "exchange_outage")).toBe(false);
    expect(j.breaches).toHaveLength(1);
  });
});
