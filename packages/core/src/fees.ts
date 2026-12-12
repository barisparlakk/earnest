import type { Contract, Day } from "./types";
import { addDays, daysBetween, round2 } from "./util";

/** The fee accrues per calendar day: monthly fee x 12 / 365. */
export function dailyFeeUsd(c: Contract): number {
  return round2((c.term.monthlyFeeUsd * 12) / 365);
}

export function termDays(c: Contract): number {
  return daysBetween(c.term.start, c.term.end) + 1;
}

/** The last day that is read, judged and paid: the term's end, or the day before the contract retired. */
export function lastDay(c: Contract): Day {
  const stop = c.retired ? addDays(c.retired.from, -1) : c.term.end;
  return stop < c.term.end ? stop : c.term.end;
}

export function inTerm(c: Contract, day: Day): boolean {
  return day >= c.term.start && day <= lastDay(c);
}

/** Contract USD to on-chain base units of USDC (6 decimals), after the escrow scale. */
export function usdToUnits(c: Contract, usd: number): bigint {
  return BigInt(Math.round(usd * c.escrow.scale * 1_000_000));
}

export function unitsToUsdc(units: bigint): string {
  const s = units.toString().padStart(7, "0");
  return `${s.slice(0, -6)}.${s.slice(-6)}`;
}
