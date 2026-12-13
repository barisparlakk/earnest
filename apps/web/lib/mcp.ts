/**
 * What Earnest's read-only MCP server answers. Plain async functions: the route registers them as tools.
 * Nothing here writes to a store, sends a transaction or starts the agent. Every number comes from the same
 * ledger the site's statement pages are built from, so an agent's answer matches what a person sees there.
 */
import { CATEGORY_MEANING, dayBrief as briefOf, explanationFields, makerMessage, readExplanation, sampleContract, sha256Hex, type DayStatus } from "@earnest/core";
import { getView, liveContracts, type DayView, type View } from "./data";
import { agentRuns, AGENT_RUNS_URL } from "./runs";
import { rpcUrl } from "./solana";
import { hourRange, missedRuns, tidyFinding } from "./ledger";
import { noticesOf } from "./notices";

export const DEFAULT_ORIGIN = "https://earnest-rust.vercel.app";
export const SOURCE = "CoinGecko API readings, judged by Earnest's rules";
export const SAMPLE_SOURCE = "Generated sample data, not CoinGecko readings";
const SAMPLE_NOTE = "This is Earnest's generated sample contract: the readings are made-up data that show every rule at work, nothing was paid on chain.";

/** What a tool returns. The SDK's own result type accepts this shape as it stands. */
export interface ToolResult { [key: string]: unknown; content: { type: "text"; text: string }[]; isError?: boolean }

const ok = (data: unknown): ToolResult => ({ content: [{ type: "text", text: JSON.stringify(data, null, 2) }] });
const fail = (message: string): ToolResult => ({ isError: true, content: [{ type: "text", text: message }] });

/** The site's origin as the client reached it, so the links in an answer open on the same deployment. */
export function originOf(req: Request): string {
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!host) return DEFAULT_ORIGIN;
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() || (/^(localhost|127\.|\[::1\])/.test(host) ? "http" : "https");
  try { return new URL(`${proto}://${host}`).origin; } catch { return DEFAULT_ORIGIN; }
}

const explorerTx = (sig: string, network: string) => `https://explorer.solana.com/tx/${sig}${network === "devnet" ? "?cluster=devnet" : ""}`;
const explorerAddress = (a: string, network: string) => `https://explorer.solana.com/address/${a}${network === "devnet" ? "?cluster=devnet" : ""}`;
const round = (n: number, d = 4) => Math.round(n * 10 ** d) / 10 ** d;

function isDay(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === s;
}

/** Contract ids as the site writes them. Anything else is not looked up. */
const idOf = (s: string) => s.trim().toUpperCase();

async function knownIds(): Promise<string[]> {
  const live = await liveContracts().catch(() => []);
  return [sampleContract().id, ...live.filter((c) => c.id !== sampleContract().id).map((c) => c.id)];
}

/** The ledger for an id, or a plain-sentence error naming the ids that exist. Operator records only: no visitor's sample edits. */
async function load(raw: string): Promise<{ v: View } | { error: ToolResult }> {
  const id = idOf(raw);
  let v: View | null = null;
  try { v = await getView(id, ""); } catch { v = null; }
  if (v) return { v };
  return { error: fail(`There is no contract ${id || "with that id"}. Contracts Earnest knows: ${(await knownIds()).join(", ")}. Call list_contracts for details.`) };
}

const kindOf = (v: View) => (v.contract.sample ? "sample" : v.contract.standin ? "stand-in" : "live");
const links = (origin: string, id: string) => ({
  contract: `${origin}/app/contracts/${id}`,
  terms: `${origin}/app/contracts/${id}/terms`,
  payouts: `${origin}/app/contracts/${id}/payouts`,
});
const isSample = (v: View) => v.source === "preview";
const sourceOf = (v: View) => (isSample(v) ? SAMPLE_SOURCE : SOURCE);

/** On-chain USDC a settlement sent: its recorded base units (6 decimals), or the contract dollars after the escrow scale. */
function usdcSent(c: { escrow: { scale: number } }, s: { payUnits?: string; payUsd: number }): number {
  if (s.payUnits !== undefined && /^\d+$/.test(s.payUnits)) return Number(BigInt(s.payUnits)) / 1_000_000;
  return round(s.payUsd * c.escrow.scale, 6);
}

/** Said once per answer: amounts are contract dollars, and what actually moved on chain is scaled on devnet. */
function scaleNote(c: { escrow: { scale: number; network: string } }, sample: boolean): string {
  const k = c.escrow.scale;
  const sent = sample ? " Nothing was sent for the sample contract, so usdcSent is 0." : "";
  if (k === 1) return `payUsd and heldUsd are contract dollars, paid one to one: usdcSent is the USDC that actually moved on chain.${sent}`;
  return `payUsd, heldUsd and dailyFeeUsd are contract dollars. On ${c.escrow.network} the escrow pays ${k} USDC per contract dollar, so $1,000 is ${round(1000 * k, 6)} USDC. usdcSent is the USDC that actually moved on chain.${sent}`;
}

/** list_contracts */
export async function listContracts(origin: string): Promise<ToolResult> {
  const live = await liveContracts().catch(() => []);
  const all = [sampleContract(), ...live.filter((c) => c.id !== sampleContract().id)];
  return ok({
    source: SOURCE,
    contracts: all.map((c) => ({
      id: c.id,
      token: c.token.symbol,
      maker: c.maker.name,
      kind: c.sample ? "sample" : c.standin ? "stand-in" : "live",
      termStart: c.term.start,
      termEnd: c.term.end,
      retired: c.retired ? { from: c.retired.from, reason: c.retired.reason } : false,
      vault: { address: c.escrow.vault, network: c.escrow.network, explorer: explorerAddress(c.escrow.vault, c.escrow.network) },
      links: links(origin, c.id),
      source: c.sample ? SAMPLE_SOURCE : SOURCE,
      ...(c.sample ? { note: SAMPLE_NOTE } : {}),
    })),
  });
}

/**
 * A run of missed or excused hours as an agent reads it. from and to are UTC hours and both are inclusive, like a breach's
 * fromHour and toHour, so a run in the last hour is from 23 to 23. toExclusive is the hour the run ends at: 24 for that run.
 */
function runOut(r: ReturnType<typeof missedRuns>[number]) {
  return {
    term: r.component, venue: r.venueName, from: r.from, to: r.to, toExclusive: r.to + 1, hours: r.hours, utc: hourRange(r.from, r.to + 1),
    value: r.value === null ? null : round(r.value, 2), limit: r.limit,
    unit: r.component === "spread" ? "percent" : "usd",
    ruledBreach: r.breach,
  };
}

const SERIOUS_FIRST = { serious: 0, warn: 1, info: 2 } as const;

/** get_day */
export async function getDay(origin: string, contractId: string, day: string): Promise<ToolResult> {
  const found = await dayOf(contractId, day);
  if ("error" in found) return found.error;
  const { v, d } = found;
  const c = v.contract;
  const j = d.judgment;
  const network = d.settlement?.network ?? c.escrow.network;
  const payments = v.settlements
    .filter((s) => s.day === day && s.status === "confirmed" && s.signature)
    .map((s) => ({ kind: s.kind ?? "daily", payUsd: s.payUsd, usdcSent: usdcSent(c, s), signature: s.signature, explorer: explorerTx(s.signature as string, s.network), at: s.at }));
  return ok({
    contract: c.id,
    day,
    kind: kindOf(v),
    ...(isSample(v) ? { note: SAMPLE_NOTE } : {}),
    scaleNote: scaleNote(c, isSample(v)),
    status: j.status,
    statusMeaning: d.settlement?.status === "dry_run" ? "Settled as a dry run on the sample contract: the payment was worked out but nothing was sent."
      : j.status === "open" && isSample(v) ? "The sample's data ends at 15:40 UTC on its last day, so that day stays open."
      : STATUS_MEANING[j.status],
    score: round(j.score),
    payUsd: j.payUsd,
    heldUsd: j.heldUsd,
    dailyFeeUsd: j.dailyFeeUsd,
    coverage: { hoursRecorded: j.coverage.recorded, contractHours: j.coverage.hours },
    readings: j.sampleCount,
    components: j.components.map((s) => ({
      component: s.component, weight: round(s.weight), metShare: round(s.score),
      hoursMet: s.met, hoursExcused: s.excused, hoursMissed: s.missed,
    })),
    hoursNote: "In missedHours and excusedHours, from and to are UTC hours and both are inclusive (to is the last hour of the run); toExclusive is the hour the run ends at.",
    missedHours: missedRuns(c, j).filter((r) => r.state === "missed").map(runOut),
    excusedHours: missedRuns(c, j).filter((r) => r.state === "excused").map(runOut),
    breaches: j.breaches.map((b) => ({ component: b.component, venue: b.venueName, fromHour: b.fromHour, toHour: b.toHour, hours: b.hours, worstValue: b.worstValue, threshold: b.threshold })),
    findings: [...j.findings].sort((a, b) => SERIOUS_FIRST[a.severity] - SERIOUS_FIRST[b.severity])
      .map((f) => tidyFinding(f, c)).map((f) => ({ kind: f.kind, severity: f.severity, title: f.title, detail: f.detail, hours: f.hours ?? [], ...(f.venue ? { venue: f.venue } : {}) })),
    founderDecision: j.founder
      ? {
        choice: j.founder.choice, ...(j.founder.releasePct !== undefined ? { releasePct: j.founder.releasePct } : {}),
        statement: j.founder.statement, at: j.founder.at, signed: !!j.founder.signer, ...(j.founder.signer ? { signer: j.founder.signer } : {}),
      }
      : null,
    explanations: j.explanations.map((e) => ({
      category: e.category, fromHour: e.fromHour, toHour: e.toHour, ...(e.venue ? { venue: e.venue } : {}), statement: e.statement, at: e.at,
    })),
    evidence: {
      sha256: d.sha256,
      memo: d.memo,
      frozen: !!d.paid?.canonical,
      ...(d.signature ? { signature: d.signature, explorer: explorerTx(d.signature, network) } : {}),
      ...(d.settlement?.status === "dry_run" ? { dryRun: "Settled as a dry run on the sample contract; nothing was sent." } : {}),
      ...(payments.length ? { payments } : {}),
    },
    source: sourceOf(v),
    statementUrl: `${origin}/app/contracts/${c.id}/${day}`,
  });
}

const STATUS_MEANING: Record<DayStatus, string> = {
  open: "The day hasn't closed; the figures change as readings arrive.",
  ready: "The day has closed and is ready to be paid.",
  awaiting_founder: "The day has closed and waits for the founder to decide on a hold.",
  settled: "The day has been paid.",
};

/** get_ledger */
export async function getLedger(origin: string, contractId: string): Promise<ToolResult> {
  const l = await load(contractId);
  if ("error" in l) return l.error;
  const { v } = l;
  const c = v.contract;
  return ok({
    contract: c.id,
    kind: kindOf(v),
    ...(isSample(v) ? { note: SAMPLE_NOTE } : {}),
    scaleNote: scaleNote(c, isSample(v)),
    totals: v.totals,
    days: v.days.map((d) => ({
      day: d.judgment.day,
      status: d.judgment.status,
      score: round(d.judgment.score),
      payUsd: d.judgment.payUsd,
      heldUsd: d.judgment.heldUsd,
      hoursRecorded: d.judgment.coverage.recorded,
      contractHours: d.judgment.coverage.hours,
      usdcSent: round(v.settlements.filter((s) => s.day === d.judgment.day && s.status === "confirmed" && s.signature).reduce((n, s) => n + usdcSent(c, s), 0), 6),
      paidSignature: d.signature ?? null,
      statementUrl: `${origin}/app/contracts/${c.id}/${d.judgment.day}`,
    })),
    source: sourceOf(v),
  });
}

async function dayOf(contractId: string, day: string): Promise<{ v: View; d: DayView } | { error: ToolResult }> {
  if (!isDay(day)) return { error: fail(`"${day}" is not a day. Use a UTC date written YYYY-MM-DD, for example 2026-12-11.`) };
  const l = await load(contractId);
  if ("error" in l) return l;
  const d = l.v.days.find((x) => x.judgment.day === day);
  if (!d) {
    const first = l.v.days[0]?.judgment.day, last = l.v.days[l.v.days.length - 1]?.judgment.day;
    return { error: fail(first ? `${l.v.contract.id} has no statement for ${day}. It has statements from ${first} to ${last}.` : `${l.v.contract.id} has no readings yet, so no day has a statement.`) };
  }
  return { v: l.v, d };
}

const MEMO_RE = /earnest:v1 \S+ \d{4}-\d{2}-\d{2} pay=\d+bps sha256=([0-9a-f]{64})/;

/** The Earnest memo in a payment, read from Solana's RPC as VerifyHash does in the browser. Throws when the RPC can't be reached. */
async function memoOnChain(signature: string, network: "devnet" | "mainnet-beta"): Promise<{ memo: string; sha256: string } | null> {
  const res = await fetch(rpcUrl(network), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getTransaction", params: [signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" }] }),
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`RPC answered ${res.status}`);
  const tx = (await res.json())?.result;
  if (!tx) return null;
  const texts: string[] = [
    ...(tx.transaction?.message?.instructions ?? []).map((ix: { parsed?: unknown }) => (typeof ix.parsed === "string" ? ix.parsed : "")),
    ...(tx.meta?.logMessages ?? []),
  ];
  for (const t of texts) {
    const m = t.match(MEMO_RE);
    if (m) return { memo: m[0], sha256: m[1] };
  }
  return null;
}

/** verify_day */
export async function verifyDay(origin: string, contractId: string, day: string): Promise<ToolResult> {
  const found = await dayOf(contractId, day);
  if ("error" in found) return found.error;
  const { v, d } = found;
  const c = v.contract;
  const computedSha256 = await sha256Hex(d.canonical);
  const base = { contract: c.id, day, computedSha256, statementUrl: `${origin}/app/contracts/${c.id}/${day}`, source: sourceOf(v) };

  if (!d.signature) {
    const why = isSample(v)
      ? `${c.id} is the generated sample contract, so no payment for ${day} was sent and nothing is on chain to compare with.`
      : d.judgment.status === "open"
        ? `${day} hasn't closed yet, so no payment exists. The memo below is what it would carry if the day closed now.`
        : `${day} has not been paid on chain yet, so there is no memo to compare with.`;
    return ok({ ...base, ...(isSample(v) ? { note: SAMPLE_NOTE } : {}), verifiedOnChain: false, matches: null, reason: why, memoTheDayWouldCarry: d.memo, expectedSha256: d.sha256 });
  }

  const network = d.settlement?.network ?? c.escrow.network;
  const explorer = explorerTx(d.signature, network);
  let onChain: Awaited<ReturnType<typeof memoOnChain>>;
  try {
    onChain = await memoOnChain(d.signature, network);
  } catch {
    return ok({ ...base, verifiedOnChain: false, matches: null, signature: d.signature, explorer, reason: "Couldn't read the payment's memo from Solana just now. Try again in a minute." });
  }
  if (!onChain) {
    return ok({ ...base, verifiedOnChain: false, matches: null, signature: d.signature, explorer, reason: "The RPC returned no Earnest memo for that signature. It may not be confirmed or indexed yet." });
  }
  return ok({
    ...base,
    verifiedOnChain: true,
    matches: computedSha256 === onChain.sha256,
    memoOnChain: onChain.memo,
    sha256OnChain: onChain.sha256,
    signature: d.signature,
    explorer,
    evidence: d.paid?.canonical
      ? "The evidence hashed is the copy saved before the payment was sent."
      : "No evidence copy was saved for this payment, so the hash is of the day as the ledger computes it now; a later reading may make it differ.",
  });
}

const ACTIVE_RUN = new Set(["in_progress", "queued", "waiting", "pending", "requested"]);

/** agent_status */
export async function agentStatus(contractId?: string): Promise<ToolResult> {
  let views: View[];
  if (contractId) {
    const l = await load(contractId);
    if ("error" in l) return l.error;
    views = [l.v];
  } else {
    const live = (await liveContracts().catch(() => [])).filter((c) => !c.sample && !c.retired);
    const loaded = await Promise.all(live.map((c) => getView(c.id, "").catch(() => null)));
    views = loaded.filter((x): x is View => !!x);
    if (!views.length) views = [(await getView(sampleContract().id, "")) as View];
  }
  const runs = await agentRuns();
  const active = (runs ?? []).filter((r) => ACTIVE_RUN.has(r.status));
  return ok({
    contracts: views.map((v) => {
      const now = Date.parse(v.now);
      const today = v.now.slice(0, 10);
      const last = v.lastReadingAt;
      return {
        contract: v.contract.id,
        kind: kindOf(v),
        ...(isSample(v) ? { note: SAMPLE_NOTE } : {}),
        retired: !!v.contract.retired,
        asOf: v.now,
        lastReadingAt: last,
        lastReadingAgeMinutes: last ? Math.max(0, Math.round((now - Date.parse(last)) / 60000)) : null,
        readingsToday: v.days.find((d) => d.judgment.day === today)?.judgment.sampleCount ?? 0,
        readingsTotal: v.readings,
      };
    }),
    githubActions: runs === null
      ? { reachable: false, note: "GitHub's API couldn't be reached just now." }
      : {
        reachable: true,
        inProgressOrQueued: active.map((r) => ({ status: r.status, event: r.event, startedAt: r.runStartedAt ?? r.createdAt, url: r.htmlUrl })),
        latest: runs[0] ? { status: runs[0].status, conclusion: runs[0].conclusion, event: runs[0].event, at: runs[0].updatedAt, url: runs[0].htmlUrl } : null,
        workflow: AGENT_RUNS_URL,
      },
    source: views.every(isSample) ? SAMPLE_SOURCE : SOURCE,
  });
}

/** day_brief: the day in a few sentences, Earnest's own wording of the statement. */
export async function dayBrief(origin: string, contractId: string, day: string): Promise<ToolResult> {
  const found = await dayOf(contractId, day);
  if ("error" in found) return found.error;
  const { v, d } = found;
  const b = briefOf(v.contract, d.judgment);
  return ok({
    contract: v.contract.id, day, status: d.judgment.status,
    headline: b.headline, points: b.points, next: b.next ?? null,
    statement: `${origin}/app/contracts/${v.contract.id}/${day}`,
    source: sourceOf(v),
    ...(isSample(v) ? { note: SAMPLE_NOTE } : {}),
  });
}

/**
 * read_explanation: reads a maker's explanation, in their words, into the fields Earnest checks, and returns the exact text
 * the maker's wallet signs to put it on the day. Records nothing: the signed explanation is sent to the site's own page.
 */
export async function readMakerExplanation(origin: string, contractId: string, day: string, statement: string): Promise<ToolResult> {
  const found = await dayOf(contractId, day);
  if ("error" in found) return found.error;
  const { v, d } = found;
  if (!statement.trim()) return fail("Write the maker's explanation in statement.");
  const r = readExplanation(statement, d.judgment.breaches);
  const breach = d.judgment.breaches.find((b) => b.id === r.breachId);
  const fields = explanationFields({ category: r.category, fromHour: r.fromHour, toHour: r.toHour, statement }, breach);
  const at = new Date().toISOString();
  return ok({
    contract: v.contract.id, day,
    reading: { ...fields, meaning: CATEGORY_MEANING[fields.category], matched: r.matched },
    breaches: d.judgment.breaches.map((b) => ({ id: b.id, term: b.component, venue: b.venueName, from: b.fromHour, to: b.toHour, hours: b.hours })),
    toSign: { message: makerMessage({ contractId: v.contract.id, day, ...fields, at }), at, signers: isSample(v) ? "any wallet, on the sample" : [...new Set([...v.contract.maker.wallets, v.contract.maker.payoutWallet].filter(Boolean))] },
    note: "Nothing is recorded. The maker checks these fields, signs the message with a wallet on record within ten minutes of at, and submits it on the day's page, where Earnest checks the reason against its readings.",
    page: `${origin}/app/contracts/${v.contract.id}/${day}`,
    source: sourceOf(v),
  });
}

/** list_notices: what the agent told the maker and the founder on its own, newest first. */
export async function listNotices(origin: string, contractId: string, to?: "maker" | "founder"): Promise<ToolResult> {
  const l = await load(contractId);
  if ("error" in l) return l.error;
  const notices = (await noticesOf(l.v, to)).slice(0, 50);
  return ok({
    contract: l.v.contract.id,
    kind: kindOf(l.v),
    ...(isSample(l.v) ? { note: `${SAMPLE_NOTE} These are the notices the agent would have sent on its generated days.` } : {}),
    notices: notices.map((n) => ({
      kind: n.kind, day: n.day, to: n.to, sentAt: n.at, becameDueAt: n.dueAt, subject: n.subject, body: n.body, trailer: n.trailer,
      wording: n.source === "ai" ? "open model on Groq, figures checked against the day" : "Earnest's own",
      deliveries: n.deliveries.map((d) => ({ channel: d.channel, party: d.party, ok: d.ok })),
      url: `${origin}${n.path}`,
    })),
    feeds: {
      maker: `${origin}/api/contracts/${l.v.contract.id}/notices?format=atom&to=maker`,
      founder: `${origin}/api/contracts/${l.v.contract.id}/notices?format=atom&to=founder`,
    },
  });
}
