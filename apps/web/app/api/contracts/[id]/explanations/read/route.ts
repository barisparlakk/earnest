import { CATEGORY_MEANING } from "@earnest/core";
import { readStatement } from "@/lib/ai";
import { getView } from "@/lib/data";
import { bad, NO_CONTRACT } from "@/lib/write";
import { guard, readJson } from "@/lib/guard";

export const runtime = "nodejs";

/**
 * Reads a maker's explanation, written in their own words, into the form they sign: the breach, the reason and the hours.
 * It records nothing and changes no pay, so it answers on live contracts too. The maker reads the form before signing.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const stop = await guard(req, "ai");
  if (stop) return stop;
  const b = await readJson(req);
  if (!b || typeof b.day !== "string" || typeof b.statement !== "string") return bad("day and statement are required");
  const v = await getView(id);
  if (!v) return bad(NO_CONTRACT, 404);
  const d = v.days.find((x) => x.judgment.day === b.day);
  if (!d) return bad("No such day on this contract", 404);
  const reading = await readStatement(b.statement, d.judgment.breaches);
  return Response.json({ reading, meaning: CATEGORY_MEANING[reading.category] });
}
