import type { CallRecord } from "@earnest/core";
import { LIVE_LOCKED, bad, storeFor } from "@/lib/write";

/** Saves a finished call's transcript next to the day it was about. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const b = await req.json().catch(() => null);
  if (!b || typeof b.id !== "string" || typeof b.day !== "string" || !Array.isArray(b.transcript)) return bad("id, day and transcript are required");
  const { v, store, writable } = await storeFor(id);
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
  await store.append(v.contract.id, "calls", call);
  return Response.json({ ok: true });
}
