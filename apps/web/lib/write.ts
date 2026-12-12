import { openStore } from "@earnest/core/store";
import { DATA_DIR, getView, type View } from "./data";

/**
 * Calls, explanations and founder decisions change what a live contract pays, and a deployed site is public.
 * The sample always takes them; a live contract only where EARNEST_LIVE_WRITES=on (the operator's own copy).
 */
export function canWrite(v: View) {
  return v.source === "preview" || process.env.EARNEST_LIVE_WRITES === "on";
}

export const LIVE_LOCKED = "This copy of the app doesn't take calls or decisions on a live contract. Try them on the sample contract.";

/** Writes land in the same store the agent uses, under the contract's id. */
export async function storeFor(id: string) {
  const v = await getView(id);
  return { v, store: openStore(DATA_DIR), writable: canWrite(v) };
}

export function bad(msg: string, status = 400) {
  return Response.json({ error: msg }, { status });
}

export const clampHour = (n: unknown) => Math.max(0, Math.min(23, Math.round(Number(n))));
export const newId = (p: string) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
