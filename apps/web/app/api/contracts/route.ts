import type { Contract } from "@earnest/core";
import { Store } from "@earnest/core/store";
import { DATA_DIR } from "@/lib/data";
import { bad } from "@/lib/write";

/** Saves a new contract where the local agent picks it up. Works when the app runs next to the agent. */
export async function POST(req: Request) {
  const c = (await req.json().catch(() => null)) as Contract | null;
  if (!c || !/^[A-Z]{2,5}-[0-9]{3,6}$/.test(c.id ?? "")) return bad("A contract with a valid id is required");
  if (!c.venues?.cex?.length && !c.venues?.pools?.length) return bad("Add at least one exchange or pool");
  const store = new Store(DATA_DIR);
  if (store.getContract(c.id)) return bad("A contract with that id already exists", 409);
  try {
    store.saveContract({ ...c, sample: false, createdAt: new Date().toISOString() });
  } catch {
    return bad("This copy of the app can't write contracts. Download the file and add it with the agent.", 501);
  }
  return Response.json({ ok: true, id: c.id });
}
