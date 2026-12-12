import path from "node:path";
import {
  buildLedger, generatePreview, usdToUnits,
  type CallRecord, type FounderDecision, type HourCell, type Ledger, type LedgerDay, type MakerExplanation, type Settlement,
} from "@earnest/core";
import { FileStore, openStore } from "@earnest/core/store";
import type { SealHour } from "./seal";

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
export function getPreview(): Promise<View> {
  return buildPreview();
}

async function buildPreview(): Promise<View> {
  const p = generatePreview();
  const store = openStore(DATA_DIR);
  const [explanations, founder, calls] = await Promise.all([
    store.read<MakerExplanation>(p.contract.id, "explanations"),
    store.read<FounderDecision>(p.contract.id, "founder"),
    store.read<CallRecord>(p.contract.id, "calls"),
  ]);
  p.explanations.push(...explanations);
  p.founder.push(...founder);
  p.calls.push(...calls);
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

/**
 * Contracts in the local data folder only, synchronously. Kept for callers that can't wait;
 * with Supabase set, use liveContracts() instead.
 */
export function listLive() {
  return new FileStore(DATA_DIR).listContractsSync();
}

/** Every contract the agent has written, from whichever store is in use. Empty when nothing runs yet. */
export function liveContracts() {
  return openStore(DATA_DIR).listContracts();
}

/** A live contract by id, or the sample when the id is the sample's or nothing is live. */
export async function getView(id?: string): Promise<View> {
  const store = openStore(DATA_DIR);
  const pv = await getPreview();
  if (!id || id === pv.contract.id) {
    if (id) return pv;
    const live = (await store.listContracts()).filter((c) => !c.sample);
    if (!live.length) return pv;
    id = live[live.length - 1].id;
  }
  const data = await store.load(id);
  if (!data) return pv;
  const l = await buildLedger({ ...data, now: new Date().toISOString() });
  return { ...l, days: l.days.map(withSig), source: "live", ...lastOf(data.samples) };
}

const lastOf = (xs: { t: string }[]) => ({
  lastReadingAt: xs.length ? xs.reduce((m, x) => (x.t > m ? x.t : m), xs[0].t) : null,
  readings: xs.length,
});

const withSig = (d: LedgerDay): DayView => ({ ...d, signature: d.settlement?.signature });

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
