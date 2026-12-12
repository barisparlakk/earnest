import { judgeDay } from "./judge";
import { buildEvidence, memoFor } from "./evidence";
import { addDays, dayOf } from "./util";
import { lastDay } from "./fees";
import type {
  CallRecord, Contract, Day, DayJudgment, FounderDecision, LiquidityEvent, MakerExplanation, Sample, Settlement, WalletTrade,
} from "./types";

export interface LedgerInput {
  contract: Contract;
  samples: Sample[];
  events: LiquidityEvent[];
  trades: WalletTrade[];
  explanations: MakerExplanation[];
  founder: FounderDecision[];
  calls: CallRecord[];
  settlements: Settlement[];
  now: string;
}

export interface LedgerDay {
  judgment: DayJudgment;
  sha256: string;
  canonical: string;
  memo: string;
  settlement?: Settlement;
}

export interface Ledger {
  contract: Contract;
  days: LedgerDay[];
  calls: CallRecord[];
  settlements: Settlement[];
  now: string;
  totals: { paidUsd: number; heldUsd: number; earnedOpenUsd: number; settledDays: number };
}

/** Every day from the first reading (or term start) up to today, judged and hashed. */
export async function buildLedger(input: LedgerInput): Promise<Ledger> {
  const { contract: c, samples } = input;
  const today = dayOf(input.now);
  const first = samples.length ? samples.reduce((m, s) => (s.t < m ? s.t : m), samples[0].t).slice(0, 10) : today;
  const start: Day = first > c.term.start ? first : c.term.start;
  const last = lastDay(c);
  const end: Day = today < last ? today : last;
  const days: LedgerDay[] = [];
  const graceByMonth = new Map<string, number>();
  for (let day = start; day <= end; day = addDays(day, 1)) {
    const month = day.slice(0, 7);
    const daySamples = samples.filter((s) => s.t.slice(0, 10) === day);
    const judgment = judgeDay({
      contract: c, day, samples: daySamples, trades: input.trades, explanations: input.explanations,
      founder: latest(input.founder.filter((f) => f.day === day)), graceUsedBefore: graceByMonth.get(month) ?? 0, now: input.now,
    });
    graceByMonth.set(month, (graceByMonth.get(month) ?? 0) + judgment.graceHoursUsed);
    const { sha256, canonical } = await buildEvidence(c, judgment, daySamples, input.events, input.trades);
    const settlement = latest(input.settlements.filter((s) => s.day === day && s.status !== "failed"));
    if (settlement && (settlement.status === "confirmed" || settlement.status === "dry_run")) judgment.status = "settled";
    days.push({ judgment, sha256, canonical, memo: memoFor(c.id, day, judgment.dailyFeeUsd ? judgment.payUsd / judgment.dailyFeeUsd : judgment.score, sha256), settlement });
  }
  const settled = days.filter((d) => d.judgment.status === "settled");
  return {
    contract: c, days, calls: input.calls, settlements: input.settlements, now: input.now,
    totals: {
      paidUsd: round(settled.reduce((s, d) => s + (d.settlement?.payUsd ?? 0), 0)),
      heldUsd: round(days.filter((d) => d.judgment.status !== "open").reduce((s, d) => s + d.judgment.heldUsd, 0)),
      earnedOpenUsd: round(days.filter((d) => d.judgment.status === "open").reduce((s, d) => s + d.judgment.payUsd, 0)),
      settledDays: settled.length,
    },
  };
}

function latest<T extends { at: string }>(xs: T[]): T | undefined {
  return xs.reduce<T | undefined>((m, x) => (!m || x.at > m.at ? x : m), undefined);
}
const round = (n: number) => Math.round(n * 100) / 100;
