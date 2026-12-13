import path from "node:path";
import { notFound, unstable_rethrow } from "next/navigation";
import {
  asPaid, buildLedger, generatePreview, sampleContract, usdToUnits,
  type CallRecord, type FounderDecision, type HourCell, type Ledger, type LedgerDay, type MakerExplanation, type Settlement,
} from "@earnest/core";
import { openStore, supabaseEnv } from "@earnest/core/store";
import type { SealHour } from "./seal";
import { visitorId } from "./visitor";

export type { LedgerDay };
/** A day as the pages show it. */
export interface DayView extends LedgerDay { signature?: string }

export interface View extends Ledger {
  days: DayView[];
  source: "live" | "preview";
  lastReadingAt: string | null;
  readings: number;
}

/** Where the agent writes when no Supabase store is set. Defaults to <repo>/data. */
export const DATA_DIR = process.env.EARNEST_DATA_DIR || path.resolve(process.cwd(), "../../data");

/** The sample contract, plus any calls or decisions recorded against it here. */
/** A record written on the sample from the browser carries the visitor's id. One without it was written by the operator. */
type Visited<T> = T & { visitor?: string };

/**
 * The sample contract. Records the operator wrote are shown to everyone; records a visitor wrote only to that visitor.
 * With no visitor (the landing page, the docs) only the operator's records count.
 */
export function getPreview(visitor?: string): Promise<View> {
  return buildPreview(visitor);
}

function mine<T>(rows: Visited<T>[], visitor?: string): T[] {
  return rows.filter((r) => !r.visitor || r.visitor === visitor).map(({ visitor: _, ...r }) => r as T);
}

async function buildPreview(visitor?: string): Promise<View> {
  const p = generatePreview();
  const store = openStore(DATA_DIR);
  const [explanations, founder, calls] = await Promise.all([
    store.read<Visited<MakerExplanation>>(p.contract.id, "explanations"),
    store.read<Visited<FounderDecision>>(p.contract.id, "founder"),
    store.read<Visited<CallRecord>>(p.contract.id, "calls"),
  ]);
  p.explanations.push(...mine(explanations, visitor));
  p.founder.push(...mine(founder, visitor));
  p.calls.push(...mine(calls, visitor));
  const first = await buildLedger({ ...p, settlements: [] });
  // Closed, decided preview days get a dry-run settlement, clearly marked as not sent.
  const settlements: Settlement[] = first.days
    .filter((d) => d.judgment.status === "ready")
    .map((d) => ({
      contractId: p.contract.id, day: d.judgment.day, at: `${d.judgment.day}T23:59:00Z`, evidenceSha256: d.sha256,
      payUsd: d.judgment.payUsd, heldUsd: d.judgment.heldUsd, payUnits: usdToUnits(p.contract, d.judgment.payUsd).toString(),
      memo: d.memo, network: "devnet", status: "dry_run",
    }));
  const l = await buildLedger({ ...p, settlements });
  return { ...l, days: l.days.map(withSig), source: "preview", ...lastOf(p.samples.filter((x) => x.t <= p.now)) };
}

/** Every contract the agent has written, from whichever store is in use. Empty when nothing runs yet. */
export function liveContracts() {
  return openStore(DATA_DIR).listContracts();
}

/** For pages: the contract, or the not-found page. */
export async function viewOr404(id: string): Promise<View> {
  const v = await getView(id);
  if (!v) notFound();
  return v;
}

/**
 * A contract by id; with no id, the newest live one, or the sample when nothing is live.
 * Null for an id that doesn't exist. `visitor` defaults to the request's visitor cookie.
 */
export async function getView(id?: string, visitor?: string): Promise<View | null> {
  const store = openStore(DATA_DIR);
  const sampleId = sampleContract().id;
  const preview = async () => getPreview(visitor ?? (await visitorId()));
  if (!id || id === sampleId) {
    if (id) return preview();
    const live = (await store.listContracts()).filter((c) => !c.sample && !c.retired);
    if (!live.length) return preview();
    id = live[live.length - 1].id;
  }
  const data = await store.load(id);
  if (!data) return null;
  const l = await buildLedger({ ...data, now: new Date().toISOString() });
  return { ...l, days: l.days.map(withSig), source: "live", ...lastOf(data.samples) };
}

/**
 * When a day's first row in `stream` was taken, or null when it has none (or the store can't be read). On Supabase that
 * is one query for one timestamp, so a day's raw answers, which are large, are never pulled just to see whether they exist.
 */
export async function firstRowAt(id: string, stream: "raw" | "samples", day: string): Promise<string | null> {
  try {
    const sb = supabaseEnv();
    if (!sb) {
      const rows = await openStore(DATA_DIR).readDay<{ t?: string }>(id, stream, day);
      return rows.reduce<string | null>((m, r) => (r.t && (!m || r.t < m) ? r.t : m), null);
    }
    const next = new Date(Date.parse(`${day}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
    const res = await fetch(
      `${sb.url.replace(/\/+$/, "")}/rest/v1/records?select=t&contract_id=eq.${encodeURIComponent(id)}&stream=eq.${stream}` +
        `&t=gte.${day}T00:00:00Z&t=lt.${next}T00:00:00Z&order=t.asc&limit=1`,
      { headers: { apikey: sb.serviceKey, Authorization: `Bearer ${sb.serviceKey}` }, cache: "no-store", signal: AbortSignal.timeout(8000) },
    );
    if (!res.ok) return null;
    const rows = (await res.json()) as { t: string | null }[];
    return rows[0]?.t ?? null;
  } catch (e) {
    unstable_rethrow(e);
    return null;
  }
}

const lastOf = (xs: { t: string }[]) => ({
  lastReadingAt: xs.length ? xs.reduce((m, x) => (x.t > m ? x.t : m), xs[0].t) : null,
  readings: xs.length,
});

/** Paid days are shown as they were paid: the saved evidence and the memo that went on chain. */
const withSig = (d: LedgerDay): DayView => ({ ...asPaid(d), signature: d.settlement?.signature });

/** Collapse a day's cells into the 24 sectors of its seal. */
export function sealHours(cells: HourCell[]): SealHour[] {
  return Array.from({ length: 24 }, (_, h) => {
    const cs = cells.filter((c) => c.hour === h);
    const missed = cs.some((c) => c.status === "missed");
    const excused = cs.some((c) => c.status === "excused");
    const all = cs.every((c) => c.status === "nodata");
    const ratios = cs.filter((c) => c.value !== null && c.value > 0).map((c) =>
      c.component === "spread" ? Math.min(1.5, c.threshold / (c.value as number)) * 0.9 : Math.min(1.5, (c.value as number) / c.threshold),
    );
    const ratio = ratios.length ? ratios.reduce((a, b) => a + b, 0) / ratios.length : 0.4;
    return { status: all ? "nodata" : missed ? "missed" : excused ? "excused" : "met", ratio };
  });
}

export const fmtDay = (day: string, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", year: "numeric" }) =>
  new Date(day + "T12:00:00Z").toLocaleDateString("en-GB", { timeZone: "UTC", ...opts });
export const fmtTime = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { timeZone: "UTC", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) + " UTC";

export const pct = (x: number, digits = 1) => `${(x * 100).toFixed(digits).replace(/\.0$/, "")}%`;
export const usd = (n: number, digits = 2) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: digits, maximumFractionDigits: digits });
export const short = (s: string, a = 4, b = 4) => (s.length > a + b + 1 ? `${s.slice(0, a)}…${s.slice(-b)}` : s);
