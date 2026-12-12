import type { Contract, DayJudgment, LiquidityEvent, Sample, WalletTrade } from "./types";
import { canonicalJson, sha256Hex } from "./util";

export const EVIDENCE_VERSION = "earnest-evidence/1";

/** Everything needed to re-check a day's decision. Its sha256 goes on-chain in the payment memo. */
export interface EvidenceBundle {
  version: string;
  contract: { id: string; termsSha256: string };
  day: string;
  judgment: Omit<DayJudgment, "status">;
  samples: { t: string; source: string; rawDigest?: string; digest: string }[];
  liquidityEvents: string[]; // event ids (tx hashes are in the events themselves)
  trades: string[];
}

/** The parts of the contract both sides agreed to. Hashing them pins the terms each day was judged by. */
export function contractTerms(c: Contract) {
  const { id, token, maker, term, venues, loan, weights, rules, escrow } = c;
  return { id, token: { mint: token.mint, symbol: token.symbol }, maker: { wallets: maker.wallets, payoutWallet: maker.payoutWallet }, term, venues, loan, weights, rules, escrow: { network: escrow.network, usdcMint: escrow.usdcMint, vault: escrow.vault, scale: escrow.scale } };
}

export async function buildEvidence(
  c: Contract, j: DayJudgment, samples: Sample[], events: LiquidityEvent[], trades: WalletTrade[],
): Promise<{ bundle: EvidenceBundle; sha256: string; canonical: string }> {
  const { status: _status, ...judgment } = j;
  const sampleDigests = await Promise.all(
    samples.filter((s) => s.t.slice(0, 10) === j.day).map(async (s) => ({
      t: s.t, source: s.source, rawDigest: s.rawDigest, digest: await sha256Hex(canonicalJson(s)),
    })),
  );
  const bundle: EvidenceBundle = {
    version: EVIDENCE_VERSION,
    contract: { id: c.id, termsSha256: await sha256Hex(canonicalJson(contractTerms(c))) },
    day: j.day,
    judgment,
    samples: sampleDigests,
    liquidityEvents: events.filter((e) => e.t.slice(0, 10) <= j.day).map((e) => e.id).sort(),
    trades: trades.filter((t) => t.t.slice(0, 10) === j.day).map((t) => t.id).sort(),
  };
  const canonical = canonicalJson(bundle);
  return { bundle, sha256: await sha256Hex(canonical), canonical };
}

/** Memo written with each daily release. Short enough for one memo instruction. */
/** payShare is the share of the day's fee released, 0 to 1. */
export function memoFor(contractId: string, day: string, payShare: number, sha256: string): string {
  return `earnest:v1 ${contractId} ${day} pay=${Math.round(payShare * 10000)}bps sha256=${sha256}`;
}

export function parseMemo(memo: string) {
  const m = memo.match(/^earnest:v1 (\S+) (\d{4}-\d{2}-\d{2}) pay=(\d+)bps sha256=([0-9a-f]{64})$/);
  return m ? { contractId: m[1], day: m[2], payBps: Number(m[3]), sha256: m[4] } : null;
}

/** A transaction from the vault's history, as the RPC lists it. `memo` holds every memo in it, e.g. "[94] earnest:v1 …". */
export interface VaultTx { signature: string; memo: string | null; err: unknown }

/**
 * Looks for a payment already on-chain before paying, so a retry or a fresh process can't pay a day twice.
 * A daily payment matches on contract and day: its evidence hash can differ between attempts. A release
 * matches its exact memo, because the day's daily payment carries the same contract and day.
 * History comes newest first; the oldest match is returned, which for a daily payment is the daily one.
 * The memo comes back as it was sent, so the record carries the hash that is actually on chain.
 */
export function paidBefore(history: VaultTx[], memo: string, kind: "daily" | "release"): { signature: string; memo: string } | undefined {
  const cut = memo.indexOf(" pay=");
  const needle = kind === "daily" && cut > 0 ? memo.slice(0, cut + 1) : memo;
  let found: { signature: string; memo: string } | undefined;
  for (const t of history) {
    if (t.err || !t.memo) continue;
    const at = t.memo.indexOf(needle);
    if (at < 0) continue;
    const sent = t.memo.slice(at).match(/^earnest:v1 \S+ \d{4}-\d{2}-\d{2} pay=\d+bps sha256=[0-9a-f]{64}/)?.[0] ?? memo;
    found = { signature: t.signature, memo: sent };
  }
  return found;
}
