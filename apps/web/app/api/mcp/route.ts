import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";
import { agentStatus, dayBrief, getDay, getLedger, listContracts, listNotices, originOf, readMakerExplanation, verifyDay, type ToolResult } from "@/lib/mcp";

/**
 * Earnest's read-only MCP server (Streamable HTTP, stateless). Any MCP client can ask what a contract
 * earned on a day and why. No tool here writes, sends a transaction or starts the agent; the handlers
 * live in lib/mcp.ts and this route only wires them to the protocol.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const contractId = z.string().max(24).describe("Contract id, for example EAR-0005. list_contracts shows them.");
const day = z.string().max(10).describe("A UTC day, written YYYY-MM-DD, for example 2026-12-11.");
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

/** A thrown error becomes a plain tool error, never a 500. */
async function safe(run: () => Promise<ToolResult>): Promise<ToolResult> {
  try { return await run(); } catch { return { isError: true, content: [{ type: "text", text: "Earnest couldn't read that just now. Try again in a minute." }] }; }
}

function buildServer(origin: string): McpServer {
  const server = new McpServer({ name: "earnest", version: "0.1.0" }, {
    instructions: "Earnest judges market-making retainers hour by hour from CoinGecko readings and pays the earned share in USDC on Solana. These tools only read: they answer with the numbers, the findings, the evidence hash and the Solana transaction behind each day. EAR-0001 is generated sample data. Market and on-chain data on live contracts is provided by CoinGecko (https://www.coingecko.com/en/api/): credit it wherever you show those numbers.",
  });
  server.registerTool("list_contracts", {
    title: "List contracts",
    description: "Lists every contract Earnest judges: id, token, maker, kind (sample, stand-in or live), term dates, whether it was retired, the devnet vault and links to its pages.",
    annotations: READ_ONLY,
  }, () => safe(() => listContracts(origin)));
  server.registerTool("get_day", {
    title: "Get a day's statement",
    description: "What a contract earned on one UTC day and why: status, score, pay and held amounts, hours recorded, each component's met share, findings, the founder's decision, maker explanations, and for a paid day the evidence sha256, memo and Solana transaction.",
    inputSchema: { contract_id: contractId, day },
    annotations: READ_ONLY,
  }, ({ contract_id, day }) => safe(() => getDay(origin, contract_id, day)));
  server.registerTool("get_ledger", {
    title: "Get a contract's ledger",
    description: "One row per day of a contract: status, score, pay, held, hours recorded of contract hours, and the payment signature if the day was paid.",
    inputSchema: { contract_id: contractId },
    annotations: READ_ONLY,
  }, ({ contract_id }) => safe(() => getLedger(origin, contract_id)));
  server.registerTool("verify_day", {
    title: "Verify a paid day on chain",
    description: "Hashes a day's frozen evidence with sha256 and compares it with the memo read from the Solana transaction that paid it. Days not paid on chain, and the sample contract, can't be verified: it says why and returns the hash and the memo the day would carry.",
    inputSchema: { contract_id: contractId, day },
    annotations: READ_ONLY,
  }, ({ contract_id, day }) => safe(() => verifyDay(origin, contract_id, day)));
  server.registerTool("agent_status", {
    title: "Agent status",
    description: "Whether the recording agent is alive: time of the last reading and its age, readings so far today, and any GitHub Actions run in progress or queued. Without a contract id it covers every active contract.",
    inputSchema: { contract_id: contractId.optional() },
    annotations: READ_ONLY,
  }, ({ contract_id }) => safe(() => agentStatus(contract_id)));
  server.registerTool("day_brief", {
    title: "A day in brief",
    description: "A day of a contract in a few plain sentences: what the maker earned, each breach with its hours, what explanations held up, the founder's decision, and who has to do what next.",
    inputSchema: { contract_id: contractId, day },
    annotations: READ_ONLY,
  }, ({ contract_id, day }) => safe(() => dayBrief(origin, contract_id, day)));
  server.registerTool("list_notices", {
    title: "List the agent's notices",
    description: "What the agent told the maker and the founder on its own: a breach of two hours or more, a closed day waiting on the founder's decision, a payment sent. Each with when it was sent, when what it reports became true, the wording, how it was delivered and a link to the day. Newest first, at most 50.",
    inputSchema: { contract_id: contractId, to: z.enum(["maker", "founder"]).optional().describe("Only the notices addressed to this party.") },
    annotations: READ_ONLY,
  }, ({ contract_id, to }) => safe(() => listNotices(origin, contract_id, to)));
  server.registerTool("read_explanation", {
    title: "Read a maker's explanation",
    description: "Reads a market maker's explanation for a breach, written in their own words, into the fields Earnest checks (breach, reason, UTC hours) and returns the exact text the maker's wallet signs to put it on the day. Records nothing and changes no pay.",
    inputSchema: { contract_id: contractId, day, statement: z.string().max(600).describe("The maker's explanation, in their own words.") },
    annotations: { ...READ_ONLY, openWorldHint: false },
  }, ({ contract_id, day, statement }) => safe(() => readMakerExplanation(origin, contract_id, day, statement)));
  return server;
}

async function handle(req: Request): Promise<Response> {
  const server = buildServer(originOf(req));
  // Stateless: no session id, a plain JSON answer, and a fresh server and transport for every request.
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  try {
    return await transport.handleRequest(req);
  } finally {
    // Closed once the answer is built so nothing is held between requests.
    void server.close();
  }
}

export const GET = handle;
export const POST = handle;
export const DELETE = handle;
