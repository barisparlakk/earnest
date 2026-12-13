import { noticeText, type NoticeParty } from "@earnest/core";
import { getView } from "@/lib/data";
import { noticesOf } from "@/lib/notices";
import { originOf } from "@/lib/mcp";

export const dynamic = "force-dynamic";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * The notices the agent sent on a contract. JSON by default; ?format=atom is an Atom feed any feed reader can follow,
 * so the maker and the founder hear from the agent without an account anywhere. ?to=maker or ?to=founder keeps theirs.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const url = new URL(req.url);
  const toRaw = url.searchParams.get("to");
  const to: NoticeParty | undefined = toRaw === "maker" || toRaw === "founder" ? toRaw : undefined;
  if (toRaw && !to) return Response.json({ error: "to is maker or founder" }, { status: 400 });
  const v = await getView(id.toUpperCase());
  if (!v) return Response.json({ error: "No such contract" }, { status: 404 });
  const notices = await noticesOf(v, to);
  const origin = originOf(req);
  if (url.searchParams.get("format") !== "atom") {
    return Response.json({
      contract: v.contract.id, sample: v.source === "preview", to: to ?? "all",
      notices: notices.map((n) => ({ ...n, url: `${origin}${n.path}` })),
    }, { headers: { "cache-control": "no-store" } });
  }
  const self = `${origin}/api/contracts/${v.contract.id}/notices?format=atom${to ? `&to=${to}` : ""}`;
  const who = to === "maker" ? `${v.contract.maker.name}, maker` : to === "founder" ? `${v.contract.team.founderName}, founder` : "the maker and the founder";
  const updated = notices[0]?.at ?? v.contract.createdAt;
  const xml = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>${esc(`Earnest ${v.contract.id} (${v.contract.token.symbol}): notices to ${who}`)}</title>
  <id>${esc(self)}</id>
  <link rel="self" href="${esc(self)}"/>
  <link href="${esc(`${origin}/app/contracts/${v.contract.id}/notices`)}"/>
  <updated>${updated}</updated>
  <author><name>Earnest agent</name></author>
${notices.map((n) => `  <entry>
    <id>urn:earnest:notice:${esc(n.id)}</id>
    <title>${esc(n.subject)}</title>
    <link href="${esc(`${origin}${n.path}`)}"/>
    <updated>${n.at}</updated>
    <published>${n.at}</published>
    <content type="text">${esc(noticeText(n, origin))}</content>
  </entry>`).join("\n")}
</feed>
`;
  return new Response(xml, { headers: { "content-type": "application/atom+xml; charset=utf-8", "cache-control": "no-store" } });
}
