import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sampleContract, type Settlement } from "../src/index";
import { FileStore, keepInMemory, openStore, rowKey, SupabaseStore, type KeepOptions } from "../src/store";

const c = sampleContract({ sample: false, id: "EAR-T" });

describe("FileStore", () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "earnest-store-")); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it("round-trips contracts and streams in the same files as before", async () => {
    const s = new FileStore(dir);
    expect(await s.listContracts()).toEqual([]);
    expect(await s.getContract(c.id)).toBeNull();
    expect(await s.load(c.id)).toBeNull();
    await s.saveContract(c);
    expect(await s.getContract(c.id)).toEqual(c);
    expect(readFileSync(join(dir, "contracts", "EAR-T.json"), "utf8")).toBe(JSON.stringify(c, null, 2) + "\n");

    await s.append(c.id, "calls", { id: "a" });
    await s.append(c.id, "calls", [{ id: "b" }, { id: "c" }]);
    await s.append(c.id, "calls", []);
    expect(await s.read(c.id, "calls")).toEqual([{ id: "a" }, { id: "b" }, { id: "c" }]);
    expect(readFileSync(join(dir, c.id, "calls.jsonl"), "utf8")).toBe('{"id":"a"}\n{"id":"b"}\n{"id":"c"}\n');

    await s.rewrite(c.id, "events", [{ id: "e2" }, { id: "e1" }]);
    await s.rewrite(c.id, "events", [{ id: "e1" }]);
    expect(await s.read(c.id, "events")).toEqual([{ id: "e1" }]);

    const all = await s.load(c.id);
    expect(all?.contract).toEqual(c);
    expect(all?.calls).toHaveLength(3);
    expect(all?.samples).toEqual([]);
    expect((await s.listContracts()).map((x) => x.id)).toEqual(["EAR-T"]);
  });
});

describe("raw stream", () => {
  const raw = (id: string, t: string) => ({ id, contractId: c.id, t, calls: [{ path: "/coins/markets", params: { ids: "solana" }, body: [] }] });
  const rows = [raw("r1", "2026-12-08T23:59:59Z"), raw("r2", "2026-12-09T00:00:00Z"), raw("r3", "2026-12-09T12:30:00Z"), raw("r4", "2026-12-09T23:59:59Z"), raw("r5", "2026-12-10T00:00:00Z")];
  const ids = (xs: { id: string }[]) => xs.map((x) => x.id);

  it("reads one UTC day from a file store, and load() never pulls raw", async () => {
    const dir = mkdtempSync(join(tmpdir(), "earnest-raw-"));
    try {
      const s = new FileStore(dir);
      await s.saveContract(c);
      await s.append(c.id, "raw", rows);
      expect(ids(await s.readDay<{ id: string }>(c.id, "raw", "2026-12-09"))).toEqual(["r2", "r3", "r4"]);
      expect(await s.readDay(c.id, "raw", "2026-12-11")).toEqual([]);
      expect(await s.readDay("EAR-NONE", "raw", "2026-12-09")).toEqual([]);
      expect(Object.keys((await s.load(c.id))!)).not.toContain("raw");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it("reads one UTC day from Supabase with a time window, a page at a time", async () => {
    const f = fakePostgrest();
    const s = new SupabaseStore({ url: "https://x.supabase.co/", serviceKey: "k", fetch: f.fetch, retryDelayMs: 0 });
    await s.append(c.id, "raw", rows);
    await s.append(c.id, "samples", [{ id: "s1", t: "2026-12-09T05:00:00Z" }]);
    f.calls.length = 0;
    expect(ids(await s.readDay<{ id: string }>(c.id, "raw", "2026-12-09"))).toEqual(["r2", "r3", "r4"]);
    const q = f.calls[0].url.searchParams;
    expect(q.getAll("t")).toEqual(["gte.2026-12-09T00:00:00Z", "lt.2026-12-10T00:00:00Z"]);
    expect(q.get("stream")).toBe("eq.raw");
    // The window rolls over a month end.
    f.calls.length = 0;
    await s.readDay(c.id, "raw", "2026-12-31");
    expect(f.calls[0].url.searchParams.getAll("t")).toEqual(["gte.2026-12-31T00:00:00Z", "lt.2027-01-01T00:00:00Z"]);
    // The day's own rows may run past one page.
    const many = Array.from({ length: 2300 }, (_, i) => raw(`m${i}`, `2026-12-12T${String(Math.floor(i / 100)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}:00Z`));
    await s.append(c.id, "raw", many);
    f.calls.length = 0;
    expect(await s.readDay(c.id, "raw", "2026-12-12")).toHaveLength(2300);
    expect(f.calls.filter((x) => x.method === "GET")).toHaveLength(3);
  });
});

describe("rowKey", () => {
  it("uses the row's id", () => {
    expect(rowKey("samples", { id: "s-1", t: "2026-12-01T00:00:00Z" })).toBe("s-1");
  });
  it("names a settlement by day, kind and time", () => {
    const s = { day: "2026-12-01", at: "2026-12-02T00:10:00Z", kind: "release" } as Partial<Settlement>;
    expect(rowKey("settlements", s)).toBe("2026-12-01:release:2026-12-02T00:10:00Z");
    expect(rowKey("settlements", { ...s, kind: undefined })).toBe("2026-12-01:daily:2026-12-02T00:10:00Z");
  });
  it("hashes a row with no id, the same way every time", () => {
    const k = rowKey("calls", { a: 1 });
    expect(k).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(rowKey("calls", { a: 1 })).toBe(k);
  });
});

/** A small in-memory PostgREST: enough of /contracts and /records to exercise SupabaseStore. */
function fakePostgrest() {
  const contracts = new Map<string, unknown>();
  const records: { seq: number; contract_id: string; stream: string; key: string; t: string | null; body: unknown }[] = [];
  const calls: { method: string; url: URL; headers: Record<string, string>; body: unknown }[] = [];
  let seq = 0;
  const json = (x: unknown) => new Response(JSON.stringify(x), { status: 200, headers: { "content-type": "application/json" } });
  const fetch = (async (input: string, init: RequestInit) => {
    const url = new URL(input);
    const headers = init.headers as Record<string, string>;
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method: init.method ?? "GET", url, headers, body });
    const q = url.searchParams;
    const eq = (k: string) => q.get(k)?.replace(/^eq\./, "");
    if (url.pathname === "/rest/v1/contracts") {
      if (init.method === "POST") { contracts.set(body.id, body.body); return new Response(null, { status: 201 }); }
      const id = eq("id");
      const rows = [...contracts.entries()].sort(([a], [b]) => a.localeCompare(b))
        .filter(([k]) => !id || k === id).map(([k, b]) => ({ id: k, body: b }));
      return json(rows);
    }
    if (url.pathname === "/rest/v1/records") {
      if (init.method === "POST") {
        const merge = headers.Prefer.includes("merge-duplicates");
        for (const r of body as typeof records) {
          const old = records.find((x) => x.contract_id === r.contract_id && x.stream === r.stream && x.key === r.key);
          if (old) { if (merge) old.body = r.body; continue; }
          records.push({ ...r, seq: ++seq });
        }
        return new Response(null, { status: 201 });
      }
      if (init.method === "HEAD") {
        const n = records.filter((x) => x.contract_id === eq("contract_id") && x.stream === eq("stream")).length;
        return new Response(null, { status: 200, headers: headers.Prefer === "count=exact" ? { "content-range": `${n ? "0-0" : "*"}/${n}` } : {} });
      }
      const after = Number(q.get("seq")?.replace(/^gt\./, "") ?? 0);
      const limit = Number(q.get("limit"));
      // t=gte.<iso> and t=lt.<iso>, as PostgREST reads a time window.
      const from = q.getAll("t").find((v) => v.startsWith("gte."))?.slice(4);
      const to = q.getAll("t").find((v) => v.startsWith("lt."))?.slice(3);
      const inWindow = (t: string | null) => (!from && !to) || (t !== null && (!from || Date.parse(t) >= Date.parse(from)) && (!to || Date.parse(t) < Date.parse(to)));
      const rows = records.filter((x) => x.contract_id === eq("contract_id") && x.stream === eq("stream") && x.seq > after && inWindow(x.t))
        .sort((a, b) => a.seq - b.seq).slice(0, limit).map((x) => ({ seq: x.seq, body: x.body }));
      return json(rows);
    }
    return new Response("not found", { status: 404 });
  }) as unknown as typeof globalThis.fetch;
  return { fetch, calls, records, contracts };
}

describe("SupabaseStore", () => {
  const open = (f: ReturnType<typeof fakePostgrest>) =>
    new SupabaseStore({ url: "https://x.supabase.co/", serviceKey: "secret-key", fetch: f.fetch, retryDelayMs: 0 });

  it("sends the service key as apikey and bearer, to the REST endpoint", async () => {
    const f = fakePostgrest();
    await open(f).getContract("EAR-T");
    expect(f.calls[0].url.origin + f.calls[0].url.pathname).toBe("https://x.supabase.co/rest/v1/contracts");
    expect(f.calls[0].headers.apikey).toBe("secret-key");
    expect(f.calls[0].headers.Authorization).toBe("Bearer secret-key");
  });

  it("reads 2,500 rows back whole and in order, a page at a time", async () => {
    const f = fakePostgrest();
    const s = open(f);
    const rows = Array.from({ length: 2500 }, (_, i) => ({ id: `s${i}`, t: new Date(Date.UTC(2026, 11, 1) + i * 60_000).toISOString() }));
    await s.append(c.id, "samples", rows);
    f.calls.length = 0;
    const back = await s.read<{ id: string }>(c.id, "samples");
    expect(back.map((r) => r.id)).toEqual(rows.map((r) => r.id));
    expect(f.calls.filter((x) => x.method === "GET")).toHaveLength(3);
  });

  it("appends in batches of at most 500 and ignores keys already stored", async () => {
    const f = fakePostgrest();
    const s = open(f);
    const rows = Array.from({ length: 1200 }, (_, i) => ({ id: `e${i}`, t: "2026-12-01T00:00:00Z" }));
    await s.append(c.id, "calls", rows);
    const posts = f.calls.filter((x) => x.method === "POST");
    expect(posts.map((p) => (p.body as unknown[]).length)).toEqual([500, 500, 200]);
    for (const p of posts) {
      expect(p.headers.Prefer).toBe("resolution=ignore-duplicates,return=minimal");
      expect(p.url.searchParams.get("on_conflict")).toBe("contract_id,stream,key");
    }
    const first = (posts[0].body as Record<string, unknown>[])[0];
    expect(Object.keys(first).sort()).toEqual(["body", "contract_id", "key", "stream", "t"]);
    expect(first).toMatchObject({ contract_id: c.id, stream: "calls", key: "e0", t: "2026-12-01T00:00:00Z" });

    await s.append(c.id, "calls", { id: "e0", changed: true });
    expect(f.records).toHaveLength(1200);
    expect((await s.read(c.id, "calls"))[0]).toEqual({ id: "e0", t: "2026-12-01T00:00:00Z" });
  });

  it("rewrites by upserting every row in batches, de-duplicated by key", async () => {
    const f = fakePostgrest();
    const s = open(f);
    const ev = (i: number, extra = {}) => ({ id: `ev${i}`, t: new Date(Date.UTC(2026, 11, 1) + i * 1000).toISOString(), ...extra });
    await s.rewrite(c.id, "events", [ev(1), ev(2)]);
    f.calls.length = 0;
    const all = [...Array.from({ length: 700 }, (_, i) => ev(i)), ev(5, { fixed: true })];
    await s.rewrite(c.id, "events", all);
    const posts = f.calls.filter((x) => x.method === "POST");
    expect(posts.map((p) => (p.body as unknown[]).length)).toEqual([500, 200]);
    for (const p of posts) expect(p.headers.Prefer).toBe("resolution=merge-duplicates,return=minimal");
    const back = await s.read<{ id: string; fixed?: boolean }>(c.id, "events");
    expect(back).toHaveLength(700);
    expect(back.map((r) => r.id)).toEqual(Array.from({ length: 700 }, (_, i) => `ev${i}`)); // time order, as on disk
    expect(back[5].fixed).toBe(true);
  });

  it("keys settlements without ids", async () => {
    const f = fakePostgrest();
    const s = open(f);
    const base = { contractId: c.id, day: "2026-12-01", at: "2026-12-02T00:10:00Z" };
    await s.append(c.id, "settlements", [{ ...base }, { ...base, kind: "release" }, { ...base }]);
    expect(f.records.map((r) => r.key)).toEqual(["2026-12-01:daily:2026-12-02T00:10:00Z", "2026-12-01:release:2026-12-02T00:10:00Z"]);
    expect(f.records[0].t).toBe("2026-12-02T00:10:00Z");
  });

  it("saves, lists and loads contracts", async () => {
    const f = fakePostgrest();
    const s = open(f);
    await s.saveContract({ ...c, id: "EAR-2" });
    await s.saveContract(c);
    await s.saveContract({ ...c, label: "changed" });
    const save = f.calls.find((x) => x.method === "POST")!;
    expect(save.url.searchParams.get("on_conflict")).toBe("id");
    expect(save.headers.Prefer).toBe("resolution=merge-duplicates,return=minimal");
    expect((await s.listContracts()).map((x) => x.id)).toEqual(["EAR-2", "EAR-T"]);
    expect((await s.getContract("EAR-T"))?.label).toBe("changed");
    expect(await s.getContract("nope")).toBeNull();
    await s.append(c.id, "samples", { id: "s1", t: "2026-12-01T00:00:00Z" });
    const data = await s.load(c.id);
    expect(data?.samples).toEqual([{ id: "s1", t: "2026-12-01T00:00:00Z" }]);
    expect(data?.settlements).toEqual([]);
    expect(await s.load("nope")).toBeNull();
  });

  it("retries busy and failing responses, then reports the status without the key", async () => {
    let n = 0;
    const flaky = (async () => {
      n++;
      if (n === 1) throw new TypeError("fetch failed");
      if (n === 2) return new Response("slow down", { status: 429 });
      if (n === 3) return new Response("oops", { status: 503 });
      return new Response("[]", { status: 200 });
    }) as unknown as typeof fetch;
    const s = new SupabaseStore({ url: "https://x.supabase.co", serviceKey: "secret-key", fetch: flaky, retryDelayMs: 0 });
    expect(await s.listContracts()).toEqual([]);
    expect(n).toBe(4);

    const denied = (async () => new Response(JSON.stringify({ message: "permission denied for table records" }), { status: 401 })) as unknown as typeof fetch;
    const d = new SupabaseStore({ url: "https://x.supabase.co", serviceKey: "secret-key", fetch: denied, retryDelayMs: 0 });
    const err = await d.read(c.id, "samples").catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).toContain("401");
    expect((err as Error).message).toContain("permission denied");
    expect((err as Error).message).not.toContain("secret-key");

    let tries = 0;
    const down = (async () => { tries++; return new Response("x".repeat(1000), { status: 500 }); }) as unknown as typeof fetch;
    const e2 = await new SupabaseStore({ url: "https://x.supabase.co", serviceKey: "k", fetch: down, retryDelayMs: 0, retries: 2 })
      .getContract("EAR-T").catch((e: Error) => e);
    expect(tries).toBe(3);
    expect((e2 as Error).message.length).toBeLessThan(400);
  });

  it("passes on errors fetch throws that aren't network failures, untouched and without retrying", async () => {
    class DynamicServerError extends Error { digest = "DYNAMIC_SERVER_USAGE"; }
    const signal = new DynamicServerError("Dynamic server usage");
    let n = 0;
    const framework = (async () => { n++; throw signal; }) as unknown as typeof fetch;
    const s = new SupabaseStore({ url: "https://x.supabase.co", serviceKey: "k", fetch: framework, retryDelayMs: 0 });
    expect(await s.read(c.id, "calls").catch((e: unknown) => e)).toBe(signal);
    expect(n).toBe(1);
  });
});

describe("keepInMemory", () => {
  const at = (i: number) => new Date(Date.UTC(2026, 11, 1) + i * 60_000).toISOString();
  const row = (i: number, extra = {}) => ({ id: `r${i}`, t: at(i), ...extra });
  const open = (opts?: KeepOptions) => {
    const f = fakePostgrest();
    const db = new SupabaseStore({ url: "https://x.supabase.co", serviceKey: "k", fetch: f.fetch, retryDelayMs: 0 });
    return { f, db, mem: keepInMemory(db, opts) };
  };
  /** The place each GET started reading after. */
  const starts = (f: ReturnType<typeof fakePostgrest>) => f.calls.filter((x) => x.method === "GET").map((x) => x.url.searchParams.get("seq"));

  it("downloads the history once, then only the rows added since", async () => {
    const { f, db, mem } = open();
    await mem.append(c.id, "samples", Array.from({ length: 1500 }, (_, i) => row(i)));
    expect(await mem.read(c.id, "samples")).toHaveLength(1500);
    expect(starts(f)).toEqual(["gt.0", "gt.1000"]);
    f.calls.length = 0;
    await mem.append(c.id, "samples", row(1500));
    expect(await mem.read(c.id, "samples")).toEqual(await db.read(c.id, "samples"));
    expect(starts(f)[0]).toBe("gt.1500");
    f.calls.length = 0;
    await mem.read(c.id, "samples");
    expect(starts(f)).toEqual(["gt.1501"]);
  });

  it("gives load() the same data as the database, and reads what the web app writes every time", async () => {
    const { f, db, mem } = open();
    await db.saveContract(c);
    for (const s of ["samples", "events", "trades", "evidence", "explanations", "founder", "calls", "settlements"] as const) await db.append(c.id, s, [row(3, { s }), row(1, { s })]);
    expect(await mem.load(c.id)).toEqual(await db.load(c.id));
    await db.append(c.id, "founder", row(4));
    f.calls.length = 0;
    expect(await mem.load(c.id)).toEqual(await db.load(c.id));
    const founder = f.calls.filter((x) => x.url.searchParams.get("stream") === "eq.founder");
    expect(founder.map((x) => x.url.searchParams.get("seq"))).toEqual(["gt.0", "gt.0"]);
  });

  it("reads the stream whole again when a row was deleted or was committed late", async () => {
    const { f, db, mem } = open();
    await mem.append(c.id, "samples", [row(1), row(2), row(3)]);
    const [late] = f.records.splice(1, 1); // row 2 has its place already, but isn't visible yet
    expect(await mem.read(c.id, "samples")).toEqual([row(1), row(3)]);
    f.records.push(late);
    expect(await mem.read(c.id, "samples")).toEqual([row(1), row(2), row(3)]);
    f.records.splice(0, 1);
    expect(await mem.read(c.id, "samples")).toEqual(await db.read(c.id, "samples"));
  });

  it("sees its own rewrites: changed rows, and new ones in time order", async () => {
    const { f, db, mem } = open();
    await mem.rewrite(c.id, "events", [row(1), row(5)]);
    await mem.read(c.id, "events");
    await mem.rewrite(c.id, "events", [row(1, { fixed: true }), row(3), row(5)]);
    f.calls.length = 0;
    const back = await mem.read(c.id, "events");
    expect(starts(f)).toEqual(["gt.2"]);
    expect(back).toEqual([row(1, { fixed: true }), row(3), row(5)]);
    expect(back).toEqual(await db.read(c.id, "events"));
  });

  it("reads everything again after a rewrite that failed", async () => {
    const { f, db, mem } = open();
    await mem.rewrite(c.id, "events", [row(1)]);
    await mem.read(c.id, "events");
    const rewrite = db.rewrite.bind(db);
    db.rewrite = async (id, s, rows) => { await rewrite(id, s, rows); throw new Error("connection lost"); };
    await expect(mem.rewrite(c.id, "events", [row(1, { fixed: true })])).rejects.toThrow("connection lost");
    f.calls.length = 0;
    expect(await mem.read(c.id, "events")).toEqual([row(1, { fixed: true })]);
    expect(starts(f)).toEqual(["gt.0"]);
  });

  it("doesn't let a caller's changes to the list it got reach the next read", async () => {
    const { mem } = open();
    await mem.append(c.id, "samples", [row(1), row(2)]);
    (await mem.read(c.id, "samples")).pop();
    expect(await mem.read(c.id, "samples")).toEqual([row(1), row(2)]);
  });

  it("shares one download between reads that arrive together", async () => {
    const { f, mem } = open();
    await mem.append(c.id, "samples", [row(1), row(2)]);
    const [a, b] = await Promise.all([mem.read(c.id, "samples"), mem.read(c.id, "samples")]);
    expect(a).toEqual([row(1), row(2)]);
    expect(b).toEqual(a);
    expect(starts(f)).toEqual(["gt.0"]);
  });

  it("doesn't keep a failed download: the next read tries again", async () => {
    const { db, mem } = open();
    await mem.append(c.id, "samples", row(1));
    const readAfter = db.readAfter.bind(db);
    db.readAfter = async () => { throw new Error("connection lost"); };
    await expect(mem.read(c.id, "samples")).rejects.toThrow("connection lost");
    db.readAfter = readAfter;
    expect(await mem.read(c.id, "samples")).toEqual([row(1)]);
  });

  it("with trustForMs, asks the database again only after that long, but checks evidence every time", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const { f, db, mem } = open({ trustForMs: 60_000 });
      for (const s of ["samples", "evidence"] as const) { await db.append(c.id, s, row(1)); await mem.read(c.id, s); await db.append(c.id, s, row(2)); }
      f.calls.length = 0;
      expect(await mem.read(c.id, "samples")).toEqual([row(1)]);
      expect(f.calls).toHaveLength(0);
      expect(await mem.read(c.id, "evidence")).toEqual([row(1), row(2)]);
      vi.setSystemTime(Date.now() + 60_001);
      expect(await mem.read(c.id, "samples")).toEqual([row(1), row(2)]);
      // Its own write shows at once.
      await mem.append(c.id, "samples", row(3));
      expect(await mem.read(c.id, "samples")).toEqual([row(1), row(2), row(3)]);
    } finally { vi.useRealTimers(); }
  });

  it("leaves a file store as it is", () => {
    const files = new FileStore("/nowhere");
    expect(keepInMemory(files)).toBe(files);
  });
});

describe("openStore", () => {
  const saved = { url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY };
  afterEach(() => {
    if (saved.url === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = saved.url;
    if (saved.key === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = saved.key;
  });

  it("uses files when either Supabase setting is missing or empty", () => {
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    expect(openStore("/nowhere")).toBeInstanceOf(FileStore);
    process.env.SUPABASE_URL = "";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "";
    expect(openStore("/nowhere")).toBeInstanceOf(FileStore);
    process.env.SUPABASE_URL = "https://x.supabase.co";
    expect(openStore("/nowhere")).toBeInstanceOf(FileStore);
    process.env.SUPABASE_URL = "";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "k";
    expect(openStore("/nowhere")).toBeInstanceOf(FileStore);
  });

  it("uses Supabase when both are set", () => {
    process.env.SUPABASE_URL = "https://x.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "k";
    expect(openStore("/nowhere")).toBeInstanceOf(SupabaseStore);
  });
});
