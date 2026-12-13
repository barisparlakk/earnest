/**
 * Reads a maker's explanation written in their own words and suggests the form Earnest checks: which breach it is
 * about, the reason in the contract's terms and the hours it covers. It only fills in a form the maker then reads,
 * changes and signs. It never decides pay: the judge checks the signed explanation against the data.
 *
 * This is the keyword reader. The web app may ask Claude first and falls back to this when Claude isn't set up,
 * refuses or answers with something that doesn't fit the day.
 */
import type { Breach, ExplanationCategory } from "./types";

export interface ExplanationReading {
  category: ExplanationCategory;
  /** The breach the explanation is about, when the day has one. */
  breachId?: string;
  /** UTC hours, both inclusive, like a breach's. */
  fromHour: number;
  toHour: number;
  /** The venue id the explanation names, if any. */
  venue?: string;
  /** Words in the statement the reading rests on, so the maker can see why. */
  matched: string[];
  source: "keywords" | "claude";
}

/** What each reason means in a contract, as the maker sees it on the form and as the model is told. */
export const CATEGORY_MEANING: Record<ExplanationCategory, string> = {
  exchange_outage: "The exchange itself was down, halted or not serving prices, so the maker couldn't quote there.",
  market_move: "The whole market fell fast (SOL, BTC or the token), which lowers the dollar value of a book or a pool position.",
  maintenance: "The maker's own planned maintenance, upgrade or rebalancing, counted against the contract's monthly grace hours.",
  mistake: "The maker's own error: a bug, a misconfiguration, a bot left off.",
  other: "Anything else. The contract has no clause that excuses it; the founder can still release the money.",
};

const WORDS: [ExplanationCategory, RegExp][] = [
  ["exchange_outage", /\b(outage|offline|went down|was down|were down|is down|exchange down|halt(?:ed)?|suspend(?:ed)?|delist(?:ed)?|api (?:errors?|issues?|was down|outage)|websocket|degraded|unreachable|not responding|frozen)\b/gi],
  ["market_move", /\b(crash(?:ed)?|dump(?:ed)?|sell-?off|plunge[sd]?|fell|falling|drop(?:ped)?|tanked|liquidations?|cascade|volatil(?:e|ity)|wick|panic|market[- ]wide|market moved?|whole market)\b/gi],
  ["maintenance", /\b(maintenance|rebalanc(?:e|ed|ing)|upgrad(?:e|ed|ing)|migrat(?:e|ed|ion|ing)|scheduled|planned|restart(?:ed)?|deploy(?:ed|ment)?)\b/gi],
  ["mistake", /\b(mistake|our fault|my fault|bug|misconfig(?:ured|uration)?|wrong (?:config|setting|parameter)s?|fat[- ]finger(?:ed)?|forgot|human error|oversight|we messed up|turned off by accident|crash(?:ed)? (?:our|the) bot|bot (?:crashed|stopped|died))\b/gi],
];

/** Hours as written: "10:00", "10", "10am", "2 pm". Returns 0-23 or null. */
function hourOf(raw: string): number | null {
  const m = raw.trim().toLowerCase().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/);
  if (!m) return null;
  let h = Number(m[1]);
  if (m[3] === "pm" && h < 12) h += 12;
  if (m[3] === "am" && h === 12) h = 0;
  return h >= 0 && h <= 24 ? h : null;
}

const HOUR = String.raw`(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)`;
const RANGE = new RegExp(String.raw`(?:from|between)?\s*${HOUR}\s*(?:-|–|—|to|and|until|till)\s*${HOUR}`, "i");
const SINGLE = new RegExp(String.raw`\b(?:at|around|about)\s+${HOUR}`, "i");

/** The hours a statement names, both inclusive. A range "10:00 to 14:00" ends at the hour before 14:00, as the ledger writes it. */
export function hoursIn(text: string): { fromHour: number; toHour: number } | null {
  const r = text.match(RANGE);
  if (r) {
    const a = hourOf(r[1]);
    const b = hourOf(r[2]);
    // Two plain numbers with nothing to say they are hours ("2 to 3 percent") aren't read as hours.
    const hourish = /[:]|am|pm|utc|hour|o'clock/i.test(r[0]) || /\butc\b|\bhours?\b/i.test(text);
    if (a !== null && b !== null && hourish && b > a) return { fromHour: Math.min(a, 23), toHour: Math.min(b - 1, 23) };
  }
  const s = text.match(SINGLE);
  if (s) {
    const a = hourOf(s[1]);
    if (a !== null && a < 24 && /[:]|am|pm|utc/i.test(s[0] + text)) return { fromHour: a, toHour: a };
  }
  return null;
}

const POOL_WORDS = /\b(pool|lp|liquidity position|pumpswap|meteora|amm|position)\b/i;

/** The breach a statement is about: the venue it names, else the hours it names, else the longest breach. */
function pickBreach(text: string, breaches: Breach[], hours: { fromHour: number; toHour: number } | null): Breach | undefined {
  if (!breaches.length) return undefined;
  const lower = text.toLowerCase();
  const byVenue = breaches.filter((b) => (b.venueName && lower.includes(b.venueName.toLowerCase())) || lower.includes(b.venue.toLowerCase())
    || (b.component === "pool" && POOL_WORDS.test(text)));
  const pool = byVenue.length ? byVenue : breaches;
  const overlapping = hours ? pool.filter((b) => b.fromHour <= hours.toHour && b.toHour >= hours.fromHour) : [];
  const from = overlapping.length ? overlapping : pool;
  return [...from].sort((a, b) => b.hours - a.hours || a.fromHour - b.fromHour)[0];
}

/** Suggests a reason, a breach and hours for a statement. With nothing to go on it suggests "other" over the longest breach. */
export function readExplanation(statement: string, breaches: Breach[]): ExplanationReading {
  const text = statement.slice(0, 2000);
  const scores = new Map<ExplanationCategory, string[]>();
  for (const [cat, re] of WORDS) {
    const found = [...text.matchAll(re)].map((m) => m[0].toLowerCase());
    if (found.length) scores.set(cat, found);
  }
  // The maker's own mistake outranks a reason it names alongside it ("our bot crashed when the market fell").
  // An exchange's maintenance is an outage of the exchange, not the maker's maintenance.
  if (scores.has("maintenance") && scores.has("exchange_outage")) scores.delete("maintenance");
  if (scores.has("maintenance") && /\b(exchange|binance|okx|bybit|kucoin|gate|mexc|coinbase|kraken)\b[^.]{0,40}\bmaintenance\b|\bmaintenance\b[^.]{0,30}\b(by|at|on) the exchange\b/i.test(text)) {
    scores.set("exchange_outage", [...(scores.get("exchange_outage") ?? []), "exchange maintenance"]);
    scores.delete("maintenance");
  }
  const order: ExplanationCategory[] = ["mistake", "exchange_outage", "maintenance", "market_move"];
  let category: ExplanationCategory = "other";
  let best = 0;
  for (const cat of order) {
    const n = scores.get(cat)?.length ?? 0;
    if (n > best || (cat === "mistake" && n > 0)) { category = cat; best = n; if (cat === "mistake") break; }
  }
  const hours = hoursIn(text);
  const breach = pickBreach(text, breaches, hours);
  const fromHour = hours ? (breach ? Math.max(hours.fromHour, 0) : hours.fromHour) : breach?.fromHour ?? 0;
  const toHour = hours ? hours.toHour : breach?.toHour ?? 23;
  return {
    category,
    breachId: breach?.id,
    fromHour, toHour,
    venue: breach && breach.component !== "pool" ? breach.venue : undefined,
    matched: [...new Set(scores.get(category) ?? [])],
    source: "keywords",
  };
}

/**
 * Keeps a reading inside the day: a breach that exists, hours 0-23 in order, a known reason. Anything that doesn't fit
 * is replaced by what the keyword reader says. Used on what a model answers before the form shows it.
 */
export function fitReading(r: Partial<ExplanationReading>, breaches: Breach[], fallback: ExplanationReading): ExplanationReading {
  const cats = Object.keys(CATEGORY_MEANING) as ExplanationCategory[];
  const category = r.category && cats.includes(r.category) ? r.category : fallback.category;
  const breach = breaches.find((b) => b.id === r.breachId) ?? breaches.find((b) => b.id === fallback.breachId);
  const okHour = (h: unknown): h is number => typeof h === "number" && Number.isInteger(h) && h >= 0 && h <= 23;
  let fromHour = okHour(r.fromHour) ? r.fromHour : fallback.fromHour;
  let toHour = okHour(r.toHour) ? r.toHour : fallback.toHour;
  if (toHour < fromHour) [fromHour, toHour] = [toHour, fromHour];
  const venue = breach && breach.component !== "pool" ? breach.venue : undefined;
  return { category, breachId: breach?.id, fromHour, toHour, venue, matched: r.matched ?? [], source: r.source ?? fallback.source };
}
