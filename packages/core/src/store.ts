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

/** A row as the database holds it, with its place in the order rows were written. */
interface StoredRow<T> { seq: number; body: T }

/** The file backend keeps SORTED streams in time order after every rewrite; a stable sort gives the same order here. */
function inOrder<T>(s: Stream, rows: T[]): T[] {
  if (SORTED.includes(s)) rows.sort((a, b) => String((a as { t?: string }).t).localeCompare(String((b as { t?: string }).t)));
  return rows;
}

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
    const { text } = await this.send(method, path, body, prefer);
    return text ? JSON.parse(text) : null;
  }

  private async send(method: string, path: string, body?: unknown, prefer?: string): Promise<{ text: string; headers: Headers }> {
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
      if (res.ok) return { text: await res.text(), headers: res.headers };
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
    return inOrder(s, (await this.readAfter<T>(id, s, 0)).map((r) => r.body));
  }

  /** The stream's rows written after `after`, in the order they were written. 0 reads it whole. */
  async readAfter<T>(id: string, s: Stream, after: number): Promise<StoredRow<T>[]> {
    const out: StoredRow<T>[] = [];
    for (;;) {
      const page = (await this.req("GET",
        `/records?select=seq,body&contract_id=eq.${encodeURIComponent(id)}&stream=eq.${s}&seq=gt.${after}&order=seq.asc&limit=${PAGE}`,
      )) as StoredRow<T>[];
      out.push(...page);
      if (page.length < PAGE) return out;
      after = page[page.length - 1].seq;
    }
  }

  /** How many rows the stream holds, without downloading any. Null when the answer doesn't say. */
  async count(id: string, s: Stream): Promise<number | null> {
    const { headers } = await this.send("HEAD",
      `/records?select=seq&contract_id=eq.${encodeURIComponent(id)}&stream=eq.${s}&limit=1`, undefined, "count=exact");
    const total = headers.get("content-range")?.match(/\/(\d+)$/)?.[1];
    return total === undefined ? null : Number(total);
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

/** The streams only the agent writes, and the ones that grow all day. The rest are small, and the web app writes to them. */
const KEPT: Stream[] = ["samples", "events", "trades", "evidence", "notices"];
/** Never taken as current without asking: a payment read a moment ago must find the evidence it was made on. */
const ALWAYS_CHECKED: Stream[] = ["evidence"];

export interface KeepOptions {
  /** How long rows just checked are given again without asking the database, in ms. 0, the default, asks every time. */
  trustForMs?: number;
}

/**
 * SupabaseStore for a process that reads the same contracts over and over (the agent's loop, the web app's server).
 * Without it each round or page view downloads every contract's whole history again, which uses up a Supabase plan's egress within days.
 *
 * The streams in KEPT stay in memory and each read fetches only the rows written since the last one. Pay is worked out
 * from these rows, so every read also asks how many rows the database holds, and reads the stream whole again when that
 * isn't what is in memory (a row deleted, or one that was committed late behind a newer one). What it can't see is a row
 * edited in place by someone else: that shows after a restart. Every other stream is read from the database each time.
 */
export class CachedStore implements StoreBackend {
  readonly kind = "supabase" as const;
  private readonly kept = new Map<string, StoredRow<unknown>[]>();
  /** When each kept stream was last compared with the database. */
  private readonly checkedAt = new Map<string, number>();
  /** Reads under way, so requests that arrive together share one download. */
  private readonly reading = new Map<string, Promise<StoredRow<unknown>[]>>();

  constructor(private readonly db: SupabaseStore, private readonly opts: KeepOptions = {}) {}

  listContracts() { return this.db.listContracts(); }
  getContract(id: string) { return this.db.getContract(id); }
  saveContract(c: Contract) { return this.db.saveContract(c); }
  readDay<T>(id: string, s: Stream, day: string) { return this.db.readDay<T>(id, s, day); }

  async append<T>(id: string, s: Stream, rows: T | T[]): Promise<void> {
    try { await this.db.append(id, s, rows); } finally { this.changed(`${id}/${s}`); }
  }

  /** After a write here, the next read asks the database, and doesn't join a read that began before the write. */
  private changed(k: string) {
    this.checkedAt.delete(k);
    this.reading.delete(k);
  }

  async read<T>(id: string, s: Stream): Promise<T[]> {
    if (!KEPT.includes(s)) return this.db.read<T>(id, s);
    const k = `${id}/${s}`;
    const have = this.kept.get(k) as StoredRow<T>[] | undefined;
    const trusted = !ALWAYS_CHECKED.includes(s) && Date.now() - (this.checkedAt.get(k) ?? -Infinity) < (this.opts.trustForMs ?? 0);
    const rows = have && trusted ? have : await this.refresh<T>(id, s, k);
    return inOrder(s, rows.map((r) => r.body));
  }

  private refresh<T>(id: string, s: Stream, k: string): Promise<StoredRow<T>[]> {
    const under = this.reading.get(k) as Promise<StoredRow<T>[]> | undefined;
    if (under) return under;
    const p: Promise<StoredRow<T>[]> = this.fetchRows<T>(id, s, k).then((rows) => {
      // A read that a write overtook answers its own caller, but isn't kept.
      if (this.reading.get(k) === p) { this.kept.set(k, rows); this.checkedAt.set(k, Date.now()); }
      return rows;
    }).finally(() => { if (this.reading.get(k) === p) this.reading.delete(k); });
    this.reading.set(k, p);
    return p;
  }

  private async fetchRows<T>(id: string, s: Stream, k: string): Promise<StoredRow<T>[]> {
    const have = this.kept.get(k) as StoredRow<T>[] | undefined;
    if (!have?.length) return this.db.readAfter<T>(id, s, 0);
    const rows = [...have, ...(await this.db.readAfter<T>(id, s, have[have.length - 1].seq))];
    return (await this.db.count(id, s)) === rows.length ? rows : this.db.readAfter<T>(id, s, 0);
  }

  async rewrite<T>(id: string, s: Stream, rows: T[]): Promise<void> {
    const k = `${id}/${s}`;
    const have = this.kept.get(k);
    // Dropped first, so a write that fails halfway leaves nothing stale behind.
    this.kept.delete(k);
    try { await this.db.rewrite(id, s, rows); } finally { this.changed(k); }
    if (!have) return;
    // A rewritten row keeps its place in the database, so the next read won't bring it: take its new body from here.
    // New rows are left for that read, which brings them with their place.
    const byKey = new Map(rows.map((r) => [rowKey(s, r), r]));
    this.kept.set(k, have.map((r) => {
      const now = byKey.get(rowKey(s, r.body));
      return now === undefined ? r : { seq: r.seq, body: JSON.parse(JSON.stringify(now)) as unknown };
    }));
  }

  load(id: string): Promise<StoreData | null> {
    return loadFrom(this, id);
  }
}

/** The same store, for a long-running process: Supabase with its history kept in memory. Files are read as they are. */
export function keepInMemory(store: StoreBackend, opts?: KeepOptions): StoreBackend {
  return store instanceof SupabaseStore ? new CachedStore(store, opts) : store;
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
