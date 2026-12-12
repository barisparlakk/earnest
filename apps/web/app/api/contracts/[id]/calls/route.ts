import type { CallRecord } from "@earnest/core";
import { LIVE_LOCKED, NO_CONTRACT, bad, storeFor } from "@/lib/write";
import { guard, readJson } from "@/lib/guard";

/** Saves a finished call's transcript next to the day it was about. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const stop = await guard(req, "write");
  if (stop) return stop;
  const b = await readJson(req);
  if (!b || typeof b.id !== "string" || typeof b.day !== "string" || !Array.isArray(b.transcript)) return bad("id, day and transcript are required");
  const w = await storeFor(id);
  if (!w) return bad(NO_CONTRACT, 404);
  const { v, writable } = w;
  if (!writable) return bad(LIVE_LOCKED, 403);
  const call: CallRecord = {
    id: b.id, kind: b.kind === "founder" ? "founder" : "maker", contractId: v.contract.id, day: b.day,
    breachId: typeof b.breachId === "string" ? b.breachId : undefined,
    startedAt: String(b.startedAt ?? new Date().toISOString()), endedAt: new Date().toISOString(),
    conversationId: typeof b.conversationId === "string" ? b.conversationId : undefined,
    transcript: b.transcript.slice(0, 200).map((t: { role: string; text: string; at: string }) => ({
      role: t.role === "agent" ? "agent" : "user", text: String(t.text).slice(0, 2000), at: String(t.at),
    })),
    outcome: typeof b.outcome === "string" ? b.outcome.slice(0, 400) : undefined,
  };
  await w.append("calls", call);
  return Response.json({ ok: true });
}
