/**
 * The store shared by the agent (writer) and the web app (reader and writer).
 *
 * Two backends behind one async interface:
 *
 *   FileStore      JSON files on the local disk, the default.
 *                    <dir>/contracts/<id>.json
 *                    <dir>/<id>/samples.jsonl | events.jsonl | trades.jsonl | explanations.jsonl
 *                             | founder.jsonl | calls.jsonl | settlements.jsonl | evidence.jsonl | raw.jsonl | notices.jsonl
 *   SupabaseStore  Hosted Postgres through Supabase's REST API (supabase/schema.sql), used when
 *                  SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are both set. Lets the web app run
 *                  where there is no disk to write to.
 *
 * Node only, server side only (the service role key must never reach a browser).
 * Import from "@earnest/core/store".
 */
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type {
  CallRecord, Contract, FounderDecision, FrozenEvidence, LiquidityEvent, MakerExplanation, Sample, Settlement, WalletTrade,
} from "./types";

export type Stream = "samples" | "events" | "trades" | "explanations" | "founder" | "calls" | "settlements" | "evidence" | "raw" | "notices";
export const STREAMS: Stream[] = ["samples", "events", "trades", "explanations", "founder", "calls", "settlements", "evidence", "raw", "notices"];

export interface StoreData {
  contract: Contract;
  samples: Sample[];
  events: LiquidityEvent[];
  trades: WalletTrade[];
  explanations: MakerExplanation[];
  founder: FounderDecision[];
  calls: CallRecord[];
  settlements: Settlement[];
  /** Evidence saved at payment time, one row per memo hash. */
  evidence?: FrozenEvidence[];
}

export interface StoreBackend {
  readonly kind: "file" | "supabase";
  listContracts(): Promise<Contract[]>;
  getContract(id: string): Promise<Contract | null>;
  saveContract(c: Contract): Promise<void>;
  read<T>(id: string, s: Stream): Promise<T[]>;
  append<T>(id: string, s: Stream, rows: T | T[]): Promise<void>;
  /** Rows whose own time (`t`, else `at`) falls on this UTC day (YYYY-MM-DD). Used for the raw stream, which pages never load whole. */
  readDay<T>(id: string, s: Stream, day: string): Promise<T[]>;
  /** Replace a whole stream with a superset of what it holds (used for dedup of events and trades). */
  rewrite<T>(id: string, s: Stream, rows: T[]): Promise<void>;
  load(id: string): Promise<StoreData | null>;
}

async function loadFrom(store: StoreBackend, id: string): Promise<StoreData | null> {
  const contract = await store.getContract(id);
  if (!contract) return null;
  const [samples, events, trades, explanations, founder, calls, settlements, evidence] = await Promise.all([
    store.read<Sample>(id, "samples"),
    store.read<LiquidityEvent>(id, "events"),
    store.read<WalletTrade>(id, "trades"),
    store.read<MakerExplanation>(id, "explanations"),
    store.read<FounderDecision>(id, "founder"),
    store.read<CallRecord>(id, "calls"),
    store.read<Settlement>(id, "settlements"),
    store.read<FrozenEvidence>(id, "evidence"),
  ]);
  return { contract, samples, events, trades, explanations, founder, calls, settlements, evidence };
}

export class FileStore implements StoreBackend {
  readonly kind = "file" as const;
  constructor(readonly dir: string) {}

  private contractPath(id: string) { return join(this.dir, "contracts", `${id}.json`); }
  private streamPath(id: string, s: Stream) { return join(this.dir, id, `${s}.jsonl`); }

  /** Synchronous listing, for callers that can't wait (and only ever read local files). */
  listContractsSync(): Contract[] {
    const d = join(this.dir, "contracts");
    if (!existsSync(d)) return [];
    return readdirSync(d).filter((f) => f.endsWith(".json")).sort()
      .map((f) => JSON.parse(readFileSync(join(d, f), "utf8")) as Contract);
  }

  async listContracts(): Promise<Contract[]> {
    return this.listContractsSync();
  }

  async getContract(id: string): Promise<Contract | null> {
    const p = this.contractPath(id);
    return existsSync(p) ? (JSON.parse(readFileSync(p, "utf8")) as Contract) : null;
  }

  async saveContract(c: Contract): Promise<void> {
    mkdirSync(join(this.dir, "contracts"), { recursive: true });
    writeFileSync(this.contractPath(c.id), JSON.stringify(c, null, 2) + "\n");
  }

  async read<T>(id: string, s: Stream): Promise<T[]> {
    const p = this.streamPath(id, s);
    if (!existsSync(p)) return [];
    const out: T[] = [];
    for (const line of readFileSync(p, "utf8").split("\n")) {
      if (!line.trim()) continue;
      try { out.push(JSON.parse(line) as T); } catch { /* skip a torn last line */ }
    }
    return out;
  }

  async readDay<T>(id: string, s: Stream, day: string): Promise<T[]> {
    return (await this.read<T>(id, s)).filter((r) => rowTime(r)?.slice(0, 10) === day);
  }

  async append<T>(id: string, s: Stream, rows: T | T[]): Promise<void> {
    const list = Array.isArray(rows) ? rows : [rows];
    if (!list.length) return;
    mkdirSync(join(this.dir, id), { recursive: true });
    appendFileSync(this.streamPath(id, s), list.map((r) => JSON.stringify(r)).join("\n") + "\n");
  }

  async rewrite<T>(id: string, s: Stream, rows: T[]): Promise<void> {
    mkdirSync(join(this.dir, id), { recursive: true });
    writeFileSync(this.streamPath(id, s), rows.map((r) => JSON.stringify(r)).join("\n") + (rows.length ? "\n" : ""));
  }

  load(id: string): Promise<StoreData | null> {
    return loadFrom(this, id);
  }
}

/** Kept so older imports read naturally. Every method is async. */
export { FileStore as Store };

/**
 * The unique key of a row within its contract and stream. Rows with an id use it. A settlement has none:
 * day, kind and time together name it (a missing kind is a daily payment, as the ledger reads it).
 */
export function rowKey(s: Stream, row: unknown): string {
  const r = row as Record<string, unknown>;
  if (s === "settlements") return `${r.day}:${r.kind ?? "daily"}:${r.at}`;
  if (typeof r.id === "string" && r.id) return r.id;
  return "sha256:" + createHash("sha256").update(JSON.stringify(row)).digest("hex");
}

/** The row's own time (`t`, else `at`), for the informational `t` column. */
function rowTime(row: unknown): string | null {
  const r = row as Record<string, unknown>;
  const v = typeof r.t === "string" ? r.t : typeof r.at === "string" ? r.at : null;
  return v && !Number.isNaN(Date.parse(v)) ? v : null;
}

export interface SupabaseOptions {
  url: string;
  serviceKey: string;
  /** For tests. Defaults to the global fetch. */
  fetch?: typeof fetch;
  /** Base backoff between retries, in ms. Doubles each try. */
  retryDelayMs?: number;
  retries?: number;
}

const PAGE = 1000;
const BATCH = 500;
/** Streams the agent keeps in time order on disk; read back the same way. */
const SORTED: Stream[] = ["events", "trades"];

/**
 * Supabase through PostgREST, with no client library. Two tables (see supabase/schema.sql):
 * contracts (id, body) and records (seq, contract_id, stream, key, t, body).
 *
 * append inserts and ignores keys already stored, so a retried append never doubles a row.
 * rewrite upserts every row and never deletes. That matches how the agent uses it: it only rewrites
 * events and trades, always with everything already stored plus new rows, so after the upsert the
 * stream holds exactly what the file would.
 */
export class SupabaseStore implements StoreBackend {
  readonly kind = "supabase" as const;
  private readonly base: string;
  private readonly key: string;
  private readonly fetcher: typeof fetch;
  private readonly delay: number;
  private readonly retries: number;

  constructor(o: SupabaseOptions) {
    this.base = o.url.replace(/\/+$/, "") + "/rest/v1";
    this.key = o.serviceKey;
    this.fetcher = o.fetch ?? ((...a) => fetch(...a));
    this.delay = o.retryDelayMs ?? 500;
    this.retries = o.retries ?? 4;
  }

  private async req(method: string, path: string, body?: unknown, prefer?: string): Promise<unknown> {
    const headers: Record<string, string> = { apikey: this.key, Authorization: `Bearer ${this.key}` };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (prefer) headers.Prefer = prefer;
    const what = `${method} ${path.split("?")[0]}`;
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await this.fetcher(this.base + path, {
          method, headers, body: body === undefined ? undefined : JSON.stringify(body), cache: "no-store",
        });
      } catch (e) {
        // fetch rejects with a TypeError when the network fails. Anything else is not ours to retry or rename:
        // Next.js throws from inside fetch to switch a page to per-request rendering, and must get that back.
        if (!(e instanceof TypeError)) throw e;
        if (attempt < this.retries) { await this.wait(attempt); continue; }
        throw new Error(`Supabase ${what}: network error: ${e.message}`);
      }
      if (res.ok) {
        const text = await res.text();
        return text ? JSON.parse(text) : null;
      }
      const text = (await res.text().catch(() => "")).slice(0, 300);
      if ((res.status === 429 || res.status >= 500) && attempt < this.retries) { await this.wait(attempt); continue; }
      throw new Error(`Supabase ${what} failed: ${res.status} ${text}`);
    }
  }

  private wait(attempt: number) {
    return new Promise((r) => setTimeout(r, this.delay * 2 ** attempt));
  }

  async listContracts(): Promise<Contract[]> {
    const out: Contract[] = [];
    let after = "";
    for (;;) {
      const page = (await this.req("GET",
        `/contracts?select=id,body&order=id.asc&limit=${PAGE}${after ? `&id=gt.${encodeURIComponent(after)}` : ""}`,
      )) as { id: string; body: Contract }[];
      out.push(...page.map((r) => r.body));
      if (page.length < PAGE) return out;
      after = page[page.length - 1].id;
    }
  }

  async getContract(id: string): Promise<Contract | null> {
    const rows = (await this.req("GET", `/contracts?select=body&id=eq.${encodeURIComponent(id)}`)) as { body: Contract }[];
    return rows[0]?.body ?? null;
  }

  async saveContract(c: Contract): Promise<void> {
    await this.req("POST", "/contracts?on_conflict=id", { id: c.id, body: c, updated_at: new Date().toISOString() },
      "resolution=merge-duplicates,return=minimal");
  }

  async read<T>(id: string, s: Stream): Promise<T[]> {
    const out: T[] = [];
    let after = 0;
    for (;;) {
      const page = (await this.req("GET",
        `/records?select=seq,body&contract_id=eq.${encodeURIComponent(id)}&stream=eq.${s}&seq=gt.${after}&order=seq.asc&limit=${PAGE}`,
      )) as { seq: number; body: T }[];
      out.push(...page.map((r) => r.body));
      if (page.length < PAGE) break;
      after = page[page.length - 1].seq;
    }
    // The file backend keeps these in time order after every rewrite; a stable sort gives the same order here.
    if (SORTED.includes(s)) out.sort((a, b) => String((a as { t?: string }).t).localeCompare(String((b as { t?: string }).t)));
    return out;
  }

  async readDay<T>(id: string, s: Stream, day: string): Promise<T[]> {
    const next = new Date(Date.parse(`${day}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
    const out: T[] = [];
    let after = 0;
    for (;;) {
      const page = (await this.req("GET",
        `/records?select=seq,body&contract_id=eq.${encodeURIComponent(id)}&stream=eq.${s}&t=gte.${day}T00:00:00Z&t=lt.${next}T00:00:00Z&seq=gt.${after}&order=seq.asc&limit=${PAGE}`,
      )) as { seq: number; body: T }[];
      out.push(...page.map((r) => r.body));
      if (page.length < PAGE) break;
      after = page[page.length - 1].seq;
    }
    return out;
  }

  async append<T>(id: string, s: Stream, rows: T | T[]): Promise<void> {
    await this.write(id, s, Array.isArray(rows) ? rows : [rows], "ignore-duplicates");
  }

  async rewrite<T>(id: string, s: Stream, rows: T[]): Promise<void> {
    await this.write(id, s, rows, "merge-duplicates");
  }

  private async write<T>(id: string, s: Stream, rows: T[], resolution: "ignore-duplicates" | "merge-duplicates") {
    // One statement can't touch the same key twice, so the last row for a key wins, in its first position.
    const byKey = new Map<string, { contract_id: string; stream: Stream; key: string; t: string | null; body: T }>();
    for (const r of rows) {
      const key = rowKey(s, r);
      byKey.set(key, { contract_id: id, stream: s, key, t: rowTime(r), body: r });
    }
    const all = [...byKey.values()];
    // In order, one batch at a time, so seq follows the order given.
    for (let i = 0; i < all.length; i += BATCH) {
      await this.req("POST", "/records?on_conflict=contract_id,stream,key", all.slice(i, i + BATCH),
        `resolution=${resolution},return=minimal`);
    }
  }

  load(id: string): Promise<StoreData | null> {
    return loadFrom(this, id);
  }
}

/** Supabase settings from the environment, or null when either is missing or empty. */
export function supabaseEnv(env: NodeJS.ProcessEnv = process.env): { url: string; serviceKey: string } | null {
  const url = env.SUPABASE_URL?.trim();
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return url && serviceKey ? { url, serviceKey } : null;
}

/** Supabase when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are both set, else files under dir. */
export function openStore(dir: string): StoreBackend {
  const sb = supabaseEnv();
  return sb ? new SupabaseStore(sb) : new FileStore(dir);
}
