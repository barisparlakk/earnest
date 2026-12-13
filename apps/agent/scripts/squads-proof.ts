/**
 * Devnet proof of the Squads custody, from throwaway keys only.
 *
 *   pnpm --filter @earnest/agent exec tsx scripts/squads-proof.ts
 *
 * Makes fresh keys (saved in apps/agent/scratch/, which git ignores), airdrops devnet SOL to one of them, makes
 * a throwaway 6-decimals mint, builds a 2 of 2 multisig with a daily spending limit for the agent key, pays
 * through the limit with a day's memo, then shows what the limit refuses. It never touches keys/ or the real
 * vault, and it needs no .env.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, TransactionMessage, clusterApiUrl, sendAndConfirmTransaction } from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction, createMint, getAccount, getAssociatedTokenAddressSync, mintTo,
} from "@solana/spl-token";
import * as squads from "@sqds/multisig";
import { memoFor, paidBefore, parseMemo, sampleContract } from "@earnest/core";
import { paidOnChain } from "../src/escrow";
import { createSquadsCustody, limitState, squadsPay, squadsRefundProposal, vaultPdaOf, SpendingLimitError } from "../src/squads";

const DIR = path.resolve(import.meta.dirname, "../scratch");
const conn = new Connection(process.env.SOLANA_RPC_URL || clusterApiUrl("devnet"), "confirmed");
// A local validator (SOLANA_RPC_URL) has no explorer; the links are only meaningful on devnet.
const where = process.env.SOLANA_RPC_URL ? `&customUrl=${encodeURIComponent(process.env.SOLANA_RPC_URL)}` : "";
const cluster = process.env.SOLANA_RPC_URL ? `custom${where}` : "devnet";
const tx = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=${cluster}`;
const addr = (a: PublicKey | string) => `https://explorer.solana.com/address/${a.toString()}?cluster=${cluster}`;
const sigs: Array<[string, string]> = [];
const note = (what: string, sig: string) => { sigs.push([what, sig]); console.log(`  ${what}: ${tx(sig)}`); };
const step = (s: string) => console.log(`\n${s}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
console.log(`RPC: ${process.env.SOLANA_RPC_URL ?? "devnet"}`);

/** Devnet's RPC faucet has been closed; the web faucet at faucet.solana.com needs a person. Without SOL, stop and say where to fund. */
async function fund(to: PublicKey, sol: number) {
  if ((await conn.getBalance(to)) >= sol * LAMPORTS_PER_SOL * 0.9) return undefined;
  try {
    const sig = await conn.requestAirdrop(to, sol * LAMPORTS_PER_SOL);
    await conn.confirmTransaction({ signature: sig, ...(await conn.getLatestBlockhash()) }, "confirmed");
    return sig;
  } catch (e) {
    const m = (e as Error).message;
    throw new Error(`The faucet won't airdrop (${m.slice(0, 160)}). Send ${sol} devnet SOL to ${to.toBase58()} (https://faucet.solana.com) and run this again: it keeps its keys in ${DIR}.`);
  }
}

/** What the program or RPC says when it refuses, without the noise. */
function why(e: unknown): string {
  const m = (e as Error & { logs?: string[] }).message ?? String(e);
  const logs = ((e as { logs?: string[] }).logs ?? []).filter((l) => /Error|error|failed/.test(l)).join(" | ");
  return `${m.split("\n")[0].slice(0, 160)}${logs ? ` [${logs.slice(0, 240)}]` : ""}`;
}

async function refused(label: string, fn: () => Promise<unknown>) {
  try { await fn(); } catch (e) { console.log(`  refused (${label}): ${why(e)}`); return why(e); }
  throw new Error(`${label} was NOT refused`);
}

async function main() {
  mkdirSync(DIR, { recursive: true });
  // Keys are kept between runs, so a run stopped for lack of SOL can pick up once the fee payer is funded.
  const keyFile = path.join(DIR, "proof-keys.json");
  const saved = existsSync(keyFile) ? (JSON.parse(readFileSync(keyFile, "utf8")) as Record<string, number[]>) : undefined;
  const key = (n: string) => (saved?.[n] ? Keypair.fromSecretKey(Uint8Array.from(saved[n])) : Keypair.generate());
  const feePayer = key("feePayer"), team = key("team"), maker = key("maker"), agent = key("agent"), stranger = key("stranger");
  if (!saved) writeFileSync(keyFile, JSON.stringify(Object.fromEntries(Object.entries({ feePayer, team, maker, agent, stranger }).map(([k, v]) => [k, Array.from(v.secretKey)]))), { mode: 0o600 });
  console.log(`Keys saved in ${DIR} (not committed). Squads program ${squads.PROGRAM_ID.toBase58()}`);
  for (const [n, k] of Object.entries({ feePayer, team, maker, agent })) console.log(`  ${n.padEnd(8)} ${k.publicKey.toBase58()}`);

  step("1. Fund the fee payer from the devnet faucet");
  const air = await fund(feePayer.publicKey, 2);
  if (air) note("airdrop to fee payer", air); else console.log(`  fee payer already holds ${(await conn.getBalance(feePayer.publicKey)) / LAMPORTS_PER_SOL} SOL`);
  // The agent pays its own fees; the team key pays for the refund proposal it makes and approves.
  note("fee payer funds the agent and the team key", await sendAndConfirmTransaction(conn, new Transaction().add(
    SystemProgram.transfer({ fromPubkey: feePayer.publicKey, toPubkey: agent.publicKey, lamports: 0.05 * LAMPORTS_PER_SOL }),
    SystemProgram.transfer({ fromPubkey: feePayer.publicKey, toPubkey: team.publicKey, lamports: 0.05 * LAMPORTS_PER_SOL }),
  ), [feePayer]));

  step("2. A throwaway mint, 6 decimals");
  const mint = await createMint(conn, feePayer, feePayer.publicKey, null, 6);
  console.log(`  mint ${mint.toBase58()}`);

  step("3. Multisig (team and maker, 2 of 2, agent without permissions) and a daily spending limit");
  const DAILY = 493_200n; // 0.4932 tokens
  const made = await createSquadsCustody({ conn, feePayer, team, maker, agent: agent.publicKey, mint, makerPayout: maker.publicKey, dailyUnits: DAILY });
  made.signatures.forEach((s, i) => note(["create multisig", "config transaction, proposal and team's approval", "maker's approval", "execute: spending limit added", "vault token account created"][i], s));
  console.log(`  multisig       ${addr(made.custody.multisig)}\n  spending limit ${addr(made.custody.spendingLimit)}\n  vault PDA      ${addr(made.vault)}`);
  const ms = await squads.accounts.Multisig.fromAccountAddress(conn, new PublicKey(made.custody.multisig));
  console.log(`  threshold ${ms.threshold}, config authority ${ms.configAuthority.toBase58()}, members:`);
  for (const m of ms.members) console.log(`    ${m.key.toBase58()} permissions mask ${m.permissions.mask}`);

  const c = sampleContract({
    id: "EAR-TEST", sample: false,
    maker: { ...sampleContract().maker, payoutWallet: maker.publicKey.toBase58() },
    escrow: { ...sampleContract().escrow, usdcMint: mint.toBase58(), vault: made.vault, custody: made.custody },
  }) as Parameters<typeof squadsPay>[1];
  const vaultAta = getAssociatedTokenAddressSync(mint, new PublicKey(made.vault), true);

  step("4. Fund the vault PDA with 10 tokens");
  note("vault token account", await sendAndConfirmTransaction(conn, new Transaction().add(
    createAssociatedTokenAccountIdempotentInstruction(feePayer.publicKey, vaultAta, new PublicKey(made.vault), mint),
  ), [feePayer]));
  await mintTo(conn, feePayer, mint, vaultAta, feePayer, 10_000_000n);
  console.log(`  vault holds ${Number((await getAccount(conn, vaultAta)).amount) / 1e6} tokens`);

  step("5. The agent pays one day's fee through the limit, alone, with the day's memo");
  const memo = memoFor("EAR-TEST", "2026-12-13", 1, createHash("sha256").update("proof evidence").digest("hex"));
  console.log(`  memo: ${memo}`);
  const paid = await squadsPay(conn, c, agent, DAILY, memo);
  note("squadsPay (signed by the agent key only)", paid);
  const makerAta = getAssociatedTokenAddressSync(mint, maker.publicKey, true);
  console.log(`  maker received ${Number((await getAccount(conn, makerAta)).amount) / 1e6} tokens; vault holds ${Number((await getAccount(conn, vaultAta)).amount) / 1e6}`);
  const parsed = await conn.getParsedTransaction(paid, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  console.log(`  signers of that transaction: ${parsed!.transaction.message.accountKeys.filter((k) => k.signer).map((k) => k.pubkey.toBase58()).join(", ")}`);
  console.log(`  agent key is the only signer: ${parsed!.transaction.message.accountKeys.filter((k) => k.signer).length === 1}`);

  step("6. What the limit refuses");
  console.log(`  allowed now: ${Number((await limitState(conn, c)).remaining) / 1e6} of ${Number(DAILY) / 1e6}`);
  await refused("another payment the same day, through the client check", async () => {
    try { await squadsPay(conn, c, agent, 1n, memoFor("EAR-TEST", "2026-12-14", 1, "a".repeat(64))); }
    catch (e) { if (!(e instanceof SpendingLimitError)) throw e; console.log(`    client says: ${e.message}`); throw e; }
  });
  // The fee payer pays fees and token-account rent, so a refusal below is the program's and never a lack of SOL.
  const rawUse = (to: PublicKey, amount: number, signer = agent) => sendAndConfirmTransaction(conn, new Transaction().add(
    createAssociatedTokenAccountIdempotentInstruction(feePayer.publicKey, getAssociatedTokenAddressSync(mint, to, true), to, mint),
    squads.instructions.spendingLimitUse({
      multisigPda: new PublicKey(made.custody.multisig), member: signer.publicKey, spendingLimit: new PublicKey(made.custody.spendingLimit),
      mint, vaultIndex: 0, amount, decimals: 6, destination: to,
    }),
  ), [feePayer, signer]);
  await refused("above the limit, sent straight to the program", () => rawUse(maker.publicKey, Number(DAILY) + 1));
  await refused("within the limit but to a wallet that isn't the maker's payout, sent straight to the program", () => rawUse(stranger.publicKey, 1));
  // The next free index, so the program's refusal is about who is asking, not about a wrong number.
  const nextIndex = BigInt((await squads.accounts.Multisig.fromAccountAddress(conn, new PublicKey(made.custody.multisig))).transactionIndex.toString()) + 1n;
  await refused("the agent key making a proposal", async () => sendAndConfirmTransaction(conn, new Transaction().add(
    squads.instructions.vaultTransactionCreate({
      multisigPda: new PublicKey(made.custody.multisig), transactionIndex: nextIndex, creator: agent.publicKey, rentPayer: feePayer.publicKey, vaultIndex: 0, ephemeralSigners: 0,
      transactionMessage: new TransactionMessage({
        payerKey: new PublicKey(made.vault), recentBlockhash: (await conn.getLatestBlockhash()).blockhash,
        instructions: [SystemProgram.transfer({ fromPubkey: new PublicKey(made.vault), toPubkey: agent.publicKey, lamports: 1 })],
      }),
    }),
  ), [feePayer, agent]));
  await refused("a stranger's key using the limit", () => rawUse(maker.publicKey, 1, stranger).catch((e) => { throw e; }));

  step("7. The double-payment check finds the payment by its memo");
  await sleep(3000);
  const found = await paidOnChain(c, memo, "daily");
  console.log(`  paidOnChain(daily): ${found ? `${found.signature} memo ok=${found.memo === memo}` : "NOT FOUND"}`);
  if (!found || found.signature !== paid || found.memo !== memo || !parseMemo(found.memo)) throw new Error("paidOnChain did not find the payment");
  const hist = await conn.getSignaturesForAddress(vaultPdaOf(new PublicKey(made.custody.multisig)), { limit: 20 });
  console.log(`  the vault PDA's history has ${hist.length} transactions; the payment's memo field reads: ${hist.find((h) => h.signature === paid)?.memo}`);
  console.log(`  a different day finds nothing: ${paidBefore(hist.map((h) => ({ signature: h.signature, memo: h.memo, err: h.err })), memoFor("EAR-TEST", "2026-12-14", 1, "b".repeat(64)), "daily") === undefined}`);

  step("8. A refund the limit can't make: a proposal both members approve");
  const refund = await squadsRefundProposal(conn, c, team, 1_000_000n, team.publicKey.toBase58());
  console.log(`  proposal ${refund.transactionIndex} made, not executed (executed=${refund.executed}); the team's own key can't move it alone`);
  refund.signatures.forEach((s) => note("refund proposal", s));
  const withBoth = await squadsRefundProposal(conn, c, team, 1_000_000n, team.publicKey.toBase58(), [team, maker]);
  console.log(`  proposal ${withBoth.transactionIndex}: executed=${withBoth.executed}`);
  withBoth.signatures.forEach((s) => note("refund proposal approved by both and executed", s));
  console.log(`  vault holds ${Number((await getAccount(conn, vaultAta)).amount) / 1e6} tokens; team holds ${Number((await getAccount(conn, getAssociatedTokenAddressSync(mint, team.publicKey))).amount) / 1e6}`);

  step("Signatures");
  for (const [w, s] of sigs) console.log(`${w}\n  ${tx(s)}`);
}

main().catch((e) => { console.error(`\nProof stopped: ${(e as Error).message}`); process.exit(1); });
