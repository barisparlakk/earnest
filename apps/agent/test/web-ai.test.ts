// The web app's calls to Groq (apps/web/lib/groq.ts, apps/web/lib/ai.ts), with fetch stubbed. No key, no network.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Breach } from "@earnest/core";
import { GROQ_URL, groqJson, groqModel } from "../../web/lib/groq";
import { BRIEF_SCHEMA, READING_SCHEMA, aiEnabled, readStatement } from "../../web/lib/ai";

const breach: Breach = { id: "gate-depth", contractId: "EAR-0001", day: "2026-12-12", component: "depth", venue: "gate", venueName: "Gate", fromHour: 10, toHour: 13, hours: 4, worstValue: 0, threshold: 1 } as Breach;
const answer = (content: unknown, finish = "stop", status = 200) =>
  vi.fn(async () => new Response(JSON.stringify({ choices: [{ finish_reason: finish, message: { content: typeof content === "string" ? content : JSON.stringify(content) } }] }), { status }));

beforeEach(() => { vi.stubEnv("GROQ_API_KEY", "gsk_test"); vi.stubEnv("GROQ_MODEL", ""); });
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

// The agent has no zod of its own, so the test parser is a stand-in with the one method groqJson uses.
type PairT = { a: string; b: number };
const Pair = { safeParse: (v: unknown) => {
  const o = v as PairT;
  return o && typeof o.a === "string" && typeof o.b === "number" ? { success: true, data: o } : { success: false };
} } as unknown as Parameters<typeof groqJson<PairT>>[0]["parse"];
const call = () => groqJson({ name: "pair", schema: { type: "object" }, parse: Pair, system: "s", user: "u", maxTokens: 100 });

describe("groqJson", () => {
  it("asks Groq's chat endpoint for a strict JSON schema with the key, and returns the parsed answer", async () => {
    const f = answer({ a: "x", b: 2 });
    vi.stubGlobal("fetch", f);
    expect(await call()).toEqual({ a: "x", b: 2 });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(GROQ_URL);
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer gsk_test");
    const body = JSON.parse(init.body as string);
    expect(body).toMatchObject({ model: "openai/gpt-oss-120b", reasoning_effort: "low", include_reasoning: false, max_completion_tokens: 100, response_format: { type: "json_schema", json_schema: { name: "pair", strict: true } } });
    expect(body.messages.map((m: { role: string }) => m.role)).toEqual(["system", "user"]);
  });

  it("uses GROQ_MODEL when it is set", async () => {
    vi.stubEnv("GROQ_MODEL", "openai/gpt-oss-20b");
    expect(groqModel()).toBe("openai/gpt-oss-20b");
  });

  it("returns null with no key, without calling", async () => {
    vi.stubEnv("GROQ_API_KEY", "");
    const f = answer({ a: "x", b: 2 });
    vi.stubGlobal("fetch", f);
    expect(await call()).toBeNull();
    expect(f).not.toHaveBeenCalled();
    expect(aiEnabled()).toBe(false);
  });

  it("returns null when the allowance is used up, the answer is cut off, off-schema or not JSON, or the call throws", async () => {
    vi.stubGlobal("fetch", answer({ error: "rate" }, "stop", 429));
    expect(await call()).toBeNull();
    vi.stubGlobal("fetch", answer({ a: "x", b: 2 }, "length"));
    expect(await call()).toBeNull();
    vi.stubGlobal("fetch", answer({ a: "x", b: "two" }));
    expect(await call()).toBeNull();
    vi.stubGlobal("fetch", answer("not json"));
    expect(await call()).toBeNull();
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("timeout"); }));
    expect(await call()).toBeNull();
  });
});

describe("schemas for strict mode", () => {
  for (const [name, s] of [["reading", READING_SCHEMA], ["brief", BRIEF_SCHEMA]] as const) {
    it(`${name}: every property required, nothing extra`, () => {
      expect(s.required.slice().sort()).toEqual(Object.keys(s.properties).sort());
      expect(s.additionalProperties).toBe(false);
    });
  }
});

describe("readStatement", () => {
  const statement = "Gate's API was down from 10:00 to 14:00 UTC, so we pulled our quotes there.";

  it("uses the model's reading when it fits the day", async () => {
    vi.stubGlobal("fetch", answer({ category: "exchange_outage", breachId: "gate-depth", fromHour: 10, toHour: 13, why: "Gate's API was down" }));
    const r = await readStatement(statement, [breach]);
    expect(r).toMatchObject({ category: "exchange_outage", breachId: "gate-depth", fromHour: 10, toHour: 13, source: "ai", why: "Gate's API was down" });
  });

  it("falls back to the keyword reader when Groq fails or there is no key", async () => {
    vi.stubGlobal("fetch", answer({}, "stop", 500));
    expect((await readStatement(statement, [breach])).source).toBe("keywords");
    vi.stubEnv("GROQ_API_KEY", "");
    expect((await readStatement(statement, [breach])).source).toBe("keywords");
  });
});
