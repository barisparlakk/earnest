import { contractTerms } from "./evidence";
import { canonicalJson, sha256Hex } from "./util";
import type { CexVenueKpi, Contract, Day, PoolKpi, TermsAmendment } from "./types";

/**
 * Whether an amendment is in force: written on chain, or on a contract whose terms aren't on chain yet. An amendment
 * saved but never sent changes nothing, so the record and the chain can't disagree about which limits applied.
 */
export function amendmentCounts(c: Contract, a: TermsAmendment): boolean {
  return !!a.tx || !c.escrow.termsTx;
}

/** The amendments that count, oldest first. */
export function amendmentsInForce(c: Contract): TermsAmendment[] {
  return (c.amendments ?? []).filter((a) => amendmentCounts(c, a)).sort((a, b) => a.from.localeCompare(b.from) || a.version - b.version);
}

/** The version of the terms a day is judged by: 1 for the opening terms, else the latest amendment in force by then. */
export function termsVersionOn(c: Contract, day: Day): TermsAmendment | null {
  let v: TermsAmendment | null = null;
  for (const a of amendmentsInForce(c)) if (a.from <= day) v = a;
  return v;
}

/** The contract as it stood on `day`: the same contract with the venue limits in force that day. */
export function termsOn(c: Contract, day: Day): Contract {
  const a = termsVersionOn(c, day);
  return a ? { ...c, venues: a.venues } : c;
}

/** The sha256 of a version's terms, the same hash a day judged under it carries in its evidence. */
export async function amendmentSha256(c: Contract, a: Pick<TermsAmendment, "venues">): Promise<string> {
  return sha256Hex(canonicalJson(contractTerms({ ...c, venues: a.venues })));
}

export function amendmentMemo(contractId: string, a: Pick<TermsAmendment, "version" | "from">, sha256: string): string {
  return `earnest:v1 ${contractId} terms v${a.version} from=${a.from} sha256=${sha256}`;
}

export interface LimitChange { venue: string; component: "spread" | "depth" | "pool"; value: number }

/**
 * Parses limit changes such as "gdax:spread=0.9 gdax:depth=6000 <pool address>:pool=12000". Each names a venue the
 * contract already has; venues can't be added or dropped by an amendment.
 */
export function parseLimitChanges(text: string): LimitChange[] {
  const out: LimitChange[] = [];
  for (const part of text.split(/[\s,]+/).filter(Boolean)) {
    const m = /^([A-Za-z0-9_.-]+):(spread|depth|pool)=(\d+(?:\.\d+)?)$/.exec(part);
    if (!m) throw new Error(`"${part}" should look like gdax:spread=0.9, gdax:depth=6000 or <pool>:pool=12000.`);
    const value = Number(m[3]);
    if (!(value > 0)) throw new Error(`"${part}": the limit has to be above zero.`);
    out.push({ venue: m[1], component: m[2] as LimitChange["component"], value });
  }
  if (!out.length) throw new Error("No limit changes given.");
  return out;
}

/**
 * The next amendment: the limits in force on `from`, with the changes applied. Refuses a `from` that isn't after
 * `today`, so a day already being judged keeps its limits to the end.
 */
export function draftAmendment(c: Contract, changes: LimitChange[], from: Day, today: Day, reason: string, at: string): TermsAmendment {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) throw new Error(`"${from}" isn't a day like 2026-12-14.`);
  if (from <= today) throw new Error(`An amendment starts on a later day than today (${today}), so no day already under way changes its limits.`);
  if (from < c.term.start || from > c.term.end) throw new Error(`${from} is outside the term, ${c.term.start} to ${c.term.end}.`);
  if (c.retired && from >= c.retired.from) throw new Error(`${c.id} is retired from ${c.retired.from}.`);
  if (!reason.trim()) throw new Error("Say why the limits change.");
  if ((c.amendments ?? []).some((a) => !amendmentCounts(c, a))) throw new Error(`${c.id} has an amendment that isn't on chain yet. Write or drop it first.`);
  const base = termsOn(c, from);
  const cex: CexVenueKpi[] = base.venues.cex.map((v) => ({ ...v }));
  const pools: PoolKpi[] = base.venues.pools.map((p) => ({ ...p }));
  for (const ch of changes) {
    if (ch.component === "pool") {
      const p = pools.find((x) => x.address === ch.venue);
      if (!p) throw new Error(`${c.id} has no pool ${ch.venue}.`);
      p.minMakerLiquidityUsd = ch.value;
    } else {
      const v = cex.find((x) => x.exchangeId === ch.venue);
      if (!v) throw new Error(`${c.id} has no exchange ${ch.venue}. It has ${cex.map((x) => x.exchangeId).join(", ") || "none"}.`);
      if (ch.component === "spread") v.maxSpreadPct = ch.value;
      else v.minDepthUsd = ch.value;
    }
  }
  const version = 2 + (c.amendments ?? []).length;
  return { version, from, reason: reason.trim(), venues: { cex, pools }, at };
}
