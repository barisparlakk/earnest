import type { CallRecord, Contract } from "@earnest/core";
import { fmtTime } from "@/lib/data";

export function Transcript({ c, call }: { c: Contract; call: CallRecord }) {
  const who = call.kind === "maker" ? c.maker.name : c.team.founderName;
  return (
    <div id={call.id} style={{ display: "flex", flexDirection: "column", gap: 14, borderTop: "1px solid var(--rule-strong)", paddingTop: 18, scrollMarginTop: 24 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "baseline" }}>
        <div className="h3">{call.kind === "maker" ? `Breach call with ${who}` : `Approval call with ${who}`}</div>
        <span className="small">{fmtTime(call.startedAt)}</span>
      </div>
      <div className="transcript">
        {call.transcript.map((t, i) => (
          <p key={i} className={t.role} style={{ margin: 0 }}>
            <span className="who">{t.role === "agent" ? "Earnest" : call.kind === "maker" ? "Maker" : "Founder"}</span>{t.text}
          </p>
        ))}
      </div>
      {call.outcome && <p className="small" style={{ margin: 0 }}>{call.outcome}</p>}
    </div>
  );
}
