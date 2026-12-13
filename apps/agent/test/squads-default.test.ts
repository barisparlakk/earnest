import { Keypair, PublicKey } from "@solana/web3.js";
import { describe, expect, it } from "vitest";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import * as squads from "@sqds/multisig";
import { sampleContract, type Contract } from "@earnest/core";
import { fundMemo, openRefusal, parseUsdc, standinMemberKeys, usdcText } from "../src/custody";
import { fundInstructions } from "../src/escrow";
import { vaultPdaOf } from "../src/squads";

// The memo the web app counts as funding (apps/web/lib/solana.ts).
const FUND = /earnest:v1 (\S+) fund (\d+(?:\.\d+)?)usdc/;
const MEMO_PROGRAM = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";

const agentSecret = Keypair.generate().secretKey;
const base = sampleContract();
const shared: Contract = sampleContract({ id: "EAR-0009", sample: false });
const multisig = squads.getMultisigPda({ createKey: Keypair.generate().publicKey })[0];
const vaultPda = vaultPdaOf(multisig);
const mint = Keypair.generate().publicKey;
const own: Contract = sampleContract({
  id: "EAR-0009", sample: false,
  escrow: {
    ...base.escrow, usdcMint: mint.toBase58(), vault: vaultPda.toBase58(),
    custody: { kind: "squads", multisig: multisig.toBase58(), vaultIndex: 0, spendingLimit: Keypair.generate().publicKey.toBase58(), members: [Keypair.generate().publicKey.toBase58()], threshold: 2, dailyLimitUnits: "493200" },
  },
});

describe("stand-in member keys", () => {
  it("are the same on every run, so the setup and a later refund agree", () => {
    const a = standinMemberKeys(agentSecret, "EAR-0009"), b = standinMemberKeys(Uint8Array.from(agentSecret), "EAR-0009");
    expect(a.team.publicKey.equals(b.team.publicKey)).toBe(true);
    expect(a.maker.publicKey.equals(b.maker.publicKey)).toBe(true);
  });

  it("differ between the team and the maker, between contracts and between agent keys", () => {
    const a = standinMemberKeys(agentSecret, "EAR-0009");
    const other = standinMemberKeys(agentSecret, "EAR-0010");
    const otherAgent = standinMemberKeys(Keypair.generate().secretKey, "EAR-0009");
    const keys = [a.team, a.maker, other.team, other.maker, otherAgent.team, otherAgent.maker].map((k) => k.publicKey.toBase58());
    expect(new Set(keys).size).toBe(6);
  });

  it("are never the agent key itself", () => {
    const agent = Keypair.fromSecretKey(agentSecret).publicKey;
    const a = standinMemberKeys(agentSecret, "EAR-0009");
    expect(a.team.publicKey.equals(agent) || a.maker.publicKey.equals(agent)).toBe(false);
  });
});

describe("escrow open", () => {
  it("refuses a contract without its own Squads vault", () => {
    const why = openRefusal(shared, { sharedVault: false });
    expect(why).toContain("no Squads custody");
    expect(why).toContain("escrow squads EAR-0009 --standin");
    expect(why).toContain("--shared-vault");
  });

  it("opens one on the shared vault only when asked by name, and a Squads one without asking", () => {
    expect(openRefusal(shared, { sharedVault: true })).toBeNull();
    expect(openRefusal(own, { sharedVault: false })).toBeNull();
  });
});

describe("funding a contract's own vault", () => {
  it("writes the memo the site counts, with the amount as USDC", () => {
    for (const [units, text] of [[20_000_000n, "20"], [1_500_000n, "1.5"], [1n, "0.000001"], [493_200n, "0.4932"]] as const) {
      const memo = fundMemo("EAR-0009", units);
      expect(memo).toBe(`earnest:v1 EAR-0009 fund ${text}usdc`);
      const m = memo.match(FUND)!;
      expect(m[1]).toBe("EAR-0009");
      expect(Math.round(Number(m[2]) * 1e6)).toBe(Number(units));
      expect(usdcText(units)).toBe(text);
    }
  });

  it("reads an amount typed on the command line, and refuses anything else", () => {
    expect(parseUsdc("25")).toBe(25_000_000n);
    expect(parseUsdc("1.5")).toBe(1_500_000n);
    expect(parseUsdc("0.000001")).toBe(1n);
    for (const bad of [undefined, "", "0", "-1", "1.2345678", "1e3", "abc", "1,5"]) expect(() => parseUsdc(bad)).toThrow();
  });

  it("sends to the Squads vault's own token account, off curve, with the memo in the same transaction", () => {
    const from = Keypair.generate().publicKey;
    const memo = fundMemo(own.id, 5_000_000n);
    const ixs = fundInstructions(own, from, 5_000_000n, memo);
    const toAta = getAssociatedTokenAddressSync(mint, vaultPda, true);
    expect(PublicKey.isOnCurve(vaultPda.toBytes())).toBe(false);
    expect(ixs).toHaveLength(3);
    expect(ixs[0].keys.some((k) => k.pubkey.equals(toAta))).toBe(true);
    expect(ixs[1].keys.map((k) => k.pubkey.toBase58())).toEqual(expect.arrayContaining([getAssociatedTokenAddressSync(mint, from).toBase58(), toAta.toBase58(), from.toBase58()]));
    expect(ixs[2].programId.toBase58()).toBe(MEMO_PROGRAM);
    expect(ixs[2].data.toString("utf8")).toBe(memo);
  });

  it("isn't for the shared vault, which is the agent key itself, or for nothing", () => {
    expect(() => fundInstructions(shared, Keypair.generate().publicKey, 1n, "m")).toThrow(/shared vault/);
    expect(() => fundInstructions(own, Keypair.generate().publicKey, 0n, "m")).toThrow(/above zero/);
  });
});

describe("the stand-in maker's payout wallet", () => {
  it("comes from the vault key, the same on every run and never the vault itself", async () => {
    const { derivedPayee } = await import("../src/standin");
    const a = derivedPayee(agentSecret), b = derivedPayee(Uint8Array.from(agentSecret));
    expect(a.publicKey.equals(b.publicKey)).toBe(true);
    expect(a.publicKey.equals(Keypair.fromSecretKey(agentSecret).publicKey)).toBe(false);
    expect(derivedPayee(Keypair.generate().secretKey).publicKey.equals(a.publicKey)).toBe(false);
  });
});
