import { writeBrief } from "@/lib/ai";
import { getView } from "@/lib/data";
import { bad, NO_CONTRACT } from "@/lib/write";
import { guard } from "@/lib/guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The day in a few sentences, worded by the language model when one is set up and keeps to the statement's figures. */
export async function GET(req: Request, { params }: { params: Promise<{ id: string; day: string }> }) {
  const { id, day } = await params;
  const stop = await guard(req, "ai");
  if (stop) return stop;
  const v = await getView(id);
  if (!v) return bad(NO_CONTRACT, 404);
  const d = v.days.find((x) => x.judgment.day === day);
  if (!d) return bad("No such day on this contract", 404);
  return Response.json(await writeBrief(v.contract, d.judgment));
}
