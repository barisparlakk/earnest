import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import {
  clusterApiUrl, Connection, Keypair, PublicKey, sendAndConfirmTransaction, Transaction, TransactionInstruction, LAMPORTS_PER_SOL,
  type ParsedTransactionWithMeta,
} from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction, createTransferCheckedInstruction, getAccount, getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { paidBefore, type Contract, type VaultTx } from "@earnest/core";
import { KEYS_DIR, VAULT_FILE, loadKeypair } from "./paths";
import { isSquads, squadsPay, vaultPdaOf, vaultUsdc } from "./squads";

export const MEMO_PROGRAM = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");

export function connection(network: Contract["escrow"]["network"] = "devnet") {
  if (network !== "devnet") throw new Error("Earnest only writes to devnet during the hackathon.");
  return new Connection(process.env.SOLANA_RPC_URL || clusterApiUrl("devnet"), "confirmed");
}

export function vault(): Keypair {
  const k = loadKeypair(VAULT_FILE);
  if (!k) throw new Error("No vault key yet. Run: pnpm earnest escrow init");
  return k;
}

export function initVault(): { kp: Keypair; created: boolean } {
  const existing = loadKeypair(VAULT_FILE);
  if (existing) return { kp: existing, created: false };
  mkdirSync(KEYS_DIR, { recursive: true });
  const kp = Keypair.generate();
  writeFileSync(VAULT_FILE, JSON.stringify(Array.from(kp.secretKey)), { mode: 0o600 });
  return { kp, created: true };
}

export async function balances(c: Contract) {
  const conn = connection(c.escrow.network);
  const kp = vault();
  // Squads custody: the USDC is in the multisig's vault PDA. The agent key only pays fees, so its SOL is what counts.
  if (isSquads(c)) {
    const { usdc, ata } = await vaultUsdc(conn, c);
    return { address: c.escrow.vault, sol: (await conn.getBalance(kp.publicKey)) / LAMPORTS_PER_SOL, usdc, ata };
  }
  const mint = new PublicKey(c.escrow.usdcMint);
  const ata = getAssociatedTokenAddressSync(mint, kp.publicKey);
  const sol = (await conn.getBalance(kp.publicKey)) / LAMPORTS_PER_SOL;
  let usdc = 0;
  try { usdc = Number((await getAccount(conn, ata)).amount) / 1e6; } catch { /* no token account yet */ }
  return { address: kp.publicKey.toBase58(), sol, usdc, ata: ata.toBase58() };
}

function memoIx(signer: PublicKey, text: string) {
  return new TransactionInstruction({ programId: MEMO_PROGRAM, keys: [{ pubkey: signer, isSigner: true, isWritable: false }], data: Buffer.from(text, "utf8") });
}

/** A memo on its own, for example the terms hash when a contract opens. */
export async function writeMemo(c: Contract, text: string): Promise<string> {
  const conn = connection(c.escrow.network);
  const kp = vault();
  return sendAndConfirmTransaction(conn, new Transaction().add(memoIx(kp.publicKey, text)), [kp]);
}

/** The day's pay and its memo, in one transaction: the payment and its evidence can't be separated. */
export async function pay(c: Contract, units: bigint, memo: string, recipient = c.maker.payoutWallet): Promise<string> {
  const conn = connection(c.escrow.network);
  const kp = vault();
  // Squads custody: the agent pays through its spending limit, alone, and only up to one day's fee.
  if (isSquads(c)) return squadsPay(conn, c, kp, units, memo, recipient);
  const mint = new PublicKey(c.escrow.usdcMint);
  const to = new PublicKey(recipient);
  const fromAta = getAssociatedTokenAddressSync(mint, kp.publicKey);
  const toAta = getAssociatedTokenAddressSync(mint, to, true);
  const tx = new Transaction();
  if (units > 0n) {
    tx.add(createAssociatedTokenAccountIdempotentInstruction(kp.publicKey, toAta, to, mint));
    tx.add(createTransferCheckedInstruction(fromAta, mint, toAta, kp.publicKey, units, 6));
  }
  tx.add(memoIx(kp.publicKey, memo));
  return sendAndConfirmTransaction(conn, tx, [kp]);
}

/**
 * A deposit into a contract's own vault from the agent key's USDC, with the funding memo the site counts.
 * For a Squads contract the vault is the multisig's PDA, so its token account is made off curve.
 * Only for a contract with its own vault: on the shared vault the agent key already holds the money.
 */
export function fundInstructions(c: Contract, from: PublicKey, units: bigint, memo: string): TransactionInstruction[] {
  if (!isSquads(c)) throw new Error(`${c.id} uses the shared vault, which the agent key is. Fund it by sending USDC to ${from.toBase58()}.`);
  if (units <= 0n) throw new Error("The amount must be above zero.");
  const mint = new PublicKey(c.escrow.usdcMint);
  const owner = new PublicKey(c.escrow.vault);
  const toAta = getAssociatedTokenAddressSync(mint, owner, true);
  return [
    createAssociatedTokenAccountIdempotentInstruction(from, toAta, owner, mint),
    createTransferCheckedInstruction(getAssociatedTokenAddressSync(mint, from), mint, toAta, from, units, 6),
    memoIx(from, memo),
  ];
}

export async function fund(c: Contract, units: bigint, memo: string): Promise<string> {
  const conn = connection(c.escrow.network);
  const kp = vault();
  return sendAndConfirmTransaction(conn, new Transaction().add(...fundInstructions(c, kp.publicKey, units, memo)), [kp]);
}

/** The balance of one token account before and after a transaction, as the RPC reports it. */
export interface TokenBalanceView { account: string; mint: string; amount: bigint }

/** What the check needs of a transaction: who signed, who paid the fee, whether it failed, and how token balances moved. */
export interface TxView {
  err: unknown;
  /** Account keys in message order. The first is the fee payer. */
  accountKeys: { pubkey: string; signer: boolean }[];
  pre: TokenBalanceView[];
  post: TokenBalanceView[];
}

/** A row of the vault's history together with the transaction it names. `tx` is null when the transaction itself wasn't read. */
export interface PaymentCandidate extends VaultTx { tx: TxView | null }

export interface GenuineRules {
  /** Keys that may write Earnest's memos: the vault key (keypair custody) or the spending-limit members (Squads). One must sign and pay the fee. */
  signers: string[];
  /** The token account USDC leaves: the vault's. */
  vaultTokenAccount: string;
  /** The token account USDC arrives in: the maker's payout wallet's (the team's refund wallet's, for a refund). */
  payoutTokenAccount: string;
  mint: string;
}

const PAY_MEMO = /earnest:v1 \S+ \d{4}-\d{2}-\d{2} pay=(\d+)bps sha256=[0-9a-f]{64}/g;

/** A day that pays nothing writes only a memo: every Earnest payment memo in the transaction says pay=0bps. Anything else moves USDC. */
function movesUsdc(memo: string): boolean {
  const bps = [...memo.matchAll(PAY_MEMO)].map((m) => Number(m[1]));
  return !(bps.length > 0 && bps.every((b) => b === 0));
}

const held = (bs: TokenBalanceView[], account: string, mint: string) =>
  bs.filter((b) => b.account === account && b.mint === mint).reduce((sum, b) => sum + b.amount, 0n);

/**
 * Keeps the rows of a history that really are the contract's own payments. A memo is free text anyone can attach
 * to a transfer to the vault, so matching on text alone lets a stranger write "paid" for a day that never was.
 * A row is kept only if its transaction
 *   - didn't fail,
 *   - was signed by one of `signers`, and that signer also paid the fee (a stranger can list the vault among a
 *     transaction's accounts but can't make it the fee payer without its signature), and
 *   - unless every memo in it says pay=0bps, took USDC out of the vault's token account and put it in the payout
 *     wallet's token account.
 * A row whose transaction wasn't read is dropped.
 */
export function genuinePayments(txs: PaymentCandidate[], rules: GenuineRules): VaultTx[] {
  const out: VaultTx[] = [];
  for (const c of txs) {
    const { tx } = c;
    if (c.err || !c.memo || !tx || tx.err) continue;
    const payer = tx.accountKeys[0];
    if (!payer?.signer || !rules.signers.includes(payer.pubkey)) continue;
    if (movesUsdc(c.memo)) {
      const left = held(tx.pre, rules.vaultTokenAccount, rules.mint) - held(tx.post, rules.vaultTokenAccount, rules.mint);
      const arrived = held(tx.post, rules.payoutTokenAccount, rules.mint) - held(tx.pre, rules.payoutTokenAccount, rules.mint);
      if (left <= 0n || arrived <= 0n) continue;
    }
    out.push({ signature: c.signature, memo: c.memo, err: c.err });
  }
  return out;
}

/** A parsed transaction as the checks read it. */
export function viewOf(t: ParsedTransactionWithMeta): TxView {
  const keys = t.transaction.message.accountKeys.map((k) => ({ pubkey: k.pubkey.toBase58(), signer: k.signer }));
  const balances = (bs: NonNullable<NonNullable<ParsedTransactionWithMeta["meta"]>["preTokenBalances"]> | null | undefined): TokenBalanceView[] =>
    (bs ?? []).flatMap((b) => (keys[b.accountIndex] ? [{ account: keys[b.accountIndex].pubkey, mint: b.mint, amount: BigInt(b.uiTokenAmount.amount) }] : []));
  return { err: t.meta?.err ?? null, accountKeys: keys, pre: balances(t.meta?.preTokenBalances), post: balances(t.meta?.postTokenBalances) };
}

/** The text paidBefore looks for in a memo: a daily payment matches on contract and day, a release on the whole memo. */
function needleOf(memo: string, kind: "daily" | "release"): string {
  const cut = memo.indexOf(" pay=");
  return kind === "daily" && cut > 0 ? memo.slice(0, cut + 1) : memo;
}

/**
 * The rows of `history` that name this memo and are genuine payments. Only rows that name it are opened, so a busy
 * vault costs few calls. Throws if a transaction can't be read: treating it as "not a payment" could pay a day twice.
 */
export async function genuineHistory(
  conn: Connection, history: VaultTx[], memo: string, kind: "daily" | "release", rules: GenuineRules,
): Promise<VaultTx[]> {
  const needle = needleOf(memo, kind);
  const seen = new Set<string>();
  const named = history.filter((t) => !t.err && t.memo?.includes(needle) && !seen.has(t.signature) && !!seen.add(t.signature));
  const candidates: PaymentCandidate[] = [];
  for (let i = 0; i < named.length; i += 25) {
    const part = named.slice(i, i + 25);
    const txs = await conn.getParsedTransactions(part.map((t) => t.signature), { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
    part.forEach((t, j) => {
      const tx = txs[j];
      if (!tx) throw new Error(`Couldn't read transaction ${t.signature} to check it is a payment.`);
      candidates.push({ ...t, tx: viewOf(tx) });
    });
  }
  // The history is newest first and paidBefore takes the oldest match, so the order of the rows is kept.
  const genuine = new Set(genuinePayments(candidates, rules).map((t) => t.signature));
  return named.filter((t) => genuine.has(t.signature));
}

/** Who may sign a payment of this contract, and which token accounts it moves USDC between. */
export function rulesFor(c: Contract, recipient: string, vaultKey: PublicKey): GenuineRules {
  const mint = new PublicKey(c.escrow.usdcMint);
  const vaultOwner = isSquads(c) ? vaultPdaOf(new PublicKey(c.escrow.custody.multisig), c.escrow.custody.vaultIndex) : vaultKey;
  return {
    signers: isSquads(c) ? c.escrow.custody.members : [vaultKey.toBase58()],
    vaultTokenAccount: getAssociatedTokenAddressSync(mint, vaultOwner, true).toBase58(),
    payoutTokenAccount: getAssociatedTokenAddressSync(mint, new PublicKey(recipient), true).toBase58(),
    mint: mint.toBase58(),
  };
}

/**
 * A payment this vault already made for the memo's day, if the chain has one: its signature and memo as sent.
 * Only genuine payments count (see genuinePayments): a stranger's memo sent to the vault never makes a day "paid".
 */
export async function paidOnChain(c: Contract, memo: string, kind: "daily" | "release"): Promise<{ signature: string; memo: string } | undefined> {
  const conn = connection(c.escrow.network);
  // Squads custody: a payment through the spending limit lists the vault PDA among its accounts, writable, so
  // the vault PDA's history holds every payment (seen on devnet in scripts/squads-proof.ts). A day that pays nothing is
  // only a memo from the spending-limit member and never touches the vault, so that key's history is read too.
  // The members come from the contract, so no key file is needed to look.
  const vaultKey = isSquads(c) ? new PublicKey(c.escrow.vault) : vault().publicKey;
  const addresses = isSquads(c)
    ? [vaultPdaOf(new PublicKey(c.escrow.custody.multisig), c.escrow.custody.vaultIndex), ...c.escrow.custody.members.map((m) => new PublicKey(m))]
    : [vaultKey];
  const history = (await Promise.all(addresses.map((a) => conn.getSignaturesForAddress(a, { limit: 1000 })))).flat();
  // A refund goes to the team's wallet, a payment or a release to the maker's.
  const recipient = / refund held=/.test(memo) && c.team.refundWallet ? c.team.refundWallet : c.maker.payoutWallet;
  return paidBefore(await genuineHistory(conn, history, memo, kind, rulesFor(c, recipient, vaultKey)), memo, kind);
}

export const vaultExists = () => existsSync(VAULT_FILE);

/** The contract ids named by Earnest memos the vault signed. Anyone can put a memo next to the vault, so a memo from another signer doesn't take an id; one that couldn't be read still does, so an id is never reused by mistake. */
export function idsSignedBy(rows: { memo?: string | null; tx: TxView | null }[], vaultKey: string): Set<string> {
  const ids = new Set<string>();
  for (const r of rows) {
    if (r.tx && !r.tx.accountKeys.some((k) => k.signer && k.pubkey === vaultKey)) continue;
    for (const m of r.memo?.matchAll(/earnest:v1 (\S+) /g) ?? []) ids.add(m[1]);
  }
  return ids;
}

/** Contract ids whose terms this vault has written on chain. Such an id is never given to another contract. */
export async function idsOnChain(): Promise<Set<string>> {
  const conn = connection("devnet");
  const key = vault().publicKey;
  const named = (await conn.getSignaturesForAddress(key, { limit: 1000 })).filter((t) => !t.err && /earnest:v1 /.test(t.memo ?? ""));
  const rows: { memo?: string | null; tx: TxView | null }[] = [];
  for (let i = 0; i < named.length; i += 25) {
    const part = named.slice(i, i + 25);
    const txs = await conn.getParsedTransactions(part.map((t) => t.signature), { commitment: "confirmed", maxSupportedTransactionVersion: 0 })
      .catch(() => part.map(() => null));
    part.forEach((t, j) => rows.push({ memo: t.memo, tx: txs[j] ? viewOf(txs[j]!) : null }));
  }
  return idsSignedBy(rows, key.toBase58());
}
