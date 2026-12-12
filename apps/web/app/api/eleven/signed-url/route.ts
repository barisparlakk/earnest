import { guard } from "@/lib/guard";

/**
 * Hands the browser a short-lived ElevenLabs session URL, so the API key stays on the server. Only for this
 * site's own pages, and a few calls per visitor, since each call spends credit.
 */
export async function GET(req: Request) {
  const stop = await guard(req, "call");
  if (stop) return stop;
  const kind = new URL(req.url).searchParams.get("kind") === "founder" ? "founder" : "maker";
  const key = process.env.ELEVENLABS_API_KEY;
  const agentId = kind === "founder" ? process.env.ELEVENLABS_FOUNDER_AGENT_ID : process.env.ELEVENLABS_MAKER_AGENT_ID;
  if (!key || !agentId) {
    return Response.json({ error: "Calls aren't set up here yet. Run `pnpm earnest voice setup` with ELEVENLABS_API_KEY in .env." }, { status: 503 });
  }
  const r = await fetch(`https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id=${encodeURIComponent(agentId)}`, {
    headers: { "xi-api-key": key }, cache: "no-store",
  });
  if (!r.ok) return Response.json({ error: `ElevenLabs answered ${r.status}` }, { status: 502 });
  const { signed_url } = (await r.json()) as { signed_url: string };
  return Response.json({ signedUrl: signed_url });
}
