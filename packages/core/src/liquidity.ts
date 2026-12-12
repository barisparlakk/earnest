import type { LiquidityEvent } from "./types";

/**
 * Net liquidity a set of wallets has put into a pool, valued at current prices.
 * Adds count positive and removes negative, in token amounts, so price moves revalue the
 * position instead of being mistaken for the maker pulling liquidity. Fees and impermanent loss
 * are ignored: this is the maker's committed position, not its P&L.
 */
export function makerPosition(
  events: LiquidityEvent[], wallets: string[], pool: string, at: string, basePriceUsd: number, quotePriceUsd: number,
) {
  const set = new Set(wallets);
  let base = 0, quote = 0, adds = 0, removes = 0;
  for (const e of events) {
    if (e.pool !== pool || !set.has(e.wallet) || e.t > at) continue;
    const sign = e.kind === "add" ? 1 : -1;
    base += sign * e.baseAmount;
    quote += sign * e.quoteAmount;
    if (sign > 0) adds++; else removes++;
  }
  base = Math.max(0, base);
  quote = Math.max(0, quote);
  return { base, quote, adds, removes, usd: base * basePriceUsd + quote * quotePriceUsd };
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
