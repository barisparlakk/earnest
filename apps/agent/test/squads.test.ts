import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as squads from "@sqds/multisig";
import { memoFor, sampleContract, type Contract } from "@earnest/core";
import { paidOnChain } from "../src/escrow";
import { addLimitAction, createMultisigIx, isSquads, payInstructions, squadsPay, SpendingLimitError, vaultPdaOf } from "../src/squads";

const MEMO_PROGRAM = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
const agent = Keypair.generate().publicKey;
const maker = Keypair.generate().publicKey;
const team = Keypair.generate().publicKey;
const mint = Keypair.generate().publicKey;
const createKey = Keypair.generate().publicKey;
const multisig = squads.getMultisigPda({ createKey })[0];
const limit = squads.getSpendingLimitPda({ multisigPda: multisig, createKey: Keypair.generate().publicKey })[0];
const vaultPda = vaultPdaOf(multisig);
const DAILY = 493_200n;

const base = sampleContract();
const contract = sampleContract({
  id: "EAR-SQ", sample: false,
  maker: { ...base.maker, payoutWallet: maker.toBase58() },
  escrow: {
    ...base.escrow, usdcMint: mint.toBase58(), vault: vaultPda.toBase58(),
    custody: { kind: "squads", multisig: multisig.toBase58(), vaultIndex: 0, spendingLimit: limit.toBase58(), members: [agent.toBase58()], threshold: 2, dailyLimitUnits: DAILY.toString() },
  },
}) as Contract & { escrow: { custody: NonNullable<Contract["escrow"]["custody"]> } };
const memo = memoFor("EAR-SQ", "2026-12-13", 1, "a".repeat(64));

/** A connection that only knows one spending-limit account. */
function connWith(over: { remaining: bigint; destinations?: PublicKey[]; members?: PublicKey[]; lastReset?: number }) {
  const [data] = squads.accounts.SpendingLimit.fromArgs({
    multisig, createKey, vaultIndex: 0, mint, amount: DAILY, period: squads.types.Period.Day, remainingAmount: over.remaining,
    lastReset: over.lastReset ?? Math.floor(Date.now() / 1000), bump: 255, members: over.members ?? [agent], destinations: over.destinations ?? [maker],
  }).serialize();
  return { getAccountInfo: async () => ({ data, executable: false, lamports: 1, owner: squads.PROGRAM_ID }) } as unknown as Connection;
}

describe("Squads custody transaction", () => {
  it("is one transaction: the limit's transfer from the vault PDA signed by the agent alone, then the same memo the keypair path writes", () => {
    const ixs = payInstructions(contract, agent, DAILY, memo);
    const use = ixs.find((i) => i.programId.equals(squads.PROGRAM_ID))!;
    expect(use).toBeDefined();
    // The vault PDA is a writable account of the payment: this is what lets getSignaturesForAddress(vault PDA) find it.
    expect(use.keys.some((k) => k.pubkey.equals(vaultPda) && k.isWritable)).toBe(true);
    expect(use.keys.filter((k) => k.isSigner).map((k) => k.pubkey.toBase58())).toEqual([agent.toBase58()]);
    const last = ixs.at(-1)!;
    expect(last.programId.toBase58()).toBe(MEMO_PROGRAM);
    expect(last.data.toString("utf8")).toBe(memo);
    expect(ixs.map((i) => i.programId.equals(squads.PROGRAM_ID))).toEqual([false, true, false]);
  });

  it("writes only the memo for a day that pays nothing", () => {
    const ixs = payInstructions(contract, agent, 0n, memo);
    expect(ixs).toHaveLength(1);
    expect(ixs[0].programId.toBase58()).toBe(MEMO_PROGRAM);
  });

  it("makes an autonomous 2 of 2 multisig where the agent holds no permission", () => {
    const { ix, multisigPda } = createMultisigIx({ feePayer: agent, treasury: Keypair.generate().publicKey, createKey, team, maker, agent });
    expect(multisigPda.equals(multisig)).toBe(true);
    expect(ix.programId.equals(squads.PROGRAM_ID)).toBe(true);
    // Decode with the SDK's own struct so the test reads the instruction, not our wrapper.
    const [args] = squads.generated.multisigCreateV2Struct.deserialize(ix.data);
    const a = args.args;
    expect(a.threshold).toBe(2);
    expect(a.configAuthority).toBeNull();
    expect(a.timeLock).toBe(0);
    const perms = new Map(a.members.map((m) => [m.key.toBase58(), m.permissions.mask]));
    expect(perms.get(team.toBase58())).toBe(7);
    expect(perms.get(maker.toBase58())).toBe(7);
    expect(perms.get(agent.toBase58())).toBe(0);
  });

  it("limits the agent to a day's fee, to the maker's payout wallet only", () => {
    const action = addLimitAction({ createKey, mint, dailyUnits: DAILY, agent, makerPayout: maker });
    expect(action).toMatchObject({ __kind: "AddSpendingLimit", amount: Number(DAILY), period: squads.types.Period.Day, vaultIndex: 0 });
    expect(action.members.map(String)).toEqual([agent.toBase58()]);
    expect(action.destinations.map(String)).toEqual([maker.toBase58()]);
  });
});

describe("squadsPay refuses before sending", () => {
  const key = Keypair.generate();
  const mine = { ...contract, escrow: { ...contract.escrow, custody: { ...contract.escrow.custody, members: [key.publicKey.toBase58()] } } };

  it("when the amount is above what's left today", async () => {
    await expect(squadsPay(connWith({ remaining: 100n, members: [key.publicKey] }), mine, key, 101n, memo)).rejects.toBeInstanceOf(SpendingLimitError);
  });

  it("when the recipient isn't a destination of the limit", async () => {
    await expect(squadsPay(connWith({ remaining: DAILY, members: [key.publicKey] }), mine, key, 1n, memo, Keypair.generate().publicKey.toBase58())).rejects.toBeInstanceOf(SpendingLimitError);
  });

  it("when the key isn't a member of the limit", async () => {
    await expect(squadsPay(connWith({ remaining: DAILY }), mine, key, 1n, memo)).rejects.toThrow(/isn't a spending-limit member/);
  });

  it("counts a full limit again once a day has passed since the last reset", async () => {
    // Used up yesterday: the program would give the whole amount back, so the client doesn't stop it. The send then fails on the stub.
    const stale = connWith({ remaining: 0n, members: [key.publicKey], lastReset: Math.floor(Date.now() / 1000) - 90_000 });
    await expect(squadsPay(stale, mine, key, DAILY, memo)).rejects.not.toBeInstanceOf(SpendingLimitError);
  });
});

describe("double-payment check", () => {
  afterEach(() => vi.restoreAllMocks());

  it("reads the vault PDA's history for a squads contract, and finds the day's memo there", async () => {
    const asked: string[] = [];
    const row = { signature: "sig-paid", slot: 1, err: null, memo: `[${memo.length}] ${memo}`, blockTime: 0, confirmationStatus: "finalized" as const };
    vi.spyOn(Connection.prototype, "getSignaturesForAddress").mockImplementation(async (a) => { asked.push(a.toBase58()); return a.equals(vaultPda) ? [row] : []; });
    const found = await paidOnChain(contract, memo, "daily");
    expect(asked.sort()).toEqual([vaultPda.toBase58(), agent.toBase58()].sort());
    expect(found).toEqual({ signature: "sig-paid", memo });
    expect(await paidOnChain(contract, memoFor("EAR-SQ", "2026-12-14", 1, "b".repeat(64)), "daily")).toBeUndefined();
  });

  it("also finds a day that paid nothing, which is only a memo from the agent key and never touches the vault", async () => {
    const zero = memoFor("EAR-SQ", "2026-12-15", 1, "c".repeat(64));
    const row = { signature: "sig-zero", slot: 2, err: null, memo: `[${zero.length}] ${zero}`, blockTime: 0, confirmationStatus: "finalized" as const };
    vi.spyOn(Connection.prototype, "getSignaturesForAddress").mockImplementation(async (a) => (a.equals(vaultPda) ? [] : [row]));
    expect(await paidOnChain(contract, zero, "daily")).toEqual({ signature: "sig-zero", memo: zero });
  });

  it("only squads contracts take that path", () => {
    expect(isSquads(contract)).toBe(true);
    expect(isSquads(sampleContract())).toBe(false);
  });
});
