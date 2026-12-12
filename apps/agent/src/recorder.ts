import { canonicalJson, changeOver, makerPosition, sha256Hex, type CexReading, type Contract, type LiquidityEvent, type PoolReading, type RawCall, type RawRecord, type Sample, type WalletTrade } from "@earnest/core";
import type { StoreBackend } from "@earnest/core/store";
import { CoinGecko, num, type RawCall as Call, type Ticker } from "./coingecko";
import { log } from "./paths";

const NET = "solana";

/**
 * Pull new add/remove events for each contract pool. Newest first, stops at the first event already stored.
 * A pool seen for the first time is read back to the start of CoinGecko's history: the maker's position is
 * the sum of every add and remove, and later syncs only look forward, so a short first read would never heal.
 */
export async function syncEvents(cg: CoinGecko, store: StoreBackend, c: Contract, maxPages = 60): Promise<LiquidityEvent[]> {
  const have = await store.read<LiquidityEvent>(c.id, "events");
  const known = new Set(have.map((e) => e.id));
  const fresh: LiquidityEvent[] = [];
  for (const p of c.venues.pools) {
    let cursor: string | undefined;
    const firstRead = !have.some((e) => e.pool === p.address);
    const limit = firstRead ? 1000 : maxPages;
    for (let page = 0; page < limit; page++) {
      const r = await cg.liquidityEvents(NET, p.address, cursor);
      let hitKnown = false;
      for (const d of r.data ?? []) {
        const a = d.attributes;
        const id = d.id || `${a.tx_hash}:${a.kind}`;
        if (known.has(id)) { hitKnown = true; continue; }
        known.add(id);
        fresh.push({
          id, pool: p.address, t: new Date(a.block_timestamp).toISOString(), kind: a.kind, wallet: a.tx_from_address, txHash: a.tx_hash,
          baseAmount: num(a.base_token_amount) ?? 0, quoteAmount: num(a.quote_token_amount) ?? 0,
          basePriceUsd: num(a.base_token_price_in_usd) ?? 0, quotePriceUsd: num(a.quote_token_price_in_usd) ?? 0, volumeUsd: num(a.volume_in_usd) ?? 0,
        });
      }
      cursor = r.meta?.next_cursor ?? undefined;
      if (hitKnown || !cursor) break;
    }
  }
  if (fresh.length) {
    const all = [...have, ...fresh].sort((a, b) => a.t.localeCompare(b.t));
    await store.rewrite(c.id, "events", all);
    log(`${c.id}: ${fresh.length} new liquidity events`);
    return all;
  }
  return have;
}

/** Trades in the contract token from the maker's wallets over the last 7 days: checked against a loan, and shown on the statement either way. */
export async function syncTrades(cg: CoinGecko, store: StoreBackend, c: Contract): Promise<void> {
  if (!c.maker.wallets.length || !c.token.mint) return;
  const have = await store.read<WalletTrade>(c.id, "trades");
  const byId = new Map(have.map((t) => [t.id, t]));
  for (const w of c.maker.wallets) {
    let cursor: string | undefined;
    for (let page = 0; page < 10; page++) {
      const r = await cg.walletTrades(NET, w, c.token.mint, cursor);
      for (const d of r.data ?? []) {
        const a = d.attributes;
        const sell = a.from_token_address === c.token.mint;
        const buy = a.to_token_address === c.token.mint;
        if (!sell && !buy) continue;
        const id = d.id || `${a.tx_hash}:${w}`;
        byId.set(id, {
          id, wallet: w, t: new Date(a.block_timestamp).toISOString(), txHash: a.tx_hash, pool: a.pool_address,
          side: sell ? "sell" : "buy", tokenAmount: num(sell ? a.from_token_amount : a.to_token_amount) ?? 0, volumeUsd: num(a.volume_in_usd) ?? 0,
        });
      }
      cursor = r.meta?.next_cursor ?? undefined;
      if (!cursor) break;
    }
  }
  if (byId.size !== have.length) await store.rewrite(c.id, "trades", [...byId.values()].sort((a, b) => a.t.localeCompare(b.t)));
}

/**
 * What a reading used from each CoinGecko answer, nothing else: the tickers of the contract's exchanges, the pool's
 * attributes, the market rows asked for, the price points. Trimmed this way the stored record stays small enough to keep
 * for every reading, and still holds every number the reading was built from.
 */
export function trimCall(call: Call, c: Contract): RawCall {
  const { path, params } = call;
  const body = call.body as Record<string, unknown> | unknown[] | null;
  let kept: unknown = body;
  if (/^\/coins\/[^/]+\/tickers$/.test(path)) {
    const venues = new Set(c.venues.cex.map((v) => v.exchangeId));
    const tickers = ((body as { tickers?: Ticker[] } | null)?.tickers ?? []).filter((k) => venues.has(k.market?.identifier));
    kept = { tickers };
  } else if (/^\/onchain\/networks\/[^/]+\/pools\/[^/]+$/.test(path)) {
    kept = (body as { data?: { attributes?: unknown } } | null)?.data?.attributes ?? null;
  } else if (path === "/coins/markets") {
    const asked = new Set((params.ids ?? "").split(",").filter(Boolean));
    kept = (Array.isArray(body) ? body : []).filter((r) => asked.has((r as { id?: string }).id ?? ""));
  } else if (/^\/coins\/[^/]+\/market_chart\/range$/.test(path)) {
    kept = { prices: (body as { prices?: unknown } | null)?.prices ?? [] };
  }
  return { path, params, body: kept };
}

/** One reading of everything the contract measures, at this moment. */
export async function takeSample(cg: CoinGecko, c: Contract, events: LiquidityEvent[]): Promise<Sample> {
  return (await takeReading(cg, c, events)).sample;
}

/** A reading, and the trimmed CoinGecko answers it came from. The sample's rawDigest is the hash of raw.calls. */
export async function takeReading(cg: CoinGecko, c: Contract, events: LiquidityEvent[]): Promise<{ sample: Sample; raw: RawRecord }> {
  const t = new Date().toISOString();
  const start = cg.calls.length;

  const cex: CexReading[] = [];
  if (c.venues.cex.length && c.token.coingeckoId) {
    const { tickers } = await cg.tickers(c.token.coingeckoId, c.venues.cex.map((v) => v.exchangeId));
    for (const v of c.venues.cex) {
      const match = tickers
        .filter((k) => k.market?.identifier === v.exchangeId && (!v.target || k.target?.toUpperCase() === v.target.toUpperCase()))
        .sort((a, b) => (b.converted_volume?.usd ?? 0) - (a.converted_volume?.usd ?? 0))[0];
      cex.push(match ? {
        exchangeId: v.exchangeId, found: true,
        spreadPct: num(match.bid_ask_spread_percentage), depthUpUsd: num(match.cost_to_move_up_usd), depthDownUsd: num(match.cost_to_move_down_usd),
        isStale: !!match.is_stale, isAnomaly: !!match.is_anomaly,
        lastTradedAt: match.last_traded_at ? new Date(match.last_traded_at).toISOString() : null,
        lastFetchAt: match.last_fetch_at ? new Date(match.last_fetch_at).toISOString() : null,
        volumeUsd: num(match.converted_volume?.usd), priceUsd: num(match.converted_last?.usd),
      } : { exchangeId: v.exchangeId, found: false, spreadPct: null, depthUpUsd: null, depthDownUsd: null, isStale: false, isAnomaly: false, lastTradedAt: null, volumeUsd: null, priceUsd: null });
    }
  }

  const pools: PoolReading[] = [];
  for (const p of c.venues.pools) {
    const { data } = await cg.pool("solana", p.address);
    const a = data.attributes;
    const reserveUsd = num(a.reserve_in_usd);
    const bp = num(a.base_token_price_usd) ?? 0;
    const qp = num(a.quote_token_price_usd) ?? 0;
    const pos = makerPosition(events, c.maker.wallets, p.address, t, bp, qp);
    pools.push({ address: p.address, reserveUsd, priceUsd: bp || null, makerLiquidityUsd: pos.usd, makerShare: reserveUsd ? pos.usd / reserveUsd : null });
  }

  const ids = ["solana", "bitcoin", ...(c.token.coingeckoId ? [c.token.coingeckoId] : [])];
  const rows = await cg.markets(ids);
  // The markets list refreshes its 1h change only about once an hour, too coarse to tell a crash inside an hour.
  // Measure the last 60 minutes from five-minute prices instead, and fall back to the list if that fails.
  const nowMs = Date.parse(t);
  const listed = (id: string) => num(rows.find((r) => r.id === id)?.price_change_percentage_1h_in_currency);
  const [solH, btcH, tokenH] = await Promise.all(ids.map(async (id) => {
    try {
      const { prices } = await cg.chartRange(id, Math.floor(nowMs / 1000) - 80 * 60, Math.floor(nowMs / 1000));
      return changeOver(prices, nowMs);
    } catch { return null; }
  }));
  const ch = (id: string, measured: number | null | undefined) => measured ?? listed(id);

  const calls = cg.calls.slice(start).map((k) => trimCall(k, c));
  const rawDigest = await sha256Hex(canonicalJson(calls));
  cg.calls.splice(0, cg.calls.length); // keep memory flat; the trimmed calls travel with the reading
  const id = `${c.id}:${t}`;
  return {
    sample: {
      id, contractId: c.id, t, cex, pools,
      market: {
        solChange1hPct: ch("solana", solH), btcChange1hPct: ch("bitcoin", btcH),
        tokenChange1hPct: c.token.coingeckoId ? ch(c.token.coingeckoId, tokenH) : null,
      },
      source: "live", rawDigest,
    },
    raw: { id, contractId: c.id, t, calls },
  };
}

/** A human line for the console after each reading. */
export function describe(c: Contract, s: Sample): string {
  const parts = s.cex.map((r) => {
    const v = c.venues.cex.find((x) => x.exchangeId === r.exchangeId)!;
    if (!r.found) return `${v.exchangeName}: no ticker`;
    const depth = Math.min(r.depthUpUsd ?? 0, r.depthDownUsd ?? 0);
    return `${v.exchangeName} spread ${r.spreadPct?.toFixed(2)}% depth $${Math.round(depth).toLocaleString("en-US")}${r.isStale ? " (stale)" : ""}`;
  });
  for (const p of s.pools) {
    const v = c.venues.pools.find((x) => x.address === p.address)!;
    parts.push(`${v.name ?? v.dex} maker $${Math.round(p.makerLiquidityUsd ?? 0).toLocaleString("en-US")}`);
  }
  parts.push(`SOL 1h ${s.market.solChange1hPct?.toFixed(2)}%`);
  return parts.join(" | ");
}
