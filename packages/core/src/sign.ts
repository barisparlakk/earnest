/**
 * What a founder signs to rule on a held day, and how the signature is checked. WebCrypto only, so the same
 * code runs in the browser and on the server.
 */
import type { ExplanationCategory, FounderChoice } from "./types";

export function founderMessage(d: { contractId: string; day: string; choice: FounderChoice; releasePct?: number; at: string }): string {
  const pct = d.choice === "release_pct" ? ` pct=${d.releasePct ?? 0}` : "";
  return `earnest:v1 founder ${d.contractId} ${d.day} ${d.choice}${pct} at=${d.at}\nSigning records this decision on the day's statement. It moves no funds and costs nothing.`;
}

/** The longest explanation a maker can sign: the same limit the server keeps for an unsigned one. */
export const MAKER_STATEMENT_MAX = 600;

/** The statement as it is signed and stored: line breaks made plain, trimmed, cut at the limit. */
export function makerStatement(text: string): string {
  return text.replace(/\r\n?/g, "\n").trim().slice(0, MAKER_STATEMENT_MAX);
}

/**
 * What a maker signs to put an explanation on a day's statement. The text names the breach, the reason and the
 * hours it covers, then carries the statement itself, so the wallet shows the maker exactly what Earnest will check.
 */
export function makerMessage(d: {
  contractId: string; day: string; breachId?: string; category: ExplanationCategory;
  fromHour: number; toHour: number; venue?: string; statement: string; at: string;
}): string {
  return `earnest:v1 maker ${d.contractId} ${d.day} ${d.category} breach=${d.breachId || "none"} hours=${d.fromHour}-${d.toHour} venue=${d.venue || "any"} at=${d.at}\n`
    + `${makerStatement(d.statement)}\n`
    + "Signing records this explanation on the day's statement. Earnest checks it against the data before it changes any pay. It moves no funds and costs nothing.";
}

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/** Decodes a base58 string (a Solana address or signature). Throws on a character outside the alphabet. */
export function base58Decode(s: string): Uint8Array {
  let zeros = 0;
  while (zeros < s.length && s[zeros] === "1") zeros++;
  const bytes: number[] = [];
  for (let i = zeros; i < s.length; i++) {
    let carry = ALPHABET.indexOf(s[i]);
    if (carry < 0) throw new Error(`Not base58: ${s[i]}`);
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) { bytes.push(carry & 0xff); carry >>= 8; }
  }
  const out = new Uint8Array(zeros + bytes.length);
  for (let i = 0; i < bytes.length; i++) out[zeros + i] = bytes[bytes.length - 1 - i];
  return out;
}

function base64Decode(s: string): Uint8Array {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(s)) throw new Error("Not base64");
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** True only when `signature` (base64) is an ed25519 signature of `message` by the wallet at `signer` (base58). Never throws. */
export async function verifySignature(a: { message: string; signature: string; signer: string }): Promise<boolean> {
  try {
    const pub = base58Decode(a.signer);
    const sig = base64Decode(a.signature);
    if (pub.length !== 32 || sig.length !== 64) return false;
    const key = await crypto.subtle.importKey("raw", pub as BufferSource, { name: "Ed25519" }, false, ["verify"]);
    return await crypto.subtle.verify("Ed25519", key, sig as BufferSource, new TextEncoder().encode(a.message) as BufferSource);
  } catch {
    return false;
  }
}

/** A founder's signed decision. */
export const verifyFounderSignature = verifySignature;
/** A maker's signed explanation. */
export const verifyMakerSignature = verifySignature;

const REASONS: ExplanationCategory[] = ["exchange_outage", "market_move", "maintenance", "mistake", "other"];
const clampHour = (n: unknown) => Math.max(0, Math.min(23, Math.round(Number(n)) || 0));

/**
 * The fields of an explanation as Earnest records and signs them, from what a form, a call or an agent sent. The browser
 * builds the text to sign with this and the server rebuilds it with this, so both sign and check the same words.
 * An unknown reason is "other"; missing hours are the breach's; a pool breach has no venue.
 */
export function explanationFields(
  input: { category?: unknown; fromHour?: unknown; toHour?: unknown; venue?: unknown; statement?: unknown },
  breach: { id: string; component: string; venue: string; fromHour: number; toHour: number } | undefined,
): { category: ExplanationCategory; breachId: string; fromHour: number; toHour: number; venue?: string; statement: string } {
  return {
    category: REASONS.includes(input.category as ExplanationCategory) ? (input.category as ExplanationCategory) : "other",
    breachId: breach?.id ?? "",
    fromHour: clampHour(input.fromHour ?? breach?.fromHour ?? 0),
    toHour: clampHour(input.toHour ?? breach?.toHour ?? 23),
    venue: typeof input.venue === "string" && input.venue ? input.venue : breach?.component === "pool" ? undefined : breach?.venue,
    statement: makerStatement(String(input.statement ?? "")),
  };
}
