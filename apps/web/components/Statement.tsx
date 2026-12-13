import type { Contract } from "@earnest/core";
import { Seal } from "./Seal";
import { LedgerGrid } from "./LedgerGrid";
import { VerifyHash } from "./VerifyHash";
import { fmtDay, pct, usd, type DayView } from "@/lib/data";
import { sealHours } from "@/lib/data";
import { ledgerRows, missedRunRuling, missedRuns, plural, tidyFinding } from "@/lib/ledger";

const STATUS_WORD = {
  open: "Open, still measuring",
  ready: "Ready to settle",
  awaiting_founder: "Waiting on the founder",
  settled: "Settled",
} as const;

export function Statement({ c, d, sampleLabel = true }: { c: Contract; d: DayView; sampleLabel?: boolean }) {
  const j = d.judgment;
  const rows = ledgerRows(c, j);
  const shownFindings = j.findings.filter((f) => f.severity !== "info" || f.kind === "founder_decision" || f.kind === "market_crash" || f.kind === "exchange_outage" || f.kind === "agent_offline" || f.kind === "token_move" || f.kind === "maker_trades");
  // A single missed hour is no breach in core, so it has no finding: read it from the hour cells instead of saying every term was met.
  // Excused hours come from findings that are already shown (an outage, a crash, an accepted explanation), so only missed hours are listed.
  const loose = missedRuns(c, j).filter((r) => r.state === "missed" && !r.breach).map(missedRunRuling);
  const sent = !!d.signature;
  const memoLabel = sent ? "Memo written with the payment"
    : d.settlement?.status === "dry_run" ? "Memo for this day (sample contract, never sent)"
    : j.status === "open" ? (j.source === "preview" ? "Memo, if the day closed where the sample ends" : "Memo, if the day closed now")
    : "Memo that will go with the payment";
  return (
    <article className="cert">
      <div className="cert-in">
        <div style={{ display: "flex", justifyContent: "space-between", gap: 20, flexWrap: "wrap", alignItems: "baseline", borderBottom: "1px solid var(--rule-strong)", paddingBottom: 18, marginBottom: 28 }}>
          <div>
            <div className="h3">Statement {c.id}, {fmtDay(j.day)}</div>
            <div className="small">
              {c.team.name} retains {c.maker.name} for {c.token.symbol}.{sampleLabel && j.source === "preview" ? " Sample contract with preview data." : ""}
            </div>
          </div>
          <span className="small condensed">{d.settlement?.status === "dry_run" ? "Settled as a dry run, nothing sent" : j.source === "preview" && j.status === "open" ? "Left open where the sample data ends, 15:40 UTC" : STATUS_WORD[j.status]}, {plural(j.sampleCount, "reading")}, all times UTC</span>
        </div>
        <div className="cert-grid">
          <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
            <Seal hours={sealHours(j.cells)} hash={d.sha256} size={340} label={`Seal for ${fmtDay(j.day)}: ${pct(j.score)} earned`} />
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
              <div>
                <div className="small">{j.status === "open" ? "Earned so far" : sent ? "Paid to maker" : "Earned by the maker"}</div>
                <div className="figure num" style={{ fontSize: 34 }}>{usd(j.payUsd)}</div>
              </div>
              <div>
                <div className="small">Held in escrow</div>
                <div className="figure num" style={{ fontSize: 34, color: j.heldUsd > 0 ? "var(--stamp)" : "var(--ink)" }}>{usd(j.heldUsd)}</div>
              </div>
            </div>
            <dl className="kv">
              {j.components.map((s) => (
                <div key={s.component} style={{ display: "contents" }}>
                  <dt>{s.component === "depth" ? "Depth" : s.component === "pool" ? "Pool" : "Spread"}, weight {pct(s.weight, 0)}</dt>
                  <dd className="num">{pct(s.score)} of hours met</dd>
                </div>
              ))}
              {j.coverage && j.coverage.hours > 0 && (<><dt>Hours recorded</dt><dd className="num">{j.coverage.recorded} of {plural(j.coverage.hours, "contract hour")}</dd></>)}
              <dt>Daily fee</dt><dd className="num">{usd(j.dailyFeeUsd)}</dd>
              {j.graceHoursUsed > 0 && (<><dt>Grace used</dt><dd className="num">{j.graceHoursUsed} of {plural(c.rules.graceHoursPerMonth, "hour")} this month</dd></>)}
            </dl>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 30, minWidth: 0 }}>
            <LedgerGrid rows={rows} />
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div className="h3">Rulings</div>
              {shownFindings.length === 0 && loose.length === 0 && <p className="small" style={{ margin: 0 }}>Every term was met. Nothing to rule on.</p>}
              {shownFindings.slice(0, 7).map(tidyFinding).map((f, i) => (
                <div key={i} style={{ display: "grid", gridTemplateColumns: "10px 1fr", gap: 14 }}>
                  <span aria-hidden="true" style={{ width: 8, height: 8, marginTop: 8, background: f.kind === "breach" || f.kind === "loan_sale" || f.kind === "snapshot_gaming" ? "var(--stamp)" : f.kind === "market_crash" || f.kind === "exchange_outage" || f.kind === "agent_offline" ? "var(--excused)" : "var(--plate)" }} />
                  <div>
                    <div style={{ fontWeight: 540 }}>{f.title}</div>
                    <div className="small">{f.detail}</div>
                  </div>
                </div>
              ))}
              {loose.map((r, i) => (
                <div key={`hour-${i}`} style={{ display: "grid", gridTemplateColumns: "10px 1fr", gap: 14 }}>
                  <span aria-hidden="true" style={{ width: 8, height: 8, marginTop: 8, background: "var(--stamp)" }} />
                  <div>
                    <div style={{ fontWeight: 540 }}>{r.title}</div>
                    <div className="small">{r.detail}</div>
                  </div>
                </div>
              ))}
            </div>
            <div style={{ borderTop: "1px solid var(--rule)", paddingTop: 18, display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="small">{memoLabel}</div>
              <span className="code">{d.memo}</span>
              {d.signature && (
                <a className="link small" href={`https://explorer.solana.com/tx/${d.signature}?cluster=devnet`} target="_blank" rel="noreferrer">See the payment on Solana Explorer</a>
              )}
              <VerifyHash canonical={d.canonical} expected={d.sha256} signature={d.signature} network={c.escrow.network} fileName={`earnest-${c.id}-${j.day}.json`} />
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}
