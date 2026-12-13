import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { asPaid, buildLedger, generatePreview, memoFor, parseMemo, sampleContract, type Settlement } from "@earnest/core";
import { FileStore, type Stream } from "@earnest/core/store";
import { settleDue, type Chain } from "../src/settle";
import { SpendingLimitError } from "../src/squads";

const VAULT = "Vau1t1111111111111111111111111111111111111";
const contract = sampleContract({ id: "EAR-S", sample: false, escrow: { ...sampleContract().escrow, vault: VAULT } });
const preview = generatePreview(11, contract);
// The preview's readings, as if the agent had taken them: settling never pays preview data.
const samples = preview.samples.map((s) => ({ ...s, source: "live" as const }));
const NOW = preview.now;

/** A store that notes the order rows are written in, and can be told to refuse one stream. */
class LoggedStore extends FileStore {
  writes: Stream[] = [];
  refuse?: Stream;
  async append<T>(id: string, s: Stream, rows: T | T[]) {
    if (s === this.refuse) throw new Error("store down");
    this.writes.push(s);
    return super.append(id, s, rows);
  }
}

function chain(over: Partial<Chain> = {}) {
  const paid: string[] = [];
  const c: Chain = {
    vaultAddress: () => VAULT,
    paidOnChain: async () => undefined,
    balances: async () => ({ address: VAULT, sol: 1, usdc: 1000, ata: "" }),
    pay: async (_c, _units, memo) => { paid.push(memo); return `sig-${paid.length}`; },
    ...over,
  };
  return { c, paid };
}

let store: LoggedStore;
beforeEach(async () => {
  store = new LoggedStore(mkdtempSync(join(tmpdir(), "earnest-settle-")));
  await store.saveContract(contract);
  await store.append(contract.id, "samples", samples);
  await store.append(contract.id, "events", preview.events);
  await store.append(contract.id, "explanations", preview.explanations);
  await store.append(contract.id, "founder", preview.founder);
  store.writes = [];
});

describe("settleDue", () => {
  it("saves each day's evidence before paying it, and shows the paid day from that evidence", async () => {
    const { c, paid } = chain();
    const done = await settleDue(store, contract, { chain: c, now: NOW });
    expect(paid.length).toBeGreaterThan(0);
    expect(store.writes.slice(0, 2)).toEqual(["evidence", "settlements"]);
    expect(store.writes.filter((s) => s === "evidence")).toHaveLength(paid.length);
    const ledger = await buildLedger({ ...(await store.load(contract.id))!, now: NOW });
    for (const s of done) {
      const day = ledger.days.find((d) => d.judgment.day === s.day)!;
      expect(day.paid?.canonical).toBeDefined();
      expect(asPaid(day).sha256).toBe(parseMemo(s.memo)!.sha256);
    }
  });

  it("records a payment found on chain with the memo that went out, and doesn't pay it again", async () => {
    const day = (await buildLedger({ ...(await store.load(contract.id))!, now: NOW })).days.find((d) => d.judgment.status === "ready")!;
    const sent = memoFor(contract.id, day.judgment.day, 1, "e".repeat(64));
    const { c, paid } = chain({ paidOnChain: async (_c, memo) => (memo.includes(` ${day.judgment.day} `) ? { signature: "old-sig", memo: sent } : undefined) });
    const done = await settleDue(store, contract, { chain: c, now: NOW });
    const rec = done.find((s) => s.day === day.judgment.day)!;
    expect(rec).toMatchObject<Partial<Settlement>>({ signature: "old-sig", memo: sent, evidenceSha256: "e".repeat(64), status: "confirmed" });
    expect(paid.some((m) => m.includes(` ${day.judgment.day} `))).toBe(false);
  });

  it("pays nothing when the evidence can't be saved", async () => {
    store.refuse = "evidence";
    const { c, paid } = chain();
    expect(await settleDue(store, contract, { chain: c, now: NOW })).toEqual([]);
    expect(paid).toEqual([]);
  });

  it("doesn't pay a day with readings in too few hours", async () => {
    const thinDay = samples[0].t.slice(0, 10);
    const thin = samples.filter((s) => s.t.slice(0, 10) !== thinDay || s.t.slice(11, 13) < "06");
    const s2 = new LoggedStore(mkdtempSync(join(tmpdir(), "earnest-settle-")));
    await s2.saveContract(contract);
    await s2.append(contract.id, "samples", thin);
    const { c, paid } = chain();
    await settleDue(s2, contract, { chain: c, now: NOW });
    expect(paid.some((m) => m.includes(` ${thinDay} `))).toBe(false);
    const day = (await buildLedger({ ...(await s2.load(contract.id))!, now: NOW })).days.find((d) => d.judgment.day === thinDay)!;
    expect(day.judgment.status).toBe("awaiting_founder");
    expect(day.judgment.coverage).toEqual({ hours: 24, recorded: 6 });
  });

  it("tops up a paid day only after a founder decision made after the payment", async () => {
    const { c, paid } = chain();
    await settleDue(store, contract, { chain: c, now: NOW });
    const first = paid.length;
    // A recomputed pay that's higher, with no new founder decision, moves nothing.
    const data = (await store.load(contract.id))!;
    const held = (await buildLedger({ ...data, now: NOW })).days.find((d) => d.judgment.heldUsd > 0)!;
    // Settlements carry the wall-clock time they were made, so the times here follow the clock too.
    const lowered = (data.settlements as Settlement[]).filter((s) => s.day === held.judgment.day).map((s) => ({ ...s, at: new Date().toISOString(), payUsd: s.payUsd - 50 }));
    await store.append(contract.id, "settlements", lowered);
    await settleDue(store, contract, { chain: c, now: NOW });
    expect(paid.length).toBe(first);
    // The founder releases the rest afterwards: one top-up.
    await store.append(contract.id, "founder", { id: "fd-late", contractId: contract.id, day: held.judgment.day, at: new Date(Date.now() + 60_000).toISOString(), choice: "release_full", statement: "Release it." });
    await settleDue(store, contract, { chain: c, now: NOW });
    expect(paid.length).toBe(first + 1);
    expect(paid.at(-1)).toContain(` ${held.judgment.day} pay=10000bps`);
  });

  it("refuses to pay with a vault key that isn't the contract's", async () => {
    const { c, paid } = chain({ vaultAddress: () => "SomeoneElse" });
    expect(await settleDue(store, contract, { chain: c, now: NOW })).toEqual([]);
    expect(paid).toEqual([]);
  });
});

describe("settleDue with Squads custody", () => {
  const AGENT = "AgentKey11111111111111111111111111111111111";
  const PDA = "VaultPda1111111111111111111111111111111111";
  const squadsContract = sampleContract({
    id: "EAR-SQ", sample: false,
    escrow: {
      ...sampleContract().escrow, vault: PDA,
      custody: { kind: "squads", multisig: "Multisig11111111111111111111111111111111111", vaultIndex: 0, spendingLimit: "Limit1111111111111111111111111111111111111", members: [AGENT], threshold: 2, dailyLimitUnits: "493200" },
    },
  });

  beforeEach(async () => {
    await store.saveContract(squadsContract);
    for (const [s, rows] of [["samples", samples], ["events", preview.events], ["explanations", preview.explanations], ["founder", preview.founder]] as const) await store.append(squadsContract.id, s, rows);
  });

  it("lets a spending-limit member pay, with the same memo the keypair path writes", async () => {
    const { c, paid } = chain({ vaultAddress: () => AGENT });
    const done = await settleDue(store, squadsContract, { chain: c, now: NOW });
    expect(paid.length).toBeGreaterThan(0);
    for (const m of paid) expect(parseMemo(m)).toBeTruthy();
    expect(done.every((s) => s.status === "confirmed")).toBe(true);
  });

  it("refuses a key that isn't a member of the contract's spending limit", async () => {
    const { c, paid } = chain({ vaultAddress: () => PDA });
    expect(await settleDue(store, squadsContract, { chain: c, now: NOW })).toEqual([]);
    expect(paid).toEqual([]);
  });

  it("waits, and records no failure, when the spending limit is used up", async () => {
    const { c, paid } = chain({ vaultAddress: () => AGENT, pay: async () => { throw new SpendingLimitError("used up"); } });
    expect(await settleDue(store, squadsContract, { chain: c, now: NOW })).toEqual([]);
    expect(paid).toEqual([]);
    expect(((await store.load(squadsContract.id))!.settlements as Settlement[]).filter((s) => s.status === "failed")).toEqual([]);
  });

  it("still holds a keypair contract to its own vault key, whatever the squads members are", async () => {
    const { c, paid } = chain({ vaultAddress: () => AGENT });
    expect(await settleDue(store, contract, { chain: c, now: NOW })).toEqual([]);
    expect(paid).toEqual([]);
  });
});
