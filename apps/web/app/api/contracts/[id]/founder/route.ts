import { founderMessage, verifyFounderSignature, type FounderChoice, type FounderDecision } from "@earnest/core";
import { usd } from "@/lib/data";
import { LIVE_LOCKED, NO_CONTRACT, bad, newId, storeFor } from "@/lib/write";
import { guard, readJson } from "@/lib/guard";

const CHOICES: FounderChoice[] = ["approve_hold", "release_full", "release_pct"];
/** How far a signed decision's time may be from the server's clock. */
const SIGNED_WITHIN_MS = 10 * 60 * 1000;
const NO_FOUNDER_WALLET = "This contract has no founder wallet on record, so decisions are taken on the founder's call.";

const said = (choice: FounderChoice, pct?: number) =>
  choice === "approve_hold" ? "Approved holding the money in escrow."
    : choice === "release_full" ? "Released the full day's fee."
    : `Released ${pct}% of the day's fee.`;

/**
 * Records the founder's decision on a hold. Held money stays in escrow either way until released.
 * A decision signed with a wallet is checked here against the message rebuilt from the request; on a live
 * contract that signature, from the founder's wallet on record, is what lets the decision in.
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
  if (sig) {
    if (before.judgment.status === "open") return bad(`${b.day} hasn't closed yet. The founder rules on a closed day.`);
    const earlier = before.judgment.founder?.at;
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
  const after = (await w.reload()).days.find((x) => x.judgment.day === b.day)!;
  return Response.json({
    decision: d, payBefore: before.judgment.payUsd, payAfter: after.judgment.payUsd, heldAfter: after.judgment.heldUsd,
    say: `Recorded. ${usd(after.judgment.payUsd)} goes to the maker and ${usd(after.judgment.heldUsd)} stays in escrow.`,
  });
}
