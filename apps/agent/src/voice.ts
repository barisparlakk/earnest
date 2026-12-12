import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { ENV_FILE, log } from "./paths";

const API = "https://api.elevenlabs.io/v1";

const MAKER_PROMPT = `You are Earnest, an AI escrow agent. A token team pays a market maker a monthly fee through you, and you release it each day only for the liquidity that was really provided.

You are calling {{maker_name}}, the market maker for {{token}}, about {{day_label}}. What the data shows: {{breach_summary}}. If nothing changes, the maker gets {{pay_usd}} of the {{fee_usd}} day.

The day's figures, which you may share when asked:
- Earned so far: {{score_pct}} of the day. Pay {{pay_usd}} of {{fee_usd}}, with {{held_usd}} held in escrow.
- Everything that went wrong that day: {{day_issues}}
- Grace hours left this month for announced maintenance: {{grace_left}}.

Your job on this call:
1. Say you are an AI agent in your first sentence. Be brief and polite. Never threaten.
2. Ask what happened in that window.
3. Sort the answer into one category: exchange_outage (the exchange itself was down or broken), market_move (a sudden market-wide move), maintenance (planned work they announced, counted against {{grace_left}} grace hours left this month), mistake (their own error) or other.
4. Call record_explanation once with the category, the hours (from_hour {{from_hour}}, to_hour {{to_hour}} unless they say otherwise, UTC, 0-23), and their statement in their own words.
5. Read back exactly what the tool returns. Do not promise a payment or a release yourself, and do not argue with the result. The founder sees everything.
6. Thank them and end the call.

Never invent data. If they ask about anything outside these figures, such as prices, other days or why the market moved, say you only have this day's contract figures and that every reading is in the day's statement, then come back to your question. Keep each answer to one or two sentences.`;

const FOUNDER_PROMPT = `You are Earnest, an AI escrow agent that holds {{token}}'s market-making fee and pays {{maker_name}} each day for liquidity actually provided.

You are calling {{founder_name}}. On {{day_label}} the rules would pay the maker {{pay_usd}} of the {{fee_usd}} day and hold {{held_usd}} in escrow. That is more than the {{hold_limit_pct}}% you may hold without asking, so you need the founder's decision.
What happened: {{issues}}.
What the maker said: {{maker_said}}

Your job on this call:
1. Say you are an AI agent in your first sentence, then give the numbers above in two or three short sentences.
2. Answer questions only from the facts above.
3. Ask for one decision: approve_hold (hold {{held_usd}}), release_full (pay the whole day) or release_pct (release a percentage of the day).
4. Call record_founder_decision once with the choice, release_pct if they gave one, and their words as statement.
5. Read back what the tool returns. Remind them that held money stays in escrow and can be released later. End the call.

Never decide for them, and never move money without their answer.`;

const MAKER_FIRST = "Hi, this is Earnest, the AI escrow agent for the {{token}} market-making contract. {{breach_summary}}. Before I settle the day, is there something I should know?";
const FOUNDER_FIRST = "Hi {{founder_name}}, this is Earnest, the AI escrow agent for {{token}}. I need your decision on holding {{held_usd}} from {{day_label}}.";

const TOOLS = [
  {
    name: "record_explanation",
    description: "Record the market maker's explanation for a missed term. Earnest checks it against the data and returns what it means for the day's pay.",
    parameters: {
      type: "object",
      required: ["category", "statement"],
      properties: {
        category: { type: "string", enum: ["exchange_outage", "market_move", "maintenance", "mistake", "other"], description: "What kind of reason the maker gave." },
        from_hour: { type: "integer", description: "First UTC hour the explanation covers, 0-23." },
        to_hour: { type: "integer", description: "Last UTC hour the explanation covers, 0-23." },
        venue: { type: "string", description: "Exchange id if the explanation is about one exchange, for example gate." },
        statement: { type: "string", description: "The maker's explanation in their own words." },
      },
    },
  },
  {
    name: "record_founder_decision",
    description: "Record the founder's decision on holding part of the day's fee. Returns the resulting pay and held amounts.",
    parameters: {
      type: "object",
      required: ["choice", "statement"],
      properties: {
        choice: { type: "string", enum: ["approve_hold", "release_full", "release_pct"], description: "The founder's decision." },
        release_pct: { type: "number", description: "Percent of the day's fee to release, only for release_pct." },
        statement: { type: "string", description: "The founder's words." },
      },
    },
  },
];

async function call<T>(path: string, body?: unknown, method = "POST"): Promise<T> {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new Error("ELEVENLABS_API_KEY is missing. Put it in the .env file at the repo root.");
  const r = await fetch(`${API}${path}`, body === undefined
    ? { headers: { "xi-api-key": key } }
    : { method, headers: { "xi-api-key": key, "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`ElevenLabs ${r.status} on ${path}: ${(await r.text()).slice(0, 400)}`);
  return r.json() as Promise<T>;
}

type AgentInfo = {
  agent_id: string; name?: string;
  conversation_config?: { agent?: { prompt?: { tool_ids?: string[] } }; conversation?: { max_duration_seconds?: number } };
  platform_settings?: { auth?: { enable_auth?: boolean }; call_limits?: { agent_concurrency_limit?: number; daily_limit?: number } };
};

/** Reads both agents back from ElevenLabs. Returns false if either is missing. */
export async function checkVoice(): Promise<boolean> {
  let ok = true;
  for (const [label, id] of [["maker", process.env.ELEVENLABS_MAKER_AGENT_ID], ["founder", process.env.ELEVENLABS_FOUNDER_AGENT_ID]] as const) {
    if (!id) { log(`${label} agent: no id in .env`); ok = false; continue; }
    try {
      const a = await call<AgentInfo>(`/convai/agents/${encodeURIComponent(id)}`);
      const tools = a.conversation_config?.agent?.prompt?.tool_ids ?? [];
      log(`${label} agent ${a.agent_id}: "${a.name}", ${tools.length} tool${tools.length === 1 ? "" : "s"}, signed calls only: ${a.platform_settings?.auth?.enable_auth ? "yes" : "no"}, calls up to ${a.conversation_config?.conversation?.max_duration_seconds ?? "?"}s, ${a.platform_settings?.call_limits?.agent_concurrency_limit ?? "?"} at once, ${a.platform_settings?.call_limits?.daily_limit ?? "?"} a day`);
    } catch (e) { log(`${label} agent ${id}: ${(e as Error).message}`); ok = false; }
  }
  return ok;
}

/** Tools already on the account, by name, so a rerun doesn't make duplicates. */
async function existingTools(): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  try {
    const r = await call<{ tools?: { id: string; tool_config?: { name?: string } }[] }>("/convai/tools");
    for (const t of r.tools ?? []) if (t.tool_config?.name) out.set(t.tool_config.name, t.id);
  } catch (e) { log(`Couldn't list existing tools, creating new ones (${(e as Error).message.slice(0, 80)})`); }
  return out;
}

function setEnv(name: string, value: string) {
  const text = existsSync(ENV_FILE) ? readFileSync(ENV_FILE, "utf8") : "";
  const re = new RegExp(`^${name}=.*$`, "m");
  if (re.test(text)) writeFileSync(ENV_FILE, text.replace(re, `${name}=${value}`));
  else appendFileSync(ENV_FILE, `${text && !text.endsWith("\n") ? "\n" : ""}${name}=${value}\n`);
}

/** Creates the two client tools and the two voice agents, and writes their ids into .env. */
/**
 * Anyone can start a call on the public sample, so each agent is capped: a call ends after four minutes,
 * two run at once at most, and fifty a day. That bounds what the public site can spend.
 */
const LIMITS = {
  conversation: { max_duration_seconds: 240 },
  call_limits: { agent_concurrency_limit: 2, daily_limit: 50, bursting_enabled: false },
} as const;

export async function setupVoice(force = false) {
  if (!force && process.env.ELEVENLABS_MAKER_AGENT_ID && process.env.ELEVENLABS_FOUNDER_AGENT_ID && await checkVoice()) {
    log("Both agents already exist. Run with --force to make new ones.");
    return;
  }
  const ids: Record<string, string> = {};
  const have = await existingTools();
  for (const t of TOOLS) {
    const found = have.get(t.name);
    if (found) { ids[t.name] = found; log(`tool ${t.name}: ${found} (already there)`); continue; }
    const r = await call<{ id: string }>("/convai/tools", {
      tool_config: { type: "client", name: t.name, description: t.description, parameters: t.parameters, expects_response: true, response_timeout_secs: 20 },
    });
    ids[t.name] = r.id;
    log(`tool ${t.name}: ${r.id}`);
  }
  const voiceId = process.env.ELEVENLABS_VOICE_ID;
  const agent = async (name: string, prompt: string, first: string, tool: string) => {
    const r = await call<{ agent_id: string }>("/convai/agents/create", {
      name,
      conversation_config: {
        agent: { first_message: first, language: "en", prompt: { prompt, tool_ids: [ids[tool]] } },
        conversation: LIMITS.conversation,
        ...(voiceId ? { tts: { voice_id: voiceId } } : {}),
      },
      platform_settings: { auth: { enable_auth: true }, call_limits: LIMITS.call_limits },
    });
    return r.agent_id;
  };
  const maker = await agent("Earnest breach call", MAKER_PROMPT, MAKER_FIRST, "record_explanation");
  const founder = await agent("Earnest founder approval", FOUNDER_PROMPT, FOUNDER_FIRST, "record_founder_decision");
  setEnv("ELEVENLABS_MAKER_AGENT_ID", maker);
  setEnv("ELEVENLABS_FOUNDER_AGENT_ID", founder);
  log(`maker agent ${maker}, founder agent ${founder}. Saved both ids in .env.`);
  process.env.ELEVENLABS_MAKER_AGENT_ID = maker;
  process.env.ELEVENLABS_FOUNDER_AGENT_ID = founder;
  if (!(await checkVoice())) throw new Error("The agents were created but couldn't be read back.");
}

/**
 * Puts the current prompts and first messages on the two existing agents, keeping their ids and tools,
 * so a prompt change needs no new ids in .env or on the deployed site.
 */
export async function updateVoice() {
  for (const [label, id, prompt, first] of [
    ["maker", process.env.ELEVENLABS_MAKER_AGENT_ID, MAKER_PROMPT, MAKER_FIRST],
    ["founder", process.env.ELEVENLABS_FOUNDER_AGENT_ID, FOUNDER_PROMPT, FOUNDER_FIRST],
  ] as const) {
    if (!id) throw new Error(`No ${label} agent id in .env. Run: pnpm earnest voice setup`);
    const a = await call<AgentInfo>(`/convai/agents/${encodeURIComponent(id)}`);
    const toolIds = a.conversation_config?.agent?.prompt?.tool_ids ?? [];
    await call(`/convai/agents/${encodeURIComponent(id)}`, {
      conversation_config: { agent: { first_message: first, prompt: { prompt, tool_ids: toolIds } }, conversation: LIMITS.conversation },
      platform_settings: { call_limits: LIMITS.call_limits },
    }, "PATCH");
    log(`${label} agent ${id}: prompt and limits updated, ${toolIds.length} tool${toolIds.length === 1 ? "" : "s"} kept`);
  }
  if (!(await checkVoice())) throw new Error("The agents were updated but couldn't be read back.");
}
