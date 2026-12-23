import { Suspense } from "react";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import type { Contract } from "@earnest/core";
import { Seal } from "@/components/Seal";
import { Microprint } from "@/components/Microprint";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { LedgerGrid } from "@/components/LedgerGrid";
import { Statement } from "@/components/Statement";
import { LiveNow } from "@/components/LiveNow";
import { CoinGeckoCredit } from "@/components/CoinGeckoCredit";
import { getPreview, getView, sealHours, sharedFor, fmtDay, pct, usd, type DayView } from "@/lib/data";
import { ledgerRows, plural } from "@/lib/ledger";

/** The day the page opens with: the first live day paid on Solana. */
const LIVE_DAY = { id: "EAR-0005", day: "2026-12-12" };

/** That day as paid, or null where the store doesn't have it (a local copy, the CI build): the sample opens the page there. */
async function liveDay(): Promise<{ c: Contract; d: DayView } | null> {
  try {
    // A paid day is shown as it was paid, so an hour-old copy of it is as good as a new one.
    return await sharedFor(3600, `landing-day/${LIVE_DAY.id}/${LIVE_DAY.day}`, async () => {
      const v = await getView(LIVE_DAY.id);
      const d = v?.source === "live" ? v.days.find((x) => x.judgment.day === LIVE_DAY.day && x.judgment.status === "settled" && x.signature) : undefined;
      return v && d ? { c: v.contract, d } : null;
    });
  } catch (e) {
    unstable_rethrow(e);
    return null;
  }
}

/** Missed hours as runs: "23:00" or "13:00–19:00". */
function missedWords(d: DayView): string | null {
  const h = [...new Set(d.judgment.cells.filter((x) => x.status === "missed").map((x) => x.hour))].sort((a, b) => a - b);
  if (!h.length) return null;
  const at = (n: number) => `${String(n % 24).padStart(2, "0")}:00`;
  const runs: string[] = [];
  for (let i = 0; i < h.length; i++) {
    let k = i;
    while (k + 1 < h.length && h[k + 1] === h[k] + 1) k++;
    runs.push(k === i ? at(h[i]) : `${at(h[i])}–${at(h[k] + 1)}`);
    i = k;
  }
  return runs.join(", ");
}

/** Rendered for each visit, since it says how long ago the last reading was. What it reads from the store is kept: see sharedFor. */
export default async function Home() {
  await connection();
  const [pv, live] = await Promise.all([getPreview(), liveDay()]);
  const c = pv.contract;
  const settled = pv.days.filter((d) => d.judgment.status !== "open");
  const feature = pv.days.find((d) => d.judgment.day === "2026-12-11")!;
  // What opens the page: the live paid day when there is one, else the sample's 11 December.
  const hc = live?.c ?? c;
  const hd = live?.d ?? feature;
  const hj = hd.judgment;
  const missed = missedWords(hd);
  const txUrl = live?.d.signature ? `https://explorer.solana.com/tx/${live.d.signature}${hc.escrow.network === "devnet" ? "?cluster=devnet" : ""}` : null;
  const venues = [...hc.venues.cex.map((v) => v.exchangeName), ...hc.venues.pools.map((p) => p.name ?? p.dex)].join(" and ");
  const excusedDay = pv.days.find((d) => d.judgment.day === "2026-12-09")!;
  const gamingDay = pv.days.find((d) => d.judgment.day === "2026-12-10")!;
  const fj = feature.judgment;
  const makerCall = pv.calls.find((x) => x.kind === "maker")!;
  const founderCall = pv.calls.find((x) => x.kind === "founder")!;
  const rows = ledgerRows(c, fj);
  const totalPaid = settled.reduce((s, d) => s + d.judgment.payUsd, 0);
  const totalHeld = settled.reduce((s, d) => s + d.judgment.heldUsd, 0);

  return (
    <>
      <div style={{ borderBottom: "1px solid var(--rule)" }}><Microprint /></div>
      <SiteHeader />
      <main>
        {/* ── Hero ─────────────────────────────────────────── */}
        <section className="wrap hero">
          <div style={{ display: "flex", flexDirection: "column", gap: 30 }}>
            <h1 className="display hero-title">Market making, paid on proof.</h1>
            <p className="lede">
              Earnest holds a token team&rsquo;s market-maker fee in escrow on Solana. It measures spread, ±2% depth and the
              maker&rsquo;s own pool liquidity at random moments all day, and releases each day&rsquo;s pay only for the hours the
              liquidity was really there.
            </p>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              <Link href="/app/new" className="btn btn-ink">Set up a contract</Link>
              <Link href="#statement" className="btn btn-line">{live ? `Read the ${fmtDay(hj.day, { day: "numeric", month: "long" })} statement` : "Read a daily statement"}</Link>
            </div>
            <dl className="kv" style={{ marginTop: 8, maxWidth: 460, gridTemplateColumns: "auto 1fr" }}>
              <dt>Measured</dt><dd>Every 2 to 9 minutes, at times no one can predict</dd>
              <dt>Judged</dt><dd>Hour by hour, against the terms both sides signed</dd>
              <dt>Paid</dt><dd>Daily, in USDC, with a sha256 of the evidence on chain</dd>
            </dl>
          </div>
          <figure style={{ margin: 0, display: "flex", flexDirection: "column", gap: 18, alignItems: "center" }}>
            <div className="seal-stage" style={{ width: "100%", maxWidth: 640 }}>
              <Seal hours={sealHours(hj.cells)} hash={hd.sha256} size={640} animate label={`Seal for ${hc.id}, ${fmtDay(hj.day)}: ${pct(hj.score)} of the day earned`} />
              <div className="seal-center">
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
                  <span className="small condensed" style={{ color: "var(--ink-2)" }}>{fmtDay(hj.day, { day: "numeric", month: "short" })}</span>
                  <span className="figure" style={{ fontSize: "clamp(26px, 3.2vw, 40px)" }}>{pct(hj.score)}</span>
                  <span className="small condensed">{live ? "paid" : "earned"}</span>
                </div>
              </div>
            </div>
            <figcaption className="small" style={{ maxWidth: 520, textAlign: "center" }}>
              {live ? (
                <>
                  {fmtDay(hj.day)}, {hc.id}: {hc.token.name} ({hc.token.symbol}) on {venues}, a live contract{hc.standin ? " with a stand-in token" : ""}, paid on
                  Solana {hc.escrow.network === "devnet" ? "devnet" : "mainnet"}. {usd(hj.payUsd)} went to the maker and {usd(hj.heldUsd)} stayed in escrow.{" "}
                </>
              ) : <>{fmtDay(hj.day)}, sample contract. </>}
              Each of the 24 sectors is one hour, read clockwise from midnight UTC.{" "}
              {missed ? <>The magenta break is {missed} UTC, when the maker fell short. </> : null}Every
              day&rsquo;s pattern is drawn from that day&rsquo;s evidence hash, so no two seals match.
              {txUrl && (
                <>
                  {" "}
                  <a className="link" href={txUrl} target="_blank" rel="noreferrer">See the payment on Solana</a>
                </>
              )}
            </figcaption>
          </figure>
        </section>

        {/* ── Data credit ──────────────────────────────────── */}
        <section className="wrap cg-strip" aria-label="Data source">
          <CoinGeckoCredit />
        </section>

        {/* ── Live now ─────────────────────────────────────── */}
        <Suspense fallback={null}><LiveNow /></Suspense>

        {/* ── Problem ──────────────────────────────────────── */}
        <section className="wrap section">
          <div className="section-head">
            <h2 className="h2">A retainer is paid up front. Whether the liquidity showed up is checked never.</h2>
            <p className="lede">
              Small token teams pay market makers a monthly fee and lend them tokens. The report that comes back is written by
              the maker. Depth can appear for the hourly screenshot and vanish in between, and loaned tokens can be sold into
              the very book they were meant to support.
            </p>
          </div>
          <div className="three">
            {[
              { k: "March 2025", t: "Binance offboarded the market maker for Movement's MOVE token after it sold a large block of tokens right after listing, and froze its proceeds.", s: "Reported by The Block and others" },
              { k: "June 2025", t: "The founder of Gotbit, a market maker, was sentenced in the US over wash trading for crypto clients.", s: "US Department of Justice" },
              { k: "Every month", t: "Most retainers are paid against a spreadsheet the maker sends. The team has no way to sample the book itself at odd hours.", s: "How these contracts work today" },
            ].map((x) => (
              <div key={x.k} style={{ borderTop: "1px solid var(--rule-strong)", paddingTop: 18, display: "flex", flexDirection: "column", gap: 10 }}>
                <span className="figure" style={{ fontSize: 26 }}>{x.k}</span>
                <p style={{ margin: 0 }}>{x.t}</p>
                <span className="small">{x.s}</span>
              </div>
            ))}
          </div>
        </section>

        {/* ── How it works ─────────────────────────────────── */}
        <section id="how" className="wrap section">
          <div className="section-head">
            <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              <span className="marker">How it works</span>
              <h2 className="h2">Five steps, every day, without anyone asking.</h2>
            </div>
            <p className="lede">The terms are fixed when the contract opens. After that the agent reads, judges, calls when something is off, and settles.</p>
          </div>
          <ol className="steps" style={{ listStyle: "none", padding: 0, margin: 0 }}>
            <li className="step">
              <span className="step-n">1</span>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <h3 className="h3">The team funds the escrow</h3>
                <p className="small" style={{ fontSize: 16 }}>The month&rsquo;s fee goes into a vault the agent controls. The contract&rsquo;s terms are hashed and written on chain, so neither side can change them quietly later.</p>
              </div>
              <div className="specimen">
                <dl className="kv">
                  <dt>Fee</dt><dd className="num">{usd(c.term.monthlyFeeUsd, 0)} a month, {usd(fj.dailyFeeUsd)} a day</dd>
                  <dt>Spread</dt><dd>{c.venues.cex.map((v) => `${v.exchangeName} under ${v.maxSpreadPct}%`).join(", ")}</dd>
                  <dt>Depth</dt><dd>{c.venues.cex.map((v) => `${v.exchangeName} ${usd(v.minDepthUsd, 0)}`).join(", ")} within ±2%</dd>
                  <dt>Pool</dt><dd>{c.venues.pools.map((p) => `${usd(p.minMakerLiquidityUsd, 0)} of the maker's own liquidity in ${p.name}`).join(", ")}</dd>
                </dl>
              </div>
            </li>
            <li className="step">
              <span className="step-n">2</span>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <h3 className="h3">It reads the market at random moments</h3>
                <p className="small" style={{ fontSize: 16 }}>Every 2 to 9 minutes, never on a schedule. Order book depth and spread come from CoinGecko&rsquo;s exchange tickers. The maker&rsquo;s pool position is rebuilt from every add and remove their wallets made.</p>
              </div>
              <div className="specimen">
                <table className="plain" style={{ fontSize: 13.5 }}>
                  <thead><tr><th>Time</th><th>Venue</th><th>Reading</th></tr></thead>
                  <tbody>
                    <tr><td className="num">14:06:41</td><td>Gate</td><td className="num">depth $11,840 against $25,000</td></tr>
                    <tr><td className="num">14:09:12</td><td>PumpSwap</td><td className="num">maker holds $41,200 of $150,000</td></tr>
                    <tr><td className="num">14:16:58</td><td>MEXC</td><td className="num">spread 0.84%, under 1.2%</td></tr>
                  </tbody>
                </table>
              </div>
            </li>
            <li className="step">
              <span className="step-n">3</span>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <h3 className="h3">It judges each hour, fairly</h3>
                <p className="small" style={{ fontSize: 16 }}>An hour is met when most readings in it met the term. A market-wide crash or an exchange outage is excused, with the reason written down. Liquidity that only appears near the top of the hour does not count.</p>
              </div>
              <div className="specimen" style={{ padding: "18px 18px 8px" }}>
                <LedgerGrid rows={rows.filter((r) => r.label.startsWith("±2%")).slice(0, 1).concat(rows.filter((r) => r.label.startsWith("Maker")).slice(0, 1))} compact />
              </div>
            </li>
            <li className="step">
              <span className="step-n">4</span>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <h3 className="h3">It calls, before it holds money back</h3>
                <p className="small" style={{ fontSize: 16 }}>When a term is missed for two hours or more, the day gets a call with the maker, run by an ElevenLabs voice agent and started from the browser. The answer is checked against the data and can change the payment. Holding back more than the share the founder agreed to takes the founder&rsquo;s yes, on a second call.</p>
              </div>
              <div className="specimen transcript">
                {makerCall.transcript.slice(0, 4).map((t, i) => (
                  <p key={i} className={t.role} style={{ margin: 0 }}>
                    <span className="who">{t.role === "agent" ? "Earnest" : "Maker"}</span>{t.text}
                  </p>
                ))}
              </div>
            </li>
            <li className="step">
              <span className="step-n">5</span>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <h3 className="h3">It settles, and signs its work</h3>
                <p className="small" style={{ fontSize: 16 }}>The earned share goes to the maker in USDC. The rest stays in escrow, where the founder can still release it. A memo in the same transaction carries the sha256 of every reading and ruling behind the payment.</p>
              </div>
              <div className="specimen" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <span className="code" style={{ fontSize: 13.5 }}>{hd.memo}</span>
                <span className="small">
                  {live ? <>On {hc.id}, {usd(hj.payUsd)} paid to the maker and {usd(hj.heldUsd)} held, in the transaction that carries this memo.</>
                    : <>In the sample, {usd(hj.payUsd)} earned by the maker and {usd(hj.heldUsd)} held.</>}
                </span>
              </div>
            </li>
          </ol>
        </section>

        {/* ── The statement ────────────────────────────────── */}
        <section id="statement" className="wrap section">
          <div className="section-head">
            <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              <span className="marker">The daily statement</span>
              <h2 className="h2">One page a day that both sides can check.</h2>
            </div>
            {live ? (
              <p className="lede">
                This is the statement for {fmtDay(hj.day)} on {hc.id}, a live contract, as it was paid on Solana. Point at any hour to see
                the reading behind it, then check the evidence hash against the memo in the payment transaction.
              </p>
            ) : (
              <p className="lede">This is the statement for {fmtDay(hj.day)} on the sample contract. Point at any hour to see the reading behind it, then hash the evidence yourself.</p>
            )}
          </div>
          <Statement c={hc} d={hd} />
          {live && (
            <p className="small" style={{ marginTop: 18 }}>
              For breaches, a maker&rsquo;s explanation and the founder&rsquo;s ruling, read{" "}
              <Link className="link" href={`/app/contracts/${c.id}/${fj.day}`}>the sample contract&rsquo;s {fmtDay(fj.day, { day: "numeric", month: "long" })} statement</Link>, built from generated data.
            </p>
          )}
        </section>

        {/* ── Rulings ──────────────────────────────────────── */}
        <section className="wrap section">
          <div className="section-head">
            <h2 className="h2">Strict about the maker&rsquo;s work. Fair about the market.</h2>
            <p className="lede">The same rules run every day. Two days from the sample contract show both sides of them.</p>
          </div>
          <div className="two">
            {[
              { d: excusedDay, title: "Excused", body: "SOL fell more than 5% in an hour, and later Gate stopped updating. Nobody can quote through either, so those hours were set aside and the maker was paid in full." },
              { d: gamingDay, title: "Held", body: "MEXC depth was there near the top of each hour and missing in between. Random readings caught it. The founder agreed to hold the unearned share." },
            ].map(({ d, title, body }) => (
              <div key={d.judgment.day} className="cert">
                <div className="cert-in" style={{ display: "grid", gridTemplateColumns: "minmax(0, 150px) 1fr", gap: 24, alignItems: "center" }}>
                  <Seal hours={sealHours(d.judgment.cells)} hash={d.sha256} size={150} reveal={false} label={`Seal for ${fmtDay(d.judgment.day)}`} />
                  <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                    <span className="small">{fmtDay(d.judgment.day)}</span>
                    <span className="h3" style={{ color: title === "Held" ? "var(--stamp)" : "var(--ink)" }}>{title}: {pct(d.judgment.score)} earned</span>
                    <p className="small" style={{ margin: 0, fontSize: 15.5 }}>{body}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* ── Calls ────────────────────────────────────────── */}
        <section className="wrap section">
          <div className="section-head">
            <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              <span className="marker">Voice</span>
              <h2 className="h2">It asks before it judges, and asks again before it holds.</h2>
            </div>
            <p className="lede">Both calls say up front that they come from an AI. Every word is kept with the day&rsquo;s statement.</p>
          </div>
          <div className="two">
            {[{ call: makerCall, who: "Maker", title: "The maker explains a breach" }, { call: founderCall, who: "Founder", title: "The founder decides on a hold" }].map(({ call, who, title }) => (
              <div key={call.id} style={{ display: "flex", flexDirection: "column", gap: 14, borderTop: "1px solid var(--rule-strong)", paddingTop: 18 }}>
                <div className="h3">{title}</div>
                <div className="transcript">
                  {call.transcript.map((t, i) => (
                    <p key={i} className={t.role} style={{ margin: 0 }}>
                      <span className="who">{t.role === "agent" ? "Earnest" : who}</span>{t.text}
                    </p>
                  ))}
                </div>
                {call.outcome && <p className="small" style={{ margin: 0 }}>{call.outcome}</p>}
              </div>
            ))}
          </div>
        </section>

        {/* ── For makers ───────────────────────────────────── */}
        <section className="wrap section">
          <div className="two" style={{ alignItems: "start" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              <span className="marker">For market makers</span>
              <h2 className="h2">Good desks get paid faster, and can prove why.</h2>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <p className="lede">Earnest pays every day instead of at month end, excuses what was out of your hands, and gives you a public record of the hours you delivered. That record is worth more in your next pitch than any deck.</p>
              <Link href="/makers" className="link" style={{ fontWeight: 540, display: "inline-flex", alignItems: "center", minHeight: 44, alignSelf: "flex-start" }}>What makers see and how disputes work</Link>
            </div>
          </div>
        </section>

        {/* ── Sources ──────────────────────────────────────── */}
        <section className="wrap section">
          <div className="section-head">
            <h2 className="h2">What it reads, and what it writes.</h2>
            <p className="lede">Reads come from mainnet. During the hackathon, every write goes to Solana devnet.</p>
          </div>
          <table className="plain">
            <thead><tr><th style={{ width: "28%" }}>Source</th><th>What Earnest uses it for</th></tr></thead>
            <tbody>
              <tr><td>CoinGecko exchange tickers with depth</td><td>Spread, cost to move the price 2% each way, staleness and anomaly flags for each exchange</td></tr>
              <tr><td>CoinGecko onchain liquidity events</td><td>Every add and remove on PumpSwap and Meteora DAMM v2 pools, with the wallet that made it, to rebuild the maker&rsquo;s own position</td></tr>
              <tr><td>CoinGecko onchain wallet trades</td><td>Sales of loaned tokens from the maker&rsquo;s wallets, against the daily allowance</td></tr>
              <tr><td>CoinGecko pools and markets</td><td>Pool reserves and prices, and SOL and BTC moves to tell a crash from a failure</td></tr>
              <tr><td>Solana</td><td>USDC escrow, daily transfer to the maker, memo with the evidence hash</td></tr>
              <tr><td>ElevenLabs Agents</td><td>The breach call to the maker and the approval call to the founder</td></tr>
            </tbody>
          </table>
        </section>

        {/* ── Comparison ───────────────────────────────────── */}
        <section className="wrap section">
          <div className="section-head">
            <h2 className="h2">Where it sits next to the tools you know.</h2>
            <p className="lede">Others watch makers or guard against dumping. Earnest is the one that pays them.</p>
          </div>
          <table className="plain">
            <thead><tr><th style={{ width: "28%" }} /><th>What it does</th><th>Earnest&rsquo;s difference</th></tr></thead>
            <tbody>
              <tr><td>Covenant</td><td>Built at Crypto World&rsquo;s Fair to stop loaned tokens from being dumped</td><td>Loan sales are one check of several. Earnest pays for spread, depth and pool liquidity delivered, every day</td></tr>
              <tr><td>Tokenomist market-maker depth leaderboard</td><td>Ranks makers by the depth they show across tokens</td><td>Analytics only. Earnest holds the fee and releases it against one contract&rsquo;s own terms</td></tr>
              <tr><td>The maker&rsquo;s own report</td><td>A monthly spreadsheet, written by the party being paid</td><td>Readings at random times, from a third party, hashed and on chain</td></tr>
            </tbody>
          </table>
        </section>

        {/* ── Ledger so far ────────────────────────────────── */}
        <section className="wrap section">
          <div className="section-head">
            <h2 className="h2">Five days on the sample contract.</h2>
            <p className="lede">{usd(totalPaid)} paid and {usd(totalHeld)} held across {plural(settled.length, "closed day")}. The sample data ends at 15:40 UTC on {fmtDay(pv.days[pv.days.length - 1].judgment.day, { day: "numeric", month: "long" })}, so that day stays open.</p>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 24 }}>
            {pv.days.map((d) => (
              <Link key={d.judgment.day} href={`/app/contracts/${c.id}/${d.judgment.day}`} style={{ textDecoration: "none", display: "flex", flexDirection: "column", gap: 10 }}>
                <Seal hours={sealHours(d.judgment.cells)} hash={d.sha256} size={200} reveal={false} label={`Seal for ${fmtDay(d.judgment.day)}`} />
                <span style={{ fontWeight: 540 }}>{fmtDay(d.judgment.day, { day: "numeric", month: "long" })}</span>
                <span className="small num">{d.judgment.status === "open" ? "Left open where the sample ends" : `${pct(d.judgment.score)} earned, ${usd(d.judgment.payUsd)} paid`}</span>
              </Link>
            ))}
          </div>
        </section>

        {/* ── FAQ ──────────────────────────────────────────── */}
        <section className="wrap section">
          <div className="two" style={{ alignItems: "start" }}>
            <h2 className="h2">Questions teams ask first.</h2>
            <div>
              {[
                ["Can the maker game the readings?", "Readings come at random times between 2 and 9 minutes apart, and the agent compares the met rate near the top of each hour with the rest. Liquidity that only appears for snapshots is found and does not count."],
                ["What if the whole market crashes?", "If SOL or BTC falls past the contract's limit within an hour, that hour is excused. The same goes for an exchange whose data stops updating. The maker is never charged for what nobody could quote through."],
                ["Who decides when money is held back?", "The rules decide up to the share the founder set when the contract opened. Anything more needs the founder's yes on a call. Held money stays in escrow and can be released later."],
                ["How does it know which liquidity is the maker's?", "The contract lists the maker's wallets. Earnest rebuilds their position from every add and remove those wallets made in the pool, so other people's liquidity does not count for them."],
                ["Is real money moving?", "Not yet. During the Long Tail hackathon, Earnest reads mainnet data and settles in devnet USDC."],
              ].map(([q, a]) => (
                <details key={q} className="faq">
                  <summary>{q}</summary>
                  <p>{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* ── Closing ──────────────────────────────────────── */}
        <section className="wrap section" style={{ textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 26 }}>
          <h2 className="display" style={{ fontSize: "clamp(44px, 6vw, 92px)", maxWidth: 12 + "em" }}>Pay for the hours that happened.</h2>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", justifyContent: "center" }}>
            <Link href="/app/new" className="btn btn-ink">Set up a contract</Link>
            <Link href="/app/contracts/EAR-0001" className="btn btn-line">See the sample contract</Link>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
