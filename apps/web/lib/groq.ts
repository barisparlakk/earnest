// Server only: imported by lib/ai.ts, never by a client component, since the call reads the Groq key.
// The call itself lives in @earnest/core/groq, so the agent words its notices the same way the web app words a brief.
export { GROQ_URL, groqEnabled, groqJson, groqModel, type JsonSchema } from "@earnest/core/groq";
