/**
 * Reading the escrow vault from Solana: the list of its latest transactions, sorted by what each one is for.
 * Server side only. Nothing here sends a transaction.
 */
import { DEVNET_USDC } from "@earnest/core";

export const MEMO_PROGRAM = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
export const USDC_DECIMALS = 6;
/** Genesis hash prefix of devnet, the form the Actions spec uses to name a chain. */
export const DEVNET_BLOCKCHAIN_ID = "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1";

export function rpcUrl(network: "devnet" | "mainnet-beta" = "devnet"): string {
  if (network === "mainnet-beta") return "https://api.mainnet-beta.solana.com";
  return process.env.SOLANA_RPC_URL || "https://api.devnet.solana.com";
}

/**
 * `nomemo` is a transaction with no Earnest memo that took USDC out of the vault, or whose USDC change couldn't be read.
 * `deposit` is one with no Earnest memo that only put USDC in, and `other` one that left the vault's USDC alone.
 */
export type TxKind = "terms" | "daily" | "release" | "refund" | "funding" | "failed" | "nomemo" | "deposit" | "other";

export interface VaultRow {
  signature: string;
  /** Block time, ISO. Null while the cluster hasn't reported one. */
  at: string | null;
  kind: TxKind;
  /** The contract the memo names, when it names one. */
  contractId: string | null;
  /** The day a payment is for, or what a funding or refund amounts to, in a few words. */
  detail: string;
  memo: string | null;
}

interface RpcSignature { signature: string; blockTime?: number | null; err: unknown; memo?: string | null }

/** USDC mints Earnest settles in, used when a caller doesn't name the contract's own. */
const USDC_MINT: Record<"devnet" | "mainnet-beta", string> = {
  devnet: DEVNET_USDC,
  "mainnet-beta": "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
};

/** How many memo-less transactions are opened to see which way their USDC went. Newer ones first; the rest stay unread. */
const MAX_OPENED = 25;

/** The vault's latest signatures, newest first. Cached for a minute so a busy page doesn't hammer the RPC. */
async function signatures(vault: string, network: "devnet" | "mainnet-beta", limit: number): Promise<RpcSignature[]> {
  const res = await fetch(rpcUrl(network), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getSignaturesForAddress", params: [vault, { limit, commitment: "confirmed" }] }),
    next: { revalidate: 60 },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`RPC answered ${res.status}`);
  const j = (await res.json()) as { result?: RpcSignature[]; error?: { message?: string } };
  if (!Array.isArray(j.result)) throw new Error(j.error?.message ?? "RPC gave no result");
  return j.result;
}

const PAY = /earnest:v1 (\S+) (\d{4}-\d{2}-\d{2}) pay=(\d+)bps sha256=[0-9a-f]{64}/;
const TERMS = /earnest:v1 (\S+) terms sha256=[0-9a-f]{64}/;
const REFUND = /earnest:v1 (\S+) refund held=(\S+)/;
const FUND = /earnest:v1 (\S+) fund (\d+(?:\.\d+)?)usdc/;

/**
 * Sorts a vault's transactions, given newest first. A day's first payment is the daily one; a later payment for
 * the same contract and day is a release (a top-up after a founder decision). That needs the earlier payment to
 * be in the list, so a release whose daily payment fell off the end of it shows as a daily payment.
 *
 * A transaction with no Earnest memo is sorted by `usdcChange` (signature to the change in the vault's USDC, in
 * base units): more USDC is a deposit, less is the one worth a warning, none is something else. With no entry for
 * it, which way the money went is unknown, and it keeps the warning.
 */
export function classify(history: RpcSignature[], usdcChange: ReadonlyMap<string, bigint> = new Map()): VaultRow[] {
  const paid = new Set<string>();
  const rows: VaultRow[] = [];
  for (const t of [...history].reverse()) {
    const memo = t.memo ?? null;
    const base = { signature: t.signature, at: t.blockTime ? new Date(t.blockTime * 1000).toISOString() : null, memo };
    const fund = memo?.match(FUND), pay = memo?.match(PAY), terms = memo?.match(TERMS), refund = memo?.match(REFUND);
    const named = (fund ?? pay ?? terms ?? refund)?.[1] ?? null;
    if (t.err) { rows.push({ ...base, kind: "failed", contractId: named, detail: "The transaction failed, so no money moved." }); continue; }
    if (fund) rows.push({ ...base, kind: "funding", contractId: fund[1], detail: `${fund[2]} USDC added` });
    else if (pay) {
      const key = `${pay[1]} ${pay[2]}`;
      const again = paid.has(key);
      paid.add(key);
      rows.push({ ...base, kind: again ? "release" : "daily", contractId: pay[1], detail: again ? `${pay[2]}, topped up to ${Number(pay[3]) / 100}% of the day` : `${pay[2]}, ${Number(pay[3]) / 100}% of the day` });
    }
    else if (terms) rows.push({ ...base, kind: "terms", contractId: terms[1], detail: "Terms hash written" });
    else if (refund) rows.push({ ...base, kind: "refund", contractId: refund[1], detail: `Held share returned (${refund[2]})` });
    else {
      const delta = usdcChange.get(t.signature);
      if (delta === undefined) rows.push({ ...base, kind: "nomemo", contractId: null, detail: `${memo ? "A memo that is not Earnest's" : "No memo"}; which way the USDC went couldn't be read` });
      else if (delta > 0n) rows.push({ ...base, kind: "deposit", contractId: null, detail: `${usdc(delta)} USDC received${memo ? ", with a memo that is not Earnest's" : ""}` });
      else if (delta < 0n) rows.push({ ...base, kind: "nomemo", contractId: null, detail: `${usdc(-delta)} USDC left the vault${memo ? ", with a memo that is not Earnest's" : ""}` });
      else rows.push({ ...base, kind: "other", contractId: null, detail: `The vault's USDC didn't change${memo ? ", and the memo is not Earnest's" : ""}` });
    }
  }
  return rows.reverse();
}

/** Base units of USDC as a plain number of dollars: 20000000n is "20", 1500000n is "1.5". */
function usdc(units: bigint): string {
  const whole = units / 10n ** BigInt(USDC_DECIMALS);
  const frac = (units % 10n ** BigInt(USDC_DECIMALS)).toString().padStart(USDC_DECIMALS, "0").replace(/0+$/, "");
  return `${whole.toLocaleString("en-US")}${frac ? `.${frac}` : ""}`;
}

interface TokenBalance { owner?: string; mint?: string; uiTokenAmount?: { amount?: string } }
interface RpcTransaction { meta?: { err: unknown; preTokenBalances?: TokenBalance[] | null; postTokenBalances?: TokenBalance[] | null } | null }

/**
 * The change in what `vault` holds of `mint`, from a transaction's token balances before and after. An account the
 * transaction created has no "before" entry, which counts as zero. Null when the cluster gave no balances at all.
 */
export function usdcChangeOf(tx: RpcTransaction | null | undefined, vault: string, mint: string): bigint | null {
  const meta = tx?.meta;
  if (!meta || !meta.preTokenBalances || !meta.postTokenBalances) return null;
  const held = (bs: TokenBalance[]) => bs
    .filter((b) => b.owner === vault && b.mint === mint)
    .reduce((sum, b) => sum + BigInt(b.uiTokenAmount?.amount ?? "0"), 0n);
  return held(meta.postTokenBalances) - held(meta.preTokenBalances);
}

/**
 * For the memo-less transactions among `history` (newest MAX_OPENED of them), the change in the vault's USDC.
 * One batched request, so it is a single call however many are opened. A transaction the RPC doesn't return is left
 * out, and classify() then treats its direction as unknown.
 */
async function usdcChanges(history: RpcSignature[], vault: string, mint: string, network: "devnet" | "mainnet-beta"): Promise<Map<string, bigint>> {
  const out = new Map<string, bigint>();
  const todo = history
    .filter((t) => !t.err && !(t.memo && /earnest:v1 /.test(t.memo)))
    .slice(0, MAX_OPENED);
  if (!todo.length) return out;
  try {
    const res = await fetch(rpcUrl(network), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(todo.map((t, id) => ({
        jsonrpc: "2.0", id, method: "getTransaction",
        params: [t.signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }],
      }))),
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return out;
    const j = (await res.json()) as { id: number; result?: RpcTransaction | null }[];
    if (!Array.isArray(j)) return out;
    for (const r of j) {
      const t = todo[r.id];
      const change = t ? usdcChangeOf(r.result, vault, mint) : null;
      if (t && change !== null) out.set(t.signature, change);
    }
  } catch { /* the rows stay as "couldn't be read" */ }
  return out;
}

/** The vault's latest transactions, sorted. `ok: false` when Solana couldn't be read; it never throws. */
export async function vaultActivity(vault: string, network: "devnet" | "mainnet-beta", limit = 50, usdcMint = USDC_MINT[network]): Promise<{ ok: true; rows: VaultRow[] } | { ok: false }> {
  try {
    const history = await signatures(vault, network, limit);
    return { ok: true, rows: classify(history, await usdcChanges(history, vault, usdcMint, network)) };
  } catch {
    return { ok: false };
  }
}

export const KIND_LABEL: Record<TxKind, string> = {
  terms: "Terms",
  daily: "Daily payment",
  release: "Release",
  refund: "Refund",
  funding: "Funding",
  failed: "Failed",
  nomemo: "No Earnest memo",
  deposit: "Deposit without a memo",
  other: "Other",
};

/** Headers every Solana Actions response carries, errors included, so Blink clients on other origins can read it. */
export const ACTIONS_CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Content-Encoding, Accept-Encoding, X-Accept-Action-Version, X-Accept-Blockchain-Ids",
  "Access-Control-Expose-Headers": "X-Action-Version, X-Blockchain-Ids",
  "X-Action-Version": "2.4",
  "X-Blockchain-Ids": DEVNET_BLOCKCHAIN_ID,
  "Content-Type": "application/json",
};
