"use client";
import { useState } from "react";
import type { HourCell } from "@earnest/core";

export interface LedgerRow { key: string; label: string; sub: string; cells: HourCell[]; unit: "pct" | "usd" }

const STATUS_WORD = { met: "Met", missed: "Missed", excused: "Excused", nodata: "No reading" } as const;
const HALVES = [0, 12] as const;

function fmtValue(v: number | null, unit: "pct" | "usd") {
  if (v === null) return "no reading";
  return unit === "pct" ? `${v.toFixed(2)}%` : v.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
}

const hh = (h: number) => String(h).padStart(2, "0");

function cellLabel(c: HourCell, unit: "pct" | "usd") {
  if (c.status === "nodata") return `${hh(c.hour)}:00 UTC, ${c.reason === "Before the contract opened" || c.reason === "Hour not reached yet" ? c.reason.toLowerCase() : "no reading"}`;
  return `${hh(c.hour)}:00 UTC, ${STATUS_WORD[c.status]}, ${fmtValue(c.value, unit)}`;
}

/** Twelve hour labels, one every three hours. Laid out on the same 12-column grid as the cells. */
function HourScale({ start }: { start: number }) {
  return (
    <div className="hours hour-scale small condensed" aria-hidden="true">
      {Array.from({ length: 12 }, (_, i) => start + i).map((h) => (
        <span key={h} style={{ visibility: h % 3 === 0 ? "visible" : "hidden" }}>{hh(h)}</span>
      ))}
    </div>
  );
}

export function LedgerGrid({ rows, compact = false }: { rows: LedgerRow[]; compact?: boolean }) {
  const [focus, setFocus] = useState<{ row: LedgerRow; cell: HourCell } | null>(null);
  const shown = focus ?? (() => {
    for (const row of rows) { const cell = row.cells.find((c) => c.status === "missed"); if (cell) return { row, cell }; }
    return null;
  })();
  return (
    <div className={compact ? "ledger ledger-compact" : "ledger"}>
      <div className="ledger-grid">
        <span className="ledger-head" />
        <div className="hours-split ledger-head">
          {HALVES.map((s) => <HourScale key={s} start={s} />)}
        </div>
        {rows.map((row) => (
          <div key={row.key} className="ledger-row">
            <div style={{ lineHeight: 1.2 }}>
              <div className="ledger-name">{row.label}</div>
              <div className="small condensed" style={{ fontSize: 12.5 }}>{row.sub}</div>
            </div>
            <div className="hours-split" role="list" aria-label={`${row.label}, ${row.sub}, by hour`}>
              {HALVES.map((s) => (
                <div key={s} className="hours-half">
                  <HourScale start={s} />
                  <div className="hours">
                    {row.cells.slice(s, s + 12).map((c) => (
                      <button
                        key={c.hour}
                        type="button"
                        role="listitem"
                        className="hcell"
                        data-s={c.status}
                        aria-label={cellLabel(c, row.unit)}
                        onMouseEnter={() => setFocus({ row, cell: c })}
                        onFocus={() => setFocus({ row, cell: c })}
                        onClick={() => setFocus({ row, cell: c })}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      <div aria-live="polite" style={{ minHeight: 44, borderTop: "1px solid var(--rule)", paddingTop: 10, fontSize: 14.5, display: "flex", gap: 18, flexWrap: "wrap", alignItems: "baseline" }}>
        {shown ? (
          <>
            <span className="num" style={{ fontWeight: 600 }}>{hh(shown.cell.hour)}:00–{hh((shown.cell.hour + 1) % 24)}:00 UTC</span>
            <span>{shown.row.label}, {shown.row.sub}</span>
            <span className="num">{fmtValue(shown.cell.value, shown.row.unit)} against {shown.row.unit === "pct" ? `${shown.cell.threshold}% max` : `${fmtValue(shown.cell.threshold, "usd")} min`}</span>
            <span style={{ color: shown.cell.status === "missed" ? "var(--stamp)" : "var(--ink)", fontWeight: 600 }}>{STATUS_WORD[shown.cell.status]}</span>
            {shown.cell.reason && <span className="small">{shown.cell.reason}</span>}
            {shown.cell.samples > 0 && <span className="small">{shown.cell.samples} samples</span>}
          </>
        ) : <span className="small">Point at an hour, or tap it, to see its reading.</span>}
      </div>
    </div>
  );
}
