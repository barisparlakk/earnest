import { buildLedger, usdToUnits, type Contract, type Settlement } from "@earnest/core";
import type { Store } from "@earnest/core/store";
import { pay } from "./escrow";
import { log } from "./paths";

/** Pays every closed, decided day that hasn't been paid. Days waiting on the founder are left alone. */
export async function settleDue(store: Store, c: Contract, opts: { dryRun?: boolean } = {}): Promise<Settlement[]> {
  const data = store.load(c.id);
  if (!data) return [];
  const ledger = await buildLedger({ ...data, now: new Date().toISOString() });
  const done: Settlement[] = [];
  for (const d of ledger.days) {
    const j = d.judgment;
    if (j.status !== "ready" || d.settlement) continue;
    if (j.source === "preview") continue;
    const units = usdToUnits(c, j.payUsd);
    const base: Settlement = {
      contractId: c.id, day: j.day, at: new Date().toISOString(), evidenceSha256: d.sha256, payUsd: j.payUsd, heldUsd: j.heldUsd,
      payUnits: units.toString(), memo: d.memo, network: c.escrow.network, status: "pending",
    };
    if (opts.dryRun) { done.push({ ...base, status: "dry_run" }); continue; }
    try {
      const signature = await pay(c, units, d.memo);
      const s: Settlement = { ...base, signature, status: "confirmed" };
      store.append(c.id, "settlements", s);
      done.push(s);
      log(`${c.id} ${j.day}: paid ${j.payUsd} USD (${Number(units) / 1e6} USDC), held ${j.heldUsd}. ${signature}`);
    } catch (e) {
      const s: Settlement = { ...base, status: "failed", error: String((e as Error).message ?? e).slice(0, 300) };
      store.append(c.id, "settlements", s);
      done.push(s);
      log(`${c.id} ${j.day}: payment failed: ${s.error}`);
    }
  }
  return done;
}
