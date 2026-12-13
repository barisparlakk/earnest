"use client";
import { useEffect, useState } from "react";
import type { DayBrief as Brief } from "@earnest/core";

/**
 * The day in a few sentences, at the top of its statement. It opens with Earnest's own wording and, where a language
 * model is set up, swaps in the model's once it arrives. The model's wording is kept only when every figure in it is one the statement holds.
 */
export function DayBrief({ contractId, day, initial, ai }: { contractId: string; day: string; initial: Brief; ai: boolean }) {
  const [b, setB] = useState(initial);
  useEffect(() => {
    if (!ai) return;
    let gone = false;
    fetch(`/api/contracts/${contractId}/brief/${day}`).then((r) => (r.ok ? r.json() : null)).then((x: Brief | null) => {
      if (!gone && x?.headline) setB(x);
    }).catch(() => {});
    return () => { gone = true; };
  }, [contractId, day, ai]);
  return (
    <section aria-label="The day in brief" style={{ margin: "0 0 28px", maxWidth: 720 }}>
      <p style={{ fontSize: 19, lineHeight: 1.45, margin: 0 }}>{b.headline}</p>
      {b.points.length > 0 && (
        <ul className="small" style={{ fontSize: 15, margin: "10px 0 0", paddingLeft: 20, display: "grid", gap: 4 }}>
          {b.points.map((p, i) => <li key={i}>{p}</li>)}
        </ul>
      )}
      {b.next && <p className="small" style={{ fontSize: 15, margin: "10px 0 0", color: "var(--ink)" }}>Next: {b.next}</p>}
      <p className="small" style={{ margin: "8px 0 0", fontSize: 13 }}>{b.source === "ai" ? "Worded by AI from the statement below, figures checked against it." : "Earnest's summary of the statement below."}</p>
    </section>
  );
}
