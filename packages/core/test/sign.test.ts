import { describe, expect, it } from "vitest";
import { base58Decode, buildLedger, founderMessage, generatePreview, verifyFounderSignature } from "../src/index";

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

describe("founderMessage", () => {
  it("states the decision on the first line and what signing does on the second", () => {
    expect(founderMessage({ contractId: "EAR-0001", day: "2026-12-11", choice: "approve_hold", at })).toBe(
      `earnest:v1 founder EAR-0001 2026-12-11 approve_hold at=${at}\nSigning records this decision on the day's statement. It moves no funds and costs nothing.`);
    expect(founderMessage({ contractId: "EAR-0001", day: "2026-12-11", choice: "release_pct", releasePct: 40, at }).split("\n")[0])
      .toBe(`earnest:v1 founder EAR-0001 2026-12-11 release_pct pct=40 at=${at}`);
  });
});

describe("base58Decode", () => {
  it("decodes the system program address to 32 zero bytes", () => {
    expect(base58Decode("11111111111111111111111111111111")).toEqual(new Uint8Array(32));
  });
  it("round-trips a generated address to 32 bytes", async () => {
    const { signer } = await wallet();
    expect(base58Decode(signer)).toHaveLength(32);
    expect(base58Encode(base58Decode(signer))).toBe(signer);
  });
  it("rejects characters outside the alphabet", () => {
    expect(() => base58Decode("0OIl")).toThrow();
  });
});

describe("verifyFounderSignature", () => {
  it("accepts a signature by the signer over the exact message", async () => {
    const w = await wallet();
    const message = founderMessage({ contractId: "EAR-0001", day: "2026-12-11", choice: "release_full", at });
    expect(await verifyFounderSignature({ message, signature: await w.sign(message), signer: w.signer })).toBe(true);
  });
  it("rejects a changed message, another signer and malformed input", async () => {
    const w = await wallet();
    const other = await wallet();
    const message = founderMessage({ contractId: "EAR-0001", day: "2026-12-11", choice: "approve_hold", at });
    const signature = await w.sign(message);
    expect(await verifyFounderSignature({ message: message.replace("approve_hold", "release_full"), signature, signer: w.signer })).toBe(false);
    expect(await verifyFounderSignature({ message, signature, signer: other.signer })).toBe(false);
    expect(await verifyFounderSignature({ message, signature: "not base64!", signer: w.signer })).toBe(false);
    expect(await verifyFounderSignature({ message, signature: b64(new Uint8Array(10)), signer: w.signer })).toBe(false);
    expect(await verifyFounderSignature({ message, signature, signer: "0OIl" })).toBe(false);
    expect(await verifyFounderSignature({ message, signature, signer: "1111" })).toBe(false);
    expect(await verifyFounderSignature({ message: "", signature: "", signer: "" })).toBe(false);
  });
});

describe("a signed decision in the ledger", () => {
  it("leaves unsigned days as they were: the 2026-12-11 memo does not change", async () => {
    const l = await buildLedger({ ...generatePreview(), settlements: [] });
    expect(l.days.find((d) => d.judgment.day === "2026-12-11")!.memo)
      .toBe("earnest:v1 EAR-0001 2026-12-11 pay=8792bps sha256=603fbc98603bc1bbeae18336eab75d01c11850a36642de685454ecb96cbd60e6");
  });
  it("names the signing wallet in the decision's finding, only when there is one", async () => {
    const p = generatePreview();
    const day = "2026-12-11";
    const base = { id: "fd1", contractId: "EAR-0001", day, at, choice: "approve_hold" as const, statement: "Approved." };
    const find = async (extra: object) => (await buildLedger({ ...p, settlements: [], founder: [{ ...base, ...extra }] }))
      .days.find((d) => d.judgment.day === day)!.judgment.findings.find((f) => f.kind === "founder_decision")!.detail;
    expect(await find({})).toBe("Approved.");
    expect(await find({ signer: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU" })).toBe("Approved. Signed by wallet 7xKX…gAsU.");
  });
});
