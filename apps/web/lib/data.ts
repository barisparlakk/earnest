import {
  addDays, buildEvidence, generatePreview, judgeDay, memoFor, PREVIEW_DAYS, PREVIEW_START,
  type CallRecord, type Contract, type DayJudgment, type HourCell,
} from "@earnest/core";
import type { SealHour } from "./seal";

export interface DayView {
  judgment: DayJudgment;
  sha256: string;
  canonical: string;
  memo: string;
}

export interface PreviewView {
  contract: Contract;
  days: DayView[];
  calls: CallRecord[];
  now: string;
}

let cache: Promise<PreviewView> | null = null;

export function getPreview(): Promise<PreviewView> {
  if (!cache) cache = build();
  return cache;
}

async function build(): Promise<PreviewView> {
  const p = generatePreview();
  const days: DayView[] = [];
  for (let i = 0; i < PREVIEW_DAYS; i++) {
    const day = addDays(PREVIEW_START, i);
    const judgment = judgeDay({
      contract: p.contract, day, samples: p.samples, trades: p.trades, explanations: p.explanations,
      founder: p.founder.find((f) => f.day === day), now: p.now,
    });
    const { sha256, canonical } = await buildEvidence(p.contract, judgment, p.samples, p.events, p.trades);
    days.push({ judgment, sha256, canonical, memo: memoFor(p.contract.id, day, judgment.score, sha256) });
  }
  return { contract: p.contract, days, calls: p.calls, now: p.now };
}

/** Collapse a day's cells into the 24 sectors of its seal. */
export function sealHours(cells: HourCell[]): SealHour[] {
  return Array.from({ length: 24 }, (_, h) => {
    const cs = cells.filter((c) => c.hour === h);
    const missed = cs.some((c) => c.status === "missed");
    const excused = cs.some((c) => c.status === "excused");
    const all = cs.every((c) => c.status === "nodata");
    const ratios = cs.filter((c) => c.value !== null && c.value > 0).map((c) =>
      c.component === "spread" ? Math.min(1.5, c.threshold / (c.value as number)) * 0.9 : Math.min(1.5, (c.value as number) / c.threshold),
    );
    const ratio = ratios.length ? ratios.reduce((a, b) => a + b, 0) / ratios.length : 0.4;
    return { status: all ? "nodata" : missed ? "missed" : excused ? "excused" : "met", ratio };
  });
}

export const fmtDay = (day: string, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", year: "numeric" }) =>
  new Date(day + "T12:00:00Z").toLocaleDateString("en-GB", { timeZone: "UTC", ...opts });

export const pct = (x: number, digits = 1) => `${(x * 100).toFixed(digits).replace(/\.0$/, "")}%`;
export const usd = (n: number, digits = 2) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits });
export const short = (s: string, a = 4, b = 4) => (s.length > a + b + 1 ? `${s.slice(0, a)}…${s.slice(-b)}` : s);
