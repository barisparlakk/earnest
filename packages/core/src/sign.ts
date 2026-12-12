/**
 * What a founder signs to rule on a held day, and how the signature is checked. WebCrypto only, so the same
 * code runs in the browser and on the server.
 */
import type { FounderChoice } from "./types";

export function founderMessage(d: { contractId: string; day: string; choice: FounderChoice; releasePct?: number; at: string }): string {
  const pct = d.choice === "release_pct" ? ` pct=${d.releasePct ?? 0}` : "";
  return `earnest:v1 founder ${d.contractId} ${d.day} ${d.choice}${pct} at=${d.at}\nSigning records this decision on the day's statement. It moves no funds and costs nothing.`;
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
export async function verifyFounderSignature(a: { message: string; signature: string; signer: string }): Promise<boolean> {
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
