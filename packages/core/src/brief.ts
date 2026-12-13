/**
 * A day in a few plain sentences: what the maker earned, what went wrong, what was explained and what is waiting
 * on whom. Built from the judgment alone, so it says nothing the statement doesn't. The web app can ask a language
 * model to word it better, and keeps the model's wording only when every amount, percentage, time and venue in it is one the facts hold.
 */
import { hh, venueName } from "./judge";
import type { Component, Contract, DayJudgment, HourCell } from "./types";

export interface DayBrief {
  headline: string;
  points: string[];
  /** Who has to do what next, when someone does. */
  next?: string;
  source: "plain" | "ai";
}

const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const pctOf = (x: number) => `${Math.round(x * 1000) / 10}%`;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const LABEL: Record<Component, string> = { depth: "±2% depth", spread: "Spread", pool: "Pool liquidity" };
const longDay = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });

type BriefContract = Pick<Contract, "token" | "maker" | "team" | "venues">;

const level = (component: Component, v: number) => (component === "spread" ? `${Math.round(v * 100) / 100}%` : money(v));

/**
 * Missed hours that no breach covers: a run shorter than the two hours that makes a breach. They lower the day's pay
 * like any missed hour, so the brief names them too, one line per term and venue.
 */
function shortMisses(c: BriefContract, j: DayJudgment): string[] {
  const covered = (x: HourCell) => j.breaches.some((b) => b.component === x.component && b.venue === x.venue && x.hour >= b.fromHour && x.hour <= b.toHour);
  const groups = new Map<string, HourCell[]>();
  for (const x of j.cells) {
    if (x.status !== "missed" || covered(x)) continue;
    const k = `${x.component}|${x.venue}`;
    groups.set(k, [...(groups.get(k) ?? []), x]);
  }
  return [...groups.values()].map((xs) => {
    xs.sort((a, b) => a.hour - b.hour);
    const { component, venue, threshold } = xs[0];
    const hours = xs.map((x) => hh(x.hour));
    const at = hours.length === 1 ? hours[0] : `${hours.slice(0, -1).join(", ")} and ${hours[hours.length - 1]}`;
    const vals = xs.map((x) => x.value).filter((v): v is number => v !== null);
    const worst = vals.length ? (component === "spread" ? Math.max(...vals) : Math.min(...vals)) : null;
    const against = worst === null ? "" : ` (${xs.length === 1 ? "" : "worst "}${level(component, worst)} against ${level(component, threshold)})`;
    return `${LABEL[component]} on ${venueName(c, component, venue)} missed the term at ${at} UTC, ${plural(xs.length, "hour")}${against}.`;
  });
}

export function dayBrief(c: BriefContract, j: DayJudgment): DayBrief {
  const when = longDay(j.day);
  const earned = `${money(j.payUsd)} of ${money(j.dailyFeeUsd)}`;
  const headline =
    j.status === "settled" ? `${c.token.symbol} on ${when}: ${c.maker.name} was paid ${earned}.`
    : j.status === "awaiting_founder" ? `${c.token.symbol} on ${when}: ${earned} is earned, and ${money(j.heldUsd)} waits on ${c.team.founderName}.`
    : j.status === "open" ? `${c.token.symbol} on ${when} is still running: ${earned} earned so far.`
    : `${c.token.symbol} on ${when}: ${c.maker.name} earned ${earned}, paid on the agent's next round.`;

  const points: string[] = [];
  if (j.coverage.recorded < j.coverage.hours) {
    points.push(`Earnest has readings for ${j.coverage.recorded} of ${plural(j.coverage.hours, "contract hour")}.`);
  }
  const breaches = [...j.breaches].sort((a, b) => b.hours - a.hours || a.fromHour - b.fromHour);
  for (const b of breaches.slice(0, 3)) {
    points.push(b.fromHour === 0 && b.toHour === 23
      ? `${LABEL[b.component]} on ${b.venueName} missed the term all day, ${plural(b.hours, "hour")}.`
      : `${LABEL[b.component]} on ${b.venueName} missed the term from ${hh(b.fromHour)} to ${b.toHour === 23 ? "24:00" : hh(b.toHour + 1)} UTC, ${plural(b.hours, "hour")}.`);
  }
  if (breaches.length > 3) points.push(`${plural(breaches.length - 3, "more breach")} that day.`.replace("breachs", "breaches"));
  const short = shortMisses(c, j);
  points.push(...short.slice(0, 3));
  if (short.length > 3) points.push(`${short.length - 3} more short ${short.length - 3 === 1 ? "miss" : "misses"} that day.`);
  if (short.length) points.push("A miss shorter than two hours lowers the day's pay but needs no explanation or call.");
  for (const f of j.findings) {
    if (f.kind === "missing_ticker" || f.kind === "stale_ticker" || f.kind === "snapshot_gaming" || f.kind === "loan_sale") points.push(`${f.title}.`);
  }
  const accepted = j.findings.filter((f) => f.kind === "explanation_accepted").length;
  const rejected = j.findings.filter((f) => f.kind === "explanation_rejected").length;
  if (accepted || rejected) {
    points.push(accepted && rejected
      ? `The maker gave ${plural(accepted + rejected, "explanation")}: ${accepted} held up against the data and ${rejected} didn't.`
      : accepted ? `The maker's ${accepted === 1 ? "explanation" : "explanations"} held up against the data.`
      : `The maker's ${rejected === 1 ? "explanation" : "explanations"} didn't hold up against the data.`);
  }
  if (j.founder) {
    points.push(j.founder.choice === "approve_hold" ? `${c.team.founderName} approved holding the money.`
      : j.founder.choice === "release_full" ? `${c.team.founderName} released the full day's fee.`
      : `${c.team.founderName} released ${j.founder.releasePct ?? 0}% of the day's fee.`);
  }
  const anyMissed = j.cells.some((x) => x.status === "missed");
  if (!points.length && !anyMissed && j.status !== "open") points.push(`Every term was met in every hour Earnest read.`);

  const explained = new Set(j.explanations.map((e) => e.breachId));
  const unexplained = j.breaches.filter((b) => !explained.has(b.id));
  const next = j.status === "awaiting_founder" ? `${c.team.founderName} decides whether the ${money(j.heldUsd)} is held or released.`
    : j.status !== "settled" && unexplained.length ? `${c.maker.name} can explain ${unexplained.length === 1 ? "the breach" : "the breaches"} on the day's page; an explanation that holds up changes the pay.`
    : undefined;
  return { headline, points, next, source: "plain" };
}

/** Every figure a brief may state, as text, for checking a reworded brief and for the model to work from. */
export function briefFacts(c: BriefContract, j: DayJudgment): string {
  const b = dayBrief(c, j);
  return [
    `Day ${j.day}.`, b.headline, ...b.points, b.next ?? "",
    `Score ${pctOf(j.score)}. Fee ${money(j.dailyFeeUsd)}. Pay ${money(j.payUsd)}. Held ${money(j.heldUsd)}.`,
    ...j.components.map((x) => `${LABEL[x.component]}: ${x.met} met, ${x.excused} excused, ${x.missed} missed hours, score ${pctOf(x.score)}, weight ${pctOf(x.weight)}.`),
    ...j.breaches.map((x) => `${LABEL[x.component]} on ${x.venueName}, ${hh(x.fromHour)} to ${x.toHour === 23 ? "24:00" : hh(x.toHour + 1)} UTC: term ${x.component === "spread" ? `${x.threshold}%` : money(x.threshold)}${x.worstValue === null ? "" : `, worst ${x.component === "spread" ? `${Math.round(x.worstValue * 100) / 100}%` : money(x.worstValue)}`}.`),
    ...j.findings.map((f) => `${f.title}. ${f.detail}`),
  ].filter(Boolean).join("\n");
}

/**
 * Amounts and percentages written in `text`, normalised ("$1,234.50" is "$1234.5", "45.0%" is "45%"). Plain
 * whole numbers up to 31 are left out: they are hours, counts and dates, and the facts carry those in words too.
 */
export function figuresIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/(\$\s?)?(\d[\d,]*(?:\.\d+)?)(\s?%| ?percent\b)?/gi)) {
    const n = Number(m[2].replace(/,/g, ""));
    if (!Number.isFinite(n)) continue;
    const kind = m[1] ? "$" : m[3] ? "%" : "";
    if (!kind && Number.isInteger(n) && n <= 31) continue;
    // A clock time ("14:00") is read as two small numbers and skipped; a year is a whole number like any other.
    out.push(kind === "$" ? `$${n}` : kind === "%" ? `${n}%` : String(n));
  }
  return out;
}

/** The figures in `text` that the facts don't hold. Empty means the text states nothing new. */
export function unsupportedFigures(text: string, facts: string): string[] {
  const known = new Set(figuresIn(facts));
  // A whole-dollar amount may be written without cents, and a percentage may be rounded to a whole number.
  for (const f of [...known]) {
    if (f.startsWith("$")) known.add(`$${Math.round(Number(f.slice(1)))}`);
    if (f.endsWith("%")) known.add(`${Math.round(Number(f.slice(0, -1)))}%`);
  }
  return [...new Set(figuresIn(text).filter((f) => !known.has(f)))];
}

/** Clock times written in `text` ("9:00" and "09:00" are the same), as HH:MM. */
export function clockTimesIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/\b([01]?\d|2[0-4]):([0-5]\d)\b/g)) out.push(`${m[1].padStart(2, "0")}:${m[2]}`);
  return out;
}

/**
 * Exchanges and pools a model might name. A reworded text may name only those the facts name, so a model that
 * puts a breach on the wrong exchange is caught like one that invents a number.
 */
export const VENUE_NAMES = [
  "Binance", "Coinbase", "Bybit", "OKX", "Kraken", "KuCoin", "Gate", "MEXC", "Bitget", "HTX", "Huobi", "Bitfinex",
  "Bitstamp", "Crypto.com", "Upbit", "Bithumb", "BingX", "LBank", "Phemex", "BitMart", "Poloniex", "Gemini", "Bitvavo",
  "Raydium", "Orca", "Meteora", "PumpSwap", "Pump.fun", "Jupiter", "Lifinity", "Phoenix", "Uniswap",
];

const escapeRe = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The exchange and pool names from VENUE_NAMES that `text` names. Names are matched as written, whole words only. */
export function venueNamesIn(text: string): string[] {
  return VENUE_NAMES.filter((n) => new RegExp(`(^|[^A-Za-z0-9])${escapeRe(n)}(?![A-Za-z0-9])`).test(text));
}

/**
 * Everything in `text` the facts don't back: amounts and percentages (unsupportedFigures), clock times and
 * exchange or pool names. Empty means the text states nothing the statement doesn't.
 */
export function unsupportedClaims(text: string, facts: string): string[] {
  const times = new Set(clockTimesIn(facts));
  const names = new Set(venueNamesIn(facts));
  return [
    ...unsupportedFigures(text, facts),
    ...new Set(clockTimesIn(text).filter((t) => !times.has(t))),
    ...venueNamesIn(text).filter((n) => !names.has(n)),
  ];
}
