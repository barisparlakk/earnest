/**
 * Reading the escrow vault from Solana: the list of its latest transactions, sorted by what each one is for.
 * Server side only. Nothing here sends a transaction.
 */

export const MEMO_PROGRAM = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
export const USDC_DECIMALS = 6;
/** Genesis hash prefix of devnet, the form the Actions spec uses to name a chain. */
export const DEVNET_BLOCKCHAIN_ID = "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1";

export function rpcUrl(network: "devnet" | "mainnet-beta" = "devnet"): string {
  if (network === "mainnet-beta") return "https://api.mainnet-beta.solana.com";
  return process.env.SOLANA_RPC_URL || "https://api.devnet.solana.com";
}

export type TxKind = "terms" | "daily" | "release" | "refund" | "funding" | "failed" | "nomemo";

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
 */
export function classify(history: RpcSignature[]): VaultRow[] {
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
    else rows.push({ ...base, kind: "nomemo", contractId: null, detail: memo ? "A memo that is not Earnest's" : "No memo" });
  }
  return rows.reverse();
}

/** The vault's latest transactions, sorted. `ok: false` when Solana couldn't be read; it never throws. */
export async function vaultActivity(vault: string, network: "devnet" | "mainnet-beta", limit = 50): Promise<{ ok: true; rows: VaultRow[] } | { ok: false }> {
  try {
    return { ok: true, rows: classify(await signatures(vault, network, limit)) };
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
