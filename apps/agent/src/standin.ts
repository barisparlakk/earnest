import { Keypair } from "@solana/web3.js";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { addDays, dayOf, DEVNET_USDC, makerPosition, topProviders, type CexVenueKpi, type Contract, type LiquidityEvent } from "@earnest/core";
import type { StoreBackend } from "@earnest/core/store";
import { CoinGecko, num, type Ticker } from "./coingecko";
import { idsOnChain, initVault } from "./escrow";
import { KEYS_DIR, log } from "./paths";
import { takeSample } from "./recorder";

/**
 * A real token, a real pool and a real liquidity provider, standing in for a client until the team's
 * own pool and wallets arrive. The most active large liquidity provider plays the maker. Terms are set a little
 * below what the market shows right now, so the contract is demanding but meetable. Clearly labelled.
 */
type Rel = Record<string, { data?: { id: string } | null }>;
type PoolRow = {
  id: string;
  attributes: {
    address: string; name?: string; reserve_in_usd?: string | null; volume_usd?: Record<string, string | null>;
    base_token_price_usd?: string | null; quote_token_price_usd?: string | null; pool_created_at?: string | null;
  };
  relationships?: Rel;
};
const WANT_DEX = /pump.?swap|damm/i;
const SKIP_BASE = new Set([
  "So11111111111111111111111111111111111111112",
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
]);
const tokenAddr = (id?: string) => (id ? id.replace(/^solana_/, "") : undefined);

async function dexIds(cg: CoinGecko): Promise<string[]> {
  const out: string[] = [];
  for (let page = 1; page <= 5; page++) {
    // Past the last page CoinGecko answers 400 ("expected :page in 1..N") instead of an empty list.
    const r = await cg.get<{ data: { id: string; attributes: { name: string } }[] }>("/onchain/networks/solana/dexes", { page })
      .catch((e: Error) => { if (page > 1 && /expected :page/.test(e.message)) return { data: [] }; throw e; });
    for (const d of r.data ?? []) if (WANT_DEX.test(d.id) || WANT_DEX.test(d.attributes.name)) out.push(d.id);
    if (!r.data?.length) break;
  }
  return out;
}

/**
 * Liquid pools on the given DEXes, busiest first. The DEXes' own top-pool lists are ranked by 24h volume
 * and are mostly freshly launched tokens with nothing left in the pool, so this asks the pool megafilter
 * for a reserve floor instead, and falls back to the per-DEX lists if the plan doesn't have it.
 */
async function liquidPools(cg: CoinGecko, dexes: string[]): Promise<PoolRow[]> {
  const rows: PoolRow[] = [];
  // One DEX per query: a combined query times out past its first page, and PumpSwap's busiest pools
  // (tokens that migrated from the bonding curve, with no outside LPs) would crowd out everything else.
  for (const dex of dexes) {
    for (let page = 1; page <= 2; page++) {
      try {
        const r = await cg.get<{ data: PoolRow[] }>("/onchain/pools/megafilter", {
          networks: "solana", dexes: dex, reserve_in_usd_min: 100_000, sort: "h24_volume_usd_desc", include: "base_token,dex", page,
        });
        rows.push(...(r.data ?? []));
        if ((r.data?.length ?? 0) < 20) break;
      } catch (e) {
        log(`Pool megafilter ${dex} page ${page} failed (${(e as Error).message.slice(0, 120)})`);
        break;
      }
    }
  }
  if (!rows.length) {
    log("Pool megafilter gave nothing, using each DEX's top pools");
    for (const id of dexes) {
      const r = await cg.get<{ data: PoolRow[] }>(`/onchain/networks/solana/dexes/${id}/pools`, { sort: "h24_volume_usd_desc", include: "base_token" });
      for (const p of r.data ?? []) rows.push({ ...p, relationships: { ...(p.relationships ?? {}), dex: { data: { id } } } });
    }
  }
  return rows
    .filter((p) => !SKIP_BASE.has(tokenAddr(p.relationships?.base_token?.data?.id) ?? ""))
    .filter((p) => (num(p.attributes.reserve_in_usd) ?? 0) >= 100_000)
    .sort((a, b) => (num(b.attributes.volume_usd?.h24) ?? 0) - (num(a.attributes.volume_usd?.h24) ?? 0));
}

async function poolEvents(cg: CoinGecko, pool: string, pages: number): Promise<LiquidityEvent[]> {
  const out: LiquidityEvent[] = [];
  let cursor: string | undefined;
  for (let i = 0; i < pages; i++) {
    const r = await cg.liquidityEvents("solana", pool, cursor);
    for (const d of r.data ?? []) {
      const a = d.attributes;
      out.push({
        id: d.id || `${a.tx_hash}:${a.kind}`, pool, t: new Date(a.block_timestamp).toISOString(), kind: a.kind, wallet: a.tx_from_address, txHash: a.tx_hash,
        baseAmount: num(a.base_token_amount) ?? 0, quoteAmount: num(a.quote_token_amount) ?? 0,
        basePriceUsd: num(a.base_token_price_in_usd) ?? 0, quotePriceUsd: num(a.quote_token_price_in_usd) ?? 0, volumeUsd: num(a.volume_in_usd) ?? 0,
      });
    }
    cursor = r.meta?.next_cursor ?? undefined;
    if (!cursor) break;
  }
  return out;
}

/** Rounds down to two significant figures, so terms read like terms people write. */
function roundDown(x: number): number {
  const p = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, x))) - 1);
  return Math.max(p, Math.floor(x / p) * p);
}

export async function createStandin(store: StoreBackend, mintArg?: string): Promise<Contract> {
  const cg = new CoinGecko();
  const { kp: vaultKp } = initVault();

  // 1. Candidate pools: the given token's, or the busiest PumpSwap and Meteora DAMM v2 pools today.
  let candidates: PoolRow[] = [];
  if (mintArg) {
    const r = await cg.get<{ data: PoolRow[] }>(`/onchain/networks/solana/tokens/${mintArg}/pools`, { include: "dex,base_token" });
    candidates = r.data.filter((p) => WANT_DEX.test(p.relationships?.dex?.data?.id ?? ""));
    if (!candidates.length) throw new Error("That token has no PumpSwap or Meteora DAMM v2 pool, where liquidity can be traced to wallets.");
  } else {
    const ids = await dexIds(cg);
    if (!ids.length) throw new Error("Couldn't find PumpSwap or Meteora DAMM v2 in CoinGecko's Solana DEX list.");
    log(`Looking at the busiest liquid pools on ${ids.join(", ")}`);
    candidates = await liquidPools(cg, ids);
  }

  // 2. The first pool with a liquidity provider big enough to play the maker, who isn't the whole pool.
  //    Ranked by what each wallet holds now, among wallets that touched the pool in the last two weeks:
  //    a maker manages its position. Pools whose history CoinGecko doesn't cover from the start are
  //    skipped, because older adds would be invisible and the maker's position understated.
  let chosen: { pool: PoolRow; wallet: string } | undefined;
  const now = new Date().toISOString();
  const recent = new Date(Date.now() - 14 * 86_400_000).toISOString();
  for (const p of candidates) {
    const addr = p.attributes.address;
    const ev = (await poolEvents(cg, addr, 40).catch(() => [] as LiquidityEvent[])).sort((a, b) => a.t.localeCompare(b.t));
    const created = p.attributes.pool_created_at ? new Date(p.attributes.pool_created_at).getTime() : NaN;
    const complete = !ev.length || !Number.isFinite(created) || new Date(ev[0].t).getTime() - created < 2 * 86_400_000;
    const bp = num(p.attributes.base_token_price_usd) ?? 0;
    const qp = num(p.attributes.quote_token_price_usd) ?? 0;
    const reserve = num(p.attributes.reserve_in_usd) ?? 0;
    const providers = topProviders(ev, addr, 1000);
    const recentCount = new Map<string, number>();
    for (const e of ev) if (e.t >= recent) recentCount.set(e.wallet, (recentCount.get(e.wallet) ?? 0) + 1);
    const held = providers
      .filter((w) => recentCount.has(w.wallet))
      .map((w) => ({ wallet: w.wallet, usd: makerPosition(ev, [w.wallet], addr, now, bp, qp).usd, moves: recentCount.get(w.wallet) ?? 0 }));
    const largest = Math.max(0, ...held.map((h) => h.usd));
    // Of the wallets big enough to matter but not the whole pool, the one that manages its position most.
    const top = held
      .filter((h) => h.usd >= 5_000 && (!reserve || h.usd <= reserve * 0.5))
      .sort((a, b) => b.moves - a.moves || b.usd - a.usd)[0];
    log(`${p.attributes.name ?? addr}: ${ev.length} events from ${providers.length} wallets${complete ? "" : " (history starts after the pool was made, skipped)"}, largest active position $${Math.round(largest).toLocaleString("en-US")}${top ? `, most active large LP holds $${Math.round(top.usd).toLocaleString("en-US")} after ${top.moves} changes in two weeks` : ""}`);
    if (!complete || !top) continue;
    if (providers.length >= 3) { chosen = { pool: p, wallet: top.wallet }; break; }
  }
  if (!chosen) throw new Error("None of these pools has a wallet active in the last two weeks that holds at least $5,000 of liquidity now. Try another token: pnpm earnest standin <mint>");

  const pool = chosen.pool;
  const mint = mintArg ?? tokenAddr(pool.relationships?.base_token?.data?.id) ?? "";
  const dex = pool.relationships?.dex?.data?.id ?? "pumpswap";
  const dexName = /pump/i.test(dex) ? "PumpSwap" : "Meteora DAMM v2";

  // 3. The token on CoinGecko, and the two USD-quoted exchanges with the most volume and a depth reading.
  let coingeckoId: string | undefined;
  let symbol = (pool.attributes.name ?? "TOKEN").split("/")[0].trim();
  let name = symbol;
  let cex: CexVenueKpi[] = [];
  try {
    const coin = await cg.get<{ id: string; symbol: string; name: string }>(`/coins/solana/contract/${mint}`);
    coingeckoId = coin.id;
    symbol = coin.symbol.toUpperCase();
    name = coin.name;
    cex = await bookTerms(cg, coingeckoId, 0.7, 1.5);
  } catch (e) {
    log(`No CoinGecko coin page for this token, so it gets pool terms only (${(e as Error).message.slice(0, 80)})`);
  }

  // 4. A devnet wallet that receives the stand-in maker's pay. Never the real provider's address.
  const payKp = standinPayee(vaultKp.secretKey);

  const today = dayOf(new Date().toISOString());
  const draft: Contract = {
    id: await nextId(store),
    label: `Stand-in: ${symbol} on ${dexName}`,
    sample: false,
    standin: true,
    createdAt: new Date().toISOString(),
    token: { symbol, name, mint, coingeckoId },
    team: { name: `${name} (stand-in, not a client)`, founderName: "Founder" },
    maker: {
      name: "Active LP (stand-in)",
      deskContact: "Played by you on the demo call",
      wallets: [chosen.wallet],
      payoutWallet: payKp.publicKey.toBase58(),
    },
    term: { start: today, end: addDays(today, 30), monthlyFeeUsd: 15000 },
    venues: { cex, pools: [{ address: pool.attributes.address, dex: dexName, name: `${dexName} ${pool.attributes.name ?? symbol}`, minMakerLiquidityUsd: 0 }] },
    // A token with no exchange listing is judged on its pool alone; the terms should say so.
    weights: cex.length ? { spread: 0.25, depth: 0.4, pool: 0.35 } : { spread: 0, depth: 0, pool: 1 },
    rules: { graceHoursPerMonth: 6, founderApprovalHoldPct: 10, marketCrashPct: 5, staleMinutes: 30, edgeMinutes: 5 },
    escrow: { network: "devnet", usdcMint: DEVNET_USDC, vault: vaultKp.publicKey.toBase58(), scale: 0.001 },
  };

  // 5. Set the pool term from what the provider holds now, measured the way the recorder will measure it.
  const ev = (await poolEvents(cg, pool.attributes.address, 1000)).sort((a, b) => a.t.localeCompare(b.t));
  const s = await takeSample(cg, draft, ev);
  const held = s.pools[0]?.makerLiquidityUsd ?? 0;
  draft.venues.pools[0].minMakerLiquidityUsd = roundDown(Math.max(1000, held * 0.8));

  await store.saveContract(draft);
  await store.rewrite(draft.id, "events", ev); // the recorder carries on from this full history
  return draft;
}

/**
 * Terms for two USD-quoted exchanges with at least $1,000 either side, set from the book as it is now: depth at
 * least `depthShare` of today's thinner side, spread at most `spreadSlack` times today's. Exchanges CoinGecko rates
 * green come first, then the deepest books, so reported volume alone never picks a venue.
 */
async function bookTerms(cg: CoinGecko, coingeckoId: string, depthShare: number, spreadSlack: number, only?: string[]): Promise<CexVenueKpi[]> {
  const { tickers } = await cg.get<{ tickers: Ticker[] }>(`/coins/${coingeckoId}/tickers`, { depth: true, order: "volume_desc" });
  const best = new Map<string, { t: Ticker; depth: number; spread: number }>();
  for (const t of tickers) {
    const id = t.market?.identifier;
    const up = num(t.cost_to_move_up_usd);
    const down = num(t.cost_to_move_down_usd);
    const spread = num(t.bid_ask_spread_percentage);
    if (!id || best.has(id) || (only && !only.includes(id)) || t.is_stale || t.is_anomaly || up === null || down === null || spread === null) continue;
    // A book under $1,000 either side is a listing, not a market: no term worth writing comes from it.
    if (!/USD/i.test(t.target) || Math.min(up, down) < 1000) continue;
    best.set(id, { t, depth: Math.min(up, down), spread });
  }
  return [...best.values()]
    .sort((a, b) => Number(b.t.trust_score === "green") - Number(a.t.trust_score === "green") || b.depth - a.depth)
    .slice(0, 2)
    .map(({ t, depth, spread }) => ({
      exchangeId: t.market.identifier, exchangeName: t.market.name, target: t.target,
      maxSpreadPct: Math.max(0.3, Math.ceil(spread * spreadSlack * 10) / 10),
      minDepthUsd: roundDown(depth * depthShare),
    }));
}

/**
 * A devnet wallet that receives a stand-in maker's pay. Never a real provider's address. Where no key file is kept
 * (a workflow run, whose keys folder is gone when it ends) it is derived from the vault key, so the same wallet
 * comes back on every run and its pay can still be reached.
 */
function standinPayee(vaultSecret: Uint8Array): Keypair {
  const payFile = join(KEYS_DIR, "standin-maker.json");
  if (existsSync(payFile)) return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(payFile, "utf8")) as number[]));
  const kp = derivedPayee(vaultSecret);
  writeFileSync(payFile, JSON.stringify([...kp.secretKey]), { mode: 0o600 });
  return kp;
}

/** The stand-in maker's payout key, from the vault key alone. */
export const derivedPayee = (vaultSecret: Uint8Array) =>
  Keypair.fromSeed(createHash("sha256").update("earnest:v1 standin payee\n").update(vaultSecret).digest());

/** The first free id: not in the store, and never written on chain, so a removed contract's id isn't reused. */
async function nextId(store: StoreBackend): Promise<string> {
  const taken = new Set([...(await store.listContracts()).map((c) => c.id), ...(await idsOnChain())]);
  let n = 2;
  while (taken.has(`EAR-${String(n).padStart(4, "0")}`)) n++;
  return `EAR-${String(n).padStart(4, "0")}`;
}

/**
 * A stand-in judged on exchange order books alone, for a Solana token listed on exchanges but with no pool where
 * liquidity can be traced to wallets. A real maker would be judged on the same books; here the books stand in for
 * one. Terms come from the thinnest and widest the books showed over a few minutes, so an hour thinner or wider
 * than the book usually is counts as a breach.
 */
/** `exchanges` picks the venues by CoinGecko exchange id (for example gdax,bybit_spot) instead of trust and depth. */
export async function createBookStandin(store: StoreBackend, coingeckoId: string, exchanges?: string[]): Promise<Contract> {
  if (!coingeckoId) throw new Error("Usage: pnpm earnest standin --books <coingecko coin id>");
  const cg = new CoinGecko();
  const { kp: vaultKp } = initVault();
  const coin = await cg.get<{ id: string; symbol: string; name: string; platforms?: Record<string, string> }>(`/coins/${coingeckoId}`, {
    localization: false, tickers: false, market_data: false, community_data: false, developer_data: false,
  });
  const mint = coin.platforms?.solana;
  if (!mint) throw new Error(`${coin.name} has no Solana token on CoinGecko.`);
  const cex = await bookTerms(cg, coin.id, 0.85, 1.3, exchanges);
  if (cex.length < 2) throw new Error(`${coin.name} needs two USD-quoted exchanges with a depth reading on CoinGecko; it has ${cex.length}.`);
  // One reading of a book can catch it at its deepest. Read it a few more times and set the terms from the
  // thinnest and widest it showed, so the contract asks for what the book usually holds, not its best moment.
  const worst = new Map(cex.map((v) => [v.exchangeId, { depth: Infinity, spread: 0 }]));
  for (let i = 0; i < 5; i++) {
    if (i) await new Promise((r) => setTimeout(r, 75_000));
    const { tickers } = await cg.tickers(coin.id, cex.map((v) => v.exchangeId));
    for (const v of cex) {
      const t = tickers.find((x) => x.market?.identifier === v.exchangeId && x.target === v.target);
      const up = num(t?.cost_to_move_up_usd), down = num(t?.cost_to_move_down_usd), spread = num(t?.bid_ask_spread_percentage);
      if (up === null || down === null || spread === null) continue;
      const w = worst.get(v.exchangeId)!;
      w.depth = Math.min(w.depth, up, down);
      w.spread = Math.max(w.spread, spread);
    }
    log(`book reading ${i + 1} of 5: ${cex.map((v) => `${v.exchangeName} thinnest so far $${Math.round(worst.get(v.exchangeId)!.depth).toLocaleString("en-US")}, widest ${worst.get(v.exchangeId)!.spread.toFixed(2)}%`).join("; ")}`);
  }
  for (const v of cex) {
    const w = worst.get(v.exchangeId)!;
    if (Number.isFinite(w.depth)) v.minDepthUsd = roundDown(w.depth * 0.9);
    if (w.spread > 0) v.maxSpreadPct = Math.max(0.3, Math.ceil(w.spread * 1.2 * 10) / 10);
  }
  const symbol = coin.symbol.toUpperCase();
  const today = dayOf(new Date().toISOString());
  const c: Contract = {
    id: await nextId(store),
    label: `Stand-in: ${symbol} on ${cex.map((v) => v.exchangeName).join(" and ")}`,
    sample: false,
    standin: true,
    createdAt: new Date().toISOString(),
    token: { symbol, name: coin.name, mint, coingeckoId: coin.id },
    team: { name: `${coin.name} (stand-in, not a client)`, founderName: "Founder" },
    maker: { name: "Exchange books (stand-in)", deskContact: "Played by you on the demo call", wallets: [], payoutWallet: standinPayee(vaultKp.secretKey).publicKey.toBase58() },
    term: { start: today, end: addDays(today, 30), monthlyFeeUsd: 15000 },
    venues: { cex, pools: [] },
    weights: { spread: 0.4, depth: 0.6, pool: 0 },
    rules: { graceHoursPerMonth: 6, founderApprovalHoldPct: 10, marketCrashPct: 5, staleMinutes: 30, edgeMinutes: 5 },
    escrow: { network: "devnet", usdcMint: DEVNET_USDC, vault: vaultKp.publicKey.toBase58(), scale: 0.001 },
  };
  await store.saveContract(c);
  return c;
}
