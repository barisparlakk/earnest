/**
 * The CoinGecko reads Earnest makes. Every response is kept in `calls` until the recorder trims it to what the
 * reading used, stores that, and hashes it into the sample's rawDigest.
 */
export interface RawCall { path: string; params: Record<string, string>; at: string; body: unknown }

export class CoinGecko {
  readonly base: string;
  private headers: Record<string, string>;
  readonly calls: RawCall[] = [];

  constructor(key = process.env.COINGECKO_API_KEY ?? "", plan = process.env.COINGECKO_PLAN || "pro") {
    if (!key) throw new Error("COINGECKO_API_KEY is missing. Put it in the .env file at the repo root.");
    this.base = plan === "demo" ? "https://api.coingecko.com/api/v3" : "https://pro-api.coingecko.com/api/v3";
    this.headers = { accept: "application/json", [plan === "demo" ? "x-cg-demo-api-key" : "x-cg-pro-api-key"]: key };
  }

  async get<T>(path: string, params: Record<string, string | number | boolean | undefined> = {}): Promise<T> {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") q.set(k, String(v));
    const url = `${this.base}${path}${q.size ? `?${q}` : ""}`;
    for (let attempt = 0; ; attempt++) {
      const r = await fetch(url, { headers: this.headers }).catch((e: Error) => {
        if (attempt < 3) return null;
        throw new Error(`CoinGecko unreachable on ${path}: ${e.message}`);
      });
      if (!r) { await sleep(2000 * (attempt + 1)); continue; }
      // 429: over the plan's per-minute limit. 408 and 5xx: CoinGecko timed out or hiccuped. Both pass.
      if ((r.status === 429 || r.status === 408 || r.status >= 500) && attempt < 4) {
        const after = Number(r.headers.get("retry-after"));
        await sleep(Number.isFinite(after) && after > 0 ? after * 1000 : 1500 * 2 ** attempt);
        continue;
      }
      if (!r.ok) {
        const text = await r.text().catch(() => "");
        throw new Error(`CoinGecko ${r.status} on ${path}: ${text.slice(0, 300)}`);
      }
      const body = (await r.json()) as T;
      this.calls.push({ path, params: Object.fromEntries(q), at: new Date().toISOString(), body });
      return body;
    }
  }

  /** Prices between two unix times; under a day apart CoinGecko returns five-minute points. */
  chartRange(coinId: string, fromSec: number, toSec: number) {
    return this.get<{ prices: [number, number][] }>(`/coins/${encodeURIComponent(coinId)}/market_chart/range`, {
      vs_currency: "usd", from: fromSec, to: toSec,
    });
  }

  /** Exchange tickers with ±2% depth (cost_to_move_up_usd / down). */
  tickers(coinId: string, exchangeIds: string[]) {
    return this.get<{ tickers: Ticker[] }>(`/coins/${encodeURIComponent(coinId)}/tickers`, {
      exchange_ids: exchangeIds.join(","), depth: true, include_exchange_logo: false, order: "volume_desc",
    });
  }

  /** 1h change for SOL, BTC and the token, to tell a market crash from a maker failure. */
  markets(ids: string[]) {
    return this.get<MarketRow[]>("/coins/markets", { vs_currency: "usd", ids: ids.join(","), price_change_percentage: "1h" });
  }

  pool(network: string, address: string) {
    return this.get<{ data: { id: string; attributes: PoolAttrs; relationships?: Record<string, { data?: { id: string } }> } }>(
      `/onchain/networks/${network}/pools/${address}`, { include: "dex" },
    );
  }

  tokenPools(network: string, token: string, page = 1) {
    return this.get<{ data: { id: string; attributes: PoolAttrs; relationships?: Record<string, { data?: { id: string } }> }[] }>(
      `/onchain/networks/${network}/tokens/${token}/pools`, { include: "dex", page },
    );
  }

  liquidityEvents(network: string, pool: string, cursor?: string) {
    return this.get<{ data: { id: string; attributes: LiqAttrs }[]; meta?: { next_cursor?: string | null } }>(
      `/onchain/networks/${network}/pools/${pool}/liquidity_events`, { per_page: 50, cursor },
    );
  }

  /** Omitting from/to returns the last 7 days. The window may not exceed 30 days. */
  walletTrades(network: string, wallet: string, token: string, cursor?: string) {
    return this.get<{ data: { id: string; attributes: TradeAttrs }[]; meta?: { next_cursor?: string | null } }>(
      `/onchain/networks/${network}/wallets/${wallet}/trades`, { token, per_page: 300, cursor },
    );
  }
}

export interface Ticker {
  base: string; target: string;
  market: { name: string; identifier: string };
  last: number | null;
  converted_last?: { usd?: number };
  converted_volume?: { usd?: number };
  cost_to_move_up_usd?: number | null;
  cost_to_move_down_usd?: number | null;
  bid_ask_spread_percentage?: number | null;
  trust_score?: string | null;
  is_anomaly?: boolean; is_stale?: boolean;
  last_traded_at?: string | null; last_fetch_at?: string | null; timestamp?: string | null;
  coin_id?: string; target_coin_id?: string;
}
export interface MarketRow { id: string; symbol: string; current_price: number; price_change_percentage_1h_in_currency?: number | null }
export interface PoolAttrs {
  address: string; name?: string;
  base_token_price_usd?: string | null; quote_token_price_usd?: string | null;
  reserve_in_usd?: string | null;
  price_change_percentage?: Record<string, string | null>;
}
export interface LiqAttrs {
  block_number: number; tx_hash: string; tx_from_address: string; block_timestamp: string; kind: "add" | "remove";
  base_token_address?: string; quote_token_address?: string;
  base_token_amount: string; quote_token_amount: string;
  base_token_price_in_usd?: string | null; quote_token_price_in_usd?: string | null; volume_in_usd?: string | null;
}
export interface TradeAttrs {
  pool_address: string; pool_dex?: string; block_number: number; block_timestamp: string; tx_hash: string; tx_from_address: string;
  kind?: string; from_token_address: string; to_token_address: string; from_token_amount: string; to_token_amount: string;
  volume_in_usd?: string | null; is_anomalous?: boolean;
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const num = (x: unknown): number | null => {
  const n = typeof x === "string" ? Number(x) : typeof x === "number" ? x : NaN;
  return Number.isFinite(n) ? n : null;
};
