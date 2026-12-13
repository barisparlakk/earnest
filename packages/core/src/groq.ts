/**
 * One call to Groq's OpenAI-compatible chat endpoint, answered in a JSON schema. Groq's free tier is enough for
 * Earnest's uses of a language model (reading an explanation, wording a day's brief, wording a notice). Every failure
 * (no key, an error, a timeout, a cut-off or off-schema answer) comes back as null, and the caller uses Earnest's own
 * answer instead. Server side only: it reads GROQ_API_KEY. The web app and the agent both call it.
 */

export const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
/** An open model that keeps to a strict JSON schema on Groq. GROQ_MODEL can name another one that does. */
export const groqModel = () => process.env.GROQ_MODEL?.trim() || "openai/gpt-oss-120b";
export const groqEnabled = () => !!process.env.GROQ_API_KEY?.trim();

export type JsonSchema = Record<string, unknown>;

/** Anything with zod's safeParse shape. A zod schema fits as it is. */
export interface Parser<T> {
  safeParse(v: unknown): { success: true; data: T } | { success: false };
}

export async function groqJson<T>(o: {
  name: string;
  schema: JsonSchema;
  parse: Parser<T>;
  system: string;
  user: string;
  maxTokens: number;
}): Promise<T | null> {
  const key = process.env.GROQ_API_KEY?.trim();
  if (!key) return null;
  try {
    const res = await fetch(GROQ_URL, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(30_000),
      body: JSON.stringify({
        model: groqModel(),
        messages: [
          { role: "system", content: o.system },
          { role: "user", content: o.user },
        ],
        response_format: { type: "json_schema", json_schema: { name: o.name, strict: true, schema: o.schema } },
        reasoning_effort: "low",
        include_reasoning: false,
        max_completion_tokens: o.maxTokens,
      }),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { choices?: { finish_reason?: string; message?: { content?: string | null } }[] };
    const choice = body.choices?.[0];
    if (choice?.finish_reason !== "stop" || !choice.message?.content) return null;
    const parsed = o.parse.safeParse(JSON.parse(choice.message.content));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
