import { describe, expect, it } from "vitest";
import { buildLedger, contractTerms, generatePreview, inTerm, lastDay } from "../src/index";

describe("a retired contract", () => {
  const p = generatePreview();
  const from = p.contract.term.start.replace(/\d\d$/, (d) => String(Number(d) + 2).padStart(2, "0"));
  const retired = { ...p.contract, retired: { from, reason: "replaced" } };

  it("stops the day before it retired", () => {
    expect(lastDay(retired)).toBe(p.contract.term.start.replace(/\d\d$/, (d) => String(Number(d) + 1).padStart(2, "0")));
    expect(inTerm(retired, from)).toBe(false);
    expect(inTerm(p.contract, from)).toBe(true);
  });

  it("keeps the days before, and judges nothing after", async () => {
    const all = await buildLedger({ ...p, settlements: [] });
    const cut = await buildLedger({ ...p, contract: retired, settlements: [] });
    expect(cut.days.map((d) => d.judgment.day)).toEqual(all.days.map((d) => d.judgment.day).filter((d) => d < from));
    expect(cut.days.map((d) => d.sha256)).toEqual(all.days.filter((d) => d.judgment.day < from).map((d) => d.sha256));
  });

  it("doesn't change the terms hash", () => {
    expect(contractTerms(retired)).toEqual(contractTerms(p.contract));
  });
});
