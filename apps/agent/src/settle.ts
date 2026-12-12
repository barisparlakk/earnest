import { buildLedger, usdToUnits, type Contract, type Settlement } from "@earnest/core";
import type { StoreBackend } from "@earnest/core/store";
import { balances, paidOnChain, pay, vault } from "./escrow";
import { log } from "./paths";

/** Confirmed payments whose record failed to save, per contract. Held in memory until the store takes them. */
const unrecorded = new Map<string, Settlement[]>();

/**
 * Pays every closed, decided day that hasn't been paid, and tops up a paid day when the founder
 * released held money afterwards. Days waiting on the founder are left alone. Preview data is never paid.
 */
export async function settleDue(store: StoreBackend, c: Contract, opts: { dryRun?: boolean } = {}): Promise<Settlement[]> {
  // A payment that went out but couldn't be recorded is recorded first. Until it is, nothing else pays:
  // the ledger would still see that day as unpaid and pay it again.
  const owed = unrecorded.get(c.id) ?? [];
  while (owed.length) {
    try { await store.append(c.id, "settlements", owed[0]); owed.shift(); }
    catch (e) { log(`${c.id}: still can't record ${owed.length} confirmed payment(s): ${(e as Error).message}. Not paying anything else.`); return []; }
  }
  // A key that isn't this contract's vault can't pay it. Stop before reading the chain or moving anything.
  if (!opts.dryRun && vault().publicKey.toBase58() !== c.escrow.vault) {
    log(`${c.id}: the vault key here (${vault().publicKey.toBase58()}) isn't this contract's vault (${c.escrow.vault}). Not paying.`);
    return [];
  }
  const data = await store.load(c.id);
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
    // The chain is the record that survives a crash or a fresh process. If this day's payment is already
    // there, record it instead of paying again. If the chain can't be read, don't pay this round.
    let already: string | undefined;
    try { already = await paidOnChain(c, d.memo, kind); }
    catch (e) { log(`${c.id} ${j.day}: can't read the vault's history, not paying this round: ${(e as Error).message}`); continue; }
    if (already) {
      const s: Settlement = { ...base, signature: already, status: "confirmed" };
      await store.append(c.id, "settlements", s);
      done.push(s);
      log(`${c.id} ${j.day}: already paid on-chain (${already}). Recorded it.`);
      continue;
    }
    // An empty vault isn't a failed payment: wait for funding instead of logging a failure every round.
    vaultNow ??= await balances(c).catch(() => null);
    if (!vaultNow || vaultNow.sol < 0.002 || BigInt(Math.round(vaultNow.usdc * 1e6)) < units) {
      log(`${c.id} ${j.day}: waiting for the vault to be funded (needs ${Number(units) / 1e6} USDC and fee SOL; has ${vaultNow?.usdc ?? "?"} USDC, ${vaultNow?.sol ?? "?"} SOL)`);
      continue;
    }
    let signature: string;
    try {
      signature = await pay(c, units, d.memo);
    } catch (e) {
      const s: Settlement = { ...base, status: "failed", error: String((e as Error).message ?? e).slice(0, 300) };
      await store.append(c.id, "settlements", s);
      done.push(s);
      log(`${c.id} ${j.day}: payment failed: ${s.error}`);
      continue;
    }
    // The money has moved. If recording it fails, don't record it as failed: that day would be paid twice.
    const s: Settlement = { ...base, signature, status: "confirmed" };
    try {
      await store.append(c.id, "settlements", s);
    } catch (e) {
      log(`${c.id} ${j.day}: PAID but not recorded yet (${signature}): ${(e as Error).message}. Retrying before any other payment.`);
      unrecorded.set(c.id, [...(unrecorded.get(c.id) ?? []), s]);
      done.push(s);
      return done;
    }
    done.push(s);
    log(`${c.id} ${j.day}: ${kind === "release" ? "released" : "paid"} ${Number(units) / 1e6} USDC (day total ${j.payUsd} USD, held ${j.heldUsd}). ${signature}`);
  }
  return done;
}
