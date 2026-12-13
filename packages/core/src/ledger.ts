import { judgeDay } from "./judge";
import { buildEvidence, memoFor, parseMemo, type EvidenceBundle } from "./evidence";
import { addDays, dayOf } from "./util";
import { lastDay } from "./fees";
import { termsOn } from "./terms";
import type {
  CallRecord, Contract, Day, DayJudgment, FounderDecision, FrozenEvidence, LiquidityEvent, MakerExplanation, Sample, Settlement, WalletTrade,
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
  evidence?: FrozenEvidence[];
  now: string;
}

export interface LedgerDay {
  judgment: DayJudgment;
  sha256: string;
  canonical: string;
  memo: string;
  settlement?: Settlement;
  /**
   * What the latest confirmed payment for the day was made on: its memo as sent, and the evidence saved
   * before sending. `judgment`, `sha256` and `canonical` above are what the data says today; this is the record.
   */
  paid?: { memo: string; sha256: string; signature?: string; canonical?: string; judgment?: EvidenceBundle["judgment"] };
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
    // Each day is judged, and its evidence hashed, under the terms in force that day.
    const cd = termsOn(c, day);
    const judgment = judgeDay({
      contract: cd, day, samples: daySamples, trades: input.trades, explanations: input.explanations,
      founder: latest(input.founder.filter((f) => f.day === day)), graceUsedBefore: graceByMonth.get(month) ?? 0, now: input.now,
    });
    graceByMonth.set(month, (graceByMonth.get(month) ?? 0) + judgment.graceHoursUsed);
    const { sha256, canonical } = await buildEvidence(cd, judgment, daySamples, input.events, input.trades);
    const settlement = latest(input.settlements.filter((s) => s.day === day && s.status !== "failed"));
    if (settlement && (settlement.status === "confirmed" || settlement.status === "dry_run")) judgment.status = "settled";
    const memo = memoFor(c.id, day, judgment.dailyFeeUsd ? judgment.payUsd / judgment.dailyFeeUsd : judgment.score, sha256);
    days.push({ judgment, sha256, canonical, memo, settlement, paid: paidRecord(settlement, input.evidence ?? []) });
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

function paidRecord(s: Settlement | undefined, evidence: FrozenEvidence[]): LedgerDay["paid"] {
  if (!s || s.status !== "confirmed") return undefined;
  const sha256 = parseMemo(s.memo)?.sha256 ?? s.evidenceSha256;
  const frozen = evidence.find((e) => e.sha256 === sha256);
  let judgment: EvidenceBundle["judgment"] | undefined;
  try { judgment = frozen ? (JSON.parse(frozen.canonical) as EvidenceBundle).judgment : undefined; } catch { judgment = undefined; }
  return { memo: s.memo, sha256, signature: s.signature, canonical: frozen?.canonical, judgment };
}

/**
 * The day as it was paid, for showing: the saved judgment, hash and evidence behind the memo on chain.
 * Days not paid yet, or paid before evidence was saved, are shown as computed now.
 */
export function asPaid(d: LedgerDay): LedgerDay {
  const p = d.paid;
  if (!p?.canonical || !p.judgment) return p ? { ...d, memo: p.memo } : d;
  return { ...d, sha256: p.sha256, canonical: p.canonical, memo: p.memo, judgment: { ...p.judgment, status: d.judgment.status } };
}

function latest<T extends { at: string }>(xs: T[]): T | undefined {
  return xs.reduce<T | undefined>((m, x) => (!m || x.at > m.at ? x : m), undefined);
}
const round = (n: number) => Math.round(n * 100) / 100;
