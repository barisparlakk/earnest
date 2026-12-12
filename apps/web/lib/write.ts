import { openStore } from "@earnest/core/store";
import { DATA_DIR, getView } from "./data";

/** Writes land in the same store the agent uses, under the contract's id. */
export async function storeFor(id: string) {
  const v = await getView(id);
  return { v, store: openStore(DATA_DIR) };
}

export function bad(msg: string, status = 400) {
  return Response.json({ error: msg }, { status });
}

export const clampHour = (n: unknown) => Math.max(0, Math.min(23, Math.round(Number(n))));
export const newId = (p: string) => `${p}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
