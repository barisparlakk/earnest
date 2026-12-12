import type { ExplanationCategory, MakerExplanation } from "@earnest/core";
import { usd } from "@/lib/data";
import { LIVE_LOCKED, NO_CONTRACT, bad, clampHour, newId, storeFor } from "@/lib/write";
import { guard, readJson } from "@/lib/guard";

const CATEGORIES: ExplanationCategory[] = ["exchange_outage", "market_move", "maintenance", "mistake", "other"];

/** Records the maker's explanation for a breach, re-judges the day and says what changed. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const stop = await guard(req, "write");
  if (stop) return stop;
  const b = await readJson(req);
  if (!b || typeof b.day !== "string" || typeof b.statement !== "string") return bad("day and statement are required");
  const category = CATEGORIES.includes(b.category) ? (b.category as ExplanationCategory) : "other";
  const w = await storeFor(id);
  if (!w) return bad(NO_CONTRACT, 404);
  const { v, writable } = w;
  if (!writable) return bad(LIVE_LOCKED, 403);
  const before = v.days.find((d) => d.judgment.day === b.day);
  if (!before) return bad("No such day on this contract", 404);
  const breach = before.judgment.breaches.find((x) => x.id === b.breachId) ?? before.judgment.breaches[0];
  const e: MakerExplanation = {
    id: newId("ex"), contractId: v.contract.id, day: b.day, at: new Date().toISOString(), category,
    breachId: breach?.id ?? "", fromHour: clampHour(b.fromHour ?? breach?.fromHour ?? 0), toHour: clampHour(b.toHour ?? breach?.toHour ?? 23),
    venue: typeof b.venue === "string" && b.venue ? b.venue : breach?.component === "pool" ? undefined : breach?.venue,
    statement: String(b.statement).slice(0, 600), callId: typeof b.callId === "string" ? b.callId : undefined,
  };
  await w.append("explanations", e);
  const after = (await w.reload()).days.find((d) => d.judgment.day === b.day)!;
  const f = after.judgment.findings.find((x) => x.evidence?.explanationId === e.id);
  const accepted = f?.kind === "explanation_accepted";
  return Response.json({
    explanation: e, accepted, finding: f,
    payBefore: before.judgment.payUsd, payAfter: after.judgment.payUsd,
    say: accepted
      ? `The data supports that. Today's pay goes from ${usd(before.judgment.payUsd)} to ${usd(after.judgment.payUsd)}.`
      : `I've recorded it, but the data doesn't support it: ${f?.detail.replace(/^“[^”]*” /, "") ?? "no matching data."} Pay stays at ${usd(after.judgment.payUsd)}.`,
  });
}
