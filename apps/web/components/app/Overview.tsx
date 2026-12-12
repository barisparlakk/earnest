import Link from "next/link";
import { Seal } from "../Seal";
import { LedgerGrid } from "../LedgerGrid";
import { AppHeader } from "./AppHeader";
import { ContractTitle } from "./ContractTitle";
import { fmtDay, fmtTime, pct, sealHours, usd, type View } from "@/lib/data";
import { ledgerRows } from "@/lib/ledger";

export function Overview({ v }: { v: View }) {
  const c = v.contract;
  const today = v.days[v.days.length - 1];
  const closed = v.days.filter((d) => d.judgment.status !== "open");
  const waiting = v.days.filter((d) => d.judgment.status === "awaiting_founder");
  const base = `/app/contracts/${c.id}`;
  const recent = [...v.days].reverse().flatMap((d) =>
    d.judgment.findings.filter((f) => f.kind !== "founder_decision" && (f.severity !== "info" || f.kind === "market_crash" || f.kind === "exchange_outage")).map((f) => ({ f, day: d.judgment.day })),
  ).slice(0, 6);
  const paidWord = v.source === "preview" ? "Paid in the preview" : "Paid to the maker";
  return (
    <>
      <AppHeader contractId={c.id} sample={v.source === "preview"} standin={!!v.contract.standin} tab="overview" />
      <main className="wrap" style={{ paddingBottom: 80 }}>
        <ContractTitle c={c} />

        {waiting.length > 0 && (
          <div style={{ border: "1px solid var(--stamp)", background: "var(--stamp-wash)", padding: "14px 18px", marginBottom: 28, display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap", alignItems: "center" }}>
            <span>{fmtDay(waiting[0].judgment.day)} holds back more than the founder allowed. The founder decides before it settles.</span>
            <Link className="link" href={`${base}/calls`}>Call the founder</Link>
          </div>
        )}

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", borderTop: "1px solid var(--rule-strong)", borderBottom: "1px solid var(--rule)" }}>
          {[
            { k: paidWord, v: usd(v.totals.paidUsd), sub: `${v.totals.settledDays} days settled` },
            { k: "Held in escrow", v: usd(v.totals.heldUsd), sub: "Founder can still release it", stamp: v.totals.heldUsd > 0 },
            { k: "Earned today so far", v: usd(v.totals.earnedOpenUsd), sub: today ? `of ${usd(today.judgment.dailyFeeUsd)}, at the rate so far` : "" },
            { k: "Readings", v: v.readings.toLocaleString("en-US"), sub: v.lastReadingAt ? `Last at ${fmtTime(v.lastReadingAt)}` : "Waiting for the first one" },
          ].map((x, i) => (
            <div key={x.k} style={{ padding: "20px 20px 22px", borderLeft: i ? "1px solid var(--rule)" : 0 }}>
              <div className="small">{x.k}</div>
              <div className="figure num" style={{ fontSize: 34, margin: "6px 0 4px", color: x.stamp ? "var(--stamp)" : undefined }}>{x.v}</div>
              <div className="small">{x.sub}</div>
            </div>
          ))}
        </div>

        {today && (
          <section style={{ marginTop: 56 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 16, flexWrap: "wrap", marginBottom: 22 }}>
              <h2 className="h3" style={{ fontSize: 26, fontWeight: 420 }}>Today, {fmtDay(today.judgment.day, { day: "numeric", month: "long" })}</h2>
              <Link className="link small" href={`${base}/${today.judgment.day}`}>Open today&rsquo;s statement</Link>
            </div>
            <div className="cert"><div className="cert-in" style={{ display: "grid", gridTemplateColumns: "minmax(200px, 280px) minmax(0, 1fr)", gap: "clamp(20px, 3vw, 48px)", alignItems: "center" }}>
              <div style={{ position: "relative" }}>
                <Seal hours={sealHours(today.judgment.cells)} hash={today.sha256} size={280} animate label={`Today's seal so far: ${pct(today.judgment.score)} earned`} />
                <div className="seal-center"><span className="figure" style={{ fontSize: 24 }}>{pct(today.judgment.score)}</span></div>
              </div>
              <div style={{ minWidth: 0 }}><LedgerGrid rows={ledgerRows(c, today.judgment)} /></div>
            </div></div>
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
            {v.calls.length === 0 && <p className="small">No calls yet. Earnest calls the maker after a breach of two hours or more.</p>}
            {[...v.calls].reverse().slice(0, 3).map((call) => (
              <Link key={call.id} href={`${base}/calls#${call.id}`} style={{ display: "grid", gridTemplateColumns: "70px 1fr", gap: 14, padding: "12px 0", borderTop: "1px solid var(--rule)", textDecoration: "none" }}>
                <span className="small num">{fmtDay(call.day, { day: "numeric", month: "short" })}</span>
                <span><span style={{ fontWeight: 540 }}>{call.kind === "maker" ? `Call with ${c.maker.name}` : `Call with ${c.team.founderName}`}</span><br /><span className="small">{call.outcome ?? "No outcome recorded"}</span></span>
              </Link>
            ))}
          </div>
        </section>
        <p className="small" style={{ marginTop: 48 }}>{closed.length} closed days. Days close at 00:00 UTC and settle once the founder has answered any hold above {c.rules.founderApprovalHoldPct}%.</p>
      </main>
    </>
  );
}
