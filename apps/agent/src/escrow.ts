import { mkdirSync, writeFileSync, existsSync } from "node:fs";
import {
  clusterApiUrl, Connection, Keypair, PublicKey, sendAndConfirmTransaction, Transaction, TransactionInstruction, LAMPORTS_PER_SOL,
} from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction, createTransferCheckedInstruction, getAccount, getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { paidBefore, type Contract } from "@earnest/core";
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

/** A payment this vault already made for the memo's day, if the chain has one: its signature and memo as sent. */
export async function paidOnChain(c: Contract, memo: string, kind: "daily" | "release"): Promise<{ signature: string; memo: string } | undefined> {
  const conn = connection(c.escrow.network);
  // Squads custody: a payment through the spending limit lists the vault PDA among its accounts, writable, so
  // the vault PDA's history holds every payment (from the SDK's instruction layout; scripts/squads-proof.ts checks it on devnet). A day that pays nothing is
  // only a memo from the spending-limit member and never touches the vault, so that key's history is read too.
  // The members come from the contract, so no key file is needed to look.
  const addresses = isSquads(c)
    ? [vaultPdaOf(new PublicKey(c.escrow.custody.multisig), c.escrow.custody.vaultIndex), ...c.escrow.custody.members.map((m) => new PublicKey(m))]
    : [vault().publicKey];
  const history = (await Promise.all(addresses.map((a) => conn.getSignaturesForAddress(a, { limit: 1000 })))).flat();
  return paidBefore(history, memo, kind);
}

export const vaultExists = () => existsSync(VAULT_FILE);

/** Contract ids whose terms this vault has written on chain. Such an id is never given to another contract. */
export async function idsOnChain(): Promise<Set<string>> {
  const history = await connection("devnet").getSignaturesForAddress(vault().publicKey, { limit: 1000 });
  const ids = new Set<string>();
  for (const t of history) for (const m of t.memo?.matchAll(/earnest:v1 (\S+) /g) ?? []) ids.add(m[1]);
  return ids;
}
