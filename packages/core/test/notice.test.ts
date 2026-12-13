import { describe, expect, it } from "vitest";
import {
  checkWording, judgeDay, noticeText, noticesDue, sampleContract, wordNotice,
  type DayJudgment, type Sample, type Settlement,
} from "../src/index";

const DAY = "2026-12-09";
const c = { ...sampleContract({ sample: false, id: "EAR-T" }), loan: undefined };
function day(edit: (s: Sample, h: number) => Sample = (s) => s, upTo = 24): Sample[] {
  const out: Sample[] = [];
  for (let h = 0; h < upTo; h++) for (const m of [7, 27, 47]) {
    const t = `${DAY}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00Z`;
    out.push(edit({
      id: `s-${h}-${m}`, contractId: c.id, t, source: "live",
      cex: c.venues.cex.map((k) => ({ exchangeId: k.exchangeId, found: true, spreadPct: 0.5, depthUpUsd: 40000, depthDownUsd: 40000, isStale: false, isAnomaly: false, lastTradedAt: t, volumeUsd: 1, priceUsd: 0.01 })),
      pools: c.venues.pools.map((p) => ({ address: p.address, reserveUsd: 400000, priceUsd: 0.01, makerLiquidityUsd: 200000, makerShare: 0.5 })),
      market: { solChange1hPct: 0.2, btcChange1hPct: 0.1, tokenChange1hPct: 0 },
    }, h));
  }
  return out;
}
// Gate's depth is thin from 10:00 to 14:00 UTC: a four-hour breach.
const thin = (s: Sample, h: number) => (h >= 10 && h <= 13 ? { ...s, cex: s.cex.map((r) => (r.exchangeId === "gate" ? { ...r, depthUpUsd: 1000, depthDownUsd: 1000 } : r)) } : s);
// Every exchange thin all day: far more held than the founder lets Earnest hold alone.
const allThin = (s: Sample) => ({ ...s, cex: s.cex.map((r) => ({ ...r, depthUpUsd: 1000, depthDownUsd: 1000 })) });

const judge = (samples: Sample[], now: string): DayJudgment => judgeDay({ contract: c, day: DAY, samples, now });

describe("noticesDue", () => {
  it("tells the maker and the founder about a breach once its second hour has ended, while the day is still running", () => {
    const now = `${DAY}T12:05:00Z`;
    const due = noticesDue(c, [judge(day(thin, 12), now)], { now });
    expect(due).toHaveLength(1);
    const n = due[0];
    expect(n).toMatchObject({ kind: "breach", to: ["maker", "founder"], day: DAY, dueAt: `${DAY}T12:00:00.000Z`, path: `/app/contracts/EAR-T/${DAY}` });
    expect(n.id).toBe(`EAR-T:breach:${n.ref}`);
    expect(n.subject).toBe("TAIL: ±2% depth on Gate missed the term on 9 December");
    expect(n.body).toContain("±2% depth on Gate was under the contracted $25,000.00 on 9 December from 10:00 UTC, 2 hours so far, at worst $1,000.00.");
    expect(n.body).toContain("is earned so far");
    expect(n.body).toContain(`${c.maker.name}: if there was a reason`);
    expect(n.body).toContain(`${c.team.founderName}: nothing to do yet.`);
  });

  it("says when the breach ended once it has, and sends nothing for a miss shorter than two hours", () => {
    const now = `${DAY}T23:30:00Z`;
    const n = noticesDue(c, [judge(day(thin, 23), now)], { now })[0];
    expect(n.body).toContain("from 10:00 to 14:00 UTC, 4 hours, at worst $1,000.00.");
    const oneHour = (s: Sample, h: number) => (h === 10 ? thin(s, h) : s);
    expect(noticesDue(c, [judge(day(oneHour, 23), now)], { now })).toEqual([]);
  });

  it("never sends the same notice twice, and nothing before it is due", () => {
    const now = `${DAY}T12:05:00Z`;
    const j = judge(day(thin, 12), now);
    const [n] = noticesDue(c, [j], { now });
    expect(noticesDue(c, [j], { now, sent: [n.id] })).toEqual([]);
    expect(noticesDue(c, [j], { now: `${DAY}T11:59:00Z` })).toEqual([]);
  });

  it("leaves out what became true before the horizon, so a first run doesn't send a contract's history", () => {
    const j = judge(day(thin), `${DAY}T23:59:00Z`);
    expect(noticesDue(c, [j], { now: "2026-12-10T20:00:00Z" })).toHaveLength(1);
    expect(noticesDue(c, [j], { now: "2026-12-11T12:00:00Z" })).toEqual([]);
    expect(noticesDue(c, [j], { now: "2026-12-11T12:00:00Z", horizonHours: 72 })).toHaveLength(1);
  });

  it("asks the founder to decide on a closed day that holds back more than they let Earnest hold alone", () => {
    const now = "2026-12-10T00:10:00Z";
    const j = judge(day(allThin), now);
    expect(j.status).toBe("awaiting_founder");
    const due = noticesDue(c, [j], { now });
    const f = due.find((n) => n.kind === "awaiting_founder")!;
    expect(f).toMatchObject({ to: ["founder"], ref: DAY, dueAt: "2026-12-10T00:00:00.000Z" });
    expect(f.subject).toContain(`waits on your decision about $${j.heldUsd.toLocaleString("en-US", { minimumFractionDigits: 2 })}`);
    expect(f.body).toContain("Nothing more is paid for this day until you decide.");
    // The breach notices on the same day now point the founder to that decision.
    for (const b of due.filter((n) => n.kind === "breach")) expect(b.body).toContain("the day waits on your decision");
    // Once the founder has ruled, nothing more is asked.
    const ruled = { ...j, founder: { id: "f", contractId: c.id, day: DAY, at: now, choice: "approve_hold" as const, statement: "ok" } } as DayJudgment;
    expect(noticesDue(c, [ruled], { now }).filter((n) => n.kind === "awaiting_founder")).toEqual([]);
  });

  it("skips a breach the maker already explained, and preview days unless asked", () => {
    const now = `${DAY}T23:30:00Z`;
    const j = judge(day(thin, 23), now);
    const explained = { ...j, explanations: [{ breachId: j.breaches[0].id }] } as unknown as DayJudgment;
    expect(noticesDue(c, [explained], { now })).toEqual([]);
    const preview = { ...j, source: "preview" } as DayJudgment;
    expect(noticesDue(c, [preview], { now })).toEqual([]);
    expect(noticesDue(c, [preview], { now, includePreview: true })).toHaveLength(1);
  });

  it("tells both parties about a confirmed payment, with the transaction kept out of the wording", () => {
    const s: Settlement = {
      contractId: c.id, day: DAY, at: "2026-12-10T00:12:00Z", evidenceSha256: "ab", payUsd: 394.52, heldUsd: 98.63, payUnits: "394520",
      kind: "daily", memo: "m", network: "devnet", status: "confirmed", signature: "5sig",
    };
    const due = noticesDue(c, [], { now: "2026-12-10T00:20:00Z", settlements: [s, { ...s, signature: undefined, status: "failed" }] });
    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({ kind: "paid", to: ["maker", "founder"], id: "EAR-T:paid:5sig", trailer: ["Transaction: 5sig"], path: "/app/contracts/EAR-T/payouts" });
    expect(due[0].body).toContain("Earnest paid");
    expect(due[0].body).toContain("$394.52 for 9 December, sent as 0.39452 USDC on devnet, and held back $98.63.");
    expect(noticeText(due[0], "https://site.example/")).toBe(`${due[0].subject}\n\n${due[0].body}\n\nTransaction: 5sig\nhttps://site.example/app/contracts/EAR-T/payouts`);
  });
});

describe("wording a notice", () => {
  const now = `${DAY}T12:05:00Z`;
  const [d] = noticesDue(c, [judge(day(thin, 12), now)], { now });

  it("keeps the model's wording when its figures are the day's", async () => {
    const w = await wordNotice(d, async () => ({ subject: "Gate depth below term since 10:00 UTC", body: `Depth on Gate has been under $25,000.00 for 2 hours. ${c.maker.name}, please explain it on the day's page if there was a reason.` }));
    expect(w.source).toBe("ai");
    expect(w.subject).toBe("Gate depth below term since 10:00 UTC");
  });

  it("falls back to Earnest's wording for a new figure, a link, nothing, or a failed call", async () => {
    expect(checkWording(d, { subject: "x", body: "You will lose $250.00 today." })).toMatch(/don.t hold: \$250/);
    expect(checkWording(d, { subject: "x", body: "Explain at https://evil.example" })).toBe("has a link");
    expect(checkWording(d, { subject: " ", body: "y" })).toBe("empty");
    for (const ask of [
      async () => ({ subject: "x", body: "Held 42% of the fee." }),
      async () => null,
      async () => { throw new Error("rate limited"); },
    ]) {
      const w = await wordNotice(d, ask);
      expect(w).toEqual({ subject: d.subject, body: d.body, source: "plain" });
    }
    expect(await wordNotice(d)).toEqual({ subject: d.subject, body: d.body, source: "plain" });
  });

  it("gives the model the facts and the draft, and tells it to add no link", async () => {
    let seen = { system: "", user: "" };
    await wordNotice(d, async (system, user) => { seen = { system, user }; return null; });
    expect(seen.system).toContain("Write no links");
    expect(seen.user).toContain("<facts>");
    expect(seen.user).toContain(d.body);
  });
});
