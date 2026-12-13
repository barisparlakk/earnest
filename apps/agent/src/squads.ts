import {
  ComputeBudgetProgram, Connection, Keypair, PublicKey, Transaction, TransactionInstruction, TransactionMessage, VersionedTransaction, sendAndConfirmTransaction,
} from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction, createTransferCheckedInstruction, getAccount, getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import * as squads from "@sqds/multisig";
import type { Contract } from "@earnest/core";

/**
 * Opt-in custody in a Squads v4 multisig (program SQDS4ep65T869zMMBKyuUq6aD6EgTu8psMjkvj52pCf).
 *
 * The contract's USDC sits in the multisig's vault PDA. The team and the maker are its only voting members,
 * 2 of 2. The agent is also a member, with no permissions at all: the spending-limit program checks that the
 * spender is a member of the multisig, so it has to be one, but with an empty permission mask it can't propose,
 * vote or execute anything. Its only power is the spending limit: at most one day's fee a day, to the maker's
 * payout wallet and nowhere else. Everything else (a refund, a release above the limit, any change) is a
 * Squads proposal that both voting members approve.
 *
 * What the program does with the limit, as read from the SDK's IDL and instruction builders (scripts/squads-proof.ts
 * checks it on devnet once it has been run):
 *  - `members` are multisig members; the use instruction needs only the spender's signature, not the votes.
 *  - `destinations` are wallet owners: for an SPL limit the program derives the token account from the wallet.
 *    An empty list would mean "anywhere", so it is never left empty here.
 *  - the day is a rolling 24 hours from when the limit was created, not the UTC calendar day.
 */
export const SQUADS_PROGRAM = squads.PROGRAM_ID;
const MEMO_PROGRAM = new PublicKey("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr");
const DAY_SECONDS = 86_400;

/** Thrown when the limit, not a fault, is why nothing was paid. Settling waits instead of recording a failure. */
export class SpendingLimitError extends Error {}

type Custody = NonNullable<Contract["escrow"]["custody"]>;
export const isSquads = (c: Contract): c is Contract & { escrow: { custody: Custody } } => c.escrow.custody?.kind === "squads";

export const vaultPdaOf = (multisig: PublicKey, vaultIndex = 0) => squads.getVaultPda({ multisigPda: multisig, index: vaultIndex })[0];

const memoIx = (signer: PublicKey, text: string) =>
  new TransactionInstruction({ programId: MEMO_PROGRAM, keys: [{ pubkey: signer, isSigner: true, isWritable: false }], data: Buffer.from(text, "utf8") });

export interface CreateSquadsArgs {
  conn: Connection;
  /** Pays every fee and every account's rent. */
  feePayer: Keypair;
  /**
   * The two voting members. They are passed as keypairs because the stand-in contracts have local keys. A real
   * team and maker would create the multisig and approve in the Squads app with their own wallets instead.
   */
  team: Keypair;
  maker: Keypair;
  /** The agent's key: the only spending-limit member. */
  agent: PublicKey;
  mint: PublicKey;
  makerPayout: PublicKey;
  dailyUnits: bigint;
}

/** The instructions that make an autonomous 2 of 2 multisig of team and maker, with the agent as a member without permissions. */
export function createMultisigIx(a: { feePayer: PublicKey; treasury: PublicKey; createKey: PublicKey; team: PublicKey; maker: PublicKey; agent: PublicKey }) {
  const multisigPda = squads.getMultisigPda({ createKey: a.createKey })[0];
  const ix = squads.instructions.multisigCreateV2({
    treasury: a.treasury,
    creator: a.feePayer,
    multisigPda,
    createKey: a.createKey,
    // Autonomous: no config authority, so no key can change the multisig without a proposal both members approve.
    configAuthority: null,
    threshold: 2,
    timeLock: 0,
    rentCollector: null,
    members: [
      { key: a.team, permissions: squads.types.Permissions.all() },
      { key: a.maker, permissions: squads.types.Permissions.all() },
      { key: a.agent, permissions: squads.types.Permissions.fromPermissions([]) },
    ],
  });
  return { ix, multisigPda };
}

/** The config action that adds the daily limit: the agent spends it, the maker's payout wallet is the only destination. */
export function addLimitAction(a: { createKey: PublicKey; mint: PublicKey; dailyUnits: bigint; agent: PublicKey; makerPayout: PublicKey; vaultIndex?: number }) {
  return {
    __kind: "AddSpendingLimit" as const,
    createKey: a.createKey,
    vaultIndex: a.vaultIndex ?? 0,
    mint: a.mint,
    amount: Number(a.dailyUnits),
    period: squads.types.Period.Day,
    members: [a.agent],
    destinations: [a.makerPayout],
  };
}

/** Sets up the multisig and its spending limit, and returns what to store in the contract. Five transactions. */
export async function createSquadsCustody(a: CreateSquadsArgs): Promise<{ custody: Custody; vault: string; signatures: string[] }> {
  if (a.dailyUnits <= 0n) throw new Error("The daily limit must be above zero.");
  const { conn, feePayer, team, maker } = a;
  const treasury = (await squads.accounts.ProgramConfig.fromAccountAddress(conn, squads.getProgramConfigPda({})[0])).treasury;
  const createKey = Keypair.generate();
  const limitKey = Keypair.generate().publicKey;
  const { ix, multisigPda } = createMultisigIx({ feePayer: feePayer.publicKey, treasury, createKey: createKey.publicKey, team: team.publicKey, maker: maker.publicKey, agent: a.agent });
  const signatures: string[] = [];
  signatures.push(await sendAndConfirmTransaction(conn, new Transaction().add(ix), [feePayer, createKey]));

  // The limit is added by a config transaction, which both members approve like any other change.
  const spendingLimit = squads.getSpendingLimitPda({ multisigPda, createKey: limitKey })[0];
  const index = 1n;
  const create = [
    squads.instructions.configTransactionCreate({
      multisigPda, transactionIndex: index, creator: team.publicKey, rentPayer: feePayer.publicKey,
      actions: [addLimitAction({ createKey: limitKey, mint: a.mint, dailyUnits: a.dailyUnits, agent: a.agent, makerPayout: a.makerPayout })],
    }),
    squads.instructions.proposalCreate({ multisigPda, creator: team.publicKey, rentPayer: feePayer.publicKey, transactionIndex: index }),
    squads.instructions.proposalApprove({ multisigPda, transactionIndex: index, member: team.publicKey }),
  ];
  signatures.push(await sendAndConfirmTransaction(conn, new Transaction().add(...create), [feePayer, team]));
  signatures.push(await sendAndConfirmTransaction(conn, new Transaction().add(
    squads.instructions.proposalApprove({ multisigPda, transactionIndex: index, member: maker.publicKey }),
  ), [feePayer, maker]));
  signatures.push(await sendAndConfirmTransaction(conn, new Transaction().add(
    squads.instructions.configTransactionExecute({ multisigPda, transactionIndex: index, member: maker.publicKey, rentPayer: feePayer.publicKey, spendingLimits: [spendingLimit] }),
  ), [feePayer, maker]));

  const vault = vaultPdaOf(multisigPda);
  // The vault's token account, so a plain token transfer to it (a faucet, the team's wallet) is all funding takes.
  signatures.push(await sendAndConfirmTransaction(conn, new Transaction().add(
    createAssociatedTokenAccountIdempotentInstruction(feePayer.publicKey, getAssociatedTokenAddressSync(a.mint, vault, true), vault, a.mint),
  ), [feePayer]));
  return {
    vault: vault.toBase58(),
    signatures,
    custody: {
      kind: "squads", multisig: multisigPda.toBase58(), vaultIndex: 0, spendingLimit: spendingLimit.toBase58(),
      members: [a.agent.toBase58()], threshold: 2, dailyLimitUnits: a.dailyUnits.toString(),
    },
  };
}

/** What the limit allows right now, read from the chain. */
export async function limitState(conn: Connection, c: Contract & { escrow: { custody: Custody } }, now = Math.floor(Date.now() / 1000)) {
  const sl = await squads.accounts.SpendingLimit.fromAccountAddress(conn, new PublicKey(c.escrow.custody.spendingLimit));
  const amount = BigInt(sl.amount.toString());
  const lastReset = Number(sl.lastReset.toString());
  // A full day after the last reset the program gives the whole amount back.
  const remaining = now - lastReset > DAY_SECONDS ? amount : BigInt(sl.remainingAmount.toString());
  return { amount, remaining, resetsAt: lastReset + DAY_SECONDS, destinations: sl.destinations.map((d) => d.toBase58()), members: sl.members.map((m) => m.toBase58()) };
}

/** The instructions of one day's payment: the recipient's token account if needed, the spending-limit transfer, and the memo. */
export function payInstructions(c: Contract & { escrow: { custody: Custody } }, agent: PublicKey, units: bigint, memo: string, recipient = c.maker.payoutWallet): TransactionInstruction[] {
  const custody = c.escrow.custody;
  const ixs: TransactionInstruction[] = [];
  if (units > 0n) {
    const mint = new PublicKey(c.escrow.usdcMint);
    const to = new PublicKey(recipient);
    ixs.push(createAssociatedTokenAccountIdempotentInstruction(agent, getAssociatedTokenAddressSync(mint, to, true), to, mint));
    ixs.push(squads.instructions.spendingLimitUse({
      multisigPda: new PublicKey(custody.multisig), member: agent, spendingLimit: new PublicKey(custody.spendingLimit),
      mint, vaultIndex: custody.vaultIndex, amount: Number(units), decimals: 6, destination: to,
    }));
  }
  ixs.push(memoIx(agent, memo));
  return ixs;
}

/**
 * The day's pay and its memo in one transaction, through the spending limit: it creates the recipient's token
 * account if needed, moves the USDC from the vault with only the agent's signature, and writes the same memo
 * the keypair path writes. The hash check and the double-payment check read that memo from the transaction.
 */
export async function squadsPay(
  conn: Connection, c: Contract & { escrow: { custody: Custody } }, agent: Keypair, units: bigint, memo: string, recipient = c.maker.payoutWallet,
): Promise<string> {
  const custody = c.escrow.custody;
  if (units > 0n) {
    const lim = await limitState(conn, c);
    if (!lim.members.includes(agent.publicKey.toBase58())) throw new Error(`${agent.publicKey.toBase58()} isn't a spending-limit member of ${custody.multisig}.`);
    if (!lim.destinations.includes(recipient)) {
      throw new SpendingLimitError(`The spending limit only pays ${lim.destinations.join(", ")}, not ${recipient}. Anything else needs both members to approve a Squads proposal.`);
    }
    if (units > lim.remaining) {
      throw new SpendingLimitError(
        `${Number(units) / 1e6} USDC is more than the spending limit allows now (${Number(lim.remaining) / 1e6} of ${Number(lim.amount) / 1e6} a day, resets ${new Date(lim.resetsAt * 1000).toISOString()}). A larger payment needs both members to approve a Squads proposal.`,
      );
    }
  }
  return sendAndConfirmTransaction(conn, new Transaction().add(...payInstructions(c, agent.publicKey, units, memo, recipient)), [agent]);
}

/**
 * Moves money the limit won't: a Squads vault transaction and a proposal that sends `units` of the contract's
 * USDC to `to`. Given the members' keys it approves and executes it (stand-ins). Without them it stops at the
 * proposal: the members approve it in the Squads app, where the multisig address finds it, on devnet.
 */
export async function squadsRefundProposal(
  conn: Connection, c: Contract & { escrow: { custody: Custody } }, creator: Keypair, units: bigint, to: string, approvers: Keypair[] = [],
): Promise<{ transactionIndex: bigint; multisig: string; signatures: string[]; executed: boolean }> {
  const custody = c.escrow.custody;
  const multisigPda = new PublicKey(custody.multisig);
  const vault = vaultPdaOf(multisigPda, custody.vaultIndex);
  const mint = new PublicKey(c.escrow.usdcMint);
  const dest = new PublicKey(to);
  const destAta = getAssociatedTokenAddressSync(mint, dest, true);
  const signatures: string[] = [];
  // The recipient's token account is made by the proposer: the vault PDA holds no SOL to pay for it.
  if (!(await conn.getAccountInfo(destAta))) {
    signatures.push(await sendAndConfirmTransaction(conn, new Transaction().add(createAssociatedTokenAccountIdempotentInstruction(creator.publicKey, destAta, dest, mint)), [creator]));
  }
  const ms = await squads.accounts.Multisig.fromAccountAddress(conn, multisigPda);
  const transactionIndex = BigInt(ms.transactionIndex.toString()) + 1n;
  const message = new TransactionMessage({
    payerKey: vault,
    recentBlockhash: (await conn.getLatestBlockhash()).blockhash,
    instructions: [createTransferCheckedInstruction(getAssociatedTokenAddressSync(mint, vault, true), mint, destAta, vault, units, 6)],
  });
  signatures.push(await sendAndConfirmTransaction(conn, new Transaction().add(
    squads.instructions.vaultTransactionCreate({ multisigPda, transactionIndex, creator: creator.publicKey, vaultIndex: custody.vaultIndex, ephemeralSigners: 0, transactionMessage: message, memo: `earnest refund ${c.id}` }),
    squads.instructions.proposalCreate({ multisigPda, creator: creator.publicKey, transactionIndex }),
  ), [creator]));
  if (approvers.length < custody.threshold) return { transactionIndex, multisig: custody.multisig, signatures, executed: false };
  for (const m of approvers) {
    signatures.push(await sendAndConfirmTransaction(conn, new Transaction().add(squads.instructions.proposalApprove({ multisigPda, transactionIndex, member: m.publicKey })), [creator, m].filter((k, i, a) => a.indexOf(k) === i)));
  }
  const executor = approvers[0];
  const { instruction, lookupTableAccounts } = await squads.instructions.vaultTransactionExecute({ connection: conn, multisigPda, transactionIndex, member: executor.publicKey });
  const bh = await conn.getLatestBlockhash();
  const vtx = new VersionedTransaction(new TransactionMessage({
    payerKey: creator.publicKey, recentBlockhash: bh.blockhash, instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }), instruction],
  }).compileToV0Message(lookupTableAccounts));
  vtx.sign([creator, ...(executor.publicKey.equals(creator.publicKey) ? [] : [executor])]);
  const sig = await conn.sendTransaction(vtx);
  await conn.confirmTransaction({ signature: sig, ...bh }, "confirmed");
  signatures.push(sig);
  return { transactionIndex, multisig: custody.multisig, signatures, executed: true };
}

/** USDC in the vault's token account, in whole USDC. */
export async function vaultUsdc(conn: Connection, c: Contract): Promise<{ usdc: number; ata: string }> {
  const ata = getAssociatedTokenAddressSync(new PublicKey(c.escrow.usdcMint), new PublicKey(c.escrow.vault), true);
  let usdc = 0;
  try { usdc = Number((await getAccount(conn, ata)).amount) / 1e6; } catch { /* no token account yet */ }
  return { usdc, ata: ata.toBase58() };
}
