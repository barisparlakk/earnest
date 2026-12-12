import { COMPONENT_LABEL, venueName, type Contract, type DayJudgment } from "@earnest/core";
import type { LedgerRow } from "@/components/LedgerGrid";

const ORDER = { spread: 0, depth: 1, pool: 2 } as const;

export function ledgerRows(c: Contract, j: DayJudgment): LedgerRow[] {
  const keys = new Map<string, LedgerRow>();
  for (const cell of j.cells) {
    const key = `${cell.component}:${cell.venue}`;
    if (!keys.has(key)) {
      keys.set(key, {
        key,
        label: cell.component === "depth" ? "±2% depth" : cell.component === "pool" ? "Maker's pool liquidity" : COMPONENT_LABEL[cell.component],
        sub: venueName(c, cell.component, cell.venue),
        cells: [],
        unit: cell.component === "spread" ? "pct" : "usd",
      });
    }
    keys.get(key)!.cells.push(cell);
  }
  return [...keys.values()]
    .map((r) => ({ ...r, cells: r.cells.sort((a, b) => a.hour - b.hour) }))
    .sort((a, b) => ORDER[a.key.split(":")[0] as keyof typeof ORDER] - ORDER[b.key.split(":")[0] as keyof typeof ORDER] || a.sub.localeCompare(b.sub));
}
