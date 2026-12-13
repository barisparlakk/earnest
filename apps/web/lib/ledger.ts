import { COMPONENT_LABEL, venueName, type Contract, type DayJudgment, type HourCell } from "@earnest/core";
import type { LedgerRow } from "@/components/LedgerGrid";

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

/**
 * Core writes a day's last hour as "00:00" (and a whole day as "00:00–00:00"). Said that way it reads as an empty range,
 * so the web shows the end of the day as 24:00. Display only: the finding itself, and the evidence hash, are untouched.
 */
export function tidyFinding<T extends { title: string; detail: string }>(f: T): T {
  return {
    ...f,
    title: f.title.replace(/ missed for 24 hours$/, " missed all day"),
    detail: f.detail.replace(/^00:00–00:00 UTC\./, "All day (00:00–24:00 UTC).").replace(/^(\d\d:00)–00:00 UTC\./, "$1–24:00 UTC."),
  };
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
