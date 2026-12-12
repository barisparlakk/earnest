/**
 * Preview data: a synthetic five-day history for the sample contract, so every screen has
 * something to show before the recorder has run. Everything produced here is marked
 * source: "preview", and the app labels it as preview data wherever it appears.
 */
import type {
  CallRecord, Contract, Day, FounderDecision, LiquidityEvent, MakerExplanation, Sample, WalletTrade,
} from "./types";
import { addDays, rng } from "./util";

export const DEVNET_USDC = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";

export const PREVIEW_START: Day = "2026-12-08";
export const PREVIEW_DAYS = 5;

export function sampleContract(overrides: Partial<Contract> = {}): Contract {
  return {
    id: "EAR-0001",
    label: "Sample contract",
    sample: true,
    createdAt: "2026-12-07T18:00:00Z",
    token: { symbol: "TAIL", name: "Sample token", mint: "TAiLsampLe1111111111111111111111111111111111", decimals: 6 },
    team: { name: "Sample token team", founderName: "the founder" },
    maker: {
      name: "Sample market maker",
      deskContact: "desk@maker.example",
      wallets: ["MMkr1sampLeWa11et11111111111111111111111111", "MMkr2sampLeWa11et22222222222222222222222222"],
      payoutWallet: "MMkrPay0utsampLe3333333333333333333333333333",
    },
    term: { start: "2026-12-08", end: "2027-01-07", monthlyFeeUsd: 15000 },
    venues: {
      cex: [
        { exchangeId: "gate", exchangeName: "Gate", target: "USDT", maxSpreadPct: 1.0, minDepthUsd: 25000 },
        { exchangeId: "mxc", exchangeName: "MEXC", target: "USDT", maxSpreadPct: 1.2, minDepthUsd: 20000 },
      ],
      pools: [{ address: "PoOLsampLe11111111111111111111111111111111", dex: "PumpSwap", name: "PumpSwap TAIL/SOL", minMakerLiquidityUsd: 150000 }],
    },
    loan: { amount: 20_000_000, maxNetSellPerDay: 400_000 },
    weights: { spread: 0.25, depth: 0.4, pool: 0.35 },
    rules: { graceHoursPerMonth: 6, founderApprovalHoldPct: 10, marketCrashPct: 5, staleMinutes: 30, edgeMinutes: 5 },
    escrow: { network: "devnet", usdcMint: DEVNET_USDC, vault: "EArnVau1tsampLe44444444444444444444444444444", scale: 0.001 },
    ...overrides,
  };
}

interface DayScript {
  crashHours?: number[];
  outage?: { venue: string; hours: number[] };
  depthGap?: { venue: string; hours: number[]; level: number };
  poolGap?: { hours: number[]; level: number };
  gaming?: { venue: string };
  sells?: number;
}

const SCRIPT: DayScript[] = [
  { sells: 120_000 },
  { crashHours: [3, 4], outage: { venue: "gate", hours: [19] }, sells: 260_000 },
  { gaming: { venue: "mxc" }, sells: 90_000 },
  { depthGap: { venue: "gate", hours: [14, 15, 16, 17], level: 0.42 }, poolGap: { hours: [13, 14, 15, 16, 17, 18], level: 0.38 }, sells: 310_000 },
  { sells: 60_000 },
];

export interface PreviewData {
  contract: Contract;
  samples: Sample[];
  events: LiquidityEvent[];
  trades: WalletTrade[];
  explanations: MakerExplanation[];
  founder: FounderDecision[];
  calls: CallRecord[];
  /** The preview's notion of "now": midway through the last day. */
  now: string;
}

export function generatePreview(seed = 11, contract = sampleContract()): PreviewData {
  const rand = rng(seed);
  const samples: Sample[] = [];
  const start = PREVIEW_START;
  const now = `${addDays(start, PREVIEW_DAYS - 1)}T15:40:00Z`;
  let t = Date.parse(start + "T00:00:00Z") + 90_000;
  const end = Date.parse(now);
  let i = 0;
  let price = 0.0187;
  while (t < end) {
    const d = new Date(t);
    const dayIdx = Math.floor((t - Date.parse(start + "T00:00:00Z")) / 86400000);
    const script = SCRIPT[dayIdx] ?? {};
    const hour = d.getUTCHours();
    const minute = d.getUTCMinutes();
    const nearEdge = minute < 5 || minute >= 55;
    const crash = script.crashHours?.includes(hour) ?? false;
    price *= 1 + (rand() - 0.5) * 0.004 + (crash ? -0.012 : 0);
    const iso = d.toISOString().replace(/\.\d{3}Z$/, "Z");
    const cex = contract.venues.cex.map((k) => {
      const outage = script.outage?.venue === k.exchangeId && script.outage.hours.includes(hour);
      let depthFactor = 1.05 + rand() * 0.7 + Math.sin((hour / 24) * Math.PI * 2) * 0.12;
      if (crash) depthFactor *= 0.45;
      if (script.depthGap?.venue === k.exchangeId && script.depthGap.hours.includes(hour)) depthFactor = script.depthGap.level + rand() * 0.15;
      if (script.gaming?.venue === k.exchangeId) depthFactor = nearEdge ? 1.15 + rand() * 0.3 : 0.55 + rand() * 0.25;
      const spreadBase = k.maxSpreadPct * (0.35 + rand() * 0.45) * (crash ? 2.8 : 1);
      const depth = k.minDepthUsd * depthFactor;
      return {
        exchangeId: k.exchangeId, found: true,
        spreadPct: Math.round(spreadBase * 1000) / 1000,
        depthUpUsd: Math.round(depth * (0.9 + rand() * 0.25)),
        depthDownUsd: Math.round(depth * (0.92 + rand() * 0.2)),
        isStale: outage, isAnomaly: false,
        lastTradedAt: new Date(t - (outage ? 52 : rand() * 3) * 60000).toISOString().replace(/\.\d{3}Z$/, "Z"),
        volumeUsd: Math.round(180000 + rand() * 90000), priceUsd: price,
      };
    });
    const pools = contract.venues.pools.map((p) => {
      let f = 1.12 + rand() * 0.18;
      if (script.poolGap?.hours.includes(hour)) f = script.poolGap.level + rand() * 0.05;
      if (crash) f *= 0.8;
      const maker = p.minMakerLiquidityUsd * f;
      return { address: p.address, reserveUsd: Math.round(maker / 0.41), priceUsd: price, makerLiquidityUsd: Math.round(maker), makerShare: 0.41 };
    });
    samples.push({
      id: `pv-${i++}`, contractId: contract.id, t: iso, cex, pools, source: "preview",
      market: {
        solChange1hPct: crash ? -6.1 - rand() : Math.round((rand() - 0.5) * 140) / 100,
        btcChange1hPct: crash ? -4.2 : Math.round((rand() - 0.5) * 80) / 100,
        tokenChange1hPct: crash ? -9.4 : Math.round((rand() - 0.5) * 300) / 100,
      },
    });
    // Random gap between 2 and 9 minutes, so the schedule can't be predicted.
    t += (2 + rand() * 7) * 60000;
  }

  const trades: WalletTrade[] = [];
  SCRIPT.forEach((s, di) => {
    const day = addDays(start, di);
    let left = s.sells ?? 0;
    let k = 0;
    while (left > 0 && `${day}T23:00:00Z` < now) {
      const amt = Math.min(left, Math.round(30000 + rand() * 60000));
      left -= amt;
      const h = String(1 + Math.floor(rand() * 22)).padStart(2, "0");
      trades.push({ id: `pv-tr-${di}-${k}`, wallet: contract.maker.wallets[k % 2], t: `${day}T${h}:${String(Math.floor(rand() * 60)).padStart(2, "0")}:00Z`, txHash: `preview-${di}-${k}`, pool: contract.venues.pools[0].address, side: "sell", tokenAmount: amt, volumeUsd: amt * price });
      k++;
    }
  });

  const d4 = addDays(start, 3);
  const callAt = `${d4}T19:12:00Z`;
  const explanations: MakerExplanation[] = [{
    id: "pv-ex-1", contractId: contract.id, breachId: `${contract.id}:${d4}:depth:gate:14`, day: d4, at: callAt,
    category: "exchange_outage", fromHour: 14, toHour: 17, venue: "gate",
    statement: "Gate's API was rejecting our orders that afternoon, so we couldn't keep quotes up.",
    callId: "pv-call-1",
  }];
  const founder: FounderDecision[] = [{
    id: "pv-fd-0", contractId: contract.id, day: addDays(start, 2), at: `${addDays(start, 3)}T08:10:00Z`, choice: "approve_hold",
    statement: "Hold it. Depth that only shows up on the hour isn't depth.",
  }, {
    id: "pv-fd-1", contractId: contract.id, day: d4, at: `${addDays(start, 4)}T08:05:00Z`, choice: "approve_hold",
    statement: "Hold it. They pulled the pool for six hours with no warning.", callId: "pv-call-2",
  }];
  const calls: CallRecord[] = [
    {
      id: "pv-call-1", kind: "maker", contractId: contract.id, day: d4, breachId: explanations[0].breachId,
      startedAt: callAt, endedAt: `${d4}T19:15:40Z`, outcome: "Explanation recorded: exchange outage on Gate, 14:00–18:00 UTC. Not supported by the data.",
      transcript: [
        { role: "agent", at: callAt, text: "Hi, this is Earnest, the escrow agent for the TAIL market-making contract. I'm an AI. Your ±2% depth on Gate was under $25,000 from 14:00 to 18:00 UTC today. Is there something I should know before I settle the day?" },
        { role: "user", at: `${d4}T19:13:05Z`, text: "Gate's API was rejecting our orders that afternoon, so we couldn't keep quotes up." },
        { role: "agent", at: `${d4}T19:13:30Z`, text: "Thanks. I'm checking that against CoinGecko's tickers for Gate in that window." },
        { role: "agent", at: `${d4}T19:14:10Z`, text: "Gate's TAIL ticker was fresh the whole time, with trades every few minutes, so I can't count it as an outage. I've logged what you said, and the founder will see it." },
        { role: "user", at: `${d4}T19:14:50Z`, text: "Fine. We'll send them the API error logs." },
        { role: "agent", at: `${d4}T19:15:20Z`, text: "Noted. I'll attach that to today's statement. Goodbye." },
      ],
    },
    {
      id: "pv-call-2", kind: "founder", contractId: contract.id, day: d4,
      startedAt: `${addDays(start, 4)}T08:02:00Z`, endedAt: `${addDays(start, 4)}T08:05:00Z`, outcome: "Founder approved holding the unearned share.",
      transcript: [
        { role: "agent", at: `${addDays(start, 4)}T08:02:00Z`, text: "Good morning, this is Earnest, an AI agent. Yesterday the maker missed Gate depth for four hours and kept their pool position under the contracted $150,000 for six. I'd release $434 of the $493 day and hold $60 in escrow. That's more than the 10% you let me hold on my own, so I need your yes." },
        { role: "user", at: `${addDays(start, 4)}T08:03:10Z`, text: "What did they say?" },
        { role: "agent", at: `${addDays(start, 4)}T08:03:25Z`, text: "They said Gate was rejecting their orders. Gate's ticker was trading normally then, so the claim doesn't hold up. They said nothing about the pool." },
        { role: "user", at: `${addDays(start, 4)}T08:04:30Z`, text: "Hold it. They pulled the pool for six hours with no warning." },
        { role: "agent", at: `${addDays(start, 4)}T08:04:50Z`, text: "Done. The held amount stays in escrow, so you can still release it later." },
      ],
    },
  ];

  return { contract, samples, events: [], trades, explanations, founder, calls, now };
}
