// The site's reading of the vault's history (apps/web/lib/solana.ts). The web app has no test runner of its own.
import { describe, expect, it } from "vitest";
import { amendmentMemo, memoFor } from "@earnest/core";
import { classify, contractShare, feePayerOf, usdc, usdcChangeOf, type TxInfo } from "../../web/lib/solana";

const VAULT = "3LikfpFnDUxvUt5buTTnA8JvnUd7UU3p8AbyAF7RGq1j";
const STRANGER = "StrangerWa11et1111111111111111111111111111111";
const sha = "a".repeat(64);
const row = (signature: string, memo: string | null, over: { err?: unknown; blockTime?: number } = {}) => ({ signature, memo: memo ? `[${memo.length}] ${memo}` : null, err: over.err ?? null, blockTime: over.blockTime ?? 1 });
const info = (entries: Record<string, TxInfo>) => new Map(Object.entries(entries));
const byKind = (rows: { signature: string; kind: string }[]) => Object.fromEntries(rows.map((r) => [r.signature, r.kind]));

describe("classify", () => {
  const own = memoFor("EAR-0005", "2026-12-12", 0.95, sha);
  const forged = memoFor("EAR-0005", "2026-12-12", 0, "0".repeat(64));

  it("labels a payment the vault signed as Earnest's own", () => {
    const rows = classify([row("pay", own)], info({ pay: { signer: VAULT, change: -468_490n } }), [VAULT]);
    expect(rows[0]).toMatchObject({ kind: "daily", contractId: "EAR-0005", signer: VAULT, vaultUnits: "-468490" });
  });

  it("labels the opening terms and an amendment the vault wrote, with the amendment's version and day", () => {
    const rows = classify(
      [row("v2", amendmentMemo("EAR-0005", { version: 2, from: "2026-12-14" }, sha)), row("v1", `earnest:v1 EAR-0005 terms sha256=${sha}`)],
      info({ v2: { signer: VAULT, change: 0n }, v1: { signer: VAULT, change: 0n } }), [VAULT],
    );
    expect(rows.find((r) => r.signature === "v1")!.detail).toBe("Terms hash written");
    expect(rows.find((r) => r.signature === "v2")!.detail).toBe("Terms v2 hash written, in force from 2026-12-14");
    expect(rows.every((r) => r.kind === "terms" && r.contractId === "EAR-0005")).toBe(true);
  });

  it("lists a stranger's memo as written by someone else, with the signer's short address, and not under the contract", () => {
    const rows = classify([row("fake", forged)], info({ fake: { signer: STRANGER, change: 1n } }), [VAULT]);
    expect(rows[0].kind).toBe("foreign");
    expect(rows[0].contractId).toBeNull();
    expect(rows[0].detail).toContain("Memo written by someone else");
    expect(rows[0].detail).toContain("Stra…1111".slice(0, 4));
    expect(rows[0].detail).not.toContain(STRANGER);
  });

  it("doesn't let a stranger's earlier memo turn the real daily payment into a release", () => {
    // History is newest first: the real payment came after the stranger's memo.
    const rows = classify(
      [row("real", own), row("fake", forged)],
      info({ real: { signer: VAULT, change: -468_490n }, fake: { signer: STRANGER, change: 1n } }), [VAULT],
    );
    expect(byKind(rows)).toEqual({ real: "daily", fake: "foreign" });
  });

  it("still calls a second payment of the same day a release", () => {
    const top = memoFor("EAR-0005", "2026-12-12", 1, "b".repeat(64));
    const rows = classify([row("top", top), row("first", own)], info({ top: { signer: VAULT, change: -24_660n }, first: { signer: VAULT, change: -468_490n } }), [VAULT]);
    expect(byKind(rows)).toEqual({ top: "release", first: "daily" });
  });

  it("doesn't vouch for a memo whose transaction couldn't be read", () => {
    const rows = classify([row("lost", own)], info({}), [VAULT]);
    expect(rows[0].kind).toBe("unchecked");
    expect(rows[0].contractId).toBeNull();
  });

  it("takes a Squads vault's payment from its spending-limit member, not from the vault that never signs", () => {
    const member = "AgentMember1111111111111111111111111111111111";
    const tx = info({ pay: { signer: member, change: -468_490n } });
    expect(classify([row("pay", own)], tx, [VAULT])[0].kind).toBe("foreign");
    expect(classify([row("pay", own)], tx, [member])[0].kind).toBe("daily");
  });

  it("shows the USDC that arrived as funding, not the amount in the memo", () => {
    const memo = "earnest:v1 EAR-0005 fund 100usdc";
    const rows = classify([row("fund", memo)], info({ fund: { signer: STRANGER, change: 20_000_000n } }), [VAULT]);
    expect(rows[0]).toMatchObject({ kind: "funding", contractId: "EAR-0005" });
    expect(rows[0].detail).toContain("20 USDC added");
    expect(rows[0].detail).toContain("the memo says 100");
  });

  it("doesn't call a funding memo funding when no USDC arrived", () => {
    const memo = "earnest:v1 EAR-0005 fund 100usdc";
    const rows = classify([row("fund", memo)], info({ fund: { signer: STRANGER, change: 0n } }), [VAULT]);
    expect(rows[0].kind).toBe("other");
    expect(rows[0].contractId).toBeNull();
    expect(rows[0].detail).toContain("no USDC arrived");
  });

  it("keeps sorting memo-less transactions by which way the USDC went", () => {
    const rows = classify([row("in", null), row("out", null), row("same", null), row("unknown", null)], info({ in: { signer: STRANGER, change: 5n }, out: { signer: VAULT, change: -5n }, same: { signer: STRANGER, change: 0n } }), [VAULT]);
    expect(byKind(rows)).toEqual({ in: "deposit", out: "nomemo", same: "other", unknown: "nomemo" });
  });
});

describe("contractShare", () => {
  it("sums the vault's actual USDC for this contract's own rows: funded in, paid and refunded out", () => {
    const fund = "earnest:v1 EAR-0005 fund 20usdc";
    const rows = classify(
      [row("refund", "earnest:v1 EAR-0005 refund held=1usd"), row("pay2", memoFor("EAR-0003", "2026-12-12", 1, sha)), row("pay", memoFor("EAR-0005", "2026-12-12", 0.95, sha)), row("fund", fund), row("fake", memoFor("EAR-0005", "2026-12-13", 0, sha))],
      info({
        refund: { signer: VAULT, change: -1_000n }, pay2: { signer: VAULT, change: -493_150n }, pay: { signer: VAULT, change: -468_490n },
        fund: { signer: STRANGER, change: 20_000_000n }, fake: { signer: STRANGER, change: 7_000_000n },
      }),
      [VAULT],
    );
    expect(contractShare(rows, "EAR-0005")).toEqual({ funded: 20_000_000n, paid: 468_490n, refunded: 1_000n, setAside: 20_000_000n - 468_490n - 1_000n });
  });

  it("counts a deposit without a memo as funding only when the vault is the contract's own", () => {
    const rows = classify(
      [row("pay", memoFor("EAR-0006", "2026-12-14", 1, sha)), row("plain", null), row("fund", "earnest:v1 EAR-0006 fund 5usdc")],
      info({ pay: { signer: VAULT, change: -500_000n }, plain: { signer: STRANGER, change: 3_000_000n }, fund: { signer: STRANGER, change: 5_000_000n } }),
      [VAULT],
    );
    expect(contractShare(rows, "EAR-0006")).toEqual({ funded: 5_000_000n, paid: 500_000n, refunded: 0n, setAside: 4_500_000n });
    expect(contractShare(rows, "EAR-0006", { ownVault: true })).toEqual({ funded: 8_000_000n, paid: 500_000n, refunded: 0n, setAside: 7_500_000n });
    // A deposit whose USDC change couldn't be read adds nothing, own vault or not.
    const unread = classify([row("plain", null)], new Map(), [VAULT]);
    expect(contractShare(unread, "EAR-0006", { ownVault: true }).funded).toBe(0n);
  });
});

describe("reading a transaction", () => {
  const tb = (owner: string, amount: string) => ({ owner, mint: "M", uiTokenAmount: { amount } });
  it("reads the fee payer only if it signed, and the vault's USDC change", () => {
    const tx = { transaction: { message: { accountKeys: [{ pubkey: VAULT, signer: true }] } }, meta: { err: null, preTokenBalances: [tb(VAULT, "10")], postTokenBalances: [tb(VAULT, "4")] } };
    expect(feePayerOf(tx)).toBe(VAULT);
    expect(usdcChangeOf(tx, VAULT, "M")).toBe(-6n);
    expect(feePayerOf({ transaction: { message: { accountKeys: [{ pubkey: VAULT, signer: false }] } } })).toBeNull();
  });
});

describe("usdc", () => {
  it("writes base units without rounding, and a negative amount with its sign", () => {
    expect(usdc(493_150n)).toBe("0.49315");
    expect(usdc(20_000_000n)).toBe("20");
    expect(usdc(-493_150n)).toBe("-0.49315");
  });
});
