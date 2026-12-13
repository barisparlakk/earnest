import { founderMessage, verifyFounderSignature, type FounderChoice, type FounderDecision } from "@earnest/core";
import { fmtDay, usd } from "@/lib/data";
import { LIVE_LOCKED, NO_CONTRACT, bad, newId, storeFor } from "@/lib/write";
import { guard, readJson } from "@/lib/guard";
import { dayAsItStands } from "@/lib/ledger";

const CHOICES: FounderChoice[] = ["approve_hold", "release_full", "release_pct"];
/** How far a signed decision's time may be from the server's clock. */
const SIGNED_WITHIN_MS = 10 * 60 * 1000;
const NO_FOUNDER_WALLET = "This contract has no founder wallet on record, so decisions are taken on the founder's call.";

const said = (choice: FounderChoice, pct?: number) =>
  choice === "approve_hold" ? "Approved holding the money in escrow."
    : choice === "release_full" ? "Released the full day's fee."
    : `Released ${pct}% of the day's fee.`;

const cents = (n: number) => Math.round(n * 100) / 100;

/**
 * Records the founder's decision on a hold. Held money stays in escrow either way until released.
 * A decision signed with a wallet is checked here against the message rebuilt from the request; on a live
 * contract that signature, from the founder's wallet on record, is what lets the decision in.
 * A day already paid on chain takes only a release of more than was paid: the agent sends the difference on its next
 * round. What the day pays before and after is read from the day as it would stand, not from the record of what was paid.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const stop = await guard(req, "write");
  if (stop) return stop;
  const b = await readJson(req);
  if (!b || typeof b.day !== "string" || !CHOICES.includes(b.choice)) return bad("day and a valid choice are required");
  const w = await storeFor(id);
  if (!w) return bad(NO_CONTRACT, 404);
  const { v, writable } = w;
  const signed = b.signer !== undefined || b.signature !== undefined || b.at !== undefined;
  const live = v.source !== "preview";

  let sig: Pick<FounderDecision, "signer" | "signature" | "message" | "at"> | undefined;
  if (signed) {
    if (typeof b.signer !== "string" || typeof b.signature !== "string" || typeof b.at !== "string") return bad("A signed decision needs signer, signature and at");
    const pct = Number(b.releasePct);
    if (b.choice === "release_pct" && !(Number.isInteger(pct) && pct >= 0 && pct <= 100)) return bad("releasePct must be a whole number from 0 to 100");
    const t = Date.parse(b.at);
    if (!Number.isFinite(t) || new Date(t).toISOString() !== b.at) return bad("at must be an ISO time");
    if (Math.abs(Date.now() - t) > SIGNED_WITHIN_MS) return bad("That signature is too old or too far ahead. Sign again.");
    const message = founderMessage({ contractId: v.contract.id, day: b.day, choice: b.choice, releasePct: b.choice === "release_pct" ? pct : undefined, at: b.at });
    if (!(await verifyFounderSignature({ message, signature: b.signature, signer: b.signer }))) return bad("The signature doesn't match this decision. Sign again.");
    sig = { signer: b.signer, signature: b.signature, message, at: b.at };
  }

  const wallet = v.contract.team.founderWallet;
  if (live) {
    if (sig) {
      if (!wallet) return bad(NO_FOUNDER_WALLET, 403);
      if (sig.signer !== wallet) return bad("This wallet isn't the founder's wallet on record for this contract.", 403);
    } else if (!writable) return bad(wallet ? LIVE_LOCKED : `${LIVE_LOCKED} ${NO_FOUNDER_WALLET}`, 403);
  }

  const before = v.days.find((d) => d.judgment.day === b.day);
  if (!before) return bad("No such day on this contract", 404);
  // A paid day is shown as it was paid, so the numbers that matter here come from the day as the ledger computes it now.
  const standing = live ? (await dayAsItStands(v.contract.id, b.day)) ?? before : before;
  const prior = before.settlement?.status === "confirmed" ? before.settlement : undefined;
  const fee = standing.judgment.dailyFeeUsd;
  if (prior && before.judgment.status !== "open") {
    const releases = b.choice === "release_full" ? fee : b.choice === "release_pct" ? cents(fee * Math.max(0, Math.min(100, Number(b.releasePct) || 0)) / 100) : null;
    if (releases !== null && releases <= prior.payUsd) {
      return bad(`${fmtDay(b.day, { day: "numeric", month: "long" })} was already paid: ${usd(prior.payUsd)} of ${usd(fee)}, ${Math.round(prior.payUsd / fee * 100)}% of the day's fee. A release has to pay more than that. ${b.choice === "release_full" ? "The full fee is already paid." : "Choose a higher percentage, or release the rest."}`, 409);
    }
  }
  if (sig) {
    if (before.judgment.status === "open") return bad(`${b.day} hasn't closed yet. The founder rules on a closed day.`);
    const earlier = standing.judgment.founder?.at;
    if (earlier && earlier >= sig.at!) return bad("A later decision is already recorded for this day.", 409);
  }
  const releasePct = b.choice === "release_pct" ? Math.max(0, Math.min(100, Number(b.releasePct) || 0)) : undefined;
  const d: FounderDecision = {
    id: newId("fd"), contractId: v.contract.id, day: b.day, at: sig?.at ?? new Date().toISOString(), choice: b.choice, releasePct,
    statement: String(b.statement ?? "").slice(0, 600) || (sig ? said(b.choice, releasePct) : ""),
    callId: typeof b.callId === "string" ? b.callId : undefined,
    ...(sig ? { signer: sig.signer, signature: sig.signature, message: sig.message } : {}),
  };
  await w.append("founder", d);
  const after = live ? (await dayAsItStands(v.contract.id, b.day))! : (await w.reload()).days.find((x) => x.judgment.day === b.day)!;
  // On a paid day nothing is taken back: what the maker has now is the larger of what was paid and what the day would pay.
  const payAfter = prior ? Math.max(prior.payUsd, after.judgment.payUsd) : after.judgment.payUsd;
  const heldAfter = prior ? cents(fee - payAfter) : after.judgment.heldUsd;
  const owed = prior ? cents(payAfter - prior.payUsd) : 0;
  const say = !prior ? `Recorded. ${usd(payAfter)} goes to the maker and ${usd(heldAfter)} stays in escrow.`
    : owed > 0 ? `Recorded. ${usd(prior.payUsd)} of ${usd(fee)} is already paid. The other ${usd(owed)} you released is paid by the agent on its next round, with its own memo, and ${usd(heldAfter)} stays in escrow.`
    : `Recorded. ${usd(prior.payUsd)} was already paid and nothing more is released. ${usd(fee - prior.payUsd)} stays in escrow.`;
  return Response.json({
    decision: d, payBefore: standing.judgment.payUsd, payAfter, heldAfter,
    ...(prior ? { paidUsd: prior.payUsd, owedUsd: owed } : {}),
    say,
  });
}
