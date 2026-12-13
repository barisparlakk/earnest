import Link from "next/link";
import { Seal } from "../Seal";
import { LedgerGrid } from "../LedgerGrid";
import { CoinGeckoCredit } from "../CoinGeckoCredit";
import { AppHeader } from "./AppHeader";
import { AgentStatus } from "./AgentStatus";
import { ContractTitle } from "./ContractTitle";
import { Custody } from "./Custody";
import { fmtDay, fmtTime, pct, sealHours, usd, type View } from "@/lib/data";
import { ledgerRows, plural, recordedWords, tidyFinding, waitingNotice } from "@/lib/ledger";
import { canWrite } from "@/lib/write";

function Swatch({ s }: { s: "met" | "missed" | "excused" | "nodata" }) {
  return <span className="hcell howto-swatch" data-s={s} aria-hidden="true" />;
}

export function Overview({ v }: { v: View }) {
  const c = v.contract;
  const today = v.days[v.days.length - 1];
  // A retired contract has no open day: its last day is shown as the last one, not as today. The sample's data
  // stops at 15:40 UTC on its last day, which stays open but isn't today either.
  const sample = v.source === "preview";
  const live = today?.judgment.status === "open" && !sample;
  const closed = v.days.filter((d) => d.judgment.status !== "open");
  const waiting = v.days.filter((d) => d.judgment.status === "awaiting_founder");
  const base = `/app/contracts/${c.id}`;
  const recent = [...v.days].reverse().flatMap((d) =>
    d.judgment.findings.filter((f) => f.kind !== "founder_decision" && (f.severity !== "info" || f.kind === "market_crash" || f.kind === "exchange_outage" || f.kind === "token_move")).map((f) => ({ f: tidyFinding(f, c), day: d.judgment.day })),
  ).slice(0, 6);
  const writable = canWrite(v);
  const paidWord = v.source === "preview" ? "Paid in the preview" : "Paid to the maker";
  return (
    <>
      <AppHeader contractId={c.id} sample={v.source === "preview"} standin={!!v.contract.standin} tab="overview" />
      <main className="wrap" style={{ paddingBottom: 80 }}>
        <ContractTitle c={c} />

        {waiting.length > 0 && (
          <div style={{ border: "1px solid var(--stamp)", background: "var(--stamp-wash)", padding: "14px 18px", marginBottom: 28, display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap", alignItems: "center" }}>
            <span>{sample ? `${fmtDay(waiting[0].judgment.day)} holds back more than the founder allowed. The founder decides before it settles.` : waitingNotice(waiting[waiting.length - 1].judgment)}</span>
            <Link className="link" style={{ display: "inline-flex", alignItems: "center", minHeight: 44 }} href={`${base}/calls`}>{writable ? "Call the founder" : "Open the Calls page"}</Link>
          </div>
        )}

        <div className="stat-tiles">
          {[
            { k: paidWord, v: usd(v.totals.paidUsd), sub: `${plural(v.totals.settledDays, "day")} settled` },
            { k: "Held in escrow", v: usd(v.totals.heldUsd), sub: "Founder can still release it", stamp: v.totals.heldUsd > 0 },
            sample
              ? { k: "Earned on its last day", v: usd(v.totals.earnedOpenUsd), sub: today ? `of ${usd(today.judgment.dailyFeeUsd)}, up to 15:40 UTC where the data ends` : "" }
              : live || !c.retired
              ? { k: "Earned today so far", v: usd(v.totals.earnedOpenUsd), sub: today ? `of ${usd(today.judgment.dailyFeeUsd)}, at the rate so far` : "" }
              : { k: "Retired", v: fmtDay(c.retired.from, { day: "numeric", month: "short" }), sub: "No readings or pay after this" },
            { k: "Readings", v: v.readings.toLocaleString("en-US"), sub: v.lastReadingAt ? `Last at ${fmtTime(v.lastReadingAt)}` : "Waiting for the first one" },
          ].map((x) => (
            <div key={x.k} className="stat">
              <div className="small">{x.k}</div>
              <div className="figure num" style={{ fontSize: 34, margin: "6px 0 4px", color: x.stamp ? "var(--stamp)" : undefined }}>{x.v}</div>
              <div className="small">{x.sub}</div>
            </div>
          ))}
        </div>
        <AgentStatus v={v} />
        {!sample && <p className="small" style={{ margin: "14px 0 0" }}>Escrow: <Custody c={c} /> <Link className="link" href={`${base}/payouts`}>Payouts</Link></p>}

        {today && (
          <section style={{ marginTop: 56 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 16, flexWrap: "wrap", marginBottom: 22 }}>
              <h2 className="h3" style={{ fontSize: 26, fontWeight: 420 }}>{live ? "Today" : sample ? "Last day of the sample" : "Last day"}, {fmtDay(today.judgment.day, { day: "numeric", month: "long" })}</h2>
              <Link className="link small" href={`${base}/${today.judgment.day}`}>{live ? <>Open today&rsquo;s statement</> : "Open its statement"}</Link>
            </div>
            <div className="cert"><div className="cert-in today-panel">
              <div className="today-seal">
                <Seal hours={sealHours(today.judgment.cells)} hash={today.sha256} size={280} animate label={`${live ? "Today's seal so far" : "Seal"}: ${pct(today.judgment.score)} earned`} />
                <div className="seal-center"><span className="seal-disc"><span className="figure" style={{ fontSize: 24 }}>{pct(today.judgment.score)}</span></span></div>
              </div>
              <div style={{ minWidth: 0 }}>
                <LedgerGrid rows={ledgerRows(c, today.judgment)} />
                {today.judgment.status === "open" && today.judgment.coverage.hours > 0 && (
                  <p className="small" style={{ margin: "12px 0 0" }}>{recordedWords(today.judgment)}.</p>
                )}
              </div>
            </div></div>
            <details className="howto">
              <summary>How to read the hours</summary>
              <p>
                Each square is one hour for one term on one venue. <Swatch s="met" /> Filled means the term was met. <Swatch s="missed" /> Red means it was missed. <Swatch s="excused" /> Hatched means the hour is excused, because the whole market dropped or the exchange had an outage. <Swatch s="nodata" /> Outlined means there is no reading, or the contract hadn&rsquo;t opened yet.
              </p>
              <p>The seal is drawn from the day&rsquo;s evidence hash, so a changed record gives a different seal. A day pays its fee times the share of hours met, weighted by term.</p>
            </details>
            <CoinGeckoCredit sample={v.source === "preview"} style={{ marginTop: 8 }} />
          </section>
        )}

        <section style={{ marginTop: 64 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 16, marginBottom: 22 }}>
            <h2 className="h3" style={{ fontSize: 26, fontWeight: 420 }}>Every day so far</h2>
            <Link className="link small" href={`${base}/statements`}>All statements</Link>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 22 }}>
            {v.days.map((d) => (
              <Link key={d.judgment.day} href={`${base}/${d.judgment.day}`} style={{ textDecoration: "none", display: "flex", flexDirection: "column", gap: 8 }}>
                <Seal hours={sealHours(d.judgment.cells)} hash={d.sha256} size={150} reveal={false} label={`Seal for ${fmtDay(d.judgment.day)}`} />
                <span style={{ fontWeight: 540, fontSize: 15 }}>{fmtDay(d.judgment.day, { day: "numeric", month: "short" })}</span>
                <span className="small num">{d.judgment.status === "open" ? `Open, ${pct(d.judgment.score)} so far` : d.judgment.status === "awaiting_founder" ? "Waiting on the founder" : `${pct(d.judgment.score)}, ${usd(d.judgment.payUsd)}`}</span>
              </Link>
            ))}
          </div>
        </section>

        <section className="two" style={{ marginTop: 64, alignItems: "start" }}>
          <div>
            <h2 className="h3" style={{ fontSize: 22, fontWeight: 460, marginBottom: 16 }}>Latest rulings</h2>
            {recent.length === 0 && <p className="small">Nothing to rule on yet.</p>}
            {recent.map(({ f, day }, i) => (
              <Link key={i} href={`${base}/${day}`} style={{ display: "grid", gridTemplateColumns: "70px 1fr", gap: 14, padding: "12px 0", borderTop: "1px solid var(--rule)", textDecoration: "none" }}>
                <span className="small num">{fmtDay(day, { day: "numeric", month: "short" })}</span>
                <span><span style={{ fontWeight: 540, color: f.kind === "breach" || f.kind === "snapshot_gaming" || f.kind === "loan_sale" ? "var(--stamp)" : "var(--ink)" }}>{f.title}</span><br /><span className="small">{f.detail}</span></span>
              </Link>
            ))}
          </div>
          <div>
            <h2 className="h3" style={{ fontSize: 22, fontWeight: 460, marginBottom: 16 }}>Latest calls</h2>
            {v.calls.length === 0 && (
              <p className="small">
                {writable
                  ? "No calls yet. After a breach of two hours or more, the Calls tab offers a call with the maker."
                  : "No calls yet. Calls run on the sample contract here; on this one the founder rules in writing on the day\u2019s page."}
              </p>
            )}
            {[...v.calls].reverse().slice(0, 3).map((call) => (
              <Link key={call.id} href={`${base}/calls#${call.id}`} style={{ display: "grid", gridTemplateColumns: "70px 1fr", gap: 14, padding: "12px 0", borderTop: "1px solid var(--rule)", textDecoration: "none" }}>
                <span className="small num">{fmtDay(call.day, { day: "numeric", month: "short" })}</span>
                <span><span style={{ fontWeight: 540 }}>{call.kind === "maker" ? `Call with ${c.maker.name}` : `Call with ${c.team.founderName}`}</span><br /><span className="small">{call.outcome ?? "No outcome recorded"}</span></span>
              </Link>
            ))}
          </div>
        </section>
        <p className="small" style={{ marginTop: 48 }}>{plural(closed.length, "closed day")}. Days close at 00:00 UTC and settle once the founder has answered any hold above {c.rules.founderApprovalHoldPct}%.</p>
      </main>
    </>
  );
}
