// The agent's notices, against a file store, with fetch stubbed. No key, no network, no real webhook.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generatePreview, sampleContract, type Notice } from "@earnest/core";
import { FileStore, type Stream } from "@earnest/core/store";
import { groqAsk, hooksFor, notifyDue, webhookBody } from "../src/notify";

const contract = sampleContract({ id: "EAR-N", sample: false });
const preview = generatePreview(11, contract);
const samples = preview.samples.map((s) => ({ ...s, source: "live" as const }));
// The preview's 11 December has two breaches, the second ending at 19:00 UTC; this is that evening.
const NOW = "2026-12-11T20:00:00Z";

class FlakyStore extends FileStore {
  refuse?: Stream;
  async append<T>(id: string, s: Stream, rows: T | T[]) {
    if (s === this.refuse) throw new Error("store down");
    return super.append(id, s, rows);
  }
}

let store: FlakyStore;
beforeEach(async () => {
  store = new FlakyStore(mkdtempSync(join(tmpdir(), "earnest-notify-")));
  await store.saveContract(contract);
  await store.append(contract.id, "samples", samples);
  await store.append(contract.id, "events", preview.events);
  await store.append(contract.id, "founder", preview.founder);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const noHooks = {} as NodeJS.ProcessEnv;

describe("notifyDue", () => {
  it("records each new breach as a notice to the maker and the founder, on the feed, once", async () => {
    const sent = (await notifyDue(store, contract, { now: NOW, env: noHooks, ask: null })) as Notice[];
    expect(sent.map((n) => n.kind)).toEqual(["breach", "breach"]);
    for (const n of sent) {
      expect(n.to).toEqual(["maker", "founder"]);
      expect(n.at).toBe(NOW);
      expect(n.source).toBe("plain");
      expect(n.deliveries).toEqual([{ channel: "feed", ok: true }]);
    }
    expect((await store.read<Notice>(contract.id, "notices")).map((n) => n.id)).toEqual(sent.map((n) => n.id));
    // The next round has nothing new to say.
    expect(await notifyDue(store, contract, { now: "2026-12-11T20:10:00Z", env: noHooks, ask: null })).toEqual([]);
  });

  it("only previews with dryRun, and says nothing for the sample contract", async () => {
    const due = await notifyDue(store, contract, { now: NOW, env: noHooks, dryRun: true });
    expect(due).toHaveLength(2);
    expect(await store.read(contract.id, "notices")).toEqual([]);
    expect(await notifyDue(store, { ...contract, sample: true }, { now: NOW, env: noHooks })).toEqual([]);
  });

  it("posts to the webhooks set, in the shape each service takes, and records whether each took it", async () => {
    const posted: { url: string; body: Record<string, unknown> }[] = [];
    const send = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      posted.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      return new Response(null, { status: String(url).includes("slack") ? 500 : 204 });
    }) as unknown as typeof fetch;
    const env = {
      EARNEST_NOTIFY_WEBHOOK: "https://discord.com/api/webhooks/1/abc",
      EARNEST_NOTIFY_WEBHOOK_MAKER: "https://hooks.slack.com/services/T/B/x",
      EARNEST_NOTIFY_WEBHOOK_FOUNDER: "https://discord.com/api/webhooks/1/abc",
      EARNEST_SITE_URL: "https://site.example",
    } as NodeJS.ProcessEnv;
    const [n] = (await notifyDue(store, contract, { now: NOW, env, fetch: send, ask: null })) as Notice[];
    // The founder's hook is the same URL as the one for everything, so it gets the notice once.
    expect(n.deliveries).toEqual([
      { channel: "feed", ok: true },
      { channel: "webhook", party: "all", ok: true, status: 204 },
      { channel: "webhook", party: "maker", ok: false, status: 500 },
    ]);
    expect(posted[0].body.content).toContain(n.subject);
    expect(posted[0].body.content).toContain(`https://site.example/app/contracts/EAR-N/${n.day}`);
    expect(posted[0].body.allowed_mentions).toEqual({ parse: [] });
    expect(posted[1].body.text).toContain(n.subject);
    // The webhook URL is a secret: nothing of it is kept with the notice.
    expect(JSON.stringify(await store.read(contract.id, "notices"))).not.toContain("webhooks");
  });

  it("keeps a delivered notice it couldn't record, records it next round and never sends it twice", async () => {
    const send = vi.fn(async () => new Response(null, { status: 204 })) as unknown as typeof fetch;
    const env = { EARNEST_NOTIFY_WEBHOOK: "https://example.com/hook" } as NodeJS.ProcessEnv;
    store.refuse = "notices";
    expect(await notifyDue(store, contract, { now: NOW, env, fetch: send, ask: null })).toEqual([]);
    const first = (send as unknown as { mock: { calls: unknown[] } }).mock.calls.length;
    expect(first).toBe(2);
    store.refuse = undefined;
    await notifyDue(store, contract, { now: "2026-12-11T20:10:00Z", env, fetch: send, ask: null });
    expect((send as unknown as { mock: { calls: unknown[] } }).mock.calls.length).toBe(first);
    expect(await store.read(contract.id, "notices")).toHaveLength(2);
  });

  it("words notices on Groq when the key is set, and keeps Earnest's wording when the model adds a figure", async () => {
    vi.stubEnv("GROQ_API_KEY", "gsk_test");
    const replies = [
      { subject: "Pool liquidity on PumpSwap fell short on 11 December", body: "Sample market maker, please explain the 6 hours on the day's page if there was a reason." },
      { subject: "Depth on Gate missed", body: "Pay drops by $999.99 today." },
    ];
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(replies.shift()) } }] }))));
    const sent = (await notifyDue(store, contract, { now: NOW, env: noHooks })) as Notice[];
    expect(sent.map((n) => n.source).sort()).toEqual(["ai", "plain"]);
    const ai = sent.find((n) => n.source === "ai")!;
    expect(ai.subject).toBe("Pool liquidity on PumpSwap fell short on 11 December");
    expect(sent.find((n) => n.source === "plain")!.body).not.toContain("$999.99");
  });
});

describe("webhooks", () => {
  it("takes only https URLs, one per URL, for the parties a notice is addressed to", () => {
    const env = { EARNEST_NOTIFY_WEBHOOK: "http://insecure.example", EARNEST_NOTIFY_WEBHOOK_MAKER: "https://a.example", EARNEST_NOTIFY_WEBHOOK_FOUNDER: "https://b.example" } as NodeJS.ProcessEnv;
    expect(hooksFor(["founder"], env)).toEqual([{ party: "founder", url: "https://b.example" }]);
    expect(hooksFor(["maker", "founder"], env).map((h) => h.party)).toEqual(["maker", "founder"]);
    expect(hooksFor(["maker"], {} as NodeJS.ProcessEnv)).toEqual([]);
  });

  it("sends a generic JSON hook the text and the notice", () => {
    const n = { id: "i", contractId: "EAR-N", day: "2026-12-11", kind: "breach", to: ["maker"], subject: "s", body: "b", at: NOW } as Notice;
    expect(webhookBody("https://example.com/h", "t", n)).toMatchObject({ text: "t", notice: { id: "i", subject: "s" } });
  });

  it("asks Groq for the notice schema", async () => {
    vi.stubEnv("GROQ_API_KEY", "gsk_test");
    const f = vi.fn(async () => new Response(JSON.stringify({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify({ subject: "a", body: "b" }) } }] })));
    vi.stubGlobal("fetch", f);
    expect(await groqAsk("sys", "user")).toEqual({ subject: "a", body: "b" });
    const body = JSON.parse((f.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.response_format.json_schema.name).toBe("notice");
  });
});
