import { describe, expect, it } from "vitest";
import { canonicalJson, memoFor, sha256Hex } from "@earnest/core";
import { checkMemo, extractCanonical, findMemo, formatReport, matchRaw, verifyRemote, type Fetch } from "../src/verify-remote";

const calls = (n: number) => [{ path: "/simple/price", params: { ids: "x" }, body: { x: { usd: n } } }];
const digest = (n: number) => sha256Hex(canonicalJson(calls(n)));

/** A statement page as Next.js writes it: the prop points at a row ("$2b") that holds the text, its length in bytes. */
function pageWith(canonical: string): string {
  const row = `2b:T${Buffer.byteLength(canonical, "utf8").toString(16)},${canonical}`;
  const flight = `0:{"a":1}\n${row}27:["$","div",null,{"children":[["$","x",null,{"canonical":"$2b","expected":"abc"}]]}]\n`;
  const half = Math.floor(flight.length / 2);
  const push = (s: string) => `<script>self.__next_f.push([1,${JSON.stringify(s)}])</script>`;
  return `<html><body>${push(flight.slice(0, half))}${push(flight.slice(half))}</body></html>`;
}

describe("extractCanonical", () => {
  it("reads the evidence out of the page's data rows, including text with multi-byte characters and a row split over two chunks", () => {
    const canonical = canonicalJson({ day: "2026-12-12", note: "Düsseldorf – 日本", version: "earnest-evidence/1" });
    expect(extractCanonical(pageWith(canonical))).toBe(canonical);
  });
  it("takes a short inline string as it is", () => {
    const html = `<script>self.__next_f.push([1,${JSON.stringify('1:{"canonical":"{\\"day\\":\\"2026-12-12\\"}"}\n')}])</script>`;
    expect(extractCanonical(html)).toBe('{"day":"2026-12-12"}');
  });
  it("returns null when the page has no evidence", () => {
    expect(extractCanonical("<html></html>")).toBeNull();
  });
});

describe("memo checks", () => {
  const sha = "a".repeat(64);
  const memo = memoFor("EAR-0005", "2026-12-12", 0.95, sha);
  it("finds the memo in a program log line", () => {
    expect(findMemo(["", `Program log: Memo (len 98): "${memo}"`])).toBe(memo);
    expect(findMemo(["Program log: nothing"])).toBeNull();
  });
  it("accepts a memo for this contract and day with the evidence's hash", () => {
    expect(checkMemo(memo, "EAR-0005", "2026-12-12", sha)).toEqual({ ok: true, memoSha256: sha, problems: [] });
  });
  it("names each way a memo can disagree", () => {
    const r = checkMemo(memo, "EAR-0003", "2026-12-11", "b".repeat(64));
    expect(r.ok).toBe(false);
    expect(r.problems).toHaveLength(3);
  });
  it("fails without a memo", () => {
    expect(checkMemo(null, "EAR-0005", "2026-12-12", sha).ok).toBe(false);
  });
});

describe("matchRaw", () => {
  it("matches raw entries to readings by time, and counts the readings that have none", async () => {
    const samples = [
      { t: "2026-12-12T21:00:00.000Z" },
      { t: "2026-12-12T22:40:00.000Z", rawDigest: await digest(1) },
      { t: "2026-12-12T23:00:00.000Z", rawDigest: await digest(2) },
    ];
    const r = await matchRaw(samples, [{ t: samples[1].t, calls: calls(1) }, { t: samples[2].t, calls: calls(2) }]);
    expect(r).toEqual({ matched: 2, present: 2, withoutRaw: 1, failures: [] });
  });
  it("fails an entry whose answers were changed", async () => {
    const samples = [{ t: "2026-12-12T22:40:00.000Z", rawDigest: await digest(1) }];
    const r = await matchRaw(samples, [{ t: samples[0].t, calls: calls(9) }]);
    expect(r.matched).toBe(0);
    expect(r.failures).toHaveLength(1);
  });
  it("fails an entry with no reading, or a reading with no digest", async () => {
    const r = await matchRaw([{ t: "2026-12-12T22:40:00.000Z" }], [{ t: "2026-12-12T22:40:00.000Z", calls: calls(1) }, { t: "2026-12-12T22:50:00.000Z", calls: calls(1) }]);
    expect(r.failures).toHaveLength(2);
  });
});

describe("verifyRemote with a fake network", () => {
  async function setup(opts: { memoSha?: string; rawCalls?: number; evidenceRoute?: boolean } = {}) {
    const samples = [{ source: "live", t: "2026-12-12T21:00:00.000Z" }, { source: "live", t: "2026-12-12T22:40:00.000Z", rawDigest: await digest(1) }];
    const canonical = canonicalJson({ contract: { id: "EAR-9" }, day: "2026-12-12", samples, version: "earnest-evidence/1" });
    const sha = await sha256Hex(canonical);
    const memo = memoFor("EAR-9", "2026-12-12", 1, opts.memoSha ?? sha);
    const urls: string[] = [];
    const fake: Fetch = async (url) => {
      urls.push(url);
      const json = (v: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(v) });
      if (url.includes("/evidence/")) return opts.evidenceRoute === false ? { ok: false, status: 404, text: async () => "" } : { ok: true, status: 200, text: async () => canonical };
      if (url.includes("/app/contracts/")) return { ok: true, status: 200, text: async () => pageWith(canonical) };
      if (url.endsWith("/api/mcp")) return json({ result: { content: [{ type: "text", text: JSON.stringify({ evidence: { sha256: sha, frozen: true, signature: "sig1", explorer: "https://explorer.solana.com/tx/sig1?cluster=devnet" } }) }] } });
      if (url.includes("/raw/")) return json({ records: [{ t: samples[1].t, calls: calls(opts.rawCalls ?? 1) }] });
      return json({ result: { transaction: { message: { instructions: [{ parsed: memo }] } }, meta: { logMessages: [] } } });
    };
    return { fake, urls, sha };
  }

  it("verifies a day whose memo and raw answers match", async () => {
    const { fake, urls, sha } = await setup();
    const r = await verifyRemote("EAR-9", "2026-12-12", { fetch: fake, site: "https://example.test/" });
    expect(r.ok).toBe(true);
    expect(r.evidenceSha256).toBe(sha);
    expect(r.raw).toMatchObject({ matched: 1, present: 1, withoutRaw: 1 });
    expect(urls).toContain("https://api.devnet.solana.com");
    expect(formatReport(r)).toContain("hash matches  yes");
  });
  it("falls back to the statement page when the site has no evidence route", async () => {
    const { fake, urls, sha } = await setup({ evidenceRoute: false });
    const r = await verifyRemote("EAR-9", "2026-12-12", { fetch: fake, site: "https://example.test/" });
    expect(r.ok).toBe(true);
    expect(r.evidenceSha256).toBe(sha);
    expect(urls).toContain("https://example.test/app/contracts/EAR-9/2026-12-12");
  });
  it("fails when the memo on chain carries another hash", async () => {
    const { fake } = await setup({ memoSha: "c".repeat(64) });
    const r = await verifyRemote("EAR-9", "2026-12-12", { fetch: fake });
    expect(r.ok).toBe(false);
    expect(r.hashMatches).toBe(false);
  });
  it("fails when a raw answer doesn't hash to its digest", async () => {
    const { fake } = await setup({ rawCalls: 5 });
    const r = await verifyRemote("EAR-9", "2026-12-12", { fetch: fake });
    expect(r.hashMatches).toBe(true);
    expect(r.ok).toBe(false);
  });
});
