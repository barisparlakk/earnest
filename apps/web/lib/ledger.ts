import { COMPONENT_LABEL, buildLedger, venueName, type Contract, type DayJudgment, type FounderDecision, type HourCell, type LedgerDay } from "@earnest/core";
import { openStore } from "@earnest/core/store";
import type { LedgerRow } from "@/components/LedgerGrid";
import { DATA_DIR, fmtDay, pct, usd, type DayView, type View } from "./data";

const ORDER = { spread: 0, depth: 1, pool: 2 } as const;

export function ledgerRows(c: Contract, j: DayJudgment): LedgerRow[] {
  const keys = new Map<string, LedgerRow>();
  for (const cell of j.cells) {
    const key = `${cell.component}:${cell.venue}`;
    if (!keys.has(key)) {
      keys.set(key, {
        key,
        label: cell.component === "depth" ? "±2% depth" : cell.component === "pool" ? "Maker's pool liquidity" : COMPONENT_LABEL[cell.component],
        sub: venueName(c, cell.component, cell.venue),
        cells: [],
        unit: cell.component === "spread" ? "pct" : "usd",
      });
    }
    keys.get(key)!.cells.push(cell);
  }
  return [...keys.values()]
    .map((r) => ({ ...r, cells: r.cells.sort((a, b) => a.hour - b.hour) }))
    .sort((a, b) => ORDER[a.key.split(":")[0] as keyof typeof ORDER] - ORDER[b.key.split(":")[0] as keyof typeof ORDER] || a.sub.localeCompare(b.sub));
}

/** "1 day", "2 days". */
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

const clock = (h: number) => `${String(h).padStart(2, "0")}:00`;

/** A UTC hour range, end exclusive, as the statement writes it. A whole day is "all day (00:00–24:00 UTC)". */
export function hourRange(from: number, toExclusive: number): string {
  if (from <= 0 && toExclusive >= 24) return "all day (00:00–24:00 UTC)";
  if (toExclusive - from === 1) return `${clock(from)} UTC`;
  return `${clock(from)}–${clock(toExclusive)} UTC`;
}

const BOOK_ONLY_PRICE = "±2% depth in dollars falls with the price, so a depth miss in this window may come from the price, not the book.";

/**
 * Display fixes for text that comes from core, whose findings (and the evidence hash) stay untouched.
 * Core writes a day's last hour as "00:00" (and a whole day as "00:00–00:00"), which reads as an empty range, so the web
 * shows the end of the day as 24:00. It also says "1 anomalous readings", and tells every contract that a pool miss may come
 * from the price, which is no use to one with no pool: pass the contract and that sentence is about the order book instead.
 */
export function tidyFinding<T extends { title: string; detail: string; kind?: string }>(f: T, c?: Pick<Contract, "venues">): T {
  let detail = f.detail.replace(/^00:00–00:00 UTC\./, "All day (00:00–24:00 UTC).").replace(/^(\d\d:00)–00:00 UTC\./, "$1–24:00 UTC.");
  if (f.kind === "token_move" && c && c.venues.pools.length === 0) {
    detail = detail.replace(/It does lower the dollar value of a pool position, so a pool miss in (?:these hours|this hour) may come from the price rather than from liquidity being pulled\./, BOOK_ONLY_PRICE);
  }
  return {
    ...f,
    title: f.title.replace(/ missed for 24 hours$/, " missed all day").replace(/^1 anomalous readings\b/, "1 anomalous reading"),
    detail,
  };
}

/** How far up a day's rulings a finding goes: breaches and dumping first, then what was explained or decided, then notes. */
export function findingRank(f: { kind: string }): 0 | 1 | 2 {
  if (f.kind === "breach" || f.kind === "loan_sale" || f.kind === "snapshot_gaming") return 0;
  if (f.kind.startsWith("explanation") || f.kind === "founder_decision") return 1;
  return 2;
}

/** Breaches first, in the order core made them within each group. */
export const bySeriousness = <T extends { kind: string }>(fs: T[]): T[] => [...fs].sort((a, b) => findingRank(a) - findingRank(b));

/** How a day's recorded hours read: on an open day the hour in progress counts toward the score but isn't a finished hour. */
export const recordedWords = (j: Pick<DayJudgment, "status" | "coverage">) =>
  j.status === "open"
    ? `${j.coverage.recorded} of ${plural(j.coverage.hours, "finished contract hour")} recorded; the hour in progress counts as it goes`
    : `${j.coverage.recorded} of ${plural(j.coverage.hours, "contract hour")}`;

/**
 * What a confirmed payment already covers on a day, and what the founder has signed since that the agent hasn't paid yet.
 * Null when the day wasn't paid on chain (the sample's dry runs aren't). A paid day is shown as it was paid, so the
 * decision waiting for the agent only shows in the day as it would stand now, which is read from the store.
 */
export async function paidFigures(v: Pick<View, "source" | "contract">, d: DayView): Promise<null | { paidUsd: number; pendingUsd: number }> {
  if (d.settlement?.status !== "confirmed") return null;
  const paidUsd = d.settlement.payUsd;
  if (v.source === "preview") return { paidUsd, pendingUsd: 0 };
  const now = await dayAsItStands(v.contract.id, d.judgment.day);
  return { paidUsd, pendingUsd: now ? Math.max(0, round2(now.judgment.payUsd - paidUsd)) : 0 };
}

/** The line for a closed day that waits on the founder, on the landing page and at the top of the Overview. */
export const waitingNotice = (j: Pick<DayJudgment, "day" | "score" | "heldUsd">) =>
  `${fmtDay(j.day, { day: "numeric", month: "long" })} is waiting on the founder: ${pct(j.score, 0)} earned, ${usd(j.heldUsd)} would be held. Nothing is paid for it until the founder rules.`;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** A live contract's day as the ledger computes it now, optionally with one more founder decision. Not the as-paid record. */
export async function dayAsItStands(contractId: string, day: string, more?: FounderDecision): Promise<LedgerDay | null> {
  const data = await openStore(DATA_DIR).load(contractId);
  if (!data) return null;
  const l = await buildLedger({ ...data, founder: more ? [...data.founder, more] : data.founder, now: new Date().toISOString() });
  return l.days.find((d) => d.judgment.day === day) ?? null;
}

export interface MissedRun {
  state: "missed" | "excused";
  component: HourCell["component"];
  venue: string;
  venueName: string;
  /** First hour and last hour, inclusive. */
  from: number;
  to: number;
  hours: number;
  /** The worst hourly median in the run (highest spread, lowest depth), or null when no reading was taken. */
  value: number | null;
  limit: number;
  /** True when core ruled this run a breach (two hours or more in a row): the Rulings already list it. */
  breach: boolean;
}

/** Runs of consecutive missed (or excused) hours for one term on one venue, read from the day's hour cells. */
export function missedRuns(c: Contract, j: DayJudgment): MissedRun[] {
  const runs: MissedRun[] = [];
  const rows = new Map<string, HourCell[]>();
  for (const cell of j.cells) {
    const key = `${cell.component}:${cell.venue}`;
    rows.set(key, [...(rows.get(key) ?? []), cell]);
  }
  for (const cells of rows.values()) {
    cells.sort((a, b) => a.hour - b.hour);
    let run: HourCell[] = [];
    const flush = () => {
      if (!run.length) return;
      const first = run[0], last = run[run.length - 1];
      const vals = run.map((x) => x.value).filter((v): v is number => v !== null);
      const worst = vals.length ? (first.component === "spread" ? Math.max(...vals) : Math.min(...vals)) : null;
      runs.push({
        state: first.status === "excused" ? "excused" : "missed",
        component: first.component, venue: first.venue, venueName: venueName(c, first.component, first.venue),
        from: first.hour, to: last.hour, hours: run.length, value: worst, limit: first.threshold,
        breach: j.breaches.some((b) => b.component === first.component && b.venue === first.venue && b.fromHour <= last.hour && b.toHour >= first.hour),
      });
      run = [];
    };
    for (const cell of cells) {
      if (cell.status !== "missed" && cell.status !== "excused") { flush(); continue; }
      if (run.length && (run[run.length - 1].hour + 1 !== cell.hour || run[0].status !== cell.status)) flush();
      run.push(cell);
    }
    flush();
  }
  return runs.sort((a, b) => a.from - b.from || a.venueName.localeCompare(b.venueName));
}

const dollars = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const figure = (component: MissedRun["component"], n: number) => (component === "spread" ? `${n.toFixed(2)}%` : dollars(n));

/** A ruling for a missed (or excused) run that core made no finding for, usually one hour: under the two-hour call threshold. */
export function missedRunRuling(r: MissedRun): { title: string; detail: string } {
  const label = r.component === "depth" ? "Depth" : r.component === "pool" ? "Pool liquidity" : "Spread";
  const range = hourRange(r.from, r.to + 1);
  const when = range.startsWith("all day") ? range : `${r.hours === 1 ? "at" : "during"} ${range}`;
  const measured = r.value === null
    ? "No reading was taken in the window."
    : `${r.hours === 1 ? "Median" : r.component === "spread" ? "Worst hourly median" : "Lowest hourly median"} ${figure(r.component, r.value)} against ${figure(r.component, r.limit)}${r.component === "spread" ? " limit" : ""}.`;
  if (r.state === "excused") return { title: `${label} on ${r.venueName} excused ${when}`, detail: `${measured} The hour does not count against the maker.` };
  const lowers = r.hours < 2 ? " One hour is under the two-hour call threshold, so it only lowers the day's pay." : "";
  return { title: `${label} on ${r.venueName} missed ${when}`, detail: `${measured}${lowers}` };
}
