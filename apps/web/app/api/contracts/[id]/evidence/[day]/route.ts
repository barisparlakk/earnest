import { getView } from "@/lib/data";
import { NO_CONTRACT, bad } from "@/lib/write";

/**
 * One day's evidence, exactly the bytes its hash is taken over: the frozen copy for a paid day, the current one
 * for an open day. The same text the statement's "Download the evidence" button saves.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; day: string }> }) {
  const { id, day } = await params;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return bad("The day should look like 2026-12-09");
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) return bad(NO_CONTRACT, 404);
  const v = await getView(id, "");
  if (!v || v.contract.id !== id) return bad(NO_CONTRACT, 404);
  const d = v.days.find((x) => x.judgment.day === day);
  if (!d) return bad("That day isn't in this contract.", 404);
  return new Response(d.canonical, {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "content-disposition": `inline; filename="earnest-${id}-${day}.json"`,
      "x-evidence-sha256": d.sha256,
      "cache-control": "no-store",
    },
  });
}
