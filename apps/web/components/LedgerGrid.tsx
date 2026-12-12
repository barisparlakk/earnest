"use client";
import { useState } from "react";
import type { HourCell } from "@earnest/core";

export interface LedgerRow { key: string; label: string; sub: string; cells: HourCell[]; unit: "pct" | "usd" }

const STATUS_WORD = { met: "Met", missed: "Missed", excused: "Excused", nodata: "No reading" } as const;

function fmtValue(v: number | null, unit: "pct" | "usd") {
  if (v === null) return "no reading";
  return unit === "pct" ? `${v.toFixed(2)}%` : v.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
}

export function LedgerGrid({ rows, compact = false }: { rows: LedgerRow[]; compact?: boolean }) {
  const [focus, setFocus] = useState<{ row: LedgerRow; cell: HourCell } | null>(null);
  const shown = focus ?? (() => {
    for (const row of rows) { const cell = row.cells.find((c) => c.status === "missed"); if (cell) return { row, cell }; }
    return null;
  })();
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: compact ? 10 : 14 }}>
      <div style={{ display: "grid", gridTemplateColumns: compact ? "120px 1fr" : "minmax(150px, 190px) 1fr", columnGap: 16, rowGap: compact ? 8 : 12, alignItems: "center" }}>
        <span />
        <div className="hours small condensed" aria-hidden="true" style={{ fontSize: 11 }}>
          {Array.from({ length: 24 }, (_, h) => <span key={h} style={{ textAlign: "center", visibility: h % 3 === 0 ? "visible" : "hidden" }}>{String(h).padStart(2, "0")}</span>)}
        </div>
        {rows.map((row) => (
          <div key={row.key} style={{ display: "contents" }}>
            <div style={{ lineHeight: 1.2 }}>
              <div style={{ fontSize: compact ? 13 : 15, fontWeight: 520 }}>{row.label}</div>
              <div className="small condensed" style={{ fontSize: 12.5 }}>{row.sub}</div>
            </div>
            <div className="hours" role="list" aria-label={`${row.label}, ${row.sub}, by hour`}>
              {row.cells.map((c) => (
                <button
                  key={c.hour}
                  type="button"
                  role="listitem"
                  className="hcell"
                  data-s={c.status}
                  aria-label={`${String(c.hour).padStart(2, "0")}:00 UTC, ${STATUS_WORD[c.status]}, ${fmtValue(c.value, row.unit)}`}
                  onMouseEnter={() => setFocus({ row, cell: c })}
                  onFocus={() => setFocus({ row, cell: c })}
                  style={compact ? { height: 16 } : undefined}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
      <div aria-live="polite" style={{ minHeight: 44, borderTop: "1px solid var(--rule)", paddingTop: 10, fontSize: 14.5, display: "flex", gap: 18, flexWrap: "wrap", alignItems: "baseline" }}>
        {shown ? (
          <>
            <span className="num" style={{ fontWeight: 600 }}>{String(shown.cell.hour).padStart(2, "0")}:00–{String((shown.cell.hour + 1) % 24).padStart(2, "0")}:00 UTC</span>
            <span>{shown.row.label}, {shown.row.sub}</span>
            <span className="num">{fmtValue(shown.cell.value, shown.row.unit)} against {shown.row.unit === "pct" ? `${shown.cell.threshold}% max` : `${fmtValue(shown.cell.threshold, "usd")} min`}</span>
            <span style={{ color: shown.cell.status === "missed" ? "var(--stamp)" : "var(--ink)", fontWeight: 600 }}>{STATUS_WORD[shown.cell.status]}</span>
            {shown.cell.reason && <span className="small">{shown.cell.reason}</span>}
            {shown.cell.samples > 0 && <span className="small">{shown.cell.samples} samples</span>}
          </>
        ) : <span className="small">Point at an hour to see its reading.</span>}
      </div>
    </div>
  );
}
