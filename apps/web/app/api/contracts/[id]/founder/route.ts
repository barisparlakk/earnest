import type { FounderChoice, FounderDecision } from "@earnest/core";
import { usd } from "@/lib/data";
import { LIVE_LOCKED, NO_CONTRACT, bad, newId, storeFor } from "@/lib/write";
import { guard, readJson } from "@/lib/guard";

const CHOICES: FounderChoice[] = ["approve_hold", "release_full", "release_pct"];

/** Records the founder's decision on a hold. Held money stays in escrow either way until released. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const stop = await guard(req, "write");
  if (stop) return stop;
  const b = await readJson(req);
  if (!b || typeof b.day !== "string" || !CHOICES.includes(b.choice)) return bad("day and a valid choice are required");
  const w = await storeFor(id);
  if (!w) return bad(NO_CONTRACT, 404);
  const { v, writable } = w;
  if (!writable) return bad(LIVE_LOCKED, 403);
  const before = v.days.find((d) => d.judgment.day === b.day);
  if (!before) return bad("No such day on this contract", 404);
  const d: FounderDecision = {
    id: newId("fd"), contractId: v.contract.id, day: b.day, at: new Date().toISOString(), choice: b.choice,
    releasePct: b.choice === "release_pct" ? Math.max(0, Math.min(100, Number(b.releasePct) || 0)) : undefined,
    statement: String(b.statement ?? "").slice(0, 600), callId: typeof b.callId === "string" ? b.callId : undefined,
  };
  await w.append("founder", d);
  const after = (await w.reload()).days.find((x) => x.judgment.day === b.day)!;
  return Response.json({
    decision: d, payBefore: before.judgment.payUsd, payAfter: after.judgment.payUsd, heldAfter: after.judgment.heldUsd,
    say: `Recorded. ${usd(after.judgment.payUsd)} goes to the maker and ${usd(after.judgment.heldUsd)} stays in escrow.`,
  });
}
