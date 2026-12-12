# Earnest

Escrow for market-making retainers. A token team puts its market maker's monthly fee in escrow on Solana. Earnest reads the market at random moments all day, judges every hour against the contract's terms, calls the maker when something is off, and each day releases only the share that was earned, with a hash of the evidence on chain.

Built for the Long Tail hackathon, AI Agents track.

## The problem

Small token teams pay market makers a fixed monthly fee and lend them tokens. What comes back is a report the maker writes. Depth can appear for the hourly screenshot and disappear in between, someone else's liquidity can be counted as the maker's, and loaned tokens can be sold into the book they were meant to support. The team pays either way.

## What Earnest does

1. **The team funds the escrow.** The month's fee goes into a vault the agent controls. The contract's terms are hashed and written on chain when it opens.
2. **It reads the market at random moments.** Every 2 to 9 minutes, never on a schedule:
   - spread and the cost to move the price 2% each way, per exchange, from CoinGecko tickers with depth
   - the maker's own liquidity in the team's pool, rebuilt from every add and remove their wallets made (CoinGecko onchain liquidity events, PumpSwap and Meteora DAMM v2)
   - the maker's sales of the token, against the loan allowance (CoinGecko wallet trades)
   - SOL and BTC one-hour moves, to tell a market crash from a maker failure
3. **It judges each hour.** An hour is met when at least half of its readings met the term. Market-wide drops and exchange outages are excused, with the reason recorded. Gaps in Earnest's own recording count for the maker. Liquidity that only shows up near the top of the hour stops counting.
4. **It calls before it holds money back.** Two missed hours in a row is a breach. An ElevenLabs voice agent calls the maker, says it's an AI, gives the numbers and asks what happened. The answer is checked against the data and can change that day's pay. Holding back more than the share the founder agreed to takes a second call, to the founder.
5. **It settles and signs its work.** Each closed day, one transaction pays the earned share in USDC and carries a memo:
   ```
   earnest:v1 EAR-0001 2026-12-11 pay=8789bps sha256=<evidence hash>
   ```
   Anyone can download the day's evidence from its statement, hash it, and compare. The held share stays in escrow. The founder can release it later, and what is left goes back to the team when the term ends.

## How it differs

| | What it does | Earnest |
|---|---|---|
| Covenant (Crypto World's Fair) | Stops loaned tokens from being dumped | Loan sales are one check of several. Earnest pays for spread, depth and pool liquidity delivered, every day |
| Tokenomist market-maker depth leaderboard | Ranks makers by depth across tokens | Analytics only. Earnest holds one contract's fee and releases it against that contract's terms |
| The maker's monthly report | Written by the party being paid | Readings at random times from a third party, hashed and on chain |

## Screenshots

| | |
|---|---|
| ![Landing page with a day seal](docs/screenshots/landing.png) | ![Live stand-in contract: today's seal and hour ledger](docs/screenshots/live-overview.png) |
| The landing page. Each day's seal is drawn from that day's evidence hash. | The live stand-in contract, read from CoinGecko every few minutes. |
| ![Daily statement with breaches and rulings](docs/screenshots/daily-statement.png) | ![Voice calls to the maker and the founder](docs/screenshots/voice-calls.png) |
| A daily statement: hour by hour, the rulings, and the memo written with the payment. | Voice calls: the agent asks the maker about a breach, and the founder before holding money back. |

## How CoinGecko API is used

CoinGecko is where every number Earnest judges comes from. The agent calls the Pro API directly (`apps/agent/src/coingecko.ts`), retries rate limits and server errors, and hashes the raw responses behind each reading into that reading's `rawDigest`, so a statement can be traced back to the API answers it was built from.

| What Earnest needs | Endpoint | Where |
|---|---|---|
| The maker's own liquidity in the team's pool: every add and remove, with the wallet that sent it, summed into a position | `/onchain/networks/solana/pools/{pool}/liquidity_events` | Every reading, `syncEvents` in `recorder.ts` |
| The pool's reserves and prices, to value that position | `/onchain/networks/solana/pools/{pool}` | Every reading |
| Spread and the cost to move the price 2% each way, per exchange | `/coins/{id}/tickers` with `depth=true` | Every reading, for exchange terms |
| SOL, BTC and the token's one-hour moves, to tell a market-wide crash from a maker failure | `/coins/markets` | Every reading |
| The maker's sales of the token, against the loan allowance | `/onchain/networks/solana/wallets/{wallet}/trades` | Every 30 minutes |
| A live stand-in contract before a client's pool arrives: Solana pools with real depth, then the most active large liquidity provider | `/onchain/pools/megafilter`, `/onchain/networks/solana/dexes`, `/onchain/networks/solana/tokens/{mint}/pools`, `/coins/solana/contract/{mint}` | `pnpm earnest standin` |

Readings are taken every 2 to 9 minutes at random, so liquidity that appears only for a scheduled snapshot doesn't count. Exchange outages are checked the same way: when a maker blames one on a call, the agent looks at whether that exchange's CoinGecko tickers stayed fresh in the window.

Wherever the app shows CoinGecko data it credits CoinGecko with its logo, linked to the API. The sample contract's numbers are generated, so it says that live contracts read theirs from CoinGecko instead.

## How Solana is used

- **Escrow vault.** The month's fee sits in USDC in a vault on Solana devnet. The agent holds the vault key (`apps/agent/src/escrow.ts`).
- **Terms on chain.** When a contract opens, `pnpm earnest escrow open` writes the sha256 of its terms in a memo (`earnest:v1 EAR-0002 terms sha256=…`). Neither side can change the terms quietly afterwards. The terms page links the transaction.
- **Daily settlement.** Each closed day is paid in one transaction: an SPL token transfer of the earned USDC to the maker, plus a Memo program instruction carrying the day's evidence hash (`earnest:v1 EAR-0001 2026-12-11 pay=8789bps sha256=…`). The payment and its evidence can't be separated. The payouts page links every transaction on the explorer.
- **Held money.** What wasn't earned stays in the vault. The founder can release it later in a top-up transaction, and the rest goes back to the team when the term ends.
- **Solana market data.** The pools are Solana DEX pools (PumpSwap and Meteora DAMM v2), read from mainnet through CoinGecko. All writes go to devnet; no real money moves.

## What's in the repo

```
packages/core   contract types, hourly judgment, evidence hashing, ledger, store (pure TypeScript)
apps/agent      recorder, CoinGecko client, devnet escrow and settlement, ElevenLabs agent setup, CLI
apps/web        Next.js site and app: landing, makers, docs, contract overview, daily statements,
                live voice calls, payouts, terms, contract setup
```

Data is kept as JSON lines in `data/` (contracts, readings, liquidity events, trades, explanations, founder decisions, calls, settlements), or in a Supabase database when one is set up. The agent writes readings and settlements; the web app writes contracts, explanations, decisions and call transcripts. Both judge from the same store with the same code.

Until a live contract has readings, the app shows a sample contract built from generated data. It is labelled as a sample everywhere, and preview data is never paid.

## Running it

Needs Node 22 or later and pnpm.

```bash
pnpm install
cp .env.example .env     # add your CoinGecko and ElevenLabs keys; never commit .env
pnpm dev                 # http://localhost:3000
pnpm test                # judgment, ledger and store tests
```

### Going live

No client yet? `pnpm earnest standin [mint]` sets up a stand-in contract on a real PumpSwap or Meteora DAMM v2 pool, with the pool's most active large liquidity provider playing the maker and terms set a little below what the market shows now. It's labelled as a stand-in everywhere, and its devnet pay goes to a local key, never to the real wallet.

```bash
pnpm earnest discover <token mint>      # the token's pools and their largest liquidity providers
pnpm earnest escrow init                # devnet vault key in keys/vault.json (never committed)
#   fund the vault: devnet SOL from https://faucet.solana.com,
#   devnet USDC from https://faucet.circle.com (Solana Devnet)
#   then set up the contract at http://localhost:3000/app/new with the vault address
pnpm earnest escrow open                # write the terms hash on chain
pnpm earnest voice setup                # create the maker and founder voice agents
pnpm agent                              # record, judge and settle until stopped
```

Other commands:

| Command | Does |
|---|---|
| `pnpm earnest check [id]` | One reading, printed, not saved |
| `pnpm earnest ledger [id]` | Every day's score and pay |
| `pnpm earnest settle [id] [--dry]` | Pay closed days now, or show what would be paid |
| `pnpm earnest escrow status [id]` | Vault SOL and USDC |
| `pnpm earnest escrow refund [id] --confirm` | After the term, send what was held back to the team |
| `pnpm earnest contract add <file>` | Add a contract saved as JSON from the setup page |
| `pnpm earnest store check` | Which store is in use, and its rows per contract |
| `pnpm earnest store push` | Copy everything in `data/` to Supabase. Safe to run again |

### Shared store (Supabase)

By default everything lives in `data/` on the machine that runs the agent. To run the web app somewhere else, like Vercel, both sides need one shared store. Earnest uses a Supabase database for that; the free plan is enough.

1. Create a project at https://supabase.com.
2. Open the SQL editor, paste `supabase/schema.sql` and run it. It can be run again safely.
3. In Project Settings, API, copy the project URL and the `service_role` key into `.env` as `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. That key bypasses row security, so it stays on the server: never in the browser, never with a `NEXT_PUBLIC_` prefix.
4. `pnpm earnest store push` copies the contracts and records in `data/` across. Rows already there are left alone.
5. Restart the agent. `pnpm earnest store check` should say Supabase.

With either variable empty, the agent and the web app go back to `data/`. Supabase keeps rows in the order they were written; writing a row it already has, by the row's id, does nothing, so a retried write never doubles a reading.

### Deploying the web app (Vercel)

The web app runs on Vercel with the Supabase store. The agent keeps running on your own machine and writes to the same database.

1. Import the repo in Vercel. Root directory `apps/web`, framework Next.js, install command `pnpm install` (it installs the whole monorepo from the root).
2. Set these environment variables: `ELEVENLABS_API_KEY`, `ELEVENLABS_MAKER_AGENT_ID`, `ELEVENLABS_FOUNDER_AGENT_ID`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`.
3. Deploy.

Without the Supabase variables the deployed app still shows the sample contract, but it can't save anything.

With Supabase, the setup page doesn't save new contracts unless `EARNEST_WEB_CONTRACTS=on`; it offers the file instead, to add with `pnpm earnest contract add`. The agent only pays contracts whose escrow was opened on its own machine with `pnpm earnest escrow open`, so a contract added from the site is recorded but never paid until then.

### Keys

| Variable | Used for |
|---|---|
| `COINGECKO_API_KEY`, `COINGECKO_PLAN` | Market and onchain reads. `pro` for Analyst and above, `demo` for a demo key |
| `ELEVENLABS_API_KEY` | Creating the voice agents and signing call URLs. The key never reaches the browser |
| `ELEVENLABS_VOICE_ID` | Optional voice for both agents |
| `ELEVENLABS_MAKER_AGENT_ID`, `ELEVENLABS_FOUNDER_AGENT_ID` | Written by `voice setup` |
| `SOLANA_RPC_URL` | Optional devnet RPC |
| `EARNEST_DATA_DIR` | Optional data folder |
| `EARNEST_WEB_CONTRACTS` | Optional. `on` lets the setup page save contracts to Supabase |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Optional shared store. Server only; leave empty to use `data/` |

## Limits

- Everything that writes runs on Solana devnet with devnet USDC. Reads come from mainnet. No real money moves.
- Exchange depth is the whole order book, not only the maker's orders. No public source splits it by firm, so exchange terms measure the outcome the team pays for.
- Pool attribution needs pools where the sender of each liquidity event is known: PumpSwap and Meteora DAMM v2 today.
- A maker's pool position is valued as full-range liquidity. Concentrated positions would need the position's price range, which the events don't carry.
- A pool whose CoinGecko event history starts after the pool was created can't be attributed: adds made before that history began are missing.
- The vault is one key held by the agent. A Squads multisig shared by team, maker and agent is next on the roadmap.
