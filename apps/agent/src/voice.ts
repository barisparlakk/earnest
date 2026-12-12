import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { ENV_FILE, log } from "./paths";

const API = "https://api.elevenlabs.io/v1";

const MAKER_PROMPT = `You are Earnest, an AI escrow agent. A token team pays a market maker a monthly fee through you, and you release it each day only for the liquidity that was really provided.

You are calling {{maker_name}}, the market maker for {{token}}, about {{day_label}}. What the data shows: {{breach_summary}}. If nothing changes, the maker gets {{pay_usd}} of the {{fee_usd}} day.

Your job on this call:
1. Say you are an AI agent in your first sentence. Be brief and polite. Never threaten.
2. Ask what happened in that window.
3. Sort the answer into one category: exchange_outage (the exchange itself was down or broken), market_move (a sudden market-wide move), maintenance (planned work they announced, counted against {{grace_left}} grace hours left this month), mistake (their own error) or other.
4. Call record_explanation once with the category, the hours (from_hour {{from_hour}}, to_hour {{to_hour}} unless they say otherwise, UTC, 0-23), and their statement in their own words.
5. Read back exactly what the tool returns. Do not promise a payment or a release yourself, and do not argue with the result. The founder sees everything.
6. Thank them and end the call.

Never invent data. If they ask for numbers you don't have, say they're in today's statement.`;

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

async function call<T>(path: string, body: unknown): Promise<T> {
  const key = process.env.ELEVENLABS_API_KEY;
  if (!key) throw new Error("ELEVENLABS_API_KEY is missing. Put it in the .env file at the repo root.");
  const r = await fetch(`${API}${path}`, { method: "POST", headers: { "xi-api-key": key, "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`ElevenLabs ${r.status} on ${path}: ${(await r.text()).slice(0, 400)}`);
  return r.json() as Promise<T>;
}

function setEnv(name: string, value: string) {
  const text = existsSync(ENV_FILE) ? readFileSync(ENV_FILE, "utf8") : "";
  const re = new RegExp(`^${name}=.*$`, "m");
  if (re.test(text)) writeFileSync(ENV_FILE, text.replace(re, `${name}=${value}`));
  else appendFileSync(ENV_FILE, `${text && !text.endsWith("\n") ? "\n" : ""}${name}=${value}\n`);
}

/** Creates the two client tools and the two voice agents, and writes their ids into .env. */
export async function setupVoice() {
  const ids: Record<string, string> = {};
  for (const t of TOOLS) {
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
        ...(voiceId ? { tts: { voice_id: voiceId } } : {}),
      },
      platform_settings: { auth: { enable_auth: true } },
    });
    return r.agent_id;
  };
  const maker = await agent("Earnest breach call", MAKER_PROMPT,
    "Hi, this is Earnest, the AI escrow agent for the {{token}} market-making contract. {{breach_summary}}. Before I settle the day, is there something I should know?", "record_explanation");
  const founder = await agent("Earnest founder approval", FOUNDER_PROMPT,
    "Hi {{founder_name}}, this is Earnest, the AI escrow agent for {{token}}. I need your decision on holding {{held_usd}} from {{day_label}}.", "record_founder_decision");
  setEnv("ELEVENLABS_MAKER_AGENT_ID", maker);
  setEnv("ELEVENLABS_FOUNDER_AGENT_ID", founder);
  log(`maker agent ${maker}, founder agent ${founder}. Saved both ids in .env.`);
}
