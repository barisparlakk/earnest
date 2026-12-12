import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { canonicalJson, sampleContract, sha256Hex } from "@earnest/core";
import { FileStore } from "@earnest/core/store";
import { CoinGecko } from "../src/coingecko";
import { takeReading } from "../src/recorder";

const contract = {
  ...sampleContract({ id: "EAR-R", sample: false }),
  token: { symbol: "RINGS", name: "Rings", mint: "RiNgs1111111111111111111111111111111111111", decimals: 6, coingeckoId: "rings" },
};
const POOL = contract.venues.pools[0].address;
const ticker = (id: string, target: string) => ({
  base: "RINGS", target, market: { name: id, identifier: id }, last: 0.01, converted_last: { usd: 0.01 }, converted_volume: { usd: 1000 },
  cost_to_move_up_usd: 30000, cost_to_move_down_usd: 28000, bid_ask_spread_percentage: 0.4, is_stale: false, is_anomaly: false,
  last_traded_at: "2026-12-12T10:00:00Z", last_fetch_at: "2026-12-12T10:00:00Z",
});

function answer(url: URL): unknown {
  const p = url.pathname;
  if (p.endsWith("/tickers")) return { name: "Rings", tickers: [ticker("gate", "USDT"), ticker("binance", "USDT"), ticker("mxc", "USDT")] };
  if (p.includes("/onchain/networks/solana/pools/")) {
    return { data: { id: "solana_" + POOL, type: "pool", attributes: { address: POOL, base_token_price_usd: "0.01", quote_token_price_usd: "150", reserve_in_usd: "400000" }, relationships: { dex: { data: { id: "pumpswap" } } } } };
  }
  if (p.endsWith("/coins/markets")) return [{ id: "solana", current_price: 150 }, { id: "bitcoin", current_price: 90000 }, { id: "rings", current_price: 0.01 }, { id: "ethereum", current_price: 3000 }];
  if (p.endsWith("/market_chart/range")) return { prices: [[1, 1], [2, 2]], market_caps: [[1, 5]], total_volumes: [[1, 6]] };
  throw new Error("unexpected " + p);
}

afterEach(() => vi.unstubAllGlobals());

describe("takeReading", () => {
  it("keeps only what the reading used, and hashes exactly that", async () => {
    vi.stubGlobal("fetch", async (u: string) => new Response(JSON.stringify(answer(new URL(u))), { status: 200 }));
    const cg = new CoinGecko("test-key", "demo");
    const { sample, raw } = await takeReading(cg, contract, []);

    expect(raw).toMatchObject({ id: sample.id, contractId: contract.id, t: sample.t });
    expect(sample.rawDigest).toBe(await sha256Hex(canonicalJson(raw.calls)));
    const by = (suffix: string) => raw.calls.filter((k) => k.path.endsWith(suffix));

    const tickers = (by("/tickers")[0].body as { tickers: { market: { identifier: string } }[] }).tickers;
    expect(tickers.map((k) => k.market.identifier).sort()).toEqual(["gate", "mxc"]);
    expect(tickers[0]).toHaveProperty("cost_to_move_up_usd");
    expect(by("/tickers")[0].params).toMatchObject({ exchange_ids: "gate,mxc", depth: "true" });

    expect(by(POOL)[0].body).toEqual({ address: POOL, base_token_price_usd: "0.01", quote_token_price_usd: "150", reserve_in_usd: "400000" });
    expect((by("/coins/markets")[0].body as { id: string }[]).map((r) => r.id)).toEqual(["solana", "bitcoin", "rings"]);
    expect(by("/market_chart/range")).toHaveLength(3);
    expect(by("/market_chart/range")[0].body).toEqual({ prices: [[1, 1], [2, 2]] });
    expect(raw.calls.every((k) => !k.path.includes("?"))).toBe(true);
    expect(cg.calls).toHaveLength(0);
  });

  it("lets a checker verify a stored record against the reading's digest", async () => {
    vi.stubGlobal("fetch", async (u: string) => new Response(JSON.stringify(answer(new URL(u))), { status: 200 }));
    const { sample, raw } = await takeReading(new CoinGecko("test-key", "demo"), contract, []);
    const dir = mkdtempSync(join(tmpdir(), "earnest-raw-"));
    try {
      const store = new FileStore(dir);
      await store.append(contract.id, "raw", raw);
      const [back] = await store.readDay<typeof raw>(contract.id, "raw", sample.t.slice(0, 10));
      expect(back.id).toBe(sample.id);
      expect(await sha256Hex(canonicalJson(back.calls))).toBe(sample.rawDigest);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
