import type { Contract } from "@earnest/core";
import { fmtDay, usd } from "@/lib/data";

export function ContractTitle({ c, children }: { c: Contract; children?: React.ReactNode }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: 24, flexWrap: "wrap", alignItems: "end", padding: "40px 0 30px" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <span className="small">{c.id}, {fmtDay(c.term.start)} to {fmtDay(c.term.end)}</span>
        <h1 className="display" style={{ fontSize: "clamp(38px, 4.6vw, 64px)" }}>{c.token.symbol} with {nowrapTail(c.maker.name)}</h1>
        <span className="small" style={{ fontSize: 15 }}>{c.team.name} pays {usd(c.term.monthlyFeeUsd, 0)} a month into escrow on Solana {c.escrow.network}.</span>
        {c.retired && (
          <span className="small" role="note" style={{ fontSize: 15, color: "var(--ink)" }}>
            Retired from {fmtDay(c.retired.from)}. {c.retired.reason}
          </span>
        )}
      </div>
      {children}
    </div>
  );
}

/** Keeps a trailing parenthetical such as "(stand-in)" on one line, so the title never breaks at its hyphen. */
function nowrapTail(name: string) {
  const m = name.match(/^(.*\s)(\([^)]*\))$/);
  return m ? <>{m[1]}<span style={{ whiteSpace: "nowrap" }}>{m[2]}</span></> : name;
}
