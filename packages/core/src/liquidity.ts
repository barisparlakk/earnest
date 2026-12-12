import type { LiquidityEvent } from "./types";

/**
 * Liquidity units one event adds or removes. In a constant-product pool a position of L units holds
 * L·√(pq/pb) of the base token and L·√(pb/pq) of the quote, worth 2·L·√(pb·pq), so an event's L is
 * √(base·quote). An event with one leg empty (a single-sided add) is converted by its value at the
 * event's own prices instead.
 */
export function liquidityUnits(e: Pick<LiquidityEvent, "baseAmount" | "quoteAmount" | "basePriceUsd" | "quotePriceUsd">): number {
  const b = Math.max(0, e.baseAmount), q = Math.max(0, e.quoteAmount);
  if (b > 0 && q > 0) return Math.sqrt(b * q);
  if (e.basePriceUsd > 0 && e.quotePriceUsd > 0) return (b * e.basePriceUsd + q * e.quotePriceUsd) / (2 * Math.sqrt(e.basePriceUsd * e.quotePriceUsd));
  return 0;
}

/**
 * Liquidity a set of wallets holds in a pool at a moment, valued at current prices.
 *
 * Every add and remove is counted in liquidity units, not token amounts. A constant-product pool hands
 * back a different mix than went in once the price has moved, so summing token amounts leaves a
 * wallet that has fully left with one leg negative and the other positive: a phantom position worth
 * its impermanent loss. Units net to zero on a full exit, and a price move revalues the position
 * instead of being mistaken for the maker pulling liquidity. Fees are ignored: this is the maker's
 * committed position, not its P&L. Assumes full-range liquidity (PumpSwap, DAMM v2 without a price range).
 */
export function makerPosition(
  events: LiquidityEvent[], wallets: string[], pool: string, at: string, basePriceUsd: number, quotePriceUsd: number,
) {
  const set = new Set(wallets);
  let units = 0, adds = 0, removes = 0;
  for (const e of events) {
    if (e.pool !== pool || !set.has(e.wallet) || e.t > at) continue;
    const sign = e.kind === "add" ? 1 : -1;
    units += sign * liquidityUnits(e);
    if (sign > 0) adds++; else removes++;
  }
  units = Math.max(0, units);
  const priced = basePriceUsd > 0 && quotePriceUsd > 0;
  return {
    units, adds, removes,
    base: priced ? units * Math.sqrt(quotePriceUsd / basePriceUsd) : 0,
    quote: priced ? units * Math.sqrt(basePriceUsd / quotePriceUsd) : 0,
    usd: priced ? 2 * units * Math.sqrt(basePriceUsd * quotePriceUsd) : 0,
  };
}

/** Wallets that added the most to a pool: used to suggest which wallets belong to the maker. */
export function topProviders(events: LiquidityEvent[], pool: string, n = 10) {
  const m = new Map<string, { wallet: string; addedUsd: number; removedUsd: number; events: number; last: string }>();
  for (const e of events) {
    if (e.pool !== pool) continue;
    const r = m.get(e.wallet) ?? { wallet: e.wallet, addedUsd: 0, removedUsd: 0, events: 0, last: e.t };
    if (e.kind === "add") r.addedUsd += e.volumeUsd; else r.removedUsd += e.volumeUsd;
    r.events++;
    if (e.t > r.last) r.last = e.t;
    m.set(e.wallet, r);
  }
  return [...m.values()].sort((a, b) => b.addedUsd - b.removedUsd - (a.addedUsd - a.removedUsd)).slice(0, n);
}
