import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import { amendmentMemo, amendmentSha256, base58Decode, buildLedger, canonicalJson, contractTerms, draftAmendment, parseLimitChanges, termsOn, dailyFeeUsd, dayOf, inTerm, lastDay, sha256Hex, usdToUnits, topProviders, type Contract, type FounderChoice, type FounderDecision, type LiquidityEvent, type Settlement } from "@earnest/core";
import { FileStore, keepInMemory, openStore, rowKey, STREAMS } from "@earnest/core/store";
import { CoinGecko, num, sleep } from "./coingecko";
import { describe, syncEvents, syncTrades, takeReading, takeSample } from "./recorder";
import { balances, connection, fund, initVault, paidOnChain, pay, vault, writeMemo } from "./escrow";
import { fundMemo, openRefusal, parseUsdc, standinMemberKeys, usdcText } from "./custody";
import { createSquadsCustody, isSquads, limitState, squadsRefundProposal } from "./squads";
import { settleDue } from "./settle";
import { notifyDue } from "./notify";
import { checkVoice, setupVoice, updateVoice } from "./voice";
import { createBookStandin, createStandin } from "./standin";
import { DATA_DIR, loadKeypair, log } from "./paths";
import { DEFAULT_SITE, formatReport, verifyRemote } from "./verify-remote";

const [cmd, sub, ...rest] = process.argv.slice(2);

/** Checks a paid day from public sources only. It runs before the store is opened: it needs no env or keys and writes nothing. */
async function verify(args: string[]) {
  const usage = "Usage: pnpm earnest verify <contract id> <day> --remote [--site <url>]";
  const flag = (name: string) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
  const [id, day] = args.filter((a, i) => !a.startsWith("--") && args[i - 1] !== "--site");
  if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(day ?? "") || !args.includes("--remote")) throw new Error(usage);
  const report = await verifyRemote(id.toUpperCase(), day, { site: flag("--site") ?? DEFAULT_SITE, rpcUrl: process.env.SOLANA_RPC_URL || undefined });
  console.log(formatReport(report));
  process.exit(report.ok ? 0 : 1);
}
if (cmd === "verify") {
  await verify([sub, ...rest].filter((a): a is string => !!a)).catch((e: Error) => { console.error(e.message); process.exit(1); });
}

const store = openStore(DATA_DIR);
const where = store.kind === "supabase" ? "Supabase" : DATA_DIR;

const live = async () => (await store.listContracts()).filter((c) => !c.sample);
async function pick(id?: string): Promise<Contract> {
  const all = await live();
  const c = id ? await store.getContract(id) : all[all.length - 1];
  if (!c) throw new Error(id ? `No contract ${id} in ${store.kind === "supabase" ? "Supabase" : `${DATA_DIR}/contracts`}` : "No contracts yet. Add one with the web app or: pnpm earnest contract add <file.json>");
  return c;
}

/** `run` keeps going; `run --for <minutes>` stops after that long, so a scheduled job can hand over to the next one. */
async function run(args: string[]) {
  const i = args.indexOf("--for");
  const minutes = i >= 0 ? Number(args[i + 1]) : Infinity;
  if (!(minutes > 0)) throw new Error("Usage: pnpm earnest run [--for <minutes>]");
  const until = Date.now() + minutes * 60_000;
  const cg = new CoinGecko();
  // The loop reads each contract's history every few minutes; this way it downloads each row once.
  const mem = keepInMemory(store);
  log(`Earnest agent. Data in ${where}. Readings every 2 to 9 minutes, at random${Number.isFinite(minutes) ? `, for ${minutes} minutes` : ""}.`);
  let lastTrades = 0;
  let lastSettle = 0;
  while (Date.now() < until) {
    const contracts = (await live()).filter((c) => inTerm(c, dayOf(new Date().toISOString())));
    if (!contracts.length) log("No contract in term yet. Waiting.");
    for (const c of contracts) {
      try {
        const events = await syncEvents(cg, mem, c);
        // Trades are shown for every contract with maker wallets, so a trade read that fails must not cost the reading.
        if (Date.now() - lastTrades > 30 * 60_000) await syncTrades(cg, mem, c).catch((e: Error) => log(`${c.id}: trades not synced: ${e.message}`));
        const { sample: s, raw } = await takeReading(cg, c, events);
        await mem.append(c.id, "samples", s);
        // The raw answers are for anyone checking the reading later. Losing one must not cost the reading itself.
        await mem.append(c.id, "raw", raw).catch((e: Error) => log(`${c.id}: could not store the raw CoinGecko responses: ${e.message}`));
        log(`${c.id} ${describe(c, s)}`);
      } catch (e) { log(`${c.id}: reading failed: ${(e as Error).message}`); }
    }
    if (Date.now() - lastTrades > 30 * 60_000) lastTrades = Date.now();
    if (Date.now() - lastSettle > 10 * 60_000) {
      lastSettle = Date.now();
      // Only contracts whose escrow was opened (escrow open wrote their terms hash) are paid from the vault.
      // A contract added through the web app is recorded but never paid until its escrow is opened.
      // Contracts past their last day are included, so the final day is still paid after it closes.
      for (const c of (await live()).filter((x) => x.escrow.termsTx)) await settleDue(mem, c).catch((e) => log(`${c.id}: settle failed: ${(e as Error).message}`));
      // Then tell the maker and the founder what they should hear about: a new breach, a day that waits on the founder,
      // a payment that went out. Retired contracts still hear about their last days.
      for (const c of await live()) await notifyDue(mem, c).catch((e) => log(`${c.id}: notices failed: ${(e as Error).message}`));
    }
    const wait = 120 + Math.random() * 420;
    if (Date.now() + wait * 1000 >= until) break;
    log(`next reading in ${Math.round(wait / 60 * 10) / 10} min`);
    await sleep(wait * 1000);
  }
  log("Time is up. The next run takes over.");
}

async function main() {
  switch (cmd) {
    case "run": return run([sub, ...rest].filter(Boolean));

    case "check": {
      const c = await pick(sub);
      const cg = new CoinGecko();
      const events = await syncEvents(cg, store, c);
      const s = await takeSample(cg, c, events);
      console.log(describe(c, s));
      console.log(JSON.stringify(s, null, 2));
      return;
    }

    case "discover": {
      if (!sub) throw new Error("Usage: pnpm earnest discover <token mint>");
      const cg = new CoinGecko();
      const { data } = await cg.tokenPools("solana", sub);
      console.log(`${data.length} pools for ${sub}:`);
      for (const p of data) {
        const dex = p.relationships?.dex?.data?.id ?? "?";
        console.log(`\n${p.attributes.name ?? p.attributes.address}  ${dex}  reserve $${Math.round(num(p.attributes.reserve_in_usd) ?? 0).toLocaleString("en-US")}\n  ${p.attributes.address}`);
        if (!/pump|meteora/i.test(dex)) continue;
        const events: LiquidityEvent[] = [];
        let cursor: string | undefined;
        try {
          for (let i = 0; i < 8; i++) {
            const r = await cg.liquidityEvents("solana", p.attributes.address, cursor);
            for (const d of r.data ?? []) events.push({
              id: d.id, pool: p.attributes.address, t: d.attributes.block_timestamp, kind: d.attributes.kind, wallet: d.attributes.tx_from_address, txHash: d.attributes.tx_hash,
              baseAmount: 0, quoteAmount: 0, basePriceUsd: 0, quotePriceUsd: 0, volumeUsd: num(d.attributes.volume_in_usd) ?? 0,
            });
            cursor = r.meta?.next_cursor ?? undefined;
            if (!cursor) break;
          }
        } catch (e) { console.log(`  liquidity events not available: ${(e as Error).message.slice(0, 120)}`); continue; }
        console.log(`  ${events.length} recent liquidity events. Largest net providers:`);
        for (const t of topProviders(events, p.attributes.address, 6)) {
          console.log(`  ${t.wallet}  net $${Math.round(t.addedUsd - t.removedUsd).toLocaleString("en-US")}  ${t.events} events, last ${t.last.slice(0, 16)}`);
        }
      }
      return;
    }

    case "contract": {
      if (sub === "add") {
        const c = JSON.parse(readFileSync(rest[0], "utf8")) as Contract;
        await store.saveContract({ ...c, sample: false });
        log(`Saved ${c.id}. The agent picks it up on its next round.`);
      } else if (sub === "retire") {
        // Stops reading and paying from that day on. Earlier days keep their record and are still settled.
        const [id, from, ...why] = rest;
        if (!id || !/^\d{4}-\d{2}-\d{2}$/.test(from ?? "") || !why.length) throw new Error("Usage: pnpm earnest contract retire <id> <first day not covered, YYYY-MM-DD> <reason>");
        const c = await pick(id);
        if (from <= c.term.start) throw new Error(`${c.id} starts on ${c.term.start}; retire it from a later day.`);
        await store.saveContract({ ...c, retired: { from, reason: why.join(" ") } });
        log(`${c.id} retired from ${from}. Days before it are still settled.`);
      } else if (sub === "founder-wallet") {
        // The wallet whose signature lets the founder rule on a held day on the web app, live contracts included.
        const [id, address] = rest;
        if (!id || !address) throw new Error("Usage: pnpm earnest contract founder-wallet <id> <address>");
        let ok = false;
        try { ok = base58Decode(address).length === 32; } catch { /* not base58 */ }
        if (!ok) throw new Error(`${address} isn't a Solana address (32 bytes, base58).`);
        const c = await pick(id);
        await store.saveContract({ ...c, team: { ...c.team, founderWallet: address } });
        log(`${c.id}: ${c.team.founderName}'s decisions are now accepted when signed by ${address}.`);
      } else {
        for (const c of await store.listContracts()) console.log(`${c.id}  ${c.token.symbol} with ${c.maker.name}  ${c.term.start} to ${c.term.end}${c.retired ? `, retired from ${c.retired.from}` : ""}`);
      }
      return;
    }

    case "escrow": {
      if (sub === "init") {
        const { kp, created } = initVault();
        console.log(`${created ? "Created" : "Found"} the vault key in keys/vault.json (never commit it).`);
        console.log(`Vault address: ${kp.publicKey.toBase58()}`);
        console.log("Fund it on devnet:\n  1. Devnet SOL for fees: https://faucet.solana.com\n  2. Devnet USDC: https://faucet.circle.com (choose Solana Devnet)\nThen put this address in the contract's escrow vault field.");
      } else if (sub === "status") {
        const c = await pick(rest[0]);
        console.log(await balances(c));
        if (isSquads(c)) {
          const l = await limitState(connection(c.escrow.network), c);
          console.log(`Squads multisig ${c.escrow.custody.multisig}, ${c.escrow.custody.threshold} approvals for anything beyond the limit.`);
          console.log(`The agent can pay ${Number(l.amount) / 1e6} USDC a day to ${l.destinations.join(", ")}; ${Number(l.remaining) / 1e6} left until ${new Date(l.resetsAt * 1000).toISOString()}.`);
        }
      } else if (sub === "squads") {
        // The default custody: the contract's money sits in its own Squads multisig of the team and the maker, with a
        // daily spending limit for the agent, instead of the shared vault. Only before the contract has been paid.
        const flag = (n: string) => { const i = rest.indexOf(n); return i >= 0 ? rest[i + 1] : undefined; };
        const id = rest.find((x, i) => !x.startsWith("--") && !["--team-key", "--maker-key", "--daily"].includes(rest[i - 1]));
        const standin = rest.includes("--standin");
        if (!id || (!standin && (!flag("--team-key") || !flag("--maker-key")))) throw new Error("Usage: pnpm earnest escrow squads <id> --standin | --team-key <file> --maker-key <file> [--daily <USDC a day>]\nThe two keys are the team's and the maker's members of the multisig. --standin derives stand-ins' keys from the agent key, so nothing new is saved. A real team and maker make the multisig in the Squads app.");
        const c = await pick(id);
        const derived = standin ? standinMemberKeys(vault().secretKey, c.id) : null;
        const teamKey = derived?.team ?? loadKeypair(flag("--team-key")!);
        const makerKey = derived?.maker ?? loadKeypair(flag("--maker-key")!);
        if (!teamKey || !makerKey) throw new Error("Couldn't read the --team-key or --maker-key file.");
        if (c.escrow.custody) throw new Error(`${c.id} already has Squads custody (${c.escrow.custody.multisig}).`);
        if (c.escrow.termsTx) throw new Error(`${c.id}'s terms are already on chain (${c.escrow.termsTx}) with the vault in them. Custody can only be set up before escrow open.`);
        const paid = (await store.read<Settlement>(c.id, "settlements")).filter((s) => s.status === "confirmed" || s.signature);
        if (paid.length) throw new Error(`${c.id} has already paid ${paid.length} day(s) from the keypair vault. Custody can only change for a contract that was never paid.`);
        const dailyUnits = flag("--daily") ? BigInt(Math.round(Number(flag("--daily")) * 1e6)) : usdToUnits(c, dailyFeeUsd(c));
        if (dailyUnits <= 0n) throw new Error("The daily limit must be above zero.");
        const agent = vault();
        const made = await createSquadsCustody({
          conn: connection(c.escrow.network), feePayer: agent, team: teamKey, maker: makerKey, agent: agent.publicKey,
          mint: new PublicKey(c.escrow.usdcMint), makerPayout: new PublicKey(c.maker.payoutWallet), dailyUnits,
        });
        await store.saveContract({ ...c, escrow: { ...c.escrow, vault: made.vault, custody: { ...made.custody, ...(derived ? { standinMembers: true } : {}) } } });
        console.log(`Squads custody for ${c.id}: https://explorer.solana.com/address/${made.custody.multisig}?cluster=devnet`);
        console.log(`  vault ${made.vault} (hold the USDC; fund its token account)`);
        console.log(`  the agent (${agent.publicKey.toBase58()}) can pay ${Number(dailyUnits) / 1e6} USDC a day, only to ${c.maker.payoutWallet}`);
        console.log(`  anything else needs ${made.custody.threshold} of 2 approvals: the team and the maker`);
        if (derived) console.log(`  the members are stand-in keys derived from the agent key: team ${derived.team.publicKey.toBase58()}, maker ${derived.maker.publicKey.toBase58()}`);
        console.log(`Next: pnpm earnest escrow fund ${c.id} <USDC> --confirm (or a deposit with memo "${fundMemo(c.id, dailyUnits)}"), then pnpm earnest escrow open ${c.id}`);
      } else if (sub === "fund") {
        // A deposit from the agent key's USDC into a contract's own Squads vault, with the memo that names the contract.
        const [id, amount] = rest.filter((x) => !x.startsWith("--"));
        if (!id || !amount) throw new Error("Usage: pnpm earnest escrow fund <id> <USDC> [--confirm]");
        const c = await pick(id);
        const units = parseUsdc(amount);
        const memo = fundMemo(c.id, units);
        if (!isSquads(c)) throw new Error(`${c.id} uses the shared vault, which is the agent key itself. Set up its own vault first: pnpm earnest escrow squads ${c.id} --standin`);
        const from = await balances({ ...c, escrow: { ...c.escrow, custody: undefined, vault: vault().publicKey.toBase58() } });
        console.log(`The agent key holds ${from.usdc} USDC. ${c.id}'s vault ${c.escrow.vault} gets ${usdcText(units)} USDC with memo "${memo}".`);
        if (BigInt(Math.round(from.usdc * 1e6)) < units) throw new Error("The agent key holds less than that. Get devnet USDC at https://faucet.circle.com (Solana Devnet) first.");
        if (!rest.includes("--confirm")) { console.log("Run again with --confirm to send it."); return; }
        const sig = await fund(c, units, memo);
        console.log(`Funded: https://explorer.solana.com/tx/${sig}?cluster=devnet`);
      } else if (sub === "squads-refund") {
        // Held money back to the team is beyond the agent's limit: it is a Squads proposal the team and the maker approve.
        const id = rest.find((x, i) => !x.startsWith("--") && !["--team-key", "--maker-key"].includes(rest[i - 1]));
        const flag = (n: string) => { const i = rest.indexOf(n); return i >= 0 ? rest[i + 1] : undefined; };
        const c = await pick(id);
        if (!isSquads(c)) throw new Error(`${c.id} has no Squads custody. Use: pnpm earnest escrow refund`);
        const today = dayOf(new Date().toISOString());
        if (today <= lastDay(c)) throw new Error(`The contract runs until ${lastDay(c)}. Held money can only go back to the team after it ends.`);
        if (!c.team.refundWallet) throw new Error("The contract has no team refund wallet.");
        const l = await buildLedger({ ...(await store.load(c.id))!, now: new Date().toISOString() });
        const waiting = l.days.filter((d) => d.judgment.status === "awaiting_founder" || d.judgment.status === "ready");
        if (waiting.length) throw new Error(`Settle these days first: ${waiting.map((d) => d.judgment.day).join(", ")}`);
        const b = await balances(c);
        const units = usdToUnits(c, l.totals.heldUsd);
        console.log(`Held over the term: ${l.totals.heldUsd} USD, ${Number(units) / 1e6} USDC. The vault holds ${b.usdc} USDC.`);
        if (units <= 0n) { console.log("Nothing was held back. Nothing to refund."); return; }
        if (BigInt(Math.round(b.usdc * 1e6)) < units) throw new Error("The vault holds less than the held share. Fund it before refunding.");
        if (!rest.includes("--confirm")) { console.log(`Run again with --confirm to propose sending ${Number(units) / 1e6} USDC to ${c.team.refundWallet}.`); return; }
        const derived = rest.includes("--standin") ? standinMemberKeys(vault().secretKey, c.id) : null;
        const teamKey = derived?.team ?? (flag("--team-key") ? loadKeypair(flag("--team-key")!) : null);
        const makerKey = derived?.maker ?? (flag("--maker-key") ? loadKeypair(flag("--maker-key")!) : null);
        if (!teamKey) throw new Error("A proposal is made by a member of the multisig: pass --team-key <file>. Add --maker-key <file> to approve and execute it with both stand-in keys.");
        const r = await squadsRefundProposal(connection(c.escrow.network), c, teamKey, units, c.team.refundWallet, makerKey ? [teamKey, makerKey] : []);
        for (const s of r.signatures) console.log(`  https://explorer.solana.com/tx/${s}?cluster=devnet`);
        console.log(r.executed
          ? `Refunded ${Number(units) / 1e6} USDC to ${c.team.refundWallet}.`
          : `Proposal ${r.transactionIndex} is waiting. The team and the maker approve it in the Squads app (devnet) on multisig ${r.multisig}.`);
      } else if (sub === "open") {
        const c = await pick(rest.find((x) => !x.startsWith("--")));
        const h = await sha256Hex(canonicalJson(contractTerms(c)));
        if (c.escrow.termsTx && !rest.includes("--again")) {
          console.log(`Already open: https://explorer.solana.com/tx/${c.escrow.termsTx}?cluster=devnet (run with --again to write the hash again)`);
          return;
        }
        // A contract already open on the shared vault stays there; only a first open has to choose Squads or say otherwise.
        const refusal = c.escrow.termsTx ? null : openRefusal(c, { sharedVault: rest.includes("--shared-vault") });
        if (refusal) throw new Error(refusal);
        const sig = await writeMemo(c, `earnest:v1 ${c.id} terms sha256=${h}`);
        await store.saveContract({ ...c, escrow: { ...c.escrow, termsTx: sig } });
        console.log(`Terms hash written: https://explorer.solana.com/tx/${sig}?cluster=devnet`);
      } else if (sub === "amend") {
        // New venue limits from a later day on. The day's terms hash goes on chain first; only then does the record
        // carry the amendment, so the limits a day was judged by are always ones the chain shows.
        const flag = (n: string) => { const i = rest.indexOf(n); return i >= 0 ? rest[i + 1] : undefined; };
        const id = rest[0], from = flag("--from"), set = flag("--set"), why = flag("--reason");
        if (!id || id.startsWith("--") || !from || !set || !why) throw new Error('Usage: pnpm earnest escrow amend <id> --from <day> --set "gdax:spread=0.9 gdax:depth=6000" --reason "<why>" [--confirm]');
        const c = await pick(id);
        if (!c.escrow.termsTx) throw new Error(`${c.id}'s terms aren't on chain yet. Change them before escrow open instead.`);
        const now = new Date().toISOString();
        const a = draftAmendment(c, parseLimitChanges(set), from, dayOf(now), why, now);
        const h = await amendmentSha256(c, a);
        const memo = amendmentMemo(c.id, a, h);
        const old = termsOn(c, from);
        console.log(`${c.id} terms v${a.version}, from ${a.from} (00:00 UTC). Days before keep the limits they were judged by.`);
        for (const v of a.venues.cex) {
          const o = old.venues.cex.find((x) => x.exchangeId === v.exchangeId)!;
          console.log(`  ${v.exchangeName.padEnd(18)} spread under ${o.maxSpreadPct}% -> ${v.maxSpreadPct}%, ±2% depth at least $${o.minDepthUsd.toLocaleString("en-US")} -> $${v.minDepthUsd.toLocaleString("en-US")}`);
        }
        for (const p of a.venues.pools) {
          const o = old.venues.pools.find((x) => x.address === p.address)!;
          console.log(`  ${(p.name ?? p.dex).padEnd(18)} maker liquidity at least $${o.minMakerLiquidityUsd.toLocaleString("en-US")} -> $${p.minMakerLiquidityUsd.toLocaleString("en-US")}`);
        }
        console.log(`  reason: ${a.reason}`);
        console.log(`  memo:   ${memo}`);
        if (!rest.includes("--confirm")) { console.log("Run again with --confirm to write this memo on chain (a devnet fee only; no USDC moves) and save the amendment."); return; }
        const sig = await writeMemo(c, memo);
        await store.saveContract({ ...c, amendments: [...(c.amendments ?? []), { ...a, tx: sig }] });
        console.log(`Terms v${a.version} written: https://explorer.solana.com/tx/${sig}?cluster=devnet`);
      } else if (sub === "refund") {
        if (isSquads(await pick(rest.find((x) => !x.startsWith("--"))))) throw new Error("This contract's money is in a Squads multisig. Use: pnpm earnest escrow squads-refund <id> --confirm --team-key <file> [--maker-key <file>]");
        // At the end of the term, what this contract held back goes back to its team. The vault is shared by
        // every contract, so only this contract's held share is sent, never the whole balance.
        const c = await pick(rest.find((x) => !x.startsWith("--")));
        const today = dayOf(new Date().toISOString());
        if (today <= lastDay(c)) throw new Error(`The contract runs until ${lastDay(c)}. Held money can only go back to the team after it ends.`);
        if (!c.team.refundWallet) throw new Error("The contract has no team refund wallet.");
        const l = await buildLedger({ ...(await store.load(c.id))!, now: new Date().toISOString() });
        const waiting = l.days.filter((d) => d.judgment.status === "awaiting_founder" || d.judgment.status === "ready");
        if (waiting.length) throw new Error(`Settle these days first: ${waiting.map((d) => d.judgment.day).join(", ")}`);
        const b = await balances(c);
        const units = usdToUnits(c, l.totals.heldUsd);
        const memo = `earnest:v1 ${c.id} refund held=${l.totals.heldUsd}usd`;
        console.log(`Held over the term: ${l.totals.heldUsd} USD, ${Number(units) / 1e6} USDC. The vault holds ${b.usdc} USDC for all its contracts.`);
        if (units <= 0n) { console.log("Nothing was held back. Nothing to refund."); return; }
        if (BigInt(Math.round(b.usdc * 1e6)) < units) throw new Error("The vault holds less than this contract's held share. Fund it before refunding.");
        const done = await paidOnChain(c, memo, "release");
        if (done) { console.log(`Already refunded: https://explorer.solana.com/tx/${done.signature}?cluster=devnet`); return; }
        if (!rest.includes("--confirm")) { console.log(`Run again with --confirm to send ${Number(units) / 1e6} USDC to ${c.team.refundWallet}.`); return; }
        const sig = await pay(c, units, memo, c.team.refundWallet);
        console.log(`Refunded: https://explorer.solana.com/tx/${sig}?cluster=devnet`);
      } else throw new Error("Usage: pnpm earnest escrow init | status [id] | squads <id> --standin | --team-key <file> --maker-key <file> | fund <id> <USDC> [--confirm] | open [id] [--shared-vault] | refund [id] [--confirm] | squads-refund <id> --confirm --standin | --team-key <file> [--maker-key <file>]");
      return;
    }

    case "settle": {
      const c = await pick(sub && !sub.startsWith("--") ? sub : undefined);
      const r = await settleDue(store, c, { dryRun: process.argv.includes("--dry") });
      if (!r.length) console.log("Nothing to settle. Days settle after they close at 00:00 UTC and any founder decision is in.");
      for (const s of r) console.log(`${s.day}  ${s.status}  pay ${s.payUsd}  held ${s.heldUsd}  ${s.signature ?? s.error ?? ""}`);
      return;
    }

    case "notify": {
      // What the agent would tell the maker and the founder now, or (without --dry) send it, as the run loop does.
      const c = await pick(sub && !sub.startsWith("--") ? sub : undefined);
      const r = await notifyDue(store, c, { dryRun: process.argv.includes("--dry") });
      if (!r.length) console.log("Nothing to tell anyone: no new breach, day waiting on the founder or payment in the last 36 hours.");
      for (const n of r) console.log(`\n${n.dueAt}  to ${n.to.join(" and ")}  ${"at" in n ? `sent ${n.at} (${n.source})` : "not sent (--dry)"}\n${n.subject}\n${n.body}`);
      return;
    }

    case "founder": {
      // The founder's ruling on a held day, for a contract whose founder decides outside the web app
      // (a stand-in's founder is its operator). Recorded like a decision made on the founder's call.
      const [day, choice, ...more] = rest;
      const choices: FounderChoice[] = ["approve_hold", "release_full", "release_pct"];
      const pctArg = choice === "release_pct" ? Number(more.shift()) : undefined;
      if (!sub || !/^\d{4}-\d{2}-\d{2}$/.test(day ?? "") || !choices.includes(choice as FounderChoice) || (choice === "release_pct" && !(pctArg! >= 0 && pctArg! <= 100)) || !more.length) {
        throw new Error("Usage: pnpm earnest founder <id> <day> approve_hold|release_full|release_pct <0-100> <statement>");
      }
      const c = await pick(sub);
      const data = (await store.load(c.id))!;
      const before = (await buildLedger({ ...data, now: new Date().toISOString() })).days.find((d) => d.judgment.day === day);
      if (!before) throw new Error(`${c.id} has no ${day}.`);
      if (before.judgment.status === "open") throw new Error(`${day} hasn't closed yet. The founder rules on a closed day.`);
      const d: FounderDecision = {
        id: `fd_${randomUUID()}`, contractId: c.id, day, at: new Date().toISOString(), choice: choice as FounderChoice,
        releasePct: pctArg, statement: more.join(" ").slice(0, 600),
      };
      await store.append(c.id, "founder", d);
      const after = (await buildLedger({ ...(await store.load(c.id))!, now: new Date().toISOString() })).days.find((x) => x.judgment.day === day)!;
      log(`${c.id} ${day}: ${c.team.founderName} chose ${choice}. Pay ${after.judgment.payUsd}, held ${after.judgment.heldUsd}. The agent pays it on its next round.`);
      return;
    }

    case "ledger": {
      const c = await pick(sub);
      const data = (await store.load(c.id))!;
      const l = await buildLedger({ ...data, now: new Date().toISOString() });
      for (const d of l.days) console.log(`${d.judgment.day}  ${d.judgment.status.padEnd(16)} ${(d.judgment.score * 100).toFixed(1).padStart(5)}%  pay ${d.judgment.payUsd}  held ${d.judgment.heldUsd}  readings ${d.judgment.sampleCount}  hours ${d.judgment.coverage.recorded}/${d.judgment.coverage.hours}`);
      return;
    }

    case "standin": {
      const c = sub === "--books" ? await createBookStandin(store, rest[0] ?? "", rest[1]?.split(",")) : await createStandin(store, sub);
      console.log(`\nSaved ${c.id}: ${c.label}`);
      for (const p of c.venues.pools) {
        console.log(`  pool       ${p.address}`);
        console.log(`  maker      ${c.maker.wallets[0]} (a real wallet: the pool's most active large liquidity provider)`);
        console.log(`  pool term  at least $${p.minMakerLiquidityUsd.toLocaleString("en-US")} of that wallet's liquidity`);
      }
      for (const v of c.venues.cex) console.log(`  ${v.exchangeName.padEnd(10)} spread under ${v.maxSpreadPct}%, ±2% depth at least $${v.minDepthUsd.toLocaleString("en-US")}`);
      if (!c.venues.cex.length) console.log("  no exchange listing with depth, so pool terms only");
      console.log(`  vault      ${c.escrow.vault} (devnet)`);
      console.log(`\nNext: pnpm earnest escrow squads ${c.id} --standin (its own Squads vault), pnpm earnest escrow fund ${c.id} <USDC> --confirm, pnpm earnest escrow open ${c.id}, then pnpm agent`);
      return;
    }

    case "store": {
      if (sub === "push") return storePush();
      if (sub === "check") return storeCheck();
      throw new Error("Usage: pnpm earnest store push | check");
    }

    case "voice": {
      if (sub === "check") { if (!(await checkVoice())) process.exitCode = 1; return; }
      if (sub === "update") return updateVoice();
      if (sub && sub !== "setup") throw new Error("Usage: pnpm earnest voice setup [--force] | update | check");
      return setupVoice(rest.includes("--force"));
    }

    default:
      console.log(`Earnest agent
  pnpm agent                          record and settle, forever
  pnpm earnest check [id]             one reading, printed, not saved
  pnpm earnest discover <mint>        pools for a token and their largest liquidity providers
  pnpm earnest standin [mint]         set up a stand-in contract on a real pool, until a client's arrives
  pnpm earnest standin --books <id> [exchange,exchange]   a stand-in judged on a listed token's exchange order books
  pnpm earnest contract add <file>    add a contract saved from the web app
  pnpm earnest contract list
  pnpm earnest contract retire <id> <day> <reason>   stop a contract from that day on
  pnpm earnest contract founder-wallet <id> <address>   the wallet whose signature counts as the founder's decision
  pnpm earnest escrow init            make the devnet vault key
  pnpm earnest escrow status [id]     vault SOL and USDC
  pnpm earnest escrow squads <id> --standin | --team-key <file> --maker-key <file> [--daily <USDC>]
                                      the default custody: the contract's own Squads multisig of the team and
                                      the maker (2 of 2); the agent can only pay one day's fee a day, only to
                                      the maker. --standin derives stand-ins' member keys from the agent key
  pnpm earnest escrow fund <id> <USDC> [--confirm]   send USDC from the agent key into the contract's vault
  pnpm earnest escrow open [id] [--shared-vault]     write the contract's terms hash on chain; refuses a
                                      contract without its own Squads vault unless --shared-vault
  pnpm earnest escrow amend <id> --from <day> --set "<venue>:spread=<pct> <venue>:depth=<USD> <pool>:pool=<USD>" --reason "<why>" [--confirm]
                                      new limits from a later day on: writes that version's terms hash on chain,
                                      then saves it; days before keep their limits
  pnpm earnest escrow refund [id]     after the term, send what was held back to the team
  pnpm earnest escrow squads-refund <id> --confirm --standin | --team-key <file> [--maker-key <file>]
                                      the same for Squads custody: a proposal the team and the maker approve
  pnpm earnest settle [id] [--dry]    pay closed days now
  pnpm earnest notify [id] [--dry]    tell the maker and the founder what is new (breaches, a day waiting on the
                                      founder, payments), as the run loop does after each settle round
  pnpm earnest ledger [id]            every day's score in the terminal
  pnpm earnest verify <id> <day> --remote [--site <url>]
                                      check a paid day from public sources: hash the day's evidence, read the
                                      memo from Solana (SOLANA_RPC_URL if set), recheck the CoinGecko answers.
                                      Needs no keys, writes nothing; exit code 0 only if everything matches
  pnpm earnest founder <id> <day> approve_hold|release_full|release_pct <pct> <statement>   the founder's ruling on a held day
  pnpm earnest store check            which store is in use, and its rows per contract
  pnpm earnest store push             copy everything in the data folder to Supabase (safe to rerun)
  pnpm earnest voice setup            create the two ElevenLabs agents
  pnpm earnest voice update           put the current prompts on both agents, same ids
  pnpm earnest voice check            confirm both agents exist`);
  }
}

/** Copies every contract and stream from the data folder to Supabase. Rows already there are left as they are. */
async function storePush() {
  if (store.kind !== "supabase") {
    throw new Error("Supabase isn't set up. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env, run supabase/schema.sql once, then try again.");
  }
  const files = new FileStore(DATA_DIR);
  const contracts = await files.listContracts();
  // Records can exist without a contract file: calls and decisions made on the sample contract.
  const folders = existsSync(DATA_DIR)
    ? readdirSync(DATA_DIR, { withFileTypes: true })
      .filter((d) => d.isDirectory() && d.name !== "contracts" && STREAMS.some((s) => existsSync(join(DATA_DIR, d.name, `${s}.jsonl`))))
      .map((d) => d.name)
    : [];
  const ids = [...new Set([...contracts.map((c) => c.id), ...folders])].sort();
  if (!ids.length) { console.log(`Nothing to push in ${DATA_DIR}.`); return; }
  console.log(`Pushing ${contracts.length} contract(s) and the records of ${ids.length} from ${DATA_DIR} to Supabase.`);
  for (const id of ids) {
    const c = contracts.find((x) => x.id === id);
    if (c) await store.saveContract(c);
    console.log(c ? id : `${id} (records only, no contract file)`);
    for (const s of STREAMS) {
      const rows = await files.read(id, s);
      if (!rows.length) continue;
      const keys = new Set(rows.map((r) => rowKey(s, r))).size;
      await store.append(id, s, rows);
      const now = (await store.read(id, s)).length;
      console.log(`  ${s.padEnd(13)} ${String(rows.length).padStart(6)} in files, ${String(keys).padStart(6)} distinct, ${String(now).padStart(6)} in Supabase`);
    }
  }
}

/** Says which store is in use and how many rows each contract has per stream. */
async function storeCheck() {
  console.log(store.kind === "supabase" ? "Store: Supabase" : `Store: files in ${DATA_DIR} (set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to use Supabase)`);
  const contracts = await store.listContracts();
  if (!contracts.length) { console.log("No contracts."); return; }
  for (const c of contracts) {
    const counts = await Promise.all(STREAMS.map(async (s) => `${s} ${(await store.read(c.id, s)).length}`));
    console.log(`${c.id}${c.sample ? " (sample)" : ""}  ${counts.join("  ")}`);
  }
}

main().catch((e) => { console.error((e as Error).message); process.exit(1); });
