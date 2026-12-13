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
 * `foreign` is a transaction with an Earnest-looking memo for terms, a payment or a refund that the vault (or, for a
 * Squads vault, its spending-limit member) didn't sign: anyone can attach such a memo to a transfer, so it is nobody's
 * record. `unchecked` is one with such a memo whose transaction couldn't be read, so who signed it is unknown.
 */
export type TxKind = "terms" | "daily" | "release" | "refund" | "funding" | "failed" | "nomemo" | "deposit" | "other" | "foreign" | "unchecked";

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
  /** Who signed and paid for the transaction, when it could be read. */
  signer: string | null;
  /** The change in the vault's USDC in base units, as a signed decimal string, when it could be read. */
  vaultUnits: string | null;
}

/** What opening a transaction showed: who signed it and paid its fee, and how the vault's USDC changed. */
export interface TxInfo { signer: string | null; change: bigint | null }

interface RpcSignature { signature: string; blockTime?: number | null; err: unknown; memo?: string | null }

/** USDC mints Earnest settles in, used when a caller doesn't name the contract's own. */
const USDC_MINT: Record<"devnet" | "mainnet-beta", string> = {
  devnet: DEVNET_USDC,
  "mainnet-beta": "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
};

/**
 * How many transactions are opened to see who signed each one and which way the vault's USDC went, and how many go in one
 * request (the public devnet RPC limits calls per method every ten seconds). Rows with an Earnest memo are opened first,
 * because those are the ones the page would otherwise take on trust; the rest stay unread.
 */
const MAX_OPENED = 50; // the payouts page shows the last 50, so every memo it lists gets opened
const BATCH = 25;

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
const TERMS = /earnest:v1 (\S+) terms (?:v(\d+) from=(\d{4}-\d{2}-\d{2}) )?sha256=[0-9a-f]{64}/;
const REFUND = /earnest:v1 (\S+) refund held=(\S+)/;
const FUND = /earnest:v1 (\S+) fund (\d+(?:\.\d+)?)usdc/;

/**
 * Sorts a vault's transactions, given newest first. A day's first payment is the daily one; a later payment for
 * the same contract and day is a release (a top-up after a founder decision). That needs the earlier payment to
 * be in the list, so a release whose daily payment fell off the end of it shows as a daily payment.
 *
 * A memo is free text, so a row is only Earnest's own if the vault wrote it. `info` (signature to what opening the
 * transaction showed) says who signed; terms, payments and refunds count only when the signer is in `signers` (the
 * vault, or for a Squads vault the spending-limit member). Anyone else's memo is "foreign" and takes no part in the
 * daily-or-release count. A funding row counts only if USDC really arrived, and says how much.
 *
 * A transaction with no Earnest memo is sorted by the change in the vault's USDC: more is a deposit, less is the one
 * worth a warning, none is something else. With no entry for it, which way the money went is unknown, and it keeps
 * the warning.
 */
export function classify(history: RpcSignature[], info: ReadonlyMap<string, TxInfo> = new Map(), signers: readonly string[] = []): VaultRow[] {
  const paid = new Set<string>();
  const rows: VaultRow[] = [];
  for (const t of [...history].reverse()) {
    const memo = t.memo ?? null;
    const seen = info.get(t.signature);
    const delta = seen?.change ?? undefined;
    const base = {
      signature: t.signature, at: t.blockTime ? new Date(t.blockTime * 1000).toISOString() : null, memo,
      signer: seen?.signer ?? null, vaultUnits: delta === undefined ? null : delta.toString(),
    };
    const fund = memo?.match(FUND), pay = memo?.match(PAY), terms = memo?.match(TERMS), refund = memo?.match(REFUND);
    const named = (fund ?? pay ?? terms ?? refund)?.[1] ?? null;
    if (t.err) { rows.push({ ...base, kind: "failed", contractId: named, detail: "The transaction failed, so no money moved." }); continue; }
    if (fund) {
      // The memo's amount is only what the sender wrote. What the vault received is what counts.
      if (!seen || delta === undefined) rows.push({ ...base, kind: "unchecked", contractId: null, detail: `A funding memo for ${fund[1]}; the transaction couldn't be read, so how much USDC arrived is unknown` });
      else if (delta > 0n) rows.push({ ...base, kind: "funding", contractId: fund[1], detail: `${usdc(delta)} USDC added${Math.round(Number(fund[2]) * 10 ** USDC_DECIMALS) === Number(delta) ? "" : `; the memo says ${fund[2]}`}` });
      else rows.push({ ...base, kind: "other", contractId: null, detail: `A memo that says ${fund[2]} USDC was added to ${fund[1]}, but no USDC arrived in the vault` });
      continue;
    }
    if (pay || terms || refund) {
      const what = pay ? "payment" : terms ? "terms" : "refund";
      if (!seen) { rows.push({ ...base, kind: "unchecked", contractId: null, detail: `A memo for ${named} (${what}); the transaction couldn't be read, so who wrote it, and which way the USDC went, are unknown` }); continue; }
      if (!seen.signer || !signers.includes(seen.signer)) {
        rows.push({ ...base, kind: "foreign", contractId: null, detail: `Memo written by someone else${seen.signer ? `: signed by ${short(seen.signer)}` : ""}. It names ${named} (${what}), but the vault didn't write it` });
        continue;
      }
    }
    if (pay) {
      const key = `${pay[1]} ${pay[2]}`;
      const again = paid.has(key);
      paid.add(key);
      rows.push({ ...base, kind: again ? "release" : "daily", contractId: pay[1], detail: again ? `${pay[2]}, topped up to ${Number(pay[3]) / 100}% of the day` : `${pay[2]}, ${Number(pay[3]) / 100}% of the day` });
    }
    else if (terms) rows.push({ ...base, kind: "terms", contractId: terms[1], detail: terms[2] ? `Terms v${terms[2]} hash written, in force from ${terms[3]}` : "Terms hash written" });
    else if (refund) rows.push({ ...base, kind: "refund", contractId: refund[1], detail: `Held share returned (${refund[2]})` });
    else if (delta === undefined) rows.push({ ...base, kind: "nomemo", contractId: null, detail: `${memo ? "A memo that is not Earnest's" : "No memo"}; which way the USDC went couldn't be read` });
    else if (delta > 0n) rows.push({ ...base, kind: "deposit", contractId: null, detail: `${usdc(delta)} USDC received${memo ? ", with a memo that is not Earnest's" : ""}` });
    else if (delta < 0n) rows.push({ ...base, kind: "nomemo", contractId: null, detail: `${usdc(-delta)} USDC left the vault${memo ? ", with a memo that is not Earnest's" : ""}` });
    else rows.push({ ...base, kind: "other", contractId: null, detail: `The vault's USDC didn't change${memo ? ", and the memo is not Earnest's" : ""}` });
  }
  return rows.reverse();
}

/** An address as its first and last few characters, enough to tell two apart. */
function short(a: string): string {
  return a.length > 11 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a;
}

/** What one contract's rows say about its share of the vault, in base units. `setAside` is funded less paid out and refunded. */
export interface ContractShare { funded: bigint; paid: bigint; refunded: bigint; setAside: bigint }

/**
 * The contract's share of a vault, read from the rows: USDC that arrived with its funding memo, and USDC that left in
 * payments and refunds the vault itself wrote for it. Only what is in `rows` counts, and a row whose USDC change
 * couldn't be read adds nothing.
 *
 * With `ownVault` (a Squads vault made for this one contract) every deposit is the contract's, so a deposit without a
 * memo counts as funding too. On a shared vault it counts for no contract, because nothing says whose it is.
 */
export function contractShare(rows: readonly VaultRow[], contractId: string, o: { ownVault?: boolean } = {}): ContractShare {
  let funded = 0n, paid = 0n, refunded = 0n;
  for (const r of rows) {
    if (r.vaultUnits === null) continue;
    const units = BigInt(r.vaultUnits);
    if (o.ownVault && r.kind === "deposit" && units > 0n) { funded += units; continue; }
    if (r.contractId !== contractId) continue;
    if (r.kind === "funding" && units > 0n) funded += units;
    else if ((r.kind === "daily" || r.kind === "release") && units < 0n) paid += -units;
    else if (r.kind === "refund" && units < 0n) refunded += -units;
  }
  return { funded, paid, refunded, setAside: funded - paid - refunded };
}

/** Base units of USDC as a plain number of dollars: 20000000n is "20", 1500000n is "1.5". */
export function usdc(units: bigint): string {
  if (units < 0n) return `-${usdc(-units)}`;
  const whole = units / 10n ** BigInt(USDC_DECIMALS);
  const frac = (units % 10n ** BigInt(USDC_DECIMALS)).toString().padStart(USDC_DECIMALS, "0").replace(/0+$/, "");
  return `${whole.toLocaleString("en-US")}${frac ? `.${frac}` : ""}`;
}

interface TokenBalance { owner?: string; mint?: string; uiTokenAmount?: { amount?: string } }
interface RpcTransaction {
  transaction?: { message?: { accountKeys?: ({ pubkey?: string; signer?: boolean } | string)[] } };
  meta?: { err: unknown; preTokenBalances?: TokenBalance[] | null; postTokenBalances?: TokenBalance[] | null } | null;
}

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

/** Who paid the transaction's fee, if that account signed it: the first account key. Null if the cluster gave no keys. */
export function feePayerOf(tx: RpcTransaction | null | undefined): string | null {
  const first = tx?.transaction?.message?.accountKeys?.[0];
  if (!first || typeof first === "string") return null;
  return first.signer && first.pubkey ? first.pubkey : null;
}

/**
 * For the newest MAX_OPENED transactions of `history`, who signed each and the change in the vault's USDC.
 * A few batched requests, then single retries for what the RPC turned away. A transaction it still doesn't return is left
 * out, and classify() then can't vouch for its memo or tell which way its USDC went.
 */
async function txInfos(history: RpcSignature[], vault: string, mint: string, network: "devnet" | "mainnet-beta"): Promise<Map<string, TxInfo>> {
  const out = new Map<string, TxInfo>();
  const open = history.filter((t) => !t.err);
  const todo = [...open.filter((t) => t.memo && /earnest:v1 /.test(t.memo)), ...open.filter((t) => !(t.memo && /earnest:v1 /.test(t.memo)))].slice(0, MAX_OPENED);
  const asked = async (part: RpcSignature[], ms = 8000) => {
    try {
      const res = await fetch(rpcUrl(network), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(part.map((t, id) => ({
          jsonrpc: "2.0", id, method: "getTransaction",
          params: [t.signature, { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 }],
        }))),
        next: { revalidate: 60 },
        signal: AbortSignal.timeout(ms),
      });
      if (!res.ok) return;
      const j = (await res.json()) as { id: number; result?: RpcTransaction | null }[];
      if (!Array.isArray(j)) return;
      for (const r of j) {
        const t = part[r.id];
        if (!t || !r.result?.meta) continue;
        out.set(t.signature, { signer: feePayerOf(r.result), change: usdcChangeOf(r.result, vault, mint) });
      }
    } catch { /* these rows stay unchecked */ }
  };
  const parts: RpcSignature[][] = [];
  for (let i = 0; i < todo.length; i += BATCH) parts.push(todo.slice(i, i + BATCH));
  for (const part of parts) await asked(part); // one batch at a time: the public RPC turns parallel batches away
  // The public devnet RPC often turns batches away (429). Ask again for what's missing, one at a time and spaced out,
  // within a few seconds, so the page can vouch for every memo instead of showing them unchecked.
  const until = Date.now() + 6000;
  for (let round = 0; round < 3 && Date.now() < until; round++) {
    const missing = todo.filter((t) => !out.has(t.signature));
    if (!missing.length) break;
    for (const t of missing) {
      if (Date.now() >= until) break;
      await asked([t], Math.max(1000, Math.min(3000, until - Date.now())));
      await new Promise((r) => setTimeout(r, 150 + round * 250));
    }
  }
  return out;
}

export type VaultActivityResult = { ok: true; rows: VaultRow[]; /** How many transactions were asked for, and whether the history reached that many (so there may be older ones unread). */ limit: number; truncated: boolean } | { ok: false };

/**
 * The vault's latest transactions, sorted. `ok: false` when Solana couldn't be read; it never throws.
 * `signers` are the keys whose memos count as Earnest's own: the vault itself unless the money is in a Squads vault, where
 * the vault is a program-owned account that never signs and the spending-limit members do.
 */
export async function vaultActivity(
  vault: string, network: "devnet" | "mainnet-beta", limit = 50, usdcMint = USDC_MINT[network], signers: readonly string[] = [vault],
): Promise<VaultActivityResult> {
  try {
    const history = await signatures(vault, network, limit);
    return { ok: true, rows: classify(history, await txInfos(history, vault, usdcMint, network), signers), limit, truncated: history.length >= limit };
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
  foreign: "Memo written by someone else",
  unchecked: "Memo not checked",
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
