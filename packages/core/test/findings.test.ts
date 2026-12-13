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
  // Gate depth falls short for four hours, 10:00–14:00, to `depth` against a $25,000 term.
  const short = (s: Sample[], depth = 5000) => s.map((x) => {
    const h = Number(x.t.slice(11, 13));
    return h >= 10 && h <= 13 ? { ...x, cex: x.cex.map((r) => (r.exchangeId === "gate" ? { ...r, depthUpUsd: depth, depthDownUsd: depth } : r)) } : x;
  });
  const ex = (over: Partial<MakerExplanation> = {}): MakerExplanation => ({ id: "e", contractId: "EAR-T", breachId: "b", day: DAY, at: NOW, category: "market_move", fromHour: 10, toHour: 13, venue: "gate", statement: "The token dumped.", ...over });
  const judgeWith = (move: (h: number) => Partial<Sample["market"]>, depth = 5000) => judge(short(day(move), depth), { explanations: [ex()] });
  const said = (j: ReturnType<typeof judgeDay>) => j.findings.find((x) => x.kind.startsWith("explanation_"))!;
  const gateDepth = (j: ReturnType<typeof judgeDay>) => Object.fromEntries(j.cells.filter((x) => x.component === "depth" && x.venue === "gate" && x.hour >= 10 && x.hour <= 13).map((x) => [x.hour, x.status]));

  it("excuses a token fall only in the hour it fell, and only a shortfall no bigger than the fall", () => {
    // $24,500 is 2% short; TAIL fell 2.6% in the 11:00 hour.
    const j = judgeWith((h) => (h === 11 ? { tokenChange1hPct: -2.6 } : {}), 24_500);
    const f = said(j);
    expect(f.kind).toBe("explanation_accepted");
    expect(f.evidence?.excusedHours).toEqual([11]);
    expect(f.detail).toMatch(/TAIL itself fell at least 2.5% within an hour in 11:00–12:00 UTC, while SOL and BTC held steady/);
    expect(f.detail).toContain("In 10:00–11:00, 12:00–14:00 UTC the market was calm");
    expect(gateDepth(j)).toEqual({ 10: "missed", 11: "excused", 12: "missed", 13: "missed" });
    expect(j.payUsd).toBeGreaterThan(judge(short(day(), 24_500)).payUsd);
  });
  it("doesn't let a small token fall explain a book far under the term", () => {
    const j = judgeWith((h) => (h === 11 ? { tokenChange1hPct: -3 } : {}));
    expect(said(j).kind).toBe("explanation_rejected");
    expect(said(j).detail).toMatch(/TAIL fell 3% at most, too little to explain/);
    expect(pay(j)).toEqual(pay(judge(short(day()))));
  });
  it("doesn't let the token's own 3% fall excuse a pool pulled for the whole day", () => {
    // The maker's pool position sits at $60,000 against $150,000 from 05:00 to 20:00, and TAIL fell 3% once, at noon.
    const pulled = day((h) => (h === 12 ? { tokenChange1hPct: -3 } : {})).map((x) => {
      const h = Number(x.t.slice(11, 13));
      return h >= 5 && h <= 19 ? { ...x, pools: x.pools.map((p) => ({ ...p, makerLiquidityUsd: 60_000 })) } : x;
    });
    const j = judge(pulled, { explanations: [ex({ breachId: "", venue: undefined, fromHour: 0, toHour: 23, statement: "The market moved against us all day." })] });
    expect(j.breaches).toHaveLength(1);
    expect(said(j).kind).toBe("explanation_rejected");
    expect(said(j).hours).toEqual(Array.from({ length: 15 }, (_, i) => 5 + i));
    expect(pay(j)).toEqual(pay(judge(pulled)));
  });
  it("still rejects a calm token", () => {
    const j = judgeWith((h) => (h === 11 ? { tokenChange1hPct: -2.4 } : {}), 24_500);
    expect(said(j).kind).toBe("explanation_rejected");
    expect(said(j).detail).toContain("The wider market was calm in that window, so a market move doesn't explain the gap.");
  });
  it("excuses only the hours SOL or BTC fell in, and only a shortfall no bigger than the fall", () => {
    // $24,500 is 2% short; SOL fell 3% in the 11:00 hour.
    const j = judgeWith((h) => (h === 11 ? { solChange1hPct: -3 } : {}), 24_500);
    expect(said(j).detail).toContain("SOL or BTC fell at least 2.5% within an hour in 11:00–12:00 UTC, and the shortfall was no bigger than that fall.");
    expect(gateDepth(j)).toEqual({ 10: "missed", 11: "excused", 12: "missed", 13: "missed" });
  });
  it("doesn't let a 3% SOL fall excuse a book 80% under the term", () => {
    const j = judgeWith((h) => (h === 11 ? { solChange1hPct: -3 } : {}));
    expect(said(j).kind).toBe("explanation_rejected");
    expect(said(j).detail).toContain("In 11:00–12:00 UTC SOL or BTC fell 3% at most, too little to explain a reading that far short");
    expect(pay(j)).toEqual(pay(judge(short(day()))));
  });
  it("names each reason for the hours it covers and the hours it doesn't", () => {
    const j = judgeWith((h) => (h === 11 ? { solChange1hPct: -3 } : h === 12 ? { tokenChange1hPct: -3 } : {}));
    expect(said(j).detail).toMatch(/In 11:00–12:00 UTC SOL or BTC fell 3% at most.*In 12:00–13:00 UTC TAIL fell 3% at most.*In 10:00–11:00, 13:00–14:00 UTC the market was calm/);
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
