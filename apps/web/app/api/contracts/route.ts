import type { Contract } from "@earnest/core";
import { openStore } from "@earnest/core/store";
import { DATA_DIR } from "@/lib/data";
import { bad } from "@/lib/write";
import { guard, readJson } from "@/lib/guard";

/** Saves a new contract where the agent picks it up: the shared Supabase store, or the data folder next to the agent. */
export async function POST(req: Request) {
  const stop = await guard(req, "write");
  if (stop) return stop;
  const c = (await readJson(req)) as Contract | null;
  if (!c || !/^[A-Z]{2,5}-[0-9]{3,6}$/.test(c.id ?? "")) return bad("A contract with a valid id is required");
  if (!c.venues?.cex?.length && !c.venues?.pools?.length) return bad("Add at least one exchange or pool");
  const store = openStore(DATA_DIR);
  // A shared store is reachable from a public site, so saving contracts there is off unless asked for.
  if (store.kind === "supabase" && process.env.EARNEST_WEB_CONTRACTS !== "on") {
    return bad("This copy of the app doesn't save contracts. Download the file and add it with the agent.", 501);
  }
  if (await store.getContract(c.id)) return bad("A contract with that id already exists", 409);
  try {
    await store.saveContract({ ...c, sample: false, createdAt: new Date().toISOString() });
  } catch {
    return bad("This copy of the app can't write contracts. Download the file and add it with the agent.", 501);
  }
  return Response.json({ ok: true, id: c.id });
}
