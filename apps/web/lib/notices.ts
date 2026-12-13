import { buildLedger, generatePreview, noticesDue, type Notice, type NoticeParty } from "@earnest/core";
import { openStore } from "@earnest/core/store";
import { DATA_DIR, type View } from "./data";

/**
 * What the agent has told the maker and the founder, newest first. On a live contract these are the notices the agent
 * recorded as it sent them. The sample contract has no agent behind it, so its notices are replayed: the generated days
 * are judged as they stood a few minutes after each breach and each day's close, and the agent's rules run on that.
 */
export async function noticesOf(v: View, to?: NoticeParty): Promise<Notice[]> {
  const all = v.source === "preview" ? await sampleNotices() : await openStore(DATA_DIR).read<Notice>(v.contract.id, "notices").catch(() => []);
  return all.filter((n) => !to || n.to.includes(to)).sort((a, b) => b.at.localeCompare(a.at));
}

let replayed: Promise<Notice[]> | null = null;
/** The sample's generated data never changes, so it is replayed once per server. */
function sampleNotices(): Promise<Notice[]> {
  replayed ??= replay().catch((e) => { replayed = null; throw e; });
  return replayed;
}

const AFTER_MS = 6 * 60_000;
const ALL = 24 * 400;

async function replay(): Promise<Notice[]> {
  const p = generatePreview();
  const asOf = (at: string) => buildLedger({
    ...p, now: at, settlements: [],
    samples: p.samples.filter((s) => s.t <= at),
    explanations: p.explanations.filter((e) => e.at <= at),
    founder: p.founder.filter((f) => f.at <= at),
  });
  // The moments the agent would have looked: just after each breach became one, and just after each day closed.
  const final = await asOf(p.now);
  const moments = new Set<number>();
  for (const d of final.days) {
    for (const b of d.judgment.breaches) moments.add(Date.parse(`${d.judgment.day}T00:00:00Z`) + (b.fromHour + 2) * 3_600_000 + AFTER_MS);
    moments.add(Date.parse(`${d.judgment.day}T00:00:00Z`) + 86_400_000 + AFTER_MS);
  }
  const out: Notice[] = [];
  for (const t of [...moments].sort((a, b) => a - b)) {
    if (t > Date.parse(p.now)) continue;
    const at = new Date(t).toISOString();
    const l = await asOf(at);
    const due = noticesDue(p.contract, l.days.map((d) => d.judgment), { now: at, includePreview: true, horizonHours: ALL, sent: out.map((n) => n.id) });
    out.push(...due.map((d) => ({ ...d, at, source: "plain" as const, deliveries: [{ channel: "feed" as const, ok: true }] })));
  }
  return out;
}

export const PARTY_LABEL = (v: View, p: NoticeParty) => (p === "maker" ? `${v.contract.maker.name} (maker)` : `${v.contract.team.founderName} (founder)`);

/** Minutes between what a notice reports becoming true and the agent sending it. */
export const minutesLate = (n: Pick<Notice, "at" | "dueAt">) => Math.max(0, Math.round((Date.parse(n.at) - Date.parse(n.dueAt)) / 60_000));
