import {
  Connection, PublicKey, Transaction, TransactionInstruction,
} from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction, createTransferCheckedInstruction, getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { dailyFeeUsd, unitsToUsdc, usdToUnits } from "@earnest/core";
import { getView } from "@/lib/data";
import { ACTIONS_CORS_HEADERS, MEMO_PROGRAM, USDC_DECIMALS, rpcUrl } from "@/lib/solana";

/**
 * Solana Action: fund a contract's escrow vault with devnet USDC from any wallet. The route builds the
 * transaction for the account the client names and returns it unsigned; the wallet shows it and signs.
 * Open to other origins on purpose (Blink clients call it from their own pages), so it checks every input
 * and holds no state of its own.
 */

export const dynamic = "force-dynamic";

const MIN_AMOUNT = 0.01;
const MAX_AMOUNT = 1000;
const MAX_BODY = 4 * 1024;
const FAUCET = "https://faucet.circle.com";

const reply = (body: unknown, status = 200) => Response.json(body, { status, headers: ACTIONS_CORS_HEADERS });
const fail = (message: string, status: number) => reply({ message }, status);

/** The site's own origin, as the client reached it, so icon and button links work behind a proxy too. */
function origin(req: Request): string {
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  const proto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const url = new URL(req.url);
  if (host && /^[A-Za-z0-9.\-:]+$/.test(host)) return `${proto === "http" || proto === "https" ? proto : url.protocol.replace(":", "")}://${host.split(",")[0].trim()}`;
  return url.origin;
}

type Params = { params: Promise<{ id: string }> };

/** The contract as an escrow that can take funding, or the response that says why it can't. */
async function fundable(id: string) {
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) return { error: fail("There is no contract with that id.", 404) };
  const v = await getView(id, "");
  if (!v) return { error: fail("There is no contract with that id.", 404) };
  const c = v.contract;
  if (v.source === "preview" || c.sample) return { error: fail(`${c.id} is the sample contract. Its vault is not a real escrow, so it takes no funding.`, 400) };
  if (c.retired) return { error: fail(`${c.id} was retired, so it no longer takes funding.`, 400) };
  if (c.escrow.network !== "devnet") return { error: fail("Only devnet escrows can be funded here.", 400) };
  return { c };
}

/** The amount in the query as a number of USDC with at most six decimals, or null if it isn't one. */
function parseAmount(raw: string | null): number | null {
  if (raw === null || !/^\d{1,5}(\.\d{1,6})?$/.test(raw.trim())) return null;
  const n = Number(raw);
  return n >= MIN_AMOUNT && n <= MAX_AMOUNT ? n : null;
}

export function OPTIONS() {
  return new Response(null, { headers: ACTIONS_CORS_HEADERS });
}

export async function GET(req: Request, { params }: Params) {
  const { id } = await params;
  const f = await fundable(id);
  if (f.error) return f.error;
  const c = f.c;
  const base = origin(req);
  const href = `${base}/api/actions/fund/${encodeURIComponent(c.id)}`;
  // The units settle pays for a day: usdToUnits(c, dailyFeeUsd(c)). Shown to the last digit, without trailing zeros.
  const dayText = unitsToUsdc(usdToUnits(c, dailyFeeUsd(c))).replace(/\.?0+$/, "");
  return reply({
    type: "action",
    icon: `${base}/opengraph-image.png`,
    title: `Fund ${c.id}: ${c.token.symbol} with ${c.maker.name}`,
    description:
      `${c.team.name}'s fee for ${c.maker.name} is held in this escrow vault and paid out day by day, only for liquidity that was really there. ` +
      `This is Solana devnet USDC: one day of the fee is ${dayText} USDC.`,
    label: "Fund",
    links: {
      actions: [
        { type: "transaction", label: "Fund 1 USDC", href: `${href}?amount=1` },
        { type: "transaction", label: "Fund 5 USDC", href: `${href}?amount=5` },
        {
          type: "transaction",
          label: "Fund",
          href: `${href}?amount={amount}`,
          parameters: [{ name: "amount", label: "Amount in devnet USDC", type: "number", required: true, min: MIN_AMOUNT, max: MAX_AMOUNT }],
        },
      ],
    },
  });
}

export async function POST(req: Request, { params }: Params) {
  const { id } = await params;
  const f = await fundable(id);
  if (f.error) return f.error;
  const c = f.c;

  const amount = parseAmount(new URL(req.url).searchParams.get("amount"));
  if (amount === null) return fail(`Enter an amount between ${MIN_AMOUNT} and ${MAX_AMOUNT} USDC.`, 400);

  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return fail("That request is too large.", 413);
  let account: PublicKey;
  try {
    const text = await req.text();
    if (text.length > MAX_BODY) return fail("That request is too large.", 413);
    const body = JSON.parse(text) as { account?: unknown };
    if (typeof body.account !== "string") throw new Error("no account");
    account = new PublicKey(body.account);
  } catch {
    return fail("The request needs the paying wallet's address as \"account\".", 400);
  }

  const mint = new PublicKey(c.escrow.usdcMint);
  const vault = new PublicKey(c.escrow.vault);
  const units = BigInt(Math.round(amount * 10 ** USDC_DECIMALS));
  const from = getAssociatedTokenAddressSync(mint, account, true);
  const to = getAssociatedTokenAddressSync(mint, vault, true);
  const conn = new Connection(rpcUrl("devnet"), "confirmed");

  // Say it plainly when the wallet has no devnet USDC; the wallet's own simulation error would not. An RPC
  // that can't answer is not a reason to refuse: the wallet simulates before it sends.
  try {
    const bal = await conn.getTokenAccountBalance(from);
    if (BigInt(bal.value.amount) < units) {
      return fail(`This wallet holds ${bal.value.uiAmountString ?? "0"} devnet USDC, less than the ${amount} you asked to send. Get more from the Circle faucet at ${FAUCET} and try again.`, 400);
    }
  } catch (e) {
    if (/could not find account|invalid param/i.test(String((e as Error)?.message))) {
      return fail(`This wallet has no devnet USDC. Get some from the Circle faucet at ${FAUCET} and try again.`, 400);
    }
  }

  let blockhash: Awaited<ReturnType<Connection["getLatestBlockhash"]>>;
  try {
    blockhash = await conn.getLatestBlockhash("confirmed");
  } catch {
    return fail("Couldn't reach Solana devnet just now. Try again in a moment.", 502);
  }

  const memo = `earnest:v1 ${c.id} fund ${Number(units) / 10 ** USDC_DECIMALS}usdc`;
  const tx = new Transaction({ feePayer: account, blockhash: blockhash.blockhash, lastValidBlockHeight: blockhash.lastValidBlockHeight });
  tx.add(
    createAssociatedTokenAccountIdempotentInstruction(account, to, vault, mint),
    createTransferCheckedInstruction(from, mint, to, account, units, USDC_DECIMALS),
    new TransactionInstruction({
      programId: new PublicKey(MEMO_PROGRAM),
      keys: [{ pubkey: account, isSigner: true, isWritable: false }],
      data: Buffer.from(memo, "utf8"),
    }),
  );
  const transaction = tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64");
  return reply({ type: "transaction", transaction, message: `Add ${Number(units) / 10 ** USDC_DECIMALS} devnet USDC to the escrow for ${c.id}.` });
}
