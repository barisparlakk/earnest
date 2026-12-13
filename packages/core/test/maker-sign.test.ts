import { describe, expect, it } from "vitest";
import { MAKER_STATEMENT_MAX, base58Decode, explanationFields, makerMessage, makerStatement, verifyMakerSignature } from "../src/index";

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58Encode(b: Uint8Array): string {
  let zeros = 0;
  while (zeros < b.length && b[zeros] === 0) zeros++;
  const digits: number[] = [];
  for (let i = zeros; i < b.length; i++) {
    let carry = b[i];
    for (let j = 0; j < digits.length; j++) { carry += digits[j] << 8; digits[j] = carry % 58; carry = (carry / 58) | 0; }
    while (carry > 0) { digits.push(carry % 58); carry = (carry / 58) | 0; }
  }
  return "1".repeat(zeros) + digits.reverse().map((d) => ALPHABET[d]).join("");
}
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
async function wallet() {
  const kp = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"])) as CryptoKeyPair;
  const pub = new Uint8Array(await crypto.subtle.exportKey("raw", kp.publicKey));
  const sign = async (m: string) => b64(new Uint8Array(await crypto.subtle.sign("Ed25519", kp.privateKey, new TextEncoder().encode(m))));
  return { signer: base58Encode(pub), sign };
}

const at = "2026-12-12T10:00:00.000Z";
const base = { contractId: "EAR-0005", day: "2026-12-11", breachId: "EAR-0005:2026-12-11:depth:gate:10", category: "exchange_outage" as const, fromHour: 10, toHour: 13, venue: "gate", at };

describe("makerMessage", () => {
  it("names the breach, the reason and the hours on the first line, then the statement, then what signing does", () => {
    const m = makerMessage({ ...base, statement: "  Gate's API was down.\r\n" });
    const lines = m.split("\n");
    expect(lines[0]).toBe(`earnest:v1 maker EAR-0005 2026-12-11 exchange_outage breach=${base.breachId} hours=10-13 venue=gate at=${at}`);
    expect(lines[1]).toBe("Gate's API was down.");
    expect(lines[2]).toMatch(/moves no funds and costs nothing\.$/);
  });
  it("writes none and any when there is no breach or venue, and cuts the statement at the limit", () => {
    const m = makerMessage({ ...base, breachId: undefined, venue: undefined, statement: "x".repeat(MAKER_STATEMENT_MAX + 50) });
    expect(m.split("\n")[0]).toContain("breach=none hours=10-13 venue=any");
    expect(m.split("\n")[1]).toHaveLength(MAKER_STATEMENT_MAX);
    expect(makerStatement("a\r\nb")).toBe("a\nb");
  });
});

describe("verifyMakerSignature", () => {
  it("accepts the maker's signature on the exact text and nothing else", async () => {
    const w = await wallet();
    const message = makerMessage({ ...base, statement: "Gate's API was down." });
    const signature = await w.sign(message);
    expect(base58Decode(w.signer)).toHaveLength(32);
    expect(await verifyMakerSignature({ message, signature, signer: w.signer })).toBe(true);
    // A different reason, more hours or another statement is a different message.
    expect(await verifyMakerSignature({ message: makerMessage({ ...base, category: "market_move", statement: "Gate's API was down." }), signature, signer: w.signer })).toBe(false);
    expect(await verifyMakerSignature({ message: makerMessage({ ...base, toHour: 20, statement: "Gate's API was down." }), signature, signer: w.signer })).toBe(false);
    expect(await verifyMakerSignature({ message: makerMessage({ ...base, statement: "Something else." }), signature, signer: w.signer })).toBe(false);
    const other = await wallet();
    expect(await verifyMakerSignature({ message, signature, signer: other.signer })).toBe(false);
    expect(await verifyMakerSignature({ message, signature: "not base64!", signer: w.signer })).toBe(false);
  });
});

describe("explanationFields", () => {
  const breach = { id: "b1", component: "depth", venue: "gate", fromHour: 10, toHour: 13 };
  it("fills what's missing from the breach and keeps what was given", () => {
    expect(explanationFields({ statement: " down " }, breach)).toEqual({ category: "other", breachId: "b1", fromHour: 10, toHour: 13, venue: "gate", statement: "down" });
    expect(explanationFields({ category: "market_move", fromHour: 11.4, toHour: 99, venue: "okx", statement: "x" }, breach))
      .toEqual({ category: "market_move", breachId: "b1", fromHour: 11, toHour: 23, venue: "okx", statement: "x" });
  });
  it("gives a pool breach no venue, and no breach none", () => {
    expect(explanationFields({ statement: "x" }, { ...breach, component: "pool" }).venue).toBeUndefined();
    expect(explanationFields({ statement: "x" }, undefined)).toMatchObject({ breachId: "", fromHour: 0, toHour: 23, venue: undefined });
  });
});
