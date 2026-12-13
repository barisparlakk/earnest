import { visitorId } from "./visitor";

/**
 * The write routes and the call URL exist for this site's own pages. Each one checks, before doing anything:
 * the request came from this site, the body is small, and the caller hasn't asked too often.
 */

const MAX_BODY = 64 * 1024;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const LIMITS = {
  /** A voice call spends ElevenLabs credit, so it is the tightest. ElevenLabs also caps each agent per day. */
  call: [{ per: "ip", n: 12, ms: HOUR }, { per: "visitor", n: 25, ms: DAY }],
  write: [{ per: "ip", n: 60, ms: HOUR }, { per: "visitor", n: 200, ms: DAY }],
  /** Reading an explanation or writing a brief may ask the language model, which uses the Groq key's free daily allowance. */
  ai: [{ per: "ip", n: 40, ms: HOUR }, { per: "visitor", n: 150, ms: DAY }],
} as const;

/** True when the browser says the request came from a page on this same site. */
export function sameSite(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  const from = req.headers.get("origin") ?? req.headers.get("referer");
  if (!host || !from) return false;
  try { return new URL(from).host === host; } catch { return false; }
}

const clientIp = (req: Request) =>
  req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";

// Fixed windows kept in memory. They hold per server instance, so they slow a script down rather than wall it off.
const windows = new Map<string, { start: number; n: number }>();
function take(key: string, n: number, ms: number): boolean {
  const now = Date.now();
  if (windows.size > 10_000) for (const [k, w] of windows) if (now - w.start > DAY) windows.delete(k);
  const w = windows.get(key);
  if (!w || now - w.start > ms) { windows.set(key, { start: now, n: 1 }); return true; }
  if (w.n >= n) return false;
  w.n++;
  return true;
}

const refuse = (error: string, status: number) => Response.json({ error }, { status });

/** Null when the request may go on; otherwise the response to send back. */
export async function guard(req: Request, kind: keyof typeof LIMITS): Promise<Response | null> {
  if (!sameSite(req)) return refuse("This only answers requests from Earnest's own pages.", 403);
  const who = { ip: clientIp(req), visitor: (await visitorId()) ?? `ip:${clientIp(req)}` };
  for (const l of LIMITS[kind]) {
    if (!take(`${kind}:${l.per}:${who[l.per]}`, l.n, l.ms)) {
      return refuse(kind === "call" ? "That's the most calls we can start for you for now. Try again later."
        : kind === "ai" ? "That's as many readings as Earnest can make for you for now. Try again later."
        : "Too many changes from here for now. Try again later.", 429);
    }
  }
  return null;
}

/** The request's JSON body, or null if it's missing, malformed or over 64 KB. */
export async function readJson<T = any>(req: Request): Promise<T | null> {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return null;
  const text = await req.text().catch(() => "");
  if (!text || text.length > MAX_BODY) return null;
  try { return JSON.parse(text) as T; } catch { return null; }
}
