import { describe, expect, it } from "vitest";
import { memoFor, paidBefore, type VaultTx } from "../src/index";

const h = (c: string) => c.repeat(64);
const daily = memoFor("EAR-0002", "2026-12-13", 0.8792, h("a"));
const release = memoFor("EAR-0002", "2026-12-13", 1, h("b"));
const tx = (signature: string, memo: string | null, err: unknown = null): VaultTx => ({ signature, memo: memo && `[${memo.length}] ${memo}`, err });

describe("paidBefore", () => {
  it("finds a daily payment even when the evidence hash changed between attempts", () => {
    const retry = memoFor("EAR-0002", "2026-12-13", 0.8792, h("c"));
    expect(paidBefore([tx("s1", daily)], retry, "daily")).toEqual({ signature: "s1", memo: daily });
  });

  it("ignores failed transactions, other days and other contracts", () => {
    const history = [
      tx("failed", daily, { InstructionError: [1, "Custom"] }),
      tx("other-day", memoFor("EAR-0002", "2026-12-12", 1, h("a"))),
      tx("other-contract", memoFor("EAR-00021", "2026-12-13", 1, h("a"))),
      tx("no-memo", null),
    ];
    expect(paidBefore(history, daily, "daily")).toBeUndefined();
  });

  it("returns the daily payment, not a later release, for a daily check", () => {
    expect(paidBefore([tx("rel", release), tx("day", daily)], daily, "daily")?.signature).toBe("day");
  });

  it("matches a release only on its exact memo", () => {
    expect(paidBefore([tx("day", daily)], release, "release")).toBeUndefined();
    expect(paidBefore([tx("rel", release), tx("day", daily)], release, "release")).toEqual({ signature: "rel", memo: release });
  });
});
