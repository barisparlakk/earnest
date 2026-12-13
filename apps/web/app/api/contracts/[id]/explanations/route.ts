import { explanationFields, makerMessage, verifyMakerSignature, type MakerExplanation } from "@earnest/core";
import { usd } from "@/lib/data";
import { LIVE_LOCKED, NO_CONTRACT, bad, newId, storeFor } from "@/lib/write";
import { guard, readJson } from "@/lib/guard";

/** How far a signed explanation's time may be from the server's clock. */
const SIGNED_WITHIN_MS = 10 * 60 * 1000;

/**
 * Records the maker's explanation for a breach, re-judges the day and says what changed.
 * An explanation signed with a wallet is checked here against the message rebuilt from the request. On a live contract
 * that signature, from one of the maker's wallets on record, is what lets the explanation in; without it the answer
 * carries the text to sign, so a person or an agent with the maker's wallet can sign it and send it again.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const stop = await guard(req, "write");
  if (stop) return stop;
  const b = await readJson(req);
  if (!b || typeof b.day !== "string" || typeof b.statement !== "string") return bad("day and statement are required");
  const w = await storeFor(id);
  if (!w) return bad(NO_CONTRACT, 404);
  const { v, writable } = w;
  const live = v.source !== "preview";
  const before = v.days.find((d) => d.judgment.day === b.day);
  if (!before) return bad("No such day on this contract", 404);
  const breach = before.judgment.breaches.find((x) => x.id === b.breachId) ?? before.judgment.breaches[0];
  const fields = { contractId: v.contract.id, day: b.day as string, ...explanationFields(b, breach) };
  if (!fields.statement) return bad("Write what happened first.");
  const signedFields = b.signer !== undefined || b.signature !== undefined || b.at !== undefined;
  let sig: Pick<MakerExplanation, "signer" | "signature" | "message" | "at"> | undefined;
  if (signedFields) {
    if (typeof b.signer !== "string" || typeof b.signature !== "string" || typeof b.at !== "string") return bad("A signed explanation needs signer, signature and at");
    const t = Date.parse(b.at);
    if (!Number.isFinite(t) || new Date(t).toISOString() !== b.at) return bad("at must be an ISO time");
    if (Math.abs(Date.now() - t) > SIGNED_WITHIN_MS) return bad("That signature is too old or too far ahead. Sign again.");
    const message = makerMessage({ ...fields, at: b.at });
    if (!(await verifyMakerSignature({ message, signature: b.signature, signer: b.signer }))) return bad("The signature doesn't match this explanation. Sign again.");
    sig = { signer: b.signer, signature: b.signature, message, at: b.at };
  }

  if (live) {
    const wallets = new Set([...v.contract.maker.wallets, v.contract.maker.payoutWallet].filter(Boolean));
    if (sig) {
      if (!wallets.has(sig.signer!)) return bad("This wallet isn't one of the maker's wallets on record for this contract.", 403);
      if (v.days.some((d) => d.judgment.explanations.some((x) => x.signature === sig!.signature))) return bad("This signed explanation is already recorded.", 409);
    } else if (!writable) {
      const at = new Date().toISOString();
      return Response.json({
        error: "On a live contract the maker signs an explanation with one of their wallets on record. Sign the message below and send it again with signer, signature and at.",
        sign: { message: makerMessage({ ...fields, at }), at, wallets: [...wallets] },
      }, { status: 403 });
    }
  } else if (!writable) return bad(LIVE_LOCKED, 403);

  const e: MakerExplanation = {
    id: newId("ex"), ...fields, at: sig?.at ?? new Date().toISOString(),
    callId: typeof b.callId === "string" ? b.callId : undefined,
    ...(sig ? { signer: sig.signer, signature: sig.signature, message: sig.message } : {}),
  };
  await w.append("explanations", e);
  const after = (await w.reload()).days.find((d) => d.judgment.day === b.day)!;
  const f = after.judgment.findings.find((x) => x.evidence?.explanationId === e.id);
  const accepted = f?.kind === "explanation_accepted";
  const paid = before.settlement?.status === "confirmed";
  return Response.json({
    explanation: e, accepted, finding: f,
    payBefore: before.judgment.payUsd, payAfter: after.judgment.payUsd,
    say: (accepted
      ? `The data supports that. Today's pay goes from ${usd(before.judgment.payUsd)} to ${usd(after.judgment.payUsd)}.`
      : `I've recorded it, but the data doesn't support it: ${f?.detail.replace(/^“[^”]*” /, "") ?? "no matching data."} Pay stays at ${usd(after.judgment.payUsd)}.`)
      + (paid ? " This day was already paid on chain, so the founder decides whether anything more is released." : ""),
  });
}
