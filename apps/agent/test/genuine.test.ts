import { describe, expect, it } from "vitest";
import { memoFor } from "@earnest/core";
import { genuinePayments, idsSignedBy, type GenuineRules, type PaymentCandidate, type TxView } from "../src/escrow";

const VAULT = "3LikfpFnDUxvUt5buTTnA8JvnUd7UU3p8AbyAF7RGq1j";
const STRANGER = "StrangerWa11et1111111111111111111111111111111";
const VAULT_ATA = "VaultToken1111111111111111111111111111111111";
const PAYOUT_ATA = "PayoutToken111111111111111111111111111111111";
const OTHER_ATA = "OtherToken11111111111111111111111111111111111";
const MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
const rules: GenuineRules = { signers: [VAULT], vaultTokenAccount: VAULT_ATA, payoutTokenAccount: PAYOUT_ATA, mint: MINT };

const bal = (account: string, amount: bigint, mint = MINT) => ({ account, mint, amount });
/** The real shape of a day's payment: the vault signs and pays the fee, 0.46849 USDC moves from its token account to the maker's. */
const payment = (over: Partial<TxView> = {}): TxView => ({
  err: null,
  accountKeys: [{ pubkey: VAULT, signer: true }, { pubkey: VAULT_ATA, signer: false }, { pubkey: PAYOUT_ATA, signer: false }],
  pre: [bal(VAULT_ATA, 5_000_000n), bal(PAYOUT_ATA, 0n)],
  post: [bal(VAULT_ATA, 4_531_510n), bal(PAYOUT_ATA, 468_490n)],
  ...over,
});
const memo = memoFor("EAR-0005", "2026-12-13", 0.95, "a".repeat(64));
const zero = memoFor("EAR-0005", "2026-12-13", 0, "0".repeat(64));
const row = (tx: TxView | null, over: Partial<PaymentCandidate> = {}): PaymentCandidate => ({ signature: "sig", memo: `[${memo.length}] ${memo}`, err: null, tx, ...over });

describe("genuinePayments", () => {
  it("accepts the contract's own payment: the vault signs and pays the fee, USDC goes from its token account to the maker's", () => {
    expect(genuinePayments([row(payment())], rules).map((t) => t.signature)).toEqual(["sig"]);
  });

  it("rejects a stranger's transfer to the vault that carries a memo for this contract and day", () => {
    // The stranger signs and pays the fee. The vault only appears among the accounts, and only receives.
    const stranger = payment({
      accountKeys: [{ pubkey: STRANGER, signer: true }, { pubkey: VAULT_ATA, signer: false }],
      pre: [bal(VAULT_ATA, 5_000_000n)], post: [bal(VAULT_ATA, 5_000_001n)],
    });
    expect(genuinePayments([row(stranger, { memo: zero })], rules)).toEqual([]);
    expect(genuinePayments([row(stranger)], rules)).toEqual([]);
  });

  it("rejects a stranger's memo even when it lists the vault as an account", () => {
    const listed = payment({ accountKeys: [{ pubkey: STRANGER, signer: true }, { pubkey: VAULT, signer: false }], pre: [], post: [] });
    expect(genuinePayments([row(listed, { memo: zero })], rules)).toEqual([]);
  });

  it("rejects a vault-signed transaction when the vault isn't the one paying the fee", () => {
    const keys = [{ pubkey: STRANGER, signer: true }, { pubkey: VAULT, signer: true }, { pubkey: VAULT_ATA, signer: false }, { pubkey: PAYOUT_ATA, signer: false }];
    expect(genuinePayments([row(payment({ accountKeys: keys }))], rules)).toEqual([]);
  });

  it("accepts a day that pays nothing when the vault wrote the memo: it needs no transfer", () => {
    const only = payment({ pre: [], post: [] });
    expect(genuinePayments([row(only, { memo: `[${zero.length}] ${zero}` })], rules).map((t) => t.signature)).toEqual(["sig"]);
  });

  it("still wants a transfer for a memo that says it paid", () => {
    expect(genuinePayments([row(payment({ pre: [], post: [] }))], rules)).toEqual([]);
  });

  it("rejects a failed transaction, whether the row or the transaction says so", () => {
    expect(genuinePayments([row(payment(), { err: { InstructionError: [0, "Custom"] } })], rules)).toEqual([]);
    expect(genuinePayments([row(payment({ err: { InstructionError: [0, "Custom"] } }))], rules)).toEqual([]);
  });

  it("rejects a payment that went to another wallet", () => {
    const elsewhere = payment({ accountKeys: [{ pubkey: VAULT, signer: true }, { pubkey: VAULT_ATA, signer: false }, { pubkey: OTHER_ATA, signer: false }], post: [bal(VAULT_ATA, 4_531_510n), bal(OTHER_ATA, 468_490n)], pre: [bal(VAULT_ATA, 5_000_000n)] });
    expect(genuinePayments([row(elsewhere)], rules)).toEqual([]);
  });

  it("rejects a transfer of another token, and one that didn't come out of the vault", () => {
    const wrongMint = payment({ pre: [bal(VAULT_ATA, 5_000_000n, "OtherMint"), bal(PAYOUT_ATA, 0n, "OtherMint")], post: [bal(VAULT_ATA, 4_531_510n, "OtherMint"), bal(PAYOUT_ATA, 468_490n, "OtherMint")] });
    expect(genuinePayments([row(wrongMint)], rules)).toEqual([]);
    const fromElsewhere = payment({ pre: [bal(PAYOUT_ATA, 0n)], post: [bal(PAYOUT_ATA, 468_490n)] });
    expect(genuinePayments([row(fromElsewhere)], rules)).toEqual([]);
  });

  it("drops a row whose transaction wasn't read, and keeps the order of the rest", () => {
    const rows = [row(payment(), { signature: "new" }), row(null, { signature: "unread" }), row(payment(), { signature: "old" })];
    expect(genuinePayments(rows, rules).map((t) => t.signature)).toEqual(["new", "old"]);
  });

  it("accepts a Squads payment: the agent member signs, the vault PDA's token account pays", () => {
    const squads: GenuineRules = { ...rules, signers: ["AgentMember1111111111111111111111111111111111"] };
    const tx = payment({ accountKeys: [{ pubkey: "AgentMember1111111111111111111111111111111111", signer: true }, { pubkey: VAULT_ATA, signer: false }, { pubkey: PAYOUT_ATA, signer: false }] });
    expect(genuinePayments([row(tx)], squads)).toHaveLength(1);
    expect(genuinePayments([row(tx)], rules)).toHaveLength(0);
  });
});

describe("idsSignedBy", () => {
  const terms = (id: string) => `earnest:v1 ${id} terms sha256=abc`;
  it("takes an id the vault wrote, and not one a stranger wrote next to the vault", () => {
    const stranger = payment({ accountKeys: [{ pubkey: STRANGER, signer: true }, { pubkey: VAULT, signer: false }] });
    const ids = idsSignedBy([{ memo: terms("EAR-0002"), tx: payment() }, { memo: terms("EAR-0009"), tx: stranger }], VAULT);
    expect([...ids]).toEqual(["EAR-0002"]);
  });
  it("still takes an id whose transaction couldn't be read, so it is never reused by mistake", () => {
    expect([...idsSignedBy([{ memo: terms("EAR-0007"), tx: null }], VAULT)]).toEqual(["EAR-0007"]);
  });
});
