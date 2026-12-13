import Link from "next/link";
import type { Metadata } from "next";
import { Seal } from "@/components/Seal";
import { Microprint } from "@/components/Microprint";
import { SiteHeader } from "@/components/SiteHeader";
import { SiteFooter } from "@/components/SiteFooter";
import { getPreview, sealHours, fmtDay, pct, usd } from "@/lib/data";
import { plural } from "@/lib/ledger";

export const metadata: Metadata = {
  title: "For market makers · Earnest",
  description: "How Earnest pays market makers every day, what it excuses, what it holds, and how to answer a breach call.",
};

export default async function Makers() {
  const pv = await getPreview();
  const c = pv.contract;
  const closed = pv.days.filter((d) => d.judgment.status !== "open");
  const makerCall = pv.calls.find((x) => x.kind === "maker")!;
  const paid = closed.reduce((s, d) => s + d.judgment.payUsd, 0);
  const owed = closed.reduce((s, d) => s + d.judgment.dailyFeeUsd, 0);

  return (
    <>
      <div style={{ borderBottom: "1px solid var(--rule)" }}><Microprint /></div>
      <SiteHeader />
      <main>
        <section className="wrap" style={{ paddingTop: "clamp(28px, 4vw, 56px)", display: "grid", gridTemplateColumns: "minmax(0, 1.2fr) minmax(0, 0.8fr)", gap: "clamp(24px, 4vw, 64px)", alignItems: "end" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: 26 }}>
            <span className="marker">For market makers</span>
            <h1 className="display" style={{ fontSize: "clamp(48px, 6.6vw, 104px)" }}>Paid every day, for the work you can show.</h1>
            <p className="lede">
              A team that pays through Earnest is not paying less. It is paying against readings neither side controls. If your desk
              keeps the book you signed up for, you are paid daily instead of at month end, and every hour you delivered stays on
              a record you can point to.
            </p>
          </div>
          <div className="cert"><div className="cert-in" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <span className="small">On the sample contract, {plural(closed.length, "closed day")}</span>
            <span className="figure" style={{ fontSize: "clamp(40px, 5vw, 64px)" }}>{pct(owed ? paid / owed : 1)}</span>
            <span>of the fee was earned by {c.maker.name}, {usd(paid)} of {usd(owed)}.</span>
            <span className="small">This is generated data, so nothing was paid on chain. A live contract is paid at 00:00 UTC, after each day closes.</span>
          </div></div>
        </section>

        <section className="wrap section">
          <div className="section-head">
            <h2 className="h2">What counts in your favour.</h2>
            <p className="lede">The rules are written so a good desk never loses money to something it couldn&rsquo;t control.</p>
          </div>
          <div className="three">
            {[
              ["Market-wide drops", `If SOL or BTC falls ${c.rules.marketCrashPct}% or more within an hour, every miss in that hour is excused. Nobody holds a book through that.`],
              ["Exchange outages", `When CoinGecko marks a ticker stale, or last fetched it from the exchange more than ${c.rules.staleMinutes} minutes before our reading, the exchange is treated as down and the miss is excused, up to two hours a day on one exchange. A quiet book that simply hasn't traded isn't an outage. Past two hours a stale ticker is held for the founder, since a pair nobody quotes can look stale too; you can explain it.`],
              ["Gaps in our own recording", "If Earnest records nothing in an hour, the hour counts in your favour. A gap on our side is never held against you, though a day with readings in under half its hours waits for the founder before anything is paid."],
              ["Maintenance you announce", `${c.rules.graceHoursPerMonth} grace hours a month for rebalancing or upgrades. Claim them on the breach call and they are taken off the month's allowance.`],
              ["Short dips", "One bad reading doesn't fail an hour. An hour is met when at least half of its readings that weren't excused met the term."],
              ["Two-hour rule", "A single missed hour is never a breach. A breach starts at two missed hours in a row on the same term and venue, and only then does the day's Calls page offer a call."],
            ].map(([t, b]) => (
              <div key={t} style={{ borderTop: "1px solid var(--rule-strong)", paddingTop: 18, display: "flex", flexDirection: "column", gap: 10 }}>
                <h3 className="h3">{t}</h3>
                <p className="small" style={{ margin: 0, fontSize: 16 }}>{b}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="wrap section">
          <div className="section-head">
            <h2 className="h2">What doesn&rsquo;t count.</h2>
            <p className="lede">Three things are caught every time, because they are the reason teams stopped trusting monthly reports.</p>
          </div>
          <table className="plain">
            <thead><tr><th style={{ width: "26%" }}>Pattern</th><th>How Earnest sees it</th><th style={{ width: "26%" }}>Effect</th></tr></thead>
            <tbody>
              <tr><td>Depth only for the snapshot</td><td>Readings come every 2 to 9 minutes at random. For depth and pool terms, Earnest compares how often the term is met within {c.rules.edgeMinutes} minutes of the hour with the rest of the hour.</td><td>When the near-the-hour rate is 35 points or more higher, the readings that met near the hour stop counting for that term and venue that day</td></tr>
              <tr><td>Someone else&rsquo;s liquidity</td><td>Pool liquidity is rebuilt from every add and remove made by the wallets you listed in the contract, not from the pool&rsquo;s total.</td><td>Only your own position counts</td></tr>
              <tr><td>Selling loaned tokens</td><td>Your wallets&rsquo; trades in the token are read every half hour. On a contract that lends you tokens they are netted against the daily allowance.</td><td>The whole day is held until the founder decides</td></tr>
            </tbody>
          </table>
        </section>

        <section className="wrap section">
          <div className="two" style={{ alignItems: "start" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 18, position: "sticky", top: 24 }}>
              <span className="marker">The breach call</span>
              <h2 className="h2">The call starts from the day&rsquo;s numbers.</h2>
              <p className="lede">
                After two missed hours the agent sends you and the founder a notice on its own, with the venue, the hours and a link to the day, on the
                contract&rsquo;s Notices page and its feeds (and a Discord or Slack webhook where one is set). The day&rsquo;s Calls page then offers an ElevenLabs voice call, started from the browser. The agent says it is an AI, reads you the venue, the hours and the readings, and asks what happened.
              </p>
              <dl className="kv" style={{ marginTop: 6 }}>
                <dt>Exchange outage</dt><dd>Excuses each breach hour in which the exchange&rsquo;s ticker was stale in at least half the readings, when the day&rsquo;s stale hours stay within two. A missing ticker or a longer stale stretch goes to the founder. Not a pool shortfall</dd>
                <dt>Market move</dt><dd>Excuses the breach hours SOL or BTC fell hard in. The token&rsquo;s own fall covers a depth or pool hour only as far as the fall itself</dd>
                <dt>Maintenance</dt><dd>Accepted while grace hours remain this month</dd>
                <dt>Anything else</dt><dd>Written down for the founder, who can still release the money</dd>
              </dl>
              <p className="small" style={{ margin: 0 }}>Your words go on the day&rsquo;s statement exactly as you said them, next to the check that was run on them.</p>
            </div>
            <div className="cert"><div className="cert-in" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
              <span className="small">{fmtDay(makerCall.day)}, sample contract</span>
              <div className="transcript">
                {makerCall.transcript.map((t, i) => (
                  <p key={i} className={t.role} style={{ margin: 0 }}>
                    <span className="who">{t.role === "agent" ? "Earnest" : "Maker"}</span>{t.text}
                  </p>
                ))}
              </div>
              {makerCall.outcome && <p className="small" style={{ margin: 0, borderTop: "1px solid var(--rule)", paddingTop: 14 }}>{makerCall.outcome}</p>}
            </div></div>
          </div>
        </section>

        <section className="wrap section">
          <div className="section-head">
            <h2 className="h2">A record that works for you next time.</h2>
            <p className="lede">Every paid day carries a seal drawn from its evidence and a hash on chain. Send a prospective client the link and let them check it.</p>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 24 }}>
            {closed.map((d) => (
              <Link key={d.judgment.day} href={`/app/contracts/${c.id}/${d.judgment.day}`} style={{ textDecoration: "none", display: "flex", flexDirection: "column", gap: 10 }}>
                <Seal hours={sealHours(d.judgment.cells)} hash={d.sha256} size={180} reveal={false} label={`Seal for ${fmtDay(d.judgment.day)}`} />
                <span style={{ fontWeight: 540 }}>{fmtDay(d.judgment.day, { day: "numeric", month: "long" })}</span>
                <span className="small num">{pct(d.judgment.score)} earned</span>
              </Link>
            ))}
          </div>
        </section>

        <section className="wrap section">
          <div className="two" style={{ alignItems: "start" }}>
            <h2 className="h2">What you need to start.</h2>
            <ol style={{ margin: 0, paddingLeft: 22, display: "flex", flexDirection: "column", gap: 14, fontSize: 17 }}>
              <li>The wallets that add and remove your liquidity in the team&rsquo;s pools. Only these count as yours.</li>
              <li>A Solana wallet for daily USDC payouts.</li>
              <li>Someone on your desk who can take a short voice call in the browser when the team opens one after a breach.</li>
              <li>The terms you already agreed with the team: spread, depth, pool size, loan allowance. Earnest only checks what you signed.</li>
            </ol>
          </div>
        </section>

        <section className="wrap section" style={{ textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 26 }}>
          <h2 className="display" style={{ fontSize: "clamp(40px, 5vw, 76px)", maxWidth: "13em" }}>Let the readings make your case.</h2>
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", justifyContent: "center" }}>
            <Link href="/app" className="btn btn-ink">See the sample contract</Link>
            <Link href="/docs#judgment" className="btn btn-line">Read the rules in full</Link>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
