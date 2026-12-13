/**
 * `pnpm earnest verify <id> <day> --remote`: check a paid day end to end from public sources only.
 * It reads no env except an optional SOLANA_RPC_URL, needs no keys, opens no store and writes nothing.
 *
 *   1. the day's frozen evidence, read from the statement page on the public site, and its sha256
 *   2. the payment's signature, from the site's MCP server
 *   3. the memo in that transaction, read from a Solana RPC, compared with the evidence hash
 *   4. the CoinGecko answers behind each reading, whose digests the evidence lists
 */
import { canonicalJson, parseMemo, sha256Hex } from "@earnest/core";

export const DEFAULT_SITE = "https://earnest-rust.vercel.app";
export const DEFAULT_RPC = { devnet: "https://api.devnet.solana.com", "mainnet-beta": "https://api.mainnet-beta.solana.com" } as const;

/** What the evidence lists for one reading. */
export interface EvidenceSample { t: string; source?: string; rawDigest?: string; digest?: string }
/** One entry of the raw download: the reading's time and the CoinGecko calls it kept. */
export interface RawEntry { t: string; calls: unknown }

export type Fetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

/**
 * The frozen evidence text, taken out of a statement page. The page hands it to the browser as a prop of the hash
 * check: Next.js sends a long string as its own row of the page's data ("2b:T6bb0,<text>", the length counted in
 * bytes) and refers to it from the prop as "$2b". A short one would be inline.
 */
export function extractCanonical(html: string): string | null {
  const chunks: string[] = [];
  for (const m of html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)) {
    try { chunks.push(JSON.parse(m[1]) as string); } catch { /* a chunk that isn't a string */ }
  }
  const flight = chunks.join("");
  const prop = flight.match(/"canonical":("(?:[^"\\]|\\.)*")/);
  if (!prop) return null;
  const value = JSON.parse(prop[1]) as string;
  const ref = value.match(/^\$([0-9a-f]+)$/);
  if (!ref) return value.startsWith("{") ? value : null;
  const bytes = Buffer.from(flight, "utf8");
  const head = new RegExp(`(?:^|\\n)${ref[1]}:T([0-9a-f]+),`);
  const at = head.exec(flight);
  if (!at) return null;
  const start = Buffer.byteLength(flight.slice(0, at.index + at[0].length), "utf8");
  return bytes.subarray(start, start + parseInt(at[1], 16)).toString("utf8");
}

/** The first Earnest memo in a list of texts: a parsed instruction's memo, or a program log line such as `Program log: Memo (len 98): "earnest:v1 …"`. */
export function findMemo(texts: string[]): string | null {
  for (const t of texts) {
    const m = t.match(/earnest:v1 \S+ \d{4}-\d{2}-\d{2} pay=\d+bps sha256=[0-9a-f]{64}/);
    if (m) return m[0];
  }
  return null;
}

export interface MemoCheck { ok: boolean; memoSha256: string | null; problems: string[] }

/** Whether a memo read from the chain belongs to this contract and day and carries the evidence's hash. */
export function checkMemo(memo: string | null, contractId: string, day: string, evidenceSha256: string): MemoCheck {
  if (!memo) return { ok: false, memoSha256: null, problems: ["No Earnest memo found in the transaction."] };
  const p = parseMemo(memo);
  if (!p) return { ok: false, memoSha256: null, problems: ["The memo isn't in the earnest:v1 format."] };
  const problems: string[] = [];
  if (p.contractId !== contractId) problems.push(`The memo is for contract ${p.contractId}, not ${contractId}.`);
  if (p.day !== day) problems.push(`The memo is for day ${p.day}, not ${day}.`);
  if (p.sha256 !== evidenceSha256) problems.push("The evidence hashes to a different value than the memo carries.");
  return { ok: problems.length === 0, memoSha256: p.sha256, problems };
}

export interface RawMatch {
  /** Raw entries whose calls hash to the digest the evidence lists for that reading. */
  matched: number;
  /** Raw entries present for the day. */
  present: number;
  /** Readings in the evidence that have no raw entry (every reading before the raw answers were kept). */
  withoutRaw: number;
  /** Raw entries that don't match, and why. */
  failures: string[];
}

/** Matches each raw entry to the reading with the same time and recomputes sha256(canonicalJson(calls)). */
export async function matchRaw(samples: EvidenceSample[], entries: RawEntry[]): Promise<RawMatch> {
  const byTime = new Map(samples.map((s) => [s.t, s]));
  const seen = new Set<string>();
  const failures: string[] = [];
  let matched = 0;
  for (const e of entries) {
    const s = byTime.get(e.t);
    if (!s) { failures.push(`${e.t}: the evidence has no reading at this time.`); continue; }
    if (seen.has(e.t)) { failures.push(`${e.t}: two raw entries for one reading.`); continue; }
    seen.add(e.t);
    if (!s.rawDigest) { failures.push(`${e.t}: the evidence lists no rawDigest for this reading.`); continue; }
    const got = await sha256Hex(canonicalJson(e.calls));
    if (got === s.rawDigest) matched++;
    else failures.push(`${e.t}: raw answers hash to ${got.slice(0, 16)}…, the evidence says ${s.rawDigest.slice(0, 16)}…`);
  }
  return { matched, present: entries.length, withoutRaw: samples.filter((s) => !seen.has(s.t)).length, failures };
}

export interface RemoteReport {
  contractId: string;
  day: string;
  site: string;
  evidenceSha256: string | null;
  evidenceBytes: number;
  memo: string | null;
  memoSha256: string | null;
  hashMatches: boolean;
  signature: string | null;
  explorer: string | null;
  raw: RawMatch | null;
  /** Everything that went wrong, in plain sentences. Empty when the day verifies. */
  problems: string[];
  /** Things worth saying that don't fail the check. */
  notes: string[];
  ok: boolean;
}

interface DayAnswer { evidence?: { sha256?: string; frozen?: boolean; signature?: string; explorer?: string }; statementUrl?: string }

async function mcpGetDay(fetchFn: Fetch, site: string, contractId: string, day: string): Promise<DayAnswer> {
  const res = await fetchFn(`${site}/api/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_day", arguments: { contract_id: contractId, day } } }),
  });
  if (!res.ok) throw new Error(`The site's MCP server answered ${res.status}.`);
  const body = JSON.parse(await res.text()) as { result?: { isError?: boolean; content?: { text?: string }[] }; error?: { message?: string } };
  const text = body.result?.content?.[0]?.text;
  if (body.error || !text) throw new Error(body.error?.message ?? "The site's MCP server returned no answer.");
  if (body.result?.isError) throw new Error(text);
  return JSON.parse(text) as DayAnswer;
}

async function memoOnChain(fetchFn: Fetch, rpc: string, signature: string): Promise<string | null> {
  const res = await fetchFn(rpc, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransaction", params: [signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" }] }),
  });
  if (!res.ok) throw new Error(`The Solana RPC answered ${res.status}.`);
  const tx = (JSON.parse(await res.text()) as { result?: { transaction?: { message?: { instructions?: { parsed?: unknown }[] } }; meta?: { logMessages?: string[] } } }).result;
  if (!tx) return null;
  return findMemo([
    ...(tx.transaction?.message?.instructions ?? []).map((ix) => (typeof ix.parsed === "string" ? ix.parsed : "")),
    ...(tx.meta?.logMessages ?? []),
  ]);
}

export interface RemoteOptions { site?: string; rpcUrl?: string; fetch?: Fetch }

/** Runs every check and says what it found. Throws only for what stops the checks from running at all. */
export async function verifyRemote(contractId: string, day: string, opts: RemoteOptions = {}): Promise<RemoteReport> {
  const site = (opts.site ?? DEFAULT_SITE).replace(/\/+$/, "");
  const fetchFn: Fetch = opts.fetch ?? ((url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(30_000) }));
  const report: RemoteReport = {
    contractId, day, site, evidenceSha256: null, evidenceBytes: 0, memo: null, memoSha256: null, hashMatches: false,
    signature: null, explorer: null, raw: null, problems: [], notes: [], ok: false,
  };

  // 1. The frozen evidence and its hash.
  // The evidence route serves the exact bytes; older deployments without it still carry them in the statement page.
  const direct = await fetchFn(`${site}/api/contracts/${encodeURIComponent(contractId)}/evidence/${day}`).catch(() => null);
  let canonical: string | null = direct?.ok ? await direct.text() : null;
  if (!canonical) {
    const page = await fetchFn(`${site}/app/contracts/${encodeURIComponent(contractId)}/${day}`);
    if (!page.ok) throw new Error(`The statement page answered ${page.status}. Is ${contractId} ${day} on ${site}?`);
    canonical = extractCanonical(await page.text());
  }
  if (!canonical) throw new Error("Couldn't find the evidence in the statement page. The sample contract has none, and a day's page may have changed shape.");
  report.evidenceBytes = Buffer.byteLength(canonical, "utf8");
  report.evidenceSha256 = await sha256Hex(canonical);
  let bundle: { contract?: { id?: string }; day?: string; samples?: EvidenceSample[] };
  try { bundle = JSON.parse(canonical); } catch { throw new Error("The evidence on the page isn't valid JSON."); }
  if (canonicalJson(bundle) !== canonical) report.problems.push("The evidence isn't in canonical form, so its hash can't be the one the payment carries.");
  if (bundle.contract?.id !== contractId || bundle.day !== day) report.problems.push(`The evidence is for ${bundle.contract?.id} ${bundle.day}, not ${contractId} ${day}.`);

  // 2. The payment's signature.
  const answer = await mcpGetDay(fetchFn, site, contractId, day);
  const signature = answer.evidence?.signature;
  if (answer.evidence?.sha256 && answer.evidence.sha256 !== report.evidenceSha256) {
    report.problems.push(`The site lists the evidence hash ${answer.evidence.sha256.slice(0, 16)}…, but the evidence on its page hashes to ${report.evidenceSha256.slice(0, 16)}….`);
  }
  if (answer.evidence && answer.evidence.frozen === false) report.notes.push("The evidence isn't a frozen copy: it is the day as the ledger computes it now.");
  if (!signature) {
    report.problems.push("No payment signature for this day: it has not been paid on chain, so there is nothing to compare the hash with.");
  } else {
    report.signature = signature;
    report.explorer = answer.evidence?.explorer ?? null;
    // 3. The memo on chain.
    const network = report.explorer && !/cluster=devnet/.test(report.explorer) ? "mainnet-beta" : "devnet";
    const rpc = opts.rpcUrl ?? DEFAULT_RPC[network];
    const memo = await memoOnChain(fetchFn, rpc, signature);
    report.memo = memo;
    const check = checkMemo(memo, contractId, day, report.evidenceSha256);
    report.memoSha256 = check.memoSha256;
    report.hashMatches = check.ok;
    report.problems.push(...check.problems);
  }

  // 4. The raw CoinGecko answers.
  const rawRes = await fetchFn(`${site}/api/contracts/${encodeURIComponent(contractId)}/raw/${day}`);
  if (!rawRes.ok) throw new Error(`The raw answers route answered ${rawRes.status}.`);
  const rawBody = JSON.parse(await rawRes.text()) as { records?: RawEntry[]; truncated?: string };
  report.raw = await matchRaw(bundle.samples ?? [], rawBody.records ?? []);
  report.problems.push(...report.raw.failures);
  if (rawBody.truncated) report.notes.push(rawBody.truncated);

  report.ok = report.problems.length === 0 && report.hashMatches;
  return report;
}

/** The short human summary. */
export function formatReport(r: RemoteReport): string {
  const lines = [
    `Earnest ${r.contractId} ${r.day}, checked from ${r.site}`,
    `  evidence      ${r.evidenceBytes.toLocaleString("en-US")} bytes, sha256 ${r.evidenceSha256 ?? "unknown"}`,
    `  memo on chain sha256 ${r.memoSha256 ?? "not found"}`,
    `  hash matches  ${r.hashMatches ? "yes" : "no"}`,
    `  transaction   ${r.explorer ?? r.signature ?? "none"}`,
  ];
  if (r.raw) {
    lines.push(`  raw answers   ${r.raw.matched} of ${r.raw.present} digests matched`);
    lines.push(`  without raw   ${r.raw.withoutRaw} readings have no raw answers kept${r.raw.withoutRaw ? " (expected for readings before 22:39 UTC on 12 December)" : ""}`);
  }
  for (const n of r.notes) lines.push(`  note: ${n}`);
  for (const p of r.problems) lines.push(`  problem: ${p}`);
  lines.push(r.ok ? "Verified: the evidence is what the payment's memo commits to, and every raw answer kept matches its digest." : "NOT verified.");
  return lines.join("\n");
}
