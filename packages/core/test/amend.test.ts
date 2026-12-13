import { describe, expect, it } from "vitest";
import {
  addDays, amendmentMemo, amendmentSha256, buildLedger, canonicalJson, contractTerms, draftAmendment, generatePreview,
  parseLimitChanges, sha256Hex, termsOn, termsVersionOn, type Contract,
} from "../src/index";

describe("a terms amendment", () => {
  const p = generatePreview();
  const c0 = p.contract;
  const cex = c0.venues.cex[0];
  const from = addDays(c0.term.start, 2);
  const today = addDays(c0.term.start, 1);
  const draft = (c: Contract) => draftAmendment(c, parseLimitChanges(`${cex.exchangeId}:spread=${cex.maxSpreadPct * 10}`), from, today, "Limits set from a few minutes of the book were too tight.", "2026-12-13T20:00:00Z");

  it("parses limit changes and refuses anything else", () => {
    expect(parseLimitChanges("gdax:spread=0.9 gdax:depth=6000, abc:pool=12000")).toEqual([
      { venue: "gdax", component: "spread", value: 0.9 },
      { venue: "gdax", component: "depth", value: 6000 },
      { venue: "abc", component: "pool", value: 12000 },
    ]);
    expect(() => parseLimitChanges("gdax spread 0.9")).toThrow(/should look like/);
    expect(() => parseLimitChanges("gdax:spread=0")).toThrow(/above zero/);
    expect(() => parseLimitChanges(" ")).toThrow(/No limit/);
  });

  it("starts after today, inside the term, on venues the contract has", () => {
    expect(() => draftAmendment(c0, parseLimitChanges(`${cex.exchangeId}:spread=1`), today, today, "x", "t")).toThrow(/later day/);
    expect(() => draftAmendment(c0, parseLimitChanges("nowhere:spread=1"), from, today, "x", "t")).toThrow(/has no exchange/);
    expect(() => draftAmendment(c0, parseLimitChanges(`${cex.exchangeId}:spread=1`), from, today, " ", "t")).toThrow(/why/);
    const a = draft(c0);
    expect(a.version).toBe(2);
    expect(a.venues.cex.find((v) => v.exchangeId === cex.exchangeId)!.maxSpreadPct).toBe(cex.maxSpreadPct * 10);
    expect(c0.venues.cex[0].maxSpreadPct).toBe(cex.maxSpreadPct);
  });

  it("applies from its day on, and only once on chain when the terms are", () => {
    const a = draft(c0);
    const open: Contract = { ...c0, escrow: { ...c0.escrow, termsTx: "sig" }, amendments: [a] };
    expect(termsVersionOn(open, from)).toBeNull();
    expect(() => draft(open)).toThrow(/isn't on chain/);
    const sent: Contract = { ...open, amendments: [{ ...a, tx: "sig2" }] };
    expect(termsOn(sent, addDays(from, -1)).venues).toEqual(c0.venues);
    expect(termsOn(sent, from).venues).toEqual(a.venues);
    expect(termsOn(sent, addDays(from, 5)).venues).toEqual(a.venues);
    expect(draft(sent).version).toBe(3);
  });

  it("leaves the opening terms hash alone", () => {
    expect(contractTerms({ ...c0, amendments: [draft(c0)] })).toEqual(contractTerms(c0));
  });

  it("judges earlier days as before and later days under the new limits, with the new hash in their evidence", async () => {
    const a = draft(c0);
    const amended: Contract = { ...c0, amendments: [a] };
    const before = await buildLedger({ ...p, settlements: [] });
    const after = await buildLedger({ ...p, contract: amended, settlements: [] });
    const early = (l: typeof before) => l.days.filter((d) => d.judgment.day < from);
    expect(early(after).map((d) => d.sha256)).toEqual(early(before).map((d) => d.sha256));
    const day = after.days.find((d) => d.judgment.day === from)!;
    const cell = day.judgment.cells.find((x) => x.component === "spread" && x.venue === cex.exchangeId)!;
    expect(cell.threshold).toBe(cex.maxSpreadPct * 10);
    const hash = await amendmentSha256(c0, a);
    expect(JSON.parse(day.canonical).contract.termsSha256).toBe(hash);
    expect(hash).not.toBe(await sha256Hex(canonicalJson(contractTerms(c0))));
    expect(amendmentMemo(c0.id, a, hash)).toBe(`earnest:v1 ${c0.id} terms v2 from=${from} sha256=${hash}`);
  });
});
