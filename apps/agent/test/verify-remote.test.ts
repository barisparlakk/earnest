import { describe, expect, it } from "vitest";
import { canonicalJson, memoFor, sha256Hex } from "@earnest/core";
import { checkChain, checkMemo, extractCanonical, findMemo, formatReport, matchRaw, verifyRemote, type Fetch } from "../src/verify-remote";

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

const VAULT = "3LikfpFnDUxvUt5buTTnA8JvnUd7UU3p8AbyAF7RGq1j";
const MAKER = "BaQztgBpvLZfMAMmD2nqmSNLqDpcE7PK31YMNFGS1jgD";
const STRANGER = "StrangerWa11et1111111111111111111111111111111";
const MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
const tb = (accountIndex: number, owner: string, amount: string) => ({ accountIndex, mint: MINT, owner, uiTokenAmount: { amount } });

/** A day's payment as getTransaction gives it: the vault pays the fee and 468490 units go to the maker's wallet. */
function paymentTx(over: { payer?: string; from?: string; sent?: string; to?: string; memo?: string; err?: unknown; vaultSigns?: boolean } = {}) {
  return {
    transaction: { message: {
      accountKeys: [{ pubkey: over.payer ?? VAULT, signer: true }, { pubkey: "VaultAta", signer: false }, { pubkey: "MakerAta", signer: false }],
      instructions: over.memo ? [{ parsed: over.memo }] : [],
    } },
    meta: {
      err: over.err ?? null, logMessages: [],
      preTokenBalances: [tb(1, over.from ?? VAULT, "1000000")],
      postTokenBalances: [tb(1, over.from ?? VAULT, String(1_000_000 - Number(over.sent ?? "468490"))), tb(2, over.to ?? MAKER, over.sent ?? "468490")],
    },
  };
}

describe("checkChain", () => {
  const facts = { vault: VAULT, payout: MAKER, mint: MINT, listedUnits: 468_490n, dailyUnits: 493_150n, centUnits: 10n, daily: true, bps: 9500 };
  const failed = (cs: { ok: boolean; name: string }[]) => cs.filter((c) => !c.ok).map((c) => c.name);
  it("passes the vault's own payment", () => {
    expect(failed(checkChain(paymentTx(), facts))).toEqual([]);
  });
  it("fails when someone else signed and paid the fee", () => {
    // A stranger sending its own USDC to the maker with the vault's memo text: the vault neither signed nor paid.
    expect(failed(checkChain(paymentTx({ payer: STRANGER, from: STRANGER }), facts))).toEqual(expect.arrayContaining(["signer", "USDC left the vault"]));
  });
  it("fails when the USDC went to another wallet", () => {
    expect(failed(checkChain(paymentTx({ to: STRANGER }), facts))).toContain("USDC reached the maker's payout wallet");
  });
  it("fails when the amount differs from the one the site lists by more than a unit, and accepts one unit", () => {
    expect(failed(checkChain(paymentTx({ sent: "468492" }), facts))).toContain("amount equals what the site lists");
    expect(failed(checkChain(paymentTx({ sent: "468491" }), facts))).toEqual([]);
  });
  it("fails when the amount isn't what the memo's share of the day's fee implies", () => {
    expect(failed(checkChain(paymentTx({ sent: "200000" }), { ...facts, listedUnits: 200_000n }))).toContain("amount follows from the memo's share");
  });
  it("fails a transaction that failed on chain", () => {
    expect(failed(checkChain(paymentTx({ err: { InstructionError: [0, "Custom"] } }), facts))).toContain("transaction succeeded");
  });
  it("fails when the site has no vault address for the contract", () => {
    expect(failed(checkChain(paymentTx(), { ...facts, vault: null }))).toContain("vault address");
  });
  it("expects no USDC for a day that pays nothing, and fails if some moved", () => {
    const none = { ...paymentTx(), meta: { err: null, preTokenBalances: [], postTokenBalances: [] } };
    expect(failed(checkChain(none, { ...facts, bps: 0, listedUnits: null }))).toEqual([]);
    expect(failed(checkChain(paymentTx(), { ...facts, bps: 0 }))).toContain("no USDC moved");
  });
  it("accepts a Squads payment: the agent member pays the fee and the vault PDA's USDC leaves", () => {
    expect(failed(checkChain(paymentTx({ payer: "AgentMember" }), facts))).toEqual([]);
  });
  it("fails, rather than passes, when the contract page gave no payout wallet to compare the receiver with", () => {
    const c = checkChain(paymentTx(), { ...facts, payout: null }).find((x) => x.name === "USDC reached the maker's payout wallet")!;
    expect(c.ok).toBe(false);
    expect(c.detail).toContain("couldn't read the payout wallet");
  });
});

describe("verifyRemote with a fake network", () => {
  async function setup(opts: { memoSha?: string; rawCalls?: number; evidenceRoute?: boolean; tx?: Parameters<typeof paymentTx>[0]; vault?: string; day?: string } = {}) {
    const samples = [{ source: "live", t: "2026-12-12T21:00:00.000Z" }, { source: "live", t: "2026-12-12T22:40:00.000Z", rawDigest: await digest(1) }];
    const canonical = canonicalJson({ contract: { id: "EAR-9" }, day: "2026-12-12", samples, version: "earnest-evidence/1" });
    const sha = await sha256Hex(canonical);
    const memo = memoFor("EAR-9", "2026-12-12", 0.95, opts.memoSha ?? sha);
    const urls: string[] = [];
    const tools: string[] = [];
    const fake: Fetch = async (url, init) => {
      urls.push(url);
      const json = (v: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(v) });
      const mcp = (v: unknown) => json({ result: { content: [{ type: "text", text: JSON.stringify(v) }] } });
      if (url.includes("/evidence/")) return opts.evidenceRoute === false ? { ok: false, status: 404, text: async () => "" } : { ok: true, status: 200, text: async () => canonical };
      if (url.endsWith("/payouts")) return { ok: true, status: 200, text: async () => `<dt>Pays to</dt><dd class="code">${MAKER}</dd>` };
      if (url.includes("/app/contracts/")) return { ok: true, status: 200, text: async () => pageWith(canonical) };
      if (url.endsWith("/api/mcp")) {
        const tool = (JSON.parse(init!.body!) as { params: { name: string } }).params.name;
        tools.push(tool);
        if (tool === "list_contracts") return mcp({ contracts: [{ id: "EAR-9", vault: { address: opts.vault ?? VAULT } }] });
        return mcp({
          dailyFeeUsd: 493.15,
          evidence: { sha256: sha, frozen: true, signature: "sig1", explorer: "https://explorer.solana.com/tx/sig1?cluster=devnet", payments: [{ kind: "daily", signature: "sig1", payUsd: 468.49, usdcSent: 0.46849 }] },
        });
      }
      if (url.includes("/raw/")) return json({ records: [{ t: samples[1].t, calls: calls(opts.rawCalls ?? 1) }] });
      return json({ result: paymentTx({ memo, ...opts.tx }) });
    };
    return { fake, urls, tools, sha };
  }

  it("verifies a day whose memo, payment transaction and raw answers match", async () => {
    const { fake, urls, tools, sha } = await setup();
    const r = await verifyRemote("EAR-9", "2026-12-12", { fetch: fake, site: "https://example.test/" });
    expect(r.problems).toEqual([]);
    expect(r.ok).toBe(true);
    expect(r.evidenceSha256).toBe(sha);
    expect(r.raw).toMatchObject({ matched: 1, present: 1, withoutRaw: 1 });
    expect(r.chain.length).toBeGreaterThanOrEqual(5);
    expect(tools).toContain("list_contracts");
    expect(urls).toContain("https://api.devnet.solana.com");
    // The transaction is read once: the memo and the chain checks come from the same answer.
    expect(urls.filter((u) => u === "https://api.devnet.solana.com")).toHaveLength(1);
    const text = formatReport(r);
    expect(text).toContain("hash matches  yes");
    expect(text).toContain("chain check   yes signer");
    expect(text).toContain("expected for readings before 22:39 UTC on 12 December");
  });
  it("fails, and says so, when the payment wasn't signed by the vault the site names", async () => {
    const { fake } = await setup({ tx: { payer: STRANGER, from: STRANGER } });
    const r = await verifyRemote("EAR-9", "2026-12-12", { fetch: fake });
    expect(r.hashMatches).toBe(true);
    expect(r.ok).toBe(false);
    expect(formatReport(r)).toContain("chain check   NO  signer");
  });
  it("fails when the USDC went somewhere other than the contract's payout wallet", async () => {
    const { fake } = await setup({ tx: { to: STRANGER } });
    expect((await verifyRemote("EAR-9", "2026-12-12", { fetch: fake })).ok).toBe(false);
  });
  it("only calls the missing raw answers expected for 12 December", async () => {
    const { fake } = await setup();
    const r = await verifyRemote("EAR-9", "2026-12-12", { fetch: fake });
    expect(formatReport({ ...r, day: "2026-12-13" })).toContain("readings without raw answers: 1");
    expect(formatReport({ ...r, day: "2026-12-13" })).not.toContain("expected for readings");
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
