/**
 * Read-only devnet check of the payment filter (C1). Loads no key and sends nothing.
 *
 *   pnpm --filter @earnest/agent exec tsx test/devnet-genuine.ts
 *
 * The vault's public key and the three payments of 12 December are data here. For each one the check runs the same
 * filter paidOnChain runs, then runs it again on a synthetic stranger's memo for the same contract and day.
 */
import { Connection, PublicKey, clusterApiUrl } from "@solana/web3.js";
import { DEVNET_USDC, memoFor } from "@earnest/core";
import { genuineHistory, genuinePayments, rulesFor, viewOf, type GenuineRules } from "../src/escrow";
import { sampleContract } from "@earnest/core";

const VAULT = new PublicKey("3LikfpFnDUxvUt5buTTnA8JvnUd7UU3p8AbyAF7RGq1j");
const PAID: Record<string, { day: string; signature: string }> = {
  "EAR-0005": { day: "2026-12-12", signature: "3ddWorAJsBiqE4dAMHAB4Ltgd1UQXVEkwt8QW9iP5zBLrWW9KLzk8tGqFYjZH9ps88AKFArZdpYqwA5YEpZ1AGre" },
  "EAR-0003": { day: "2026-12-12", signature: "4eFc3opZQwsBUNUSRbko29aBmKWCXs6t568UV9kiDMUskeEb28tC7PvM6t3psX9hPjBgiSZroV4Wz8wjWAYvHKef" },
  "EAR-0002": { day: "2026-12-12", signature: "2umw4LVjLfdyy51cdBc9AJTNYQouuKh2XmF94UJEmc6sVuTCAwJGaXV6LZ9X6JnH1xP5PYcDDD9RWijRSQeYRpZP" },
};

const conn = new Connection(process.env.SOLANA_RPC_URL || clusterApiUrl("devnet"), "confirmed");
let failed = 0;
const check = (ok: boolean, what: string) => { console.log(`${ok ? "ok  " : "FAIL"} ${what}`); if (!ok) failed++; };

const history = await conn.getSignaturesForAddress(VAULT, { limit: 1000 });
console.log(`vault ${VAULT.toBase58()}: ${history.length} signatures`);

for (const [id, { day, signature }] of Object.entries(PAID)) {
  const row = history.find((h) => h.signature === signature);
  if (!row?.memo) { check(false, `${id}: payment ${signature} is not in the vault's history`); continue; }
  // The maker's payout wallet comes from the contract's public payouts page ("Pays to"), not from the transaction being judged.
  const page = await (await fetch(`https://earnest-rust.vercel.app/app/contracts/${id}/payouts`)).text();
  const payout = page.match(/Pays to<\/dt><dd[^>]*>([1-9A-HJ-NP-Za-km-z]{32,44})</)?.[1];
  if (!payout) { check(false, `${id}: couldn't read the payout wallet from the site`); continue; }
  const tx = await conn.getParsedTransaction(signature, { commitment: "confirmed", maxSupportedTransactionVersion: 0 });
  const c = sampleContract({ id, escrow: { ...sampleContract().escrow, usdcMint: DEVNET_USDC, vault: VAULT.toBase58() }, maker: { ...sampleContract().maker, payoutWallet: payout } });
  const rules = rulesFor(c, c.maker.payoutWallet, VAULT);
  const memo = row.memo.replace(/^\[\d+\] /, "");
  const found = await genuineHistory(conn, history, memo, "daily", rules);
  check(found.some((t) => t.signature === signature), `${id} ${day}: the real payment ${signature.slice(0, 12)}… is recognised (payout ${payout.slice(0, 8)}…)`);

  // A stranger's transaction: a tiny USDC transfer isn't needed, any memo that names this contract and day and isn't signed by the vault.
  const forged = memoFor(id, day, 0, "0".repeat(64));
  const stranger = genuinePayments(
    [{ signature: "stranger", memo: forged, err: null, tx: { err: null, accountKeys: [{ pubkey: "Stranger111111111111111111111111111111111111", signer: true }, { pubkey: VAULT.toBase58(), signer: false }], pre: [], post: [] } }],
    rules,
  );
  check(stranger.length === 0, `${id} ${day}: a stranger's pay=0bps memo is not accepted`);
  // The real payment with its signer replaced: same balances, wrong fee payer.
  const view = viewOf(tx!);
  const swapped = genuinePayments([{ signature, memo, err: null, tx: { ...view, accountKeys: [{ pubkey: "Stranger111111111111111111111111111111111111", signer: true }, ...view.accountKeys.slice(1)] } }], rules);
  check(swapped.length === 0, `${id} ${day}: the same payment with another fee payer is not accepted`);
  const elsewhere = genuinePayments([{ signature, memo, err: null, tx: view }], { ...rules, payoutTokenAccount: "Stranger111111111111111111111111111111111111" });
  check(elsewhere.length === 0, `${id} ${day}: the same payment judged against another payout wallet is not accepted`);
}
process.exit(failed ? 1 : 0);
