import type {
  Breach, CexVenueKpi, Component, ComponentScore, Contract, Day, DayJudgment, Finding, FounderDecision,
  HourCell, HourStatus, MakerExplanation, PoolKpi, Sample, WalletTrade,
} from "./types";
import { dailyFeeUsd } from "./fees";
import { hourOf, median, minuteOf, round2 } from "./util";

/** One measurement of one KPI at one venue, in one sample. */
interface Point {
  t: string;
  hour: number;
  minute: number;
  component: Component;
  venue: string;
  value: number | null;
  threshold: number;
  status: HourStatus;
  reason?: string;
  crash: boolean;
  outage: boolean;
  anomaly: boolean;
  /** CoinGecko answered but the venue's ticker wasn't in the answer: nothing could be seen. */
  unseen?: boolean;
}

export interface JudgeInput {
  contract: Contract;
  day: Day;
  samples: Sample[];
  trades?: WalletTrade[];
  explanations?: MakerExplanation[];
  founder?: FounderDecision;
  /** Grace hours already used earlier in the same calendar month. */
  graceUsedBefore?: number;
  now?: string;
}

export const COMPONENT_LABEL: Record<Component, string> = {
  spread: "Spread",
  depth: "±2% depth",
  pool: "Maker liquidity in pool",
};

export function venueName(c: Pick<Contract, "venues">, component: Component, venue: string): string {
  if (component === "pool") {
    const p = c.venues.pools.find((x) => x.address === venue);
    return p?.name ?? `${p?.dex ?? "Pool"} ${venue.slice(0, 4)}…${venue.slice(-4)}`;
  }
  return c.venues.cex.find((x) => x.exchangeId === venue)?.exchangeName ?? venue;
}

function isCrash(c: Contract, s: Sample): boolean {
  const lim = -Math.abs(c.rules.marketCrashPct);
  const { solChange1hPct: sol, btcChange1hPct: btc } = s.market;
  return (sol !== null && sol <= lim) || (btc !== null && btc <= lim);
}

/**
 * A thin book can go an hour without a trade while the exchange runs fine, so trade age isn't an outage.
 * The signs are CoinGecko's own: the ticker marked stale, or not fetched from the exchange for too long.
 */
function looksDown(c: Contract, s: Sample, r: Sample["cex"][number]): boolean {
  const fetchAgeMin = r.lastFetchAt ? (Date.parse(s.t) - Date.parse(r.lastFetchAt)) / 60000 : 0;
  return r.isStale || fetchAgeMin > c.rules.staleMinutes;
}

/** Why an hour is excused when CoinGecko showed the venue down. */
export const STALE_EXCUSE = "Exchange looked down: CoinGecko marked the ticker stale";
/** Why a stale hour past the allowance is held: a pair nobody quotes can look stale too. */
export const STALE_HELD = "Ticker stale for longer than an outage is taken on trust, so the founder decides";
/**
 * Hours a day in which a stale ticker on one venue is excused as an exchange outage without asking anyone.
 * Past that, a stale ticker is also what a thinly traded pair looks like when the maker stops quoting, so the
 * hours are held and the day goes to the founder, the same as a ticker missing from CoinGecko's answer.
 */
export const STALE_GRACE_HOURS = 2;

/** Why an hour with readings but no ticker for the venue is held: nobody could see the maker's book. */
export const NO_TICKER = "No ticker for this venue in CoinGecko's answer, so the liquidity couldn't be seen";

function cexPoints(c: Contract, s: Sample, k: CexVenueKpi, crash: boolean): Point[] {
  const r = s.cex.find((x) => x.exchangeId === k.exchangeId);
  const base = { t: s.t, hour: hourOf(s.t), minute: minuteOf(s.t), venue: k.exchangeId, crash, anomaly: !!r?.isAnomaly };
  const threshold = (component: Component) => component === "spread" ? k.maxSpreadPct : k.minDepthUsd;
  // Nothing recorded for the venue at all is Earnest's own gap (the venue wasn't read), so it counts for the maker.
  if (!r) {
    return (["spread", "depth"] as Component[]).map((component) => ({
      ...base, component, value: null, threshold: threshold(component),
      status: "nodata" as HourStatus, reason: "Earnest didn't read this venue in this sample", outage: false,
    }));
  }
  // CoinGecko answered, but without this venue's ticker. A desk that stops quoting, or a pair that gets delisted,
  // looks exactly like this, so it is not paid as if it were met. A market-wide crash still excuses it.
  if (!r.found) {
    return (["spread", "depth"] as Component[]).map((component) => ({
      ...base, component, value: null, threshold: threshold(component), outage: false, unseen: true,
      ...(crash ? { status: "excused" as HourStatus, reason: "Market-wide drop in this hour" } : { status: "missed" as HourStatus, reason: NO_TICKER }),
    }));
  }
  const outage = looksDown(c, s, r);
  const depth = r.depthUpUsd !== null && r.depthDownUsd !== null ? Math.min(r.depthUpUsd, r.depthDownUsd) : null;
  const spreadOk = r.spreadPct !== null && r.spreadPct <= k.maxSpreadPct && !r.isAnomaly;
  const depthOk = depth !== null && depth >= k.minDepthUsd;
  const judge = (ok: boolean): { status: HourStatus; reason?: string } => {
    if (ok) return { status: "met" };
    if (crash) return { status: "excused", reason: "Market-wide drop in this hour" };
    if (outage) return { status: "excused", reason: STALE_EXCUSE };
    return { status: "missed" };
  };
  return [
    { ...base, component: "spread", value: r.spreadPct, threshold: k.maxSpreadPct, outage, ...judge(spreadOk),
      ...(r.isAnomaly && !outage ? { reason: "CoinGecko flagged this ticker as anomalous" } : {}) },
    { ...base, component: "depth", value: depth, threshold: k.minDepthUsd, outage, ...judge(depthOk) },
  ];
}

function poolPoint(c: Contract, s: Sample, k: PoolKpi, crash: boolean): Point {
  const r = s.pools.find((x) => x.address === k.address);
  const base = { t: s.t, hour: hourOf(s.t), minute: minuteOf(s.t), component: "pool" as Component, venue: k.address,
    threshold: k.minMakerLiquidityUsd, crash, outage: false, anomaly: false };
  if (!r || r.makerLiquidityUsd === null) return { ...base, value: null, status: "nodata", reason: "No pool reading" };
  const ok = r.makerLiquidityUsd >= k.minMakerLiquidityUsd;
  if (ok) return { ...base, value: r.makerLiquidityUsd, status: "met" };
  if (crash) return { ...base, value: r.makerLiquidityUsd, status: "excused", reason: "Market-wide drop lowered the value of the maker's position" };
  return { ...base, value: r.makerLiquidityUsd, status: "missed" };
}

const key = (component: Component, venue: string) => `${component}|${venue}`;

/**
 * Below this share of the day's contract hours with readings, Earnest doesn't trust its own record enough
 * to pay on it: the day waits for the founder. Gaps above it count in the maker's favour.
 */
export const MIN_COVERAGE = 0.5;

export function judgeDay(input: JudgeInput): DayJudgment {
  const { contract: c, day } = input;
  const samples = input.samples.filter((s) => s.t.slice(0, 10) === day).sort((a, b) => a.t.localeCompare(b.t));
  const findings: Finding[] = [];
  const fee = dailyFeeUsd(c);

  // 1. Points
  let points: Point[] = [];
  const crashHours = new Set<number>();
  for (const s of samples) {
    const crash = isCrash(c, s);
    if (crash) crashHours.add(hourOf(s.t));
    for (const k of c.venues.cex) points.push(...cexPoints(c, s, k, crash));
    for (const k of c.venues.pools) points.push(poolPoint(c, s, k, crash));
  }

  // 2. Snapshot gaming: liquidity that shows up mostly near the top of the hour.
  const edge = c.rules.edgeMinutes;
  const nearEdge = (m: number) => m < edge || m >= 60 - edge;
  const series = new Map<string, Point[]>();
  for (const p of points) {
    const k = key(p.component, p.venue);
    if (!series.has(k)) series.set(k, []);
    series.get(k)!.push(p);
  }
  for (const [k, pts] of series) {
    const [component, venue] = k.split("|") as [Component, string];
    if (component === "spread") continue;
    const judged = pts.filter((p) => (p.status === "met" || p.status === "missed") && !p.unseen);
    const a = judged.filter((p) => nearEdge(p.minute));
    const b = judged.filter((p) => !nearEdge(p.minute));
    if (a.length < 4 || b.length < 8) continue;
    const ra = a.filter((p) => p.status === "met").length / a.length;
    const rb = b.filter((p) => p.status === "met").length / b.length;
    if (ra - rb >= 0.35) {
      for (const p of a) if (p.status === "met") { p.status = "missed"; p.reason = "Met only near the top of the hour"; }
      findings.push({
        kind: "snapshot_gaming", severity: "serious", venue,
        title: `${COMPONENT_LABEL[component]} on ${venueName(c, component, venue)} appears mostly on the hour`,
        detail: `Met in ${Math.round(ra * 100)}% of samples within ${edge} minutes of the hour, but only ${Math.round(rb * 100)}% at other times. Earnest samples at random times, so liquidity timed for hourly snapshots does not count.`,
        evidence: { nearHourMetRate: round2(ra), otherMetRate: round2(rb), nearHourSamples: a.length, otherSamples: b.length },
      });
    }
  }

  // 3. Hour cells
  const sampledHours = new Set(samples.map((s) => hourOf(s.t)));
  const nowIso = input.now ?? new Date().toISOString();
  const isFuture = (h: number) => `${day}T${String(h).padStart(2, "0")}:00:00Z` > nowIso;
  // Hours that ended before the contract was signed aren't part of it: not judged, not counted either way.
  const beforeOpen = (h: number) => `${day}T${String(h).padStart(2, "0")}:59:59.999Z` < c.createdAt;
  const cells: HourCell[] = [];
  const venuesByComponent: [Component, string][] = [
    ...c.venues.cex.flatMap((k) => [["spread", k.exchangeId], ["depth", k.exchangeId]] as [Component, string][]),
    ...c.venues.pools.map((k) => ["pool", k.address] as [Component, string]),
  ];
  for (const [component, venue] of venuesByComponent) {
    const pts = series.get(key(component, venue)) ?? [];
    const threshold = component === "pool"
      ? c.venues.pools.find((p) => p.address === venue)!.minMakerLiquidityUsd
      : component === "spread"
        ? c.venues.cex.find((x) => x.exchangeId === venue)!.maxSpreadPct
        : c.venues.cex.find((x) => x.exchangeId === venue)!.minDepthUsd;
    for (let hour = 0; hour < 24; hour++) {
      const hp = pts.filter((p) => p.hour === hour);
      const values = hp.map((p) => p.value).filter((v): v is number => v !== null);
      const value = median(values);
      if (isFuture(hour)) {
        cells.push({ hour, component, venue, status: "nodata", samples: 0, metSamples: 0, value: null, threshold, reason: "Hour not reached yet" });
        continue;
      }
      if (beforeOpen(hour) && !hp.length) {
        cells.push({ hour, component, venue, status: "nodata", samples: 0, metSamples: 0, value: null, threshold, reason: "Before the contract opened" });
        continue;
      }
      if (!sampledHours.has(hour)) {
        cells.push({ hour, component, venue, status: "nodata", samples: 0, metSamples: 0, value: null, threshold, reason: "Earnest recorded no samples this hour" });
        continue;
      }
      const met = hp.filter((p) => p.status === "met").length;
      const missed = hp.filter((p) => p.status === "missed").length;
      const excused = hp.filter((p) => p.status === "excused");
      let status: HourStatus;
      let reason: string | undefined;
      if (met + missed === 0) {
        status = excused.length ? "excused" : "nodata";
        reason = excused[0]?.reason ?? hp[0]?.reason;
      } else if (met / (met + missed) >= 0.5) {
        status = "met";
      } else {
        status = "missed";
        const unseen = hp.filter((p) => p.unseen && p.status === "missed").length;
        reason = unseen * 2 >= hp.length ? NO_TICKER : hp.find((p) => p.status === "missed" && p.reason && !p.unseen)?.reason;
      }
      cells.push({ hour, component, venue, status, samples: hp.length, metSamples: met, value, threshold, reason });
    }
  }

  // A stale ticker excuses an hour only up to STALE_GRACE_HOURS a day on one venue. Past that, every stale hour
  // that would have missed is held, and the day waits for the founder.
  const staleHeld = new Map<string, number[]>();
  for (const k of c.venues.cex) {
    const stale = cells.filter((x) => x.venue === k.exchangeId && x.status === "excused" && x.reason === STALE_EXCUSE);
    const hours = [...new Set(stale.map((x) => x.hour))].sort((a, b) => a - b);
    if (hours.length <= STALE_GRACE_HOURS) continue;
    for (const x of stale) { x.status = "missed"; x.reason = STALE_HELD; }
    staleHeld.set(k.exchangeId, hours);
  }

  // Findings about conditions outside the maker's control.
  if (crashHours.size) {
    const hrs = [...crashHours].sort((a, b) => a - b);
    findings.push({
      kind: "market_crash", severity: "info", hours: hrs,
      title: `Market-wide drop in ${hrs.length} hour${hrs.length > 1 ? "s" : ""}`,
      detail: `SOL or BTC fell ${c.rules.marketCrashPct}% or more within an hour. Misses in those hours are excused: no maker holds a book through a crash like that.`,
    });
  }
  // The token's own fall is not excused: only SOL or BTC falling counts as a market-wide drop.
  // It is shown so the founder and the maker can see that a pool position lost value on price, not because it was pulled.
  const tokenFell = samples.filter((s) => s.market.tokenChange1hPct !== null && s.market.tokenChange1hPct <= -Math.abs(c.rules.marketCrashPct));
  if (tokenFell.length) {
    const hrs = [...new Set(tokenFell.map((s) => hourOf(s.t)))].sort((a, b) => a - b);
    const worst = Math.min(...tokenFell.map((s) => s.market.tokenChange1hPct as number));
    findings.push({
      kind: "token_move", severity: "info", hours: hrs,
      title: `${c.token.symbol} itself fell ${round1(Math.abs(worst))}% within an hour`,
      detail: `Its own drop isn't excused under these terms: only SOL or BTC falling ${c.rules.marketCrashPct}% or more counts as a market-wide drop. It does lower the dollar value of a pool position, so a pool miss in ${hrs.length > 1 ? "these hours" : "this hour"} may come from the price rather than from liquidity being pulled.`,
      evidence: { worstChangePct: round1(worst), limitPct: c.rules.marketCrashPct },
    });
  }
  for (const k of c.venues.cex) {
    const held = staleHeld.get(k.exchangeId);
    if (held) findings.push({
      kind: "stale_ticker", severity: "serious", venue: k.exchangeId, hours: held,
      title: `${k.exchangeName} ticker stale with the terms missed in ${held.length} hours`,
      detail: `CoinGecko marked ${k.exchangeName}'s ${c.token.symbol} ticker stale, or hadn't fetched it for over ${c.rules.staleMinutes} minutes, in ${hrs(held)} UTC, and the terms weren't met. Up to ${STALE_GRACE_HOURS} such hours a day are excused as an exchange outage. Longer than that, a stale ticker is also what a thinly traded pair looks like when nobody is quoting it, so those hours aren't paid as met and the day waits for the founder. The maker can explain them.`,
      evidence: { hours: held.length, graceHours: STALE_GRACE_HOURS },
    });
    const hrsDown = [...new Set(points.filter((p) => p.venue === k.exchangeId && p.outage).map((p) => p.hour))].filter((h) => !held?.includes(h)).sort((a, b) => a - b);
    if (hrsDown.length) findings.push({
      kind: "exchange_outage", severity: "info", venue: k.exchangeId, hours: hrsDown,
      title: `${k.exchangeName} looked down in ${hrsDown.length} hour${hrsDown.length > 1 ? "s" : ""}`,
      detail: `CoinGecko marked the ticker stale, or hadn't fetched it from the exchange for over ${c.rules.staleMinutes} minutes. The maker can't be blamed for an exchange outage.`,
    });
    const anomalies = points.filter((p) => p.venue === k.exchangeId && p.anomaly && p.component === "spread").length;
    if (anomalies) findings.push({
      kind: "anomalous_ticker", severity: "warn", venue: k.exchangeId,
      title: `${anomalies} anomalous readings on ${k.exchangeName}`,
      detail: "CoinGecko flagged the ticker as anomalous, so a tight spread in those samples does not count toward the KPI.",
    });
  }
  const now = nowIso;
  const dayOver = now >= `${day}T23:59:59Z` || now.slice(0, 10) > day;
  // Coverage: of the contract's hours that have ended, how many Earnest has readings for.
  const ended = Array.from({ length: 24 }, (_, h) => h)
    .filter((h) => (dayOver || `${day}T${String(h).padStart(2, "0")}:59:59Z` < now) && !(beforeOpen(h) && !sampledHours.has(h)));
  const offline = ended.filter((h) => !sampledHours.has(h));
  const coverage = { hours: ended.length, recorded: ended.length - offline.length };
  const thin = dayOver && coverage.hours > 0 && coverage.recorded / coverage.hours < MIN_COVERAGE;
  if (offline.length) findings.push({
    kind: "agent_offline", severity: thin ? "warn" : "info", hours: offline,
    title: `Earnest recorded nothing in ${offline.length} of the day's ${coverage.hours} contract hour${coverage.hours > 1 ? "s" : ""}`,
    detail: thin
      ? `Readings cover less than ${Math.round(MIN_COVERAGE * 100)}% of the day, too little to judge it on its own. Unrecorded hours still aren't held against the maker, but the day waits for the founder before anything is paid.`
      : "These hours count in the maker's favour. A gap in Earnest's own recording is never held against them.",
  });

  // 4. Breaches: two or more consecutive missed hours on one KPI and venue.
  const breaches: Breach[] = [];
  for (const [component, venue] of venuesByComponent) {
    const row = cells.filter((x) => x.component === component && x.venue === venue).sort((a, b) => a.hour - b.hour);
    let start = -1;
    for (let h = 0; h <= 24; h++) {
      const missed = h < 24 && row[h]?.status === "missed";
      if (missed && start < 0) start = h;
      if (!missed && start >= 0) {
        if (h - start >= 2) {
          const run = row.slice(start, h);
          const vals = run.map((x) => x.value).filter((v): v is number => v !== null);
          const worst = vals.length ? (component === "spread" ? Math.max(...vals) : Math.min(...vals)) : null;
          breaches.push({
            id: `${c.id}:${day}:${component}:${venue}:${start}`, contractId: c.id, day, component, venue,
            venueName: venueName(c, component, venue), fromHour: start, toHour: h - 1, hours: h - start,
            worstValue: worst, threshold: run[0].threshold,
          });
        }
        start = -1;
      }
    }
  }
  for (const b of breaches) findings.push({
    kind: "breach", severity: "warn", venue: b.venue, hours: range(b.fromHour, b.toHour),
    title: `${COMPONENT_LABEL[b.component]} on ${b.venueName} missed for ${b.hours} hours`,
    detail: `${hh(b.fromHour)}–${hh(b.toHour + 1)} UTC. ${describeWorst(b)}`,
  });

  // 5. Maker explanations, checked against the data before they change anything.
  // An explanation reaches only the breach it was given for, and only the hours of that breach the maker
  // named. Inside that window every hour is judged on its own readings, so one stale ticker or one short
  // dip can't be stretched over hours where nothing happened.
  const explanations = (input.explanations ?? []).filter((e) => e.day === day);
  let graceUsed = 0;
  const graceBefore = input.graceUsedBefore ?? 0;
  const samplesIn = (h: number) => samples.filter((s) => hourOf(s.t) === h);
  const half = -Math.abs(c.rules.marketCrashPct) / 2;
  for (const e of explanations) {
    const named = breaches.find((b) => b.id === e.breachId);
    const targets = named ? [named]
      : breaches.filter((b) => (!e.venue || b.venue === e.venue) && b.fromHour <= e.toHour && b.toHour >= e.fromHour);
    const window = targets.flatMap((b) => cells.filter((x) => x.component === b.component && x.venue === b.venue && x.status === "missed"
      && x.hour >= Math.max(b.fromHour, e.fromHour) && x.hour <= Math.min(b.toHour, e.toHour)));
    const windowHours = [...new Set(window.map((x) => x.hour))].sort((a, b) => a - b);
    const excused: HourCell[] = [];
    let accepted = false;
    let why = "";
    if (!window.length) {
      why = !targets.length
        ? "There is no breach in those hours for it to explain."
        : `It names no hour of the breach (${targets.map((b) => `${hh(b.fromHour)}–${hh(b.toHour + 1)}`).join(", ")} UTC), so there is nothing for it to excuse.`;
    } else if (e.category === "exchange_outage") {
      // An hour is excused only when the exchange looked down in at least half of that hour's readings,
      // the same bar an hour has to clear to count as met. Down means a ticker CoinGecko marked stale or hadn't
      // fetched for too long. A ticker missing from the answer is not proof of an outage: it is also what a
      // desk that stopped quoting looks like, so it stays with the founder.
      const down = (venue: string, h: number) => {
        const hs = samplesIn(h);
        const n = hs.filter((s) => { const r = s.cex.find((x) => x.exchangeId === venue); return !!r && r.found && looksDown(c, s, r); }).length;
        return { n, share: hs.length ? n / hs.length : 0 };
      };
      let signs = 0;
      const fresh: number[] = [];
      const pool = window.filter((x) => x.component === "pool");
      const heldStale = window.filter((y) => y.reason === STALE_HELD);
      for (const x of window.filter((y) => y.component !== "pool" && y.reason !== STALE_HELD)) {
        const d = down(x.venue, x.hour);
        signs += d.n;
        if (d.share >= 0.5) excused.push(x); else fresh.push(x.hour);
      }
      accepted = excused.length > 0;
      const poolNote = (pool.length ? " An exchange outage doesn't move liquidity in an onchain pool, so the pool hours stay missed." : "")
        + (heldStale.length && (accepted || heldStale.length < window.length - pool.length)
          ? ` The ticker was stale for more than ${STALE_GRACE_HOURS} hours, which a pair nobody quotes looks like too, so ${hrs([...new Set(heldStale.map((x) => x.hour))])} UTC stay with the founder.` : "");
      why = accepted
        ? `CoinGecko shows the venue down in at least half the readings of ${hrs(excused.map((x) => x.hour))} UTC (${signs} stale readings), so ${excused.length > 1 ? "those hours are" : "that hour is"} excused.`
          + (fresh.length ? ` In ${hrs(fresh)} UTC most readings were fresh, so ${fresh.length > 1 ? "they stay" : "it stays"} missed.` : "") + poolNote
        : pool.length === window.length
          ? "An exchange outage doesn't move liquidity in an onchain pool, so it can't excuse a pool shortfall."
          : signs
            ? `CoinGecko marked the ticker stale in only ${signs} reading${signs > 1 ? "s" : ""}, short of half of any missed hour, so the outage claim doesn't cover the breach.${poolNote}`
            : heldStale.length
              ? `CoinGecko marked the ticker stale for more than ${STALE_GRACE_HOURS} hours. That long, a stale ticker is also what a pair nobody is quoting looks like, so it isn't proof of an outage. The founder decides these hours.${pool.length ? " An exchange outage doesn't move liquidity in an onchain pool, so the pool hours stay missed." : ""}`
            : window.some((x) => x.reason === NO_TICKER)
              ? `CoinGecko never marked the ticker stale in that window: it was missing from the answer. A missing ticker is also what a desk that stopped quoting looks like, so it isn't proof of an outage. The founder decides these hours.${poolNote}`
              : `CoinGecko showed the exchange trading normally in that window, with fresh tickers, so the outage claim isn't supported.${poolNote}`;
    } else if (e.category === "market_move") {
      // A fall short of a crash lowers what a USD-valued book or position is worth, by about the size of the fall.
      // So it excuses a depth or pool hour no further short than the biggest fall that hour, of SOL, BTC or the
      // token itself. It never excuses a wide spread: only a full crash does, and that is excused on its own.
      const wide: number[] = [];
      const token: number[] = [];
      const calm: number[] = [];
      const deep = { wide: [] as number[], token: [] as number[], worstWide: 0, worstToken: 0 };
      const spread: number[] = [];
      for (const x of window) {
        const hs = samplesIn(x.hour);
        const wideFall = Math.min(0, ...hs.flatMap((s) => [s.market.solChange1hPct ?? 0, s.market.btcChange1hPct ?? 0]));
        const tokenFall = Math.min(0, ...hs.map((s) => s.market.tokenChange1hPct ?? 0));
        const fall = Math.min(wideFall, tokenFall);
        if (fall > half) { calm.push(x.hour); continue; }
        if (x.component === "spread") { spread.push(x.hour); continue; }
        if (x.value !== null && x.value >= x.threshold * (1 + fall / 100)) {
          (wideFall <= tokenFall ? wide : token).push(x.hour);
          excused.push(x);
        } else if (wideFall <= tokenFall) {
          deep.wide.push(x.hour); deep.worstWide = Math.min(deep.worstWide, wideFall);
        } else {
          deep.token.push(x.hour); deep.worstToken = Math.min(deep.worstToken, tokenFall);
        }
      }
      accepted = excused.length > 0;
      const sym = c.token.symbol;
      const parts: string[] = [];
      if (wide.length) parts.push(`SOL or BTC fell at least ${Math.abs(half)}% within an hour in ${hrs(wide)} UTC, and the shortfall was no bigger than that fall. A falling market lowers the dollar value of a book or a position.`);
      if (token.length) parts.push(`${sym} itself fell at least ${Math.abs(half)}% within an hour in ${hrs(token)} UTC, while SOL and BTC held steady, and the shortfall was no bigger than that fall. A fall in the token lowers the dollar value of a position.`);
      const tooLittle = (h: number[], who: string, fell: number) => `In ${hrs(h)} UTC ${who} fell ${round1(Math.abs(fell))}% at most, too little to explain ${h.length > 1 ? "readings" : "a reading"} that far short, so ${h.length > 1 ? "those hours stay" : "it stays"} missed.`;
      if (deep.wide.length) parts.push(tooLittle(deep.wide, "SOL or BTC", deep.worstWide));
      if (deep.token.length) parts.push(tooLittle(deep.token, sym, deep.worstToken));
      if (spread.length) parts.push(`A move short of the ${c.rules.marketCrashPct}% crash limit doesn't widen a market maker's spread, so ${hrs(spread)} UTC ${spread.length > 1 ? "stay" : "stays"} missed.`);
      if (calm.length) parts.push(accepted || deep.wide.length || deep.token.length || spread.length
        ? `In ${hrs(calm)} UTC the market was calm, so ${calm.length > 1 ? "those hours stay" : "it stays"} missed.`
        : "The wider market was calm in that window, so a market move doesn't explain the gap.");
      why = parts.join(" ");
    } else if (e.category === "maintenance") {
      const left = c.rules.graceHoursPerMonth - graceBefore - graceUsed;
      accepted = windowHours.length <= left;
      why = accepted
        ? `Counted against the contract's maintenance allowance: ${windowHours.length} of ${left} remaining grace hours this month.`
        : `The contract allows ${c.rules.graceHoursPerMonth} grace hours a month and only ${Math.max(0, left)} remain, fewer than the ${windowHours.length} hours claimed.`;
      if (accepted) { graceUsed += windowHours.length; excused.push(...window); }
    } else {
      accepted = false;
      why = "The contract has no clause that excuses this. The founder can still choose to release the money.";
    }
    for (const x of excused) { x.status = "excused"; x.reason = `Maker's explanation checked out: ${e.statement}`; }
    findings.push({
      kind: accepted ? "explanation_accepted" : "explanation_rejected",
      severity: accepted ? "info" : "warn",
      hours: windowHours.length ? windowHours : range(e.fromHour, e.toHour),
      title: accepted ? "Maker's explanation accepted" : "Maker's explanation not supported",
      detail: `“${e.statement}” ${why}`,
      evidence: {
        category: e.category, callId: e.callId, explanationId: e.id,
        ...(accepted ? { excusedHours: [...new Set(excused.map((x) => x.hour))].sort((a, b) => a - b) } : {}),
      },
    });
  }

  // Hours whose ticker was missing from CoinGecko's answer and that no explanation covered. They are held,
  // and the day goes to the founder: nobody could see the book, so nobody should pay for it unasked.
  let unseenHours = 0;
  for (const k of c.venues.cex) {
    const hours = [...new Set(cells.filter((x) => x.venue === k.exchangeId && x.status === "missed" && x.reason === NO_TICKER).map((x) => x.hour))].sort((a, b) => a - b);
    if (!hours.length) continue;
    unseenHours += hours.length;
    findings.push({
      kind: "missing_ticker", severity: "serious", venue: k.exchangeId, hours,
      title: `No ${k.exchangeName} ticker in ${hours.length} hour${hours.length > 1 ? "s" : ""}`,
      detail: `CoinGecko answered, but ${k.exchangeName}'s ${c.token.symbol} ticker wasn't in at least half of the readings of ${hrs(hours)} UTC, so its spread and depth couldn't be seen. A desk that stops quoting or a pair that is delisted looks like this, so those hours aren't paid as met, and the day waits for the founder. The maker can explain them.`,
      evidence: { hours: hours.length },
    });
  }

  // 6. Loaned tokens sold into the market.
  let loanBreach = false;
  if (c.loan) {
    const t = (input.trades ?? []).filter((x) => x.t.slice(0, 10) === day);
    const sold = t.filter((x) => x.side === "sell").reduce((a, x) => a + x.tokenAmount, 0);
    const bought = t.filter((x) => x.side === "buy").reduce((a, x) => a + x.tokenAmount, 0);
    const net = sold - bought;
    if (net > c.loan.maxNetSellPerDay) {
      loanBreach = true;
      findings.push({
        kind: "loan_sale", severity: "serious",
        title: `Maker wallets sold ${fmtNum(net)} ${c.token.symbol} net`,
        detail: `The contract allows ${fmtNum(c.loan.maxNetSellPerDay)} a day from the ${fmtNum(c.loan.amount)} lent. Selling loaned tokens is dumping, not market making, so the whole day is held until the founder decides.`,
        evidence: { sold, bought, net, trades: t.filter((x) => x.side === "sell").slice(0, 20).map((x) => x.txHash) },
      });
    }
  }

  // Without a loan nothing the maker trades changes the pay, but it is on record and worth showing.
  if (!c.loan) {
    const t = (input.trades ?? []).filter((x) => x.t.slice(0, 10) === day);
    if (t.length) {
      const sold = t.filter((x) => x.side === "sell").reduce((a, x) => a + x.tokenAmount, 0);
      const bought = t.filter((x) => x.side === "buy").reduce((a, x) => a + x.tokenAmount, 0);
      findings.push({
        kind: "maker_trades", severity: "info",
        title: `Maker wallets sold ${fmtTokens(sold)} ${c.token.symbol} and bought ${fmtTokens(bought)}`,
        detail: "Recorded from CoinGecko's wallet trades. This contract lends no tokens, so trading doesn't change the pay.",
        evidence: { sold, bought, trades: t.length },
      });
    }
  }

  // 7. Scores
  const weights = c.weights;
  const components: ComponentScore[] = [];
  for (const component of ["spread", "depth", "pool"] as Component[]) {
    const cs = cells.filter((x) => x.component === component && !isFuture(x.hour) && !(beforeOpen(x.hour) && !x.samples));
    if (!cs.length) continue;
    const met = cs.filter((x) => x.status === "met").length;
    const missed = cs.filter((x) => x.status === "missed").length;
    const excused = cs.filter((x) => x.status === "excused" || x.status === "nodata").length;
    const total = met + missed + excused;
    components.push({ component, weight: weights[component], met, missed, excused, score: total ? (met + excused) / total : 1 });
  }
  const wsum = components.reduce((a, x) => a + x.weight, 0) || 1;
  let score = components.reduce((a, x) => a + x.weight * x.score, 0) / wsum;
  if (loanBreach) score = 0;
  score = Math.round(score * 10000) / 10000;

  const proposedPay = round2(fee * score);
  const heldShare = fee ? (fee - proposedPay) / fee : 0;
  const needsFounder = loanBreach || thin || unseenHours > 0 || staleHeld.size > 0 || heldShare > c.rules.founderApprovalHoldPct / 100;
  const founder = input.founder && input.founder.day === day ? input.founder : undefined;
  let payUsd = proposedPay;
  if (founder) {
    if (founder.choice === "release_full") payUsd = fee;
    else if (founder.choice === "release_pct") payUsd = round2(fee * Math.min(100, Math.max(0, founder.releasePct ?? 0)) / 100);
    findings.push({
      kind: "founder_decision", severity: "info",
      title: founder.choice === "approve_hold" ? `${c.team.founderName} approved the hold`
        : founder.choice === "release_full" ? `${c.team.founderName} released the full day`
        : `${c.team.founderName} released ${founder.releasePct}%`,
      detail: founder.signer ? `${founder.statement} Signed by wallet ${founder.signer.slice(0, 4)}…${founder.signer.slice(-4)}.` : founder.statement,
      evidence: { callId: founder.callId },
    });
  }
  const status = !dayOver ? "open" : needsFounder && !founder ? "awaiting_founder" : "ready";
  const sources = new Set(samples.map((s) => s.source));

  return {
    contractId: c.id, day, dailyFeeUsd: fee, cells, components, findings, breaches, explanations,
    founder, score, payUsd, heldUsd: round2(fee - payUsd), status, needsFounder, graceHoursUsed: graceUsed,
    sampleCount: samples.length, coverage,
    source: sources.size > 1 ? "mixed" : sources.has("preview") ? "preview" : "live",
  };
}

/** A token amount for a headline: 12.3k, 4.1k, 640. */
function fmtTokens(n: number): string {
  const trim = (x: number) => x.toFixed(1).replace(/\.0$/, "");
  return n >= 1_000_000 ? `${trim(n / 1_000_000)}M` : n >= 1000 ? `${trim(n / 1000)}k` : Math.round(n).toLocaleString("en-US");
}
const round1 = (n: number) => Math.round(n * 10) / 10;
/** Hours as runs: [10, 11, 12, 15] is "10:00–13:00, 15:00–16:00". */
function hrs(hours: number[]): string {
  const h = [...new Set(hours)].sort((a, b) => a - b);
  const runs: string[] = [];
  for (let i = 0; i < h.length; i++) {
    let j = i;
    while (j + 1 < h.length && h[j + 1] === h[j] + 1) j++;
    runs.push(`${hh(h[i])}–${hh(h[j] + 1)}`);
    i = j;
  }
  return runs.join(", ");
}
const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
export const hh = (h: number) => `${String(h % 24).padStart(2, "0")}:00`;
export function fmtNum(n: number): string {
  return Math.abs(n) >= 1_000_000 ? `${(n / 1_000_000).toFixed(2)}M` : Math.abs(n) >= 10_000 ? `${Math.round(n / 1000)}k` : n.toLocaleString("en-US", { maximumFractionDigits: 0 });
}
export function fmtUsd(n: number, digits = 0): string {
  return n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: digits, minimumFractionDigits: digits });
}
function describeWorst(b: Breach): string {
  if (b.worstValue === null) return "No readings in the window.";
  if (b.component === "spread") return `Spread reached ${b.worstValue.toFixed(2)}% against a ${b.threshold}% limit.`;
  return `Lowest reading ${fmtUsd(b.worstValue)} against ${fmtUsd(b.threshold)} contracted.`;
}
