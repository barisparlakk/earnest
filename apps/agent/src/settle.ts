import { buildLedger, usdToUnits, type Contract, type Settlement } from "@earnest/core";
import type { Store } from "@earnest/core/store";
import { balances, pay } from "./escrow";
import { log } from "./paths";

/**
 * Pays every closed, decided day that hasn't been paid, and tops up a paid day when the founder
 * released held money afterwards. Days waiting on the founder are left alone. Preview data is never paid.
 */
export async function settleDue(store: Store, c: Contract, opts: { dryRun?: boolean } = {}): Promise<Settlement[]> {
  const data = store.load(c.id);
  if (!data) return [];
  const ledger = await buildLedger({ ...data, now: new Date().toISOString() });
  const done: Settlement[] = [];
  let vaultNow: Awaited<ReturnType<typeof balances>> | null | undefined;
  for (const d of ledger.days) {
    const j = d.judgment;
    if (j.source === "preview") continue;
    const prior = d.settlement && d.settlement.status === "confirmed" ? d.settlement : undefined;
    let kind: Settlement["kind"];
    let units: bigint;
    if (!prior) {
      if (j.status !== "ready") continue;
      kind = "daily";
      units = usdToUnits(c, j.payUsd);
    } else {
      // Already paid. Only the founder releasing held money afterwards moves more.
      const more = usdToUnits(c, j.payUsd) - usdToUnits(c, prior.payUsd);
      if (more <= 0n || j.needsFounder && !j.founder) continue;
      kind = "release";
      units = more;
    }
    const base: Settlement = {
      contractId: c.id, day: j.day, at: new Date().toISOString(), evidenceSha256: d.sha256, payUsd: j.payUsd, heldUsd: j.heldUsd,
      payUnits: units.toString(), kind, memo: d.memo, network: c.escrow.network, status: "pending",
    };
    if (opts.dryRun) { done.push({ ...base, status: "dry_run" }); continue; }
    // An empty vault isn't a failed payment: wait for funding instead of logging a failure every round.
    vaultNow ??= await balances(c).catch(() => null);
    if (!vaultNow || vaultNow.sol < 0.002 || BigInt(Math.round(vaultNow.usdc * 1e6)) < units) {
      log(`${c.id} ${j.day}: waiting for the vault to be funded (needs ${Number(units) / 1e6} USDC and fee SOL; has ${vaultNow?.usdc ?? "?"} USDC, ${vaultNow?.sol ?? "?"} SOL)`);
      continue;
    }
    try {
      const signature = await pay(c, units, d.memo);
      const s: Settlement = { ...base, signature, status: "confirmed" };
      store.append(c.id, "settlements", s);
      done.push(s);
      log(`${c.id} ${j.day}: ${kind === "release" ? "released" : "paid"} ${Number(units) / 1e6} USDC (day total ${j.payUsd} USD, held ${j.heldUsd}). ${signature}`);
    } catch (e) {
      const s: Settlement = { ...base, status: "failed", error: String((e as Error).message ?? e).slice(0, 300) };
      store.append(c.id, "settlements", s);
      done.push(s);
      log(`${c.id} ${j.day}: payment failed: ${s.error}`);
    }
  }
  return done;
}
