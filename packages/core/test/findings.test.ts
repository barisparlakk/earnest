import { describe, expect, it } from "vitest";
import { buildLedger, generatePreview, judgeDay, parseMemo, sampleContract, type MakerExplanation, type Sample, type WalletTrade } from "../src/index";

const DAY = "2026-12-09";
const NOW = "2026-12-10T06:00:00Z";
const noLoan = { ...sampleContract({ sample: false, id: "EAR-T" }), loan: undefined };

/** Three readings an hour, all within terms; tweak(hour) sets the market moves. */
function day(tweak: (h: number) => Partial<Sample["market"]> = () => ({})): Sample[] {
  const c = noLoan;
  const out: Sample[] = [];
  for (let h = 0; h < 24; h++) for (const m of [7, 27, 47]) {
    const t = `${DAY}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00Z`;
    out.push({
      id: `s-${h}-${m}`, contractId: c.id, t, source: "live",
      cex: c.venues.cex.map((k) => ({ exchangeId: k.exchangeId, found: true, spreadPct: 0.5, depthUpUsd: 40000, depthDownUsd: 40000, isStale: false, isAnomaly: false, lastTradedAt: t, volumeUsd: 1, priceUsd: 0.01 })),
      pools: c.venues.pools.map((p) => ({ address: p.address, reserveUsd: 400000, priceUsd: 0.01, makerLiquidityUsd: 200000, makerShare: 0.5 })),
      market: { solChange1hPct: 0.2, btcChange1hPct: 0.1, tokenChange1hPct: 0, ...tweak(h) },
    });
  }
  return out;
}
const trade = (id: string, side: "sell" | "buy", tokenAmount: number, t = `${DAY}T10:00:00Z`): WalletTrade =>
  ({ id, wallet: "w", t, txHash: id, pool: "p", side, tokenAmount, volumeUsd: tokenAmount * 0.01 });
const judge = (samples: Sample[], extra: Partial<Parameters<typeof judgeDay>[0]> = {}) =>
  judgeDay({ contract: noLoan, day: DAY, samples, now: NOW, ...extra });
const pay = (j: ReturnType<typeof judgeDay>) => ({ score: j.score, payUsd: j.payUsd, heldUsd: j.heldUsd, needsFounder: j.needsFounder, status: j.status });

describe("maker_trades", () => {
  const trades = [trade("a", "sell", 8000), trade("b", "sell", 4300), trade("c", "buy", 4100), trade("d", "sell", 999, "2026-12-08T10:00:00Z")];

  it("notes the day's trades on a contract with no loan, without touching the pay", () => {
    const j = judge(day(), { trades });
    const f = j.findings.find((x) => x.kind === "maker_trades");
    expect(f).toMatchObject({ severity: "info", title: "Maker wallets sold 12.3k TAIL and bought 4.1k" });
    expect(f?.detail).toContain("lends no tokens");
    expect(pay(j)).toEqual(pay(judge(day())));
  });
  it("says nothing on a day without trades", () => {
    expect(judge(day(), { trades: [trade("d", "sell", 999, "2026-12-08T10:00:00Z")] }).findings.some((x) => x.kind === "maker_trades")).toBe(false);
  });
  it("leaves a contract with a loan to the loan check", () => {
    const withLoan = sampleContract({ sample: false, id: "EAR-T" });
    const j = judgeDay({ contract: withLoan, day: DAY, samples: day(), trades, now: NOW });
    expect(j.findings.some((x) => x.kind === "maker_trades")).toBe(false);
  });
});

describe("token_move", () => {
  it("lists the hours the token fell by the crash limit, as information only", () => {
    const j = judge(day((h) => (h === 5 || h === 6 ? { tokenChange1hPct: -7.46 } : h === 9 ? { tokenChange1hPct: -4.9 } : {})));
    const f = j.findings.find((x) => x.kind === "token_move");
    expect(f).toMatchObject({ severity: "info", hours: [5, 6], title: "TAIL itself fell 7.5% within an hour" });
    expect(f?.detail).toMatch(/isn't excused/);
    expect(pay(j)).toEqual(pay(judge(day())));
  });
  it("is absent when the token only slipped", () => {
    expect(judge(day(() => ({ tokenChange1hPct: -4.9 }))).findings.some((x) => x.kind === "token_move")).toBe(false);
  });
});

describe("market_move explanations", () => {
  const miss = (h: number) => (h >= 10 && h <= 13 ? { gate: true } : {});
  // Gate depth falls short for four hours.
  const short = (s: Sample[]) => s.map((x) => (miss(Number(x.t.slice(11, 13))).gate
    ? { ...x, cex: x.cex.map((r) => (r.exchangeId === "gate" ? { ...r, depthUpUsd: 5000, depthDownUsd: 5000 } : r)) } : x));
  const ex = (): MakerExplanation => ({ id: "e", contractId: "EAR-T", breachId: "b", day: DAY, at: NOW, category: "market_move", fromHour: 10, toHour: 13, venue: "gate", statement: "The token dumped." });
  const judgeWith = (move: (h: number) => Partial<Sample["market"]>) => judge(short(day(move)), { explanations: [ex()] });

  it("accepts the token falling half the crash limit, and says it was the token", () => {
    const j = judgeWith((h) => (h === 11 ? { tokenChange1hPct: -2.6 } : {}));
    const f = j.findings.find((x) => x.kind.startsWith("explanation_"));
    expect(f?.kind).toBe("explanation_accepted");
    expect(f?.detail).toMatch(/TAIL itself fell at least 2.5%/);
    expect(f?.detail).toMatch(/SOL and BTC held steady/);
    expect(j.payUsd).toBeGreaterThan(judge(short(day())).payUsd);
  });
  it("still rejects a calm token", () => {
    const j = judgeWith((h) => (h === 11 ? { tokenChange1hPct: -2.4 } : {}));
    expect(j.findings.find((x) => x.kind.startsWith("explanation_"))?.kind).toBe("explanation_rejected");
  });
  it("keeps the old wording when SOL or BTC moved and the token did not", () => {
    const j = judgeWith((h) => (h === 11 ? { solChange1hPct: -3 } : {}));
    expect(j.findings.find((x) => x.kind === "explanation_accepted")?.detail).toContain("SOL or BTC fell at least 2.5% within an hour during that window (3 samples).");
  });
  it("names both when both moved", () => {
    const j = judgeWith((h) => (h === 11 ? { solChange1hPct: -3, tokenChange1hPct: -3 } : {}));
    expect(j.findings.find((x) => x.kind === "explanation_accepted")?.detail).toMatch(/SOL or BTC fell.*and TAIL itself fell/);
  });
});

describe("the sample's days", () => {
  it("pay, score, hold and status are unchanged by the new findings", async () => {
    const p = generatePreview();
    const want: Record<string, { score: number; payUsd: number; heldUsd: number; needsFounder: boolean; status: string }> = {
      "2026-12-08": { score: 1, payUsd: 493.15, heldUsd: 0, needsFounder: false, status: "ready" },
      "2026-12-09": { score: 1, payUsd: 493.15, heldUsd: 0, needsFounder: false, status: "ready" },
      "2026-12-10": { score: 0.8, payUsd: 394.52, heldUsd: 98.63, needsFounder: true, status: "ready" },
      "2026-12-11": { score: 0.8792, payUsd: 433.58, heldUsd: 59.57, needsFounder: true, status: "ready" },
    };
    const ledger = await buildLedger({ ...p, settlements: [], now: p.now });
    for (const [d, w] of Object.entries(want)) expect(pay(ledger.days.find((x) => x.judgment.day === d)!.judgment), d).toEqual(w);
    expect(parseMemo(ledger.days.find((x) => x.judgment.day === "2026-12-11")!.memo)?.payBps).toBe(8792);
  });
  it("shows the token's own crash on 2026-12-09 and nothing new elsewhere", async () => {
    const p = generatePreview();
    const ledger = await buildLedger({ ...p, settlements: [], now: p.now });
    const kinds = (d: string) => ledger.days.find((x) => x.judgment.day === d)!.judgment.findings.map((f) => f.kind);
    expect(kinds("2026-12-09")).toContain("token_move");
    for (const d of ["2026-12-08", "2026-12-10", "2026-12-11"]) expect(kinds(d)).not.toContain("token_move");
    for (const d of ["2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11"]) expect(kinds(d)).not.toContain("maker_trades");
  });
});
