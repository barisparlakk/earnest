import { buildLedger, parseMemo, usdToUnits, type Contract, type FrozenEvidence, type Settlement } from "@earnest/core";
import type { StoreBackend } from "@earnest/core/store";
import { balances, paidOnChain, pay, vault } from "./escrow";
import { log } from "./paths";
import { SpendingLimitError } from "./squads";

/** What settling needs from the chain. Tests pass their own. */
export interface Chain {
  vaultAddress(): string;
  paidOnChain: typeof paidOnChain;
  balances: typeof balances;
  pay: typeof pay;
}
const solana: Chain = { vaultAddress: () => vault().publicKey.toBase58(), paidOnChain, balances, pay };

/** Confirmed payments whose record failed to save, per contract. Held in memory until the store takes them. */
const unrecorded = new Map<string, Settlement[]>();

/**
 * Pays every closed, decided day that hasn't been paid, and tops up a paid day when the founder
 * released held money afterwards. Days waiting on the founder are left alone. Preview data is never paid.
 */
export async function settleDue(store: StoreBackend, c: Contract, opts: { dryRun?: boolean; chain?: Chain; now?: string } = {}): Promise<Settlement[]> {
  const chain = opts.chain ?? solana;
  // A payment that went out but couldn't be recorded is recorded first. Until it is, nothing else pays:
  // the ledger would still see that day as unpaid and pay it again.
  const owed = unrecorded.get(c.id) ?? [];
  while (owed.length) {
    try { await store.append(c.id, "settlements", owed[0]); owed.shift(); }
    catch (e) { log(`${c.id}: still can't record ${owed.length} confirmed payment(s): ${(e as Error).message}. Not paying anything else.`); return []; }
  }
  // A key that isn't this contract's vault can't pay it. Stop before reading the chain or moving anything.
  // With Squads custody the vault is the multisig's PDA, so the key must instead be a member of the spending limit.
  if (!opts.dryRun) {
    const key = chain.vaultAddress();
    if (c.escrow.custody) {
      if (!c.escrow.custody.members.includes(key)) {
        log(`${c.id}: the key here (${key}) isn't a spending-limit member of this contract's Squads multisig (${c.escrow.custody.multisig}). Not paying.`);
        return [];
      }
    } else if (key !== c.escrow.vault) {
      log(`${c.id}: the vault key here (${key}) isn't this contract's vault (${c.escrow.vault}). Not paying.`);
      return [];
    }
  }
  const data = await store.load(c.id);
  if (!data) return [];
  const ledger = await buildLedger({ ...data, now: opts.now ?? new Date().toISOString() });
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
      // A founder decision made after that payment is the only thing that releases more. A change in code or
      // data that would raise a paid day's pay on its own never moves money.
      if (more <= 0n || !j.founder || j.founder.at <= prior.at) continue;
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
    let already: Awaited<ReturnType<typeof paidOnChain>>;
    try { already = await chain.paidOnChain(c, d.memo, kind); }
    catch (e) { log(`${c.id} ${j.day}: can't read the vault's history, not paying this round: ${(e as Error).message}`); continue; }
    if (already) {
      // Recorded with the memo that went out, so the record points at the evidence saved before that payment.
      const sha = parseMemo(already.memo)?.sha256 ?? base.evidenceSha256;
      const s: Settlement = { ...base, memo: already.memo, evidenceSha256: sha, signature: already.signature, status: "confirmed" };
      await store.append(c.id, "settlements", s);
      done.push(s);
      log(`${c.id} ${j.day}: already paid on-chain (${already.signature}). Recorded it.`);
      continue;
    }
    // An empty vault isn't a failed payment: wait for funding instead of logging a failure every round.
    vaultNow ??= await chain.balances(c).catch(() => null);
    if (!vaultNow || vaultNow.sol < 0.002 || BigInt(Math.round(vaultNow.usdc * 1e6)) < units) {
      log(`${c.id} ${j.day}: waiting for the vault to be funded (needs ${Number(units) / 1e6} USDC and fee SOL; has ${vaultNow?.usdc ?? "?"} USDC, ${vaultNow?.sol ?? "?"} SOL)`);
      continue;
    }
    // The evidence the memo hashes is saved before the money moves. Without it nobody could re-check the
    // payment later, so if it can't be saved, nothing is paid this round.
    const frozen: FrozenEvidence = { id: d.sha256, contractId: c.id, day: j.day, at: base.at, sha256: d.sha256, canonical: d.canonical };
    try { await store.append(c.id, "evidence", frozen); }
    catch (e) { log(`${c.id} ${j.day}: can't save the evidence, not paying this round: ${(e as Error).message}`); continue; }
    let signature: string;
    try {
      signature = await chain.pay(c, units, d.memo);
    } catch (e) {
      // The spending limit is a ceiling, not a fault: wait for it instead of recording a failure every round.
      if (e instanceof SpendingLimitError) { log(`${c.id} ${j.day}: not paid yet. ${e.message}`); continue; }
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
    vaultNow = { ...vaultNow, usdc: vaultNow.usdc - Number(units) / 1e6 };
    done.push(s);
    log(`${c.id} ${j.day}: ${kind === "release" ? "released" : "paid"} ${Number(units) / 1e6} USDC (day total ${j.payUsd} USD, held ${j.heldUsd}). ${signature}`);
  }
  return done;
}
