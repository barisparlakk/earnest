# Earnest in detail

The full guide: every live contract and its on-chain proof, where the AI is, how CoinGecko and Solana are used, how to run and deploy it, and its limits. The short version is the [README](../README.md).

## Try it

- **Three live contracts.** No client's pool has arrived yet, so real Solana tokens stand in, labelled as stand-ins everywhere. Earnest reads each from CoinGecko every 2 to 9 minutes and pays each closed day on Solana devnet.
  - [EAR-0005](https://earnest-rust.vercel.app/app/contracts/EAR-0005), Metaplex (MPLX) on Coinbase Exchange and Bybit: spread and ±2% depth in each book (MPLX/USD on Coinbase, MPLX/USDT on Bybit). The terms come from the thinnest depth and widest spread of five readings taken while the contract was set up, with Coinbase's spread limit then rounded up to 0.4%. Those first limits turned out tighter than MPLX's books usually are: on 13 December the hourly median spread ran 0.48% to 0.68% on Bybit and up to 0.78% on Coinbase, and Coinbase's depth fell as low as $6,250 while MPLX dropped 6.7%. From 14 December the contract runs under an amendment, terms version 2: spread under 0.8% on Bybit and 0.9% on Coinbase, and Coinbase depth at least $6,000, set from the hourly medians of its first two days. Bybit's $15,000 depth stays. 12 and 13 December keep the limits they were judged by. Under them 13 December earned 41.25% ($203.42 of $493.15). Holding back the other $289.73 is more than the 10% the founder agreed to leave to the agent, so [that day](https://earnest-rust.vercel.app/app/contracts/EAR-0005/2026-12-13) waited, with nothing paid, until the founder ruled: a release of 99%, signed with the founder wallet on record at 07:38 UTC on 14 December. The agent paid $488.22 at 07:47 UTC and holds $4.93.
  - [EAR-0003](https://earnest-rust.vercel.app/app/contracts/EAR-0003), RINGS/SOL on Meteora DAMM v2: only liquidity added from the maker's wallet counts. The pool's most active large liquidity provider, which changed its position 330 times in the two weeks before the contract opened, plays the maker.
  - [EAR-0006](https://earnest-rust.vercel.app/app/contracts/EAR-0006), 1WIN on Meteora DAMM v2 (pool [`3Uq381…KvLeK`](https://explorer.solana.com/address/3Uq381E8SfUit1AG5zXMQC9VmjJJJDMzenPm26DkvLeK)): the maker's own liquidity must stay at $17,000 or more. The pool's most active large liquidity provider plays the maker. Opened on 13 December, it is the first contract whose money sits in its own Squads vault (see How Solana is used).
- **A day with breaches.** The sample contract is generated data, labelled as such, built to show every rule at work. Open its [statement for 11 December](https://earnest-rust.vercel.app/app/contracts/EAR-0001/2026-12-11): hour by hour, two breaches, an excuse that didn't hold up, the founder's decision, and the memo for the day. "Check the hash in your browser" recomputes the evidence hash. On a live contract's paid day, the same button reads the memo from the Solana transaction itself and compares the two.
- **The voice calls.** On the sample's [Calls page](https://earnest-rust.vercel.app/app/contracts/EAR-0001/calls), start the call to the maker about the breach, or to the founder about the hold, and play that side at your microphone. What is said is checked against the data and changes the day's pay on screen. On the public site, live contracts don't take calls; the sample does, and what you record on it stays with your browser, so the next visitor sees the sample as it was.
- **The founder's ruling, signed.** Below the sample's 11 December statement, the founder can also rule on the held share in writing and sign it with a Solana wallet (Phantom, Solflare, Backpack). Signing moves no funds and costs nothing. The server checks the Ed25519 signature against the exact text the wallet showed, and the decision, signer and signature are kept with the day's statement. On a live contract only the founder wallet on record can sign.
- **Fund the escrow from a wallet.** Each live contract's payouts page has a funding form, and the same transfer is a Solana Action at [`/api/actions/fund/EAR-0005`](https://earnest-rust.vercel.app/api/actions/fund/EAR-0005) for any wallet or Blink client. It needs a wallet set to devnet with devnet USDC from the [Circle faucet](https://faucet.circle.com). Below it, the vault's last 50 transactions are read from Solana and sorted by their memo; anything without an Earnest memo is listed apart.
- **On chain (devnet).**
  - Escrow vault for EAR-0005 and EAR-0003: [`3LikfpFnDUxvUt5buTTnA8JvnUd7UU3p8AbyAF7RGq1j`](https://explorer.solana.com/address/3LikfpFnDUxvUt5buTTnA8JvnUd7UU3p8AbyAF7RGq1j?cluster=devnet)
  - EAR-0006's Squads multisig: [`59sbJQ1JU3jaNcUC2LeuuQK4JjmUiTBP9iNM6Z3aCQn9`](https://explorer.solana.com/address/59sbJQ1JU3jaNcUC2LeuuQK4JjmUiTBP9iNM6Z3aCQn9?cluster=devnet), its vault [`6UfcarNDsXSxv1oKQTDp8gT8czENCmzdLywpKRxxqcMd`](https://explorer.solana.com/address/6UfcarNDsXSxv1oKQTDp8gT8czENCmzdLywpKRxxqcMd?cluster=devnet), [funded with 5 devnet USDC](https://explorer.solana.com/tx/48VgX35hMMmw4VDgZES57QZNjhucjwUbySQQqDq5tHKPteHV2XPbT1sfA2pgHhb2GasTrDxeoUVoUpAsiBpTT6FX?cluster=devnet)
  - Terms hashes, written when each contract opened: [EAR-0005](https://explorer.solana.com/tx/3M2Uz1YgrxteEzYZXqdmDCrfMwJfFLCP4FdSabnBFB5cDabYZ8WVabAQStGG96ENmyku5uVFbj1wejjJyA99ZFi6?cluster=devnet), [EAR-0003](https://explorer.solana.com/tx/4ieRqfL5WSHCx9tJ1EQwsPF8Rtg3GLp6fr3xGxyvVLXYM9sJsFzL1AE87jXsDzDKASMUtNAM3sMQJqcTeaRTQhQw?cluster=devnet), [EAR-0006](https://explorer.solana.com/tx/4PZPcC8gwVEQHhGiNTLHXHVYL5ZB9mvAceNarYiYUDVGeGqGqpJYNsqNPorxvmJhRAD3HPuEe8w95GbEp8hhiY7a?cluster=devnet)
  - Daily payments with their evidence memo: [EAR-0005 payouts](https://earnest-rust.vercel.app/app/contracts/EAR-0005/payouts), [EAR-0003 payouts](https://earnest-rust.vercel.app/app/contracts/EAR-0003/payouts) and [EAR-0006 payouts](https://earnest-rust.vercel.app/app/contracts/EAR-0006/payouts) (its first day, 13 December, was [paid in full through the Squads spending limit](https://explorer.solana.com/tx/4CrxT3cTTZRF1fDw9Y9crpZX4NJQPMAzASDtxLCNk45PqxDmZm6TUesUbB4YGhFrMNAhChqt2oprW4DPaaLDb7Bw?cluster=devnet) at 00:09 UTC on 14 December: 0.49315 devnet USDC, signed by the agent key alone, with the evidence memo). Each day is paid after it closes at 00:00 UTC. Devnet USDC is scaled by 0.001 for the hackathon, so a $493.15 day is 0.49315 USDC on the explorer. The first, for 12 December: [EAR-0005](https://explorer.solana.com/tx/3ddWorAJsBiqE4dAMHAB4Ltgd1UQXVEkwt8QW9iP5zBLrWW9KLzk8tGqFYjZH9ps88AKFArZdpYqwA5YEpZ1AGre?cluster=devnet) paid 95% (Bybit's ±2% depth read $7,351 against $15,000 at 23:00 UTC, so $24.66 stays in escrow) and [EAR-0003](https://explorer.solana.com/tx/4eFc3opZQwsBUNUSRbko29aBmKWCXs6t568UV9kiDMUskeEb28tC7PvM6t3psX9hPjBgiSZroV4Wz8wjWAYvHKef?cluster=devnet) paid in full. On either statement, "Check the hash against the chain" reads the memo from that transaction and matches it.
  - EAR-0004's terms memo is on chain too, but that contract was dropped before it was ever paid: its terms came from one unusually deep reading. Ids are never reused once written on chain.
  - An earlier stand-in, [EAR-0002](https://earnest-rust.vercel.app/app/contracts/EAR-0002) on a token with no exchange books, ran for 12 December and is retired; that day was [paid in full](https://explorer.solana.com/tx/2umw4LVjLfdyy51cdBc9AJTNYQouuKh2XmF94UJEmc6sVuTCAwJGaXV6LZ9X6JnH1xP5PYcDDD9RWijRSQeYRpZP?cluster=devnet).
- **Ask it from your own agent.** Earnest serves its statements over MCP at `https://earnest-rust.vercel.app/api/mcp` (read-only, Streamable HTTP). Add it with `claude mcp add --transport http earnest https://earnest-rust.vercel.app/api/mcp`, or the same URL in any MCP client, then ask "what did EAR-0005 earn on 12 December, and does the hash match the chain?". Eight tools: `list_contracts`, `get_day`, `get_ledger`, `verify_day` (hashes the saved evidence and reads the memo from the Solana transaction), `day_brief` (the day in a few plain sentences), `read_explanation` (reads a maker's explanation into the fields Earnest checks, recording nothing), `list_notices` (what the agent told the maker and the founder) and `agent_status`. Every answer carries the numbers, the findings and the transaction, from the same ledger the pages show.
- **Locally, with no keys.** `pnpm install && pnpm dev` opens the site with the sample contract. `pnpm earnest verify EAR-0005 2026-12-12 --remote` checks a paid live day from public sources only: it hashes the day's evidence from the site, reads the memo from the Solana transaction, checks that the vault signed it and that the USDC went to the maker's payout wallet in the amount the memo implies, and recomputes the digest of every CoinGecko answer kept for that day. Recording live data needs a CoinGecko key, and settling needs a funded devnet vault (see Running it).

## Where the AI is

Earnest runs on its own: it reads, judges and pays every day without anyone starting it, and sets up a call when something is off. The agent runs as a [GitHub Actions workflow](../.github/workflows/agent.yml) that queues its own next run, so every run is listed in the open; that hosting is for the hackathon, and the same CLI runs anywhere that can keep a schedule. Two parts, on purpose:

- **The judgment is code, not a model.** Whether an hour was met, whether a market-wide drop or an exchange outage excuses it, and how much a day pays are computed from CoinGecko readings by the same functions in the agent and the web app (`packages/core`). The same evidence always gives the same pay, and anyone can rerun it; the statement's hash check runs in your browser.
- **The conversation is a model.** When a breach lasts two hours, the day's Calls page offers a call with the maker. Earnest doesn't dial out yet: the call is started from the browser, by whoever plays the maker. An ElevenLabs voice agent says it's an AI, gives the numbers and asks what happened. It sorts the answer into a category (exchange outage, market move, maintenance, mistake) and hands it to the code, which checks it against the readings. An explanation reaches only the hours of the breach it was given for, and each of those hours stands on its own readings: an outage claim excuses an exchange hour only if that exchange's CoinGecko ticker was stale in at least half of the hour's readings, and never a pool shortfall. A ticker stale for more than two hours of a day, or missing, isn't taken as proof of an outage (a pair nobody is quoting looks the same), so those hours go to the founder. A second agent asks the founder before more than the agreed share of a day is held back. Until a founder takes that call, the day waits and nothing is paid for it; the founder can also rule in writing, signed with their Solana wallet on the day's page. The stand-ins have a founder wallet on record, so their rulings are signed on the day's Calls page; `pnpm earnest founder` is for a founder who decides outside the app.
- **It tells people on its own.** About every ten minutes, after it settles, the agent sends what is new: a breach to the maker and the founder once two hours are missed, a day waiting on the founder's decision to the founder, and each payment to both. Each notice is kept on the contract's Notices page and in Atom and JSON feeds (`/api/contracts/{id}/notices?format=atom&to=maker|founder`), which any feed reader can follow with no account. Where `EARNEST_NOTIFY_WEBHOOK` (or `_MAKER`, `_FOUNDER`) is set, it also goes to that Discord or Slack webhook. With a `GROQ_API_KEY` in the agent's environment, the same open model words it, and that wording is used only if it adds no figure the statement doesn't hold and no link; otherwise Earnest's own wording goes out. A notice is sent once, and the page shows when it went and how it was delivered. The sample contract's notices are replayed from its generated days as they stood when each was due.
- **Reading and writing are a model, checked by code.** On a day with a breach, the maker can also explain in writing on the day's page. With a `GROQ_API_KEY`, an open model on [Groq](https://groq.com) (`openai/gpt-oss-120b`, strict JSON) reads their words into a breach, a category and hours; the maker checks the form and signs it with their Solana wallet, and the judge checks it against the readings like a call. Each day also gets a short brief in plain words from the same model; it is shown only if every figure in it is one the statement holds, and otherwise Earnest's own wording is used. The model never decides pay.

## The problem

Small token teams pay market makers a fixed monthly fee and lend them tokens. What comes back is a report the maker writes. Depth can appear for the hourly screenshot and disappear in between, someone else's liquidity can be counted as the maker's, and loaned tokens can be sold into the book they were meant to support. The team pays either way.

## What Earnest does

1. **The team funds the escrow.** The month's fee goes into a vault the agent controls. The contract's terms are hashed and written on chain when it opens.
2. **It reads the market at random moments.** Every 2 to 9 minutes, never on a schedule:
   - spread and the cost to move the price 2% each way, per exchange, from CoinGecko tickers with depth
   - the maker's own liquidity in the team's pool, rebuilt from every add and remove their wallets made (CoinGecko onchain liquidity events, PumpSwap and Meteora DAMM v2)
   - the maker wallets' trades in the token (CoinGecko wallet trades): shown on the statement, and checked against the loan allowance for contracts that lend tokens (neither live stand-in does)
   - SOL and BTC one-hour moves, to tell a market crash from a maker failure (the token's own fall is shown on the statement, and in the hours it fell it can explain a depth or pool shortfall no bigger than the fall)
3. **It judges each hour.** An hour is met when at least half of its readings met the term. Market-wide drops and exchange outages (a ticker CoinGecko marks stale, for up to two hours a day on one exchange) are excused, with the reason recorded. A longer stale stretch, or a missing ticker, goes to the founder instead of paying on its own. Gaps in Earnest's own recording count for the maker, but a day with readings in under half of its contract hours waits for the founder instead of paying on so little. Hours before the contract opened don't count either way. Liquidity that only shows up near the top of the hour stops counting.
4. **It asks before it holds money back.** Two missed hours in a row is a breach, and the day's Calls page offers a voice call with the maker. The ElevenLabs agent says it's an AI, gives the numbers and asks what happened. The answer is checked against the data and can change that day's pay. Holding back more than the share the founder agreed to takes the founder's yes, on a second call or with `pnpm earnest founder`.
5. **It settles and signs its work.** Each closed day, one transaction pays the earned share in USDC and carries a memo:
   ```
   earnest:v1 EAR-0001 2026-12-11 pay=8792bps sha256=<evidence hash>
   ```
   The evidence is saved before the payment is sent, and a paid day's statement shows that saved copy. Anyone can download it, hash it, and compare with the memo on chain. The held share stays in escrow. The founder can release it later, and what is left goes back to the team when the term ends.

## How it differs

| | What it does | Earnest |
|---|---|---|
| Covenant (Crypto World's Fair) | Stops loaned tokens from being dumped | Loan sales are one check of several. Earnest pays for spread, depth and pool liquidity delivered, every day |
| Tokenomist market-maker depth leaderboard | Ranks makers by depth across tokens | Analytics only. Earnest holds one contract's fee and releases it against that contract's terms |
| The maker's monthly report | Written by the party being paid | Readings at random times from a third party, hashed and on chain |

## Screenshots

| | |
|---|---|
| ![Landing page with a day seal](screenshots/landing.png) | ![EAR-0005's statement for 12 December, the first paid live day](screenshots/live-statement.png) |
| The landing page. Each day's seal is drawn from that day's evidence hash. | A live day, paid on devnet: EAR-0005 on 12 December. Bybit's depth missed at 23:00 UTC, so 95% was paid and the memo carries the evidence hash. |
| ![Daily statement with breaches and rulings](screenshots/daily-statement.png) | ![Voice calls to the maker and the founder](screenshots/voice-calls.png) |
| The sample's 11 December statement: hour by hour, two breaches, an excuse that didn't hold up and the founder's ruling. | The calls: the agent asks the maker about a breach and the founder before holding money back, and the founder can rule in writing, signed with a wallet. |

## How CoinGecko API is used

CoinGecko is where every number Earnest judges comes from. The agent calls the Pro API directly (`apps/agent/src/coingecko.ts`), retries rate limits and server errors, and keeps the part of each CoinGecko answer a reading used: the contract's exchange tickers, the pool's attributes, the market rows and the price points. Its sha256 is the reading's `rawDigest`, which goes into the day's evidence hash, and a live day's statement offers those answers as a JSON download (every reading from 22:39 UTC on 12 December 2026 on; earlier ones carry only their digest), so anyone can hash them and match each reading.

| What Earnest needs | Endpoint | Where |
|---|---|---|
| The maker's own liquidity in the team's pool: every add and remove, with the wallet that sent it, summed into a position | `/onchain/networks/solana/pools/{pool}/liquidity_events` | Every reading, `syncEvents` in `recorder.ts` |
| The pool's reserves and prices, to value that position | `/onchain/networks/solana/pools/{pool}` | Every reading |
| Spread and the cost to move the price 2% each way, per exchange | `/coins/{id}/tickers` with `depth=true` | Every reading, for exchange terms |
| SOL and BTC one-hour moves, to tell a market-wide crash from a maker failure (the token's own fall is shown on the statement, and in the hours it fell it can explain a depth or pool shortfall no bigger than the fall), measured from five-minute prices over the last hour (the markets list's own 1h figure refreshes only about hourly, so it is the fallback) | `/coins/{id}/market_chart/range`, `/coins/markets` | Every reading |
| The maker's trades in the token: checked against the loan allowance when tokens are lent, and shown on the statement either way | `/onchain/networks/solana/wallets/{wallet}/trades` | Every 30 minutes, for contracts with maker wallets |
| A live stand-in contract before a client's pool arrives: Solana pools with real depth, then the most active large liquidity provider | `/onchain/pools/megafilter`, `/onchain/networks/solana/dexes`, `/onchain/networks/solana/tokens/{mint}/pools`, `/coins/solana/contract/{mint}` | `pnpm earnest standin` |
| A stand-in on order books: the token's Solana mint, then two exchanges' books quoted in USD or a USD stablecoin (named, or the two CoinGecko rates green with the most depth), read five times to set the terms | `/coins/{id}`, `/coins/{id}/tickers` with `depth=true` | `pnpm earnest standin --books <id>` |

Readings are taken every 2 to 9 minutes at random, so liquidity that appears only for a scheduled snapshot doesn't count. An exchange counts as down only when CoinGecko marks its ticker stale or hasn't fetched it for the contract's staleness limit; a thin book that simply hasn't traded is not an outage. Up to two stale hours a day on one exchange are excused; past that, a stale ticker is also what a pair nobody is quoting looks like, so those hours are held and the founder decides. When a maker blames an outage on a call, the code looks, hour by hour inside the breach, at whether that exchange's ticker was stale in at least half of the hour's readings.

Wherever the app shows CoinGecko data it credits CoinGecko with its logo, linked to the API. The sample contract's numbers are generated, so it says that live contracts read theirs from CoinGecko instead.

## How Solana is used

- **Escrow vault.** The month's fee sits in USDC in a vault on Solana devnet. The agent holds the vault key (`apps/agent/src/escrow.ts`).
- **Squads custody (the default for new contracts).** `pnpm earnest escrow squads <id>` sets a contract's money up in its own Squads v4 multisig vault, and `escrow open` refuses a contract without one unless `--shared-vault` is passed on purpose. `--standin` derives a stand-in contract's two member keys from the agent key, so nothing new is saved, and `pnpm earnest escrow fund <id> <USDC> --confirm` deposits into the vault with the memo the site counts. The manual workflow `Squads setup` does all three for one contract, and can first make a new stand-in contract (`standin: pool`) for it. The team and the maker are the voting members, 2 of 2. The agent is a third member with no permissions, so it can't propose, vote or execute; it can pay only through a Squads spending limit: one day's fee a day, only to the maker's payout wallet, with the same evidence memo in the same transaction. Refunds and anything above the limit need both members to approve a proposal (`apps/agent/src/squads.ts`). Run on devnet with throwaway keys and a test token (`apps/agent/scripts/squads-proof.ts`): [multisig](https://explorer.solana.com/address/6yAptBneqRKxhmW11YHvLny6hqsjgfeaspeRQkY3FUkN?cluster=devnet), a [day's payment signed by the agent key alone](https://explorer.solana.com/tx/54tviqJmK99EyrCK7tBHun5ZKq8oJoF9QiL7CwYuGsVaiFrLAzKPhiU86X2XUPYUE4ru13GgY7LjWeSgjV29nDd?cluster=devnet) with its memo, and a [refund both members approved](https://explorer.solana.com/tx/eGWG5AJGB9rFGFsZaD6hAEqxnwWDsVqNh9ee1ckdmXSsvHrmSFsTmC44HHKKqrbrBFZEXcVyUYHdvsRxXe2M561?cluster=devnet). The program refused a second payment the same day (`SpendingLimitExceeded`), a payment to any other wallet (`InvalidDestination`), a proposal from the agent key and a stranger's key using the limit (`Unauthorized`); those four were refused in simulation, so they have no signatures. The full run is in [`docs/squads-proof.log`](squads-proof.log). Contracts opened before this change (EAR-0005, EAR-0003) stay on the one-key vault above, because they have been paid from it. EAR-0006 is the first live contract on Squads: [multisig](https://explorer.solana.com/address/59sbJQ1JU3jaNcUC2LeuuQK4JjmUiTBP9iNM6Z3aCQn9?cluster=devnet), 2 of 2, a daily limit of 0.49315 USDC only to the maker's payout wallet. As a stand-in, its two members are keys derived from the agent key, so in this demo the agent holds every vote; a real team and maker each join with their own wallet. Its contract and payouts pages say so. Its first day was [paid through that limit](https://explorer.solana.com/tx/4CrxT3cTTZRF1fDw9Y9crpZX4NJQPMAzASDtxLCNk45PqxDmZm6TUesUbB4YGhFrMNAhChqt2oprW4DPaaLDb7Bw?cluster=devnet) at 00:09 UTC on 14 December.
- **Why no custom program.** The escrow is built from audited programs (SPL Token, Memo, Squads v4) rather than a new Earnest program: the rules that need judgment run off chain where anyone can rerun them, and what has to be enforced on chain (who can move the money, how much a day, to whom) is what Squads already enforces.
- **Terms on chain.** When a contract opens, `pnpm earnest escrow open` writes the sha256 of its terms in a memo (`earnest:v1 EAR-0005 terms sha256=…`). Neither side can change the terms quietly afterwards. The terms page links the transaction.
- **Amending the limits.** `pnpm earnest escrow amend <id> --from <day> --set "gdax:spread=0.9 gdax:depth=6000" --reason "…" --confirm` (or the manual workflow `Terms amendment`) changes a venue's limits from a later day on, never the day under way. It writes the new version's hash first (`earnest:v1 EAR-0005 terms v2 from=2026-12-14 sha256=…`) and saves the amendment only after, so an amendment that isn't on chain changes nothing. Each day is judged under the version in force on it, and its evidence carries that version's hash; days before keep theirs, so their hashes and payments are unchanged. The terms page lists every version with what it changed and its transaction (`packages/core/src/terms.ts`). On a stand-in the agent signs the amendment; with a real team and maker both sides agree to it first, as they did to the opening terms.
- **Daily settlement.** Each closed day is paid in one transaction: an SPL token transfer of the earned USDC to the maker, plus a Memo program instruction carrying the day's evidence hash (`earnest:v1 EAR-0001 2026-12-11 pay=8792bps sha256=…`). The payment and its evidence can't be separated. The evidence is saved before the transaction is sent, so it can be checked later even if a liquidity event is indexed late. The payouts page links every transaction on the explorer.
- **Funding as a Solana Action.** `/api/actions/fund/{id}` builds an unsigned devnet USDC transfer to the vault with an `earnest:v1 <id> fund` memo, for any wallet or Blink client (`/actions.json` maps `/fund/{id}` to it). The payouts page sends the same transaction from the browser wallet.
- **Signed founder decisions.** A founder's ruling on a held day can be signed with their Solana wallet (`signMessage`, Ed25519). The signed text names the contract, day, choice and time; the server rebuilds it, checks the signature with WebCrypto (`packages/core/src/sign.ts`) and accepts only the wallet on record (`pnpm earnest contract founder-wallet <id> <address>`).
- **Vault activity.** The payouts page reads the vault's latest transactions from Solana and sorts them by memo: terms, funding, daily payment, release, refund, and anything with no Earnest memo.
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

No client yet? `pnpm earnest standin [mint]` sets up a stand-in contract on a real PumpSwap or Meteora DAMM v2 pool, with the pool's most active large liquidity provider playing the maker and terms set a little below what the market shows now. `pnpm earnest standin --books <coingecko id> [exchange ids]` does the same for a token listed on exchanges, judged on two order books: the ones named, or the two CoinGecko rates green with the most depth. It reads the books five times over five minutes and sets the terms from the thinnest and widest they showed. A contract id that was ever written on chain is never given to another contract. Stand-ins are labelled as such everywhere, and their devnet pay goes to a local key, never to a real wallet. `pnpm earnest contract retire <id> <day> <reason>` stops one from that day on; earlier days are still paid.

```bash
pnpm earnest discover <token mint>      # the token's pools and their largest liquidity providers
pnpm earnest escrow init                # devnet vault key in keys/vault.json (never committed)
#   fund the vault: devnet SOL from https://faucet.solana.com,
#   devnet USDC from https://faucet.circle.com (Solana Devnet)
#   then set up the contract at http://localhost:3000/app/new with the vault address
pnpm earnest escrow squads <id> --standin   # the contract's own Squads vault (stand-in member keys)
pnpm earnest escrow fund <id> 20 --confirm  # USDC from the agent key into that vault
pnpm earnest escrow open <id>               # write the terms hash on chain
pnpm earnest voice setup                # create the maker and founder voice agents
pnpm agent                              # record, judge and settle until stopped
```

Other commands:

| Command | Does |
|---|---|
| `pnpm earnest check [id]` | One reading, printed, not saved |
| `pnpm earnest ledger [id]` | Every day's score, pay and recorded hours |
| `pnpm earnest founder <id> <day> approve_hold\|release_full\|release_pct <pct> <statement>` | The founder's ruling on a held day, when the founder decides outside the app |
| `pnpm earnest contract founder-wallet <id> <address>` | Set the founder's Solana wallet, the only one that can sign decisions on a live contract |
| `pnpm earnest verify <id> <day> --remote` | Check a paid day from the public site and Solana, with no keys: evidence hash, memo, CoinGecko answers |
| `pnpm earnest settle [id] [--dry]` | Pay closed days now, or show what would be paid |
| `pnpm earnest notify [id] [--dry]` | Send what is new to the maker and the founder now (the agent does it every round), or show what would be sent |
| `pnpm earnest escrow status [id]` | Vault SOL and USDC |
| `pnpm earnest escrow refund [id] --confirm` | After the term, send what was held back to the team |
| `pnpm earnest escrow squads <id> --standin \| --team-key <path> --maker-key <path> [--daily <USDC>]` | Before a contract opens, put its money in its own Squads multisig with a daily spending limit for the agent |
| `pnpm earnest escrow fund <id> <USDC> [--confirm]` | Send USDC from the agent key into a Squads contract's vault, with the funding memo |
| `pnpm earnest escrow open <id> [--shared-vault]` | Write the terms hash on chain. Refuses a contract without its own Squads vault unless `--shared-vault` |
| `pnpm earnest escrow amend <id> --from <day> --set "<venue>:spread=<pct> <venue>:depth=<USD>" --reason "<why>" [--confirm]` | New limits from a later day on: writes that version's terms hash on chain, then saves the amendment. Without `--confirm` it only prints the change and the memo |
| `pnpm earnest escrow squads-refund <id> --confirm --standin \| --team-key <path> [--maker-key <path>]` | On a Squads contract, after the term, propose the refund of held money for the team and maker to approve |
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

While it runs, the agent keeps each contract's readings, events, trades, evidence and notices in memory and downloads only the rows added since its last look, so the history isn't sent again every few minutes (the free plan allows 5 GB of egress a month). It checks the number of rows each time and reads everything again if that doesn't match. If you edit a stored row by hand, restart the agent for it to see the change.

The web app does the same for as long as its server process lives, so a page view downloads only what is new; readings may show up to a minute late there, and an edited row shows after a redeploy. The landing page keeps its few lines about the live contracts for up to five minutes, shared by all its servers.

### Deploying the web app (Vercel)

The web app runs on Vercel with the Supabase store. The agent writes to the same database, from your own machine or from GitHub Actions (below).

1. Import the repo in Vercel. Root directory `apps/web`, framework Next.js, install command `pnpm install` (it installs the whole monorepo from the root).
2. Set these environment variables: `ELEVENLABS_API_KEY`, `ELEVENLABS_MAKER_AGENT_ID`, `ELEVENLABS_FOUNDER_AGENT_ID`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and optionally `GROQ_API_KEY` for the explanation reader and the daily brief.
3. Deploy.

Without the Supabase variables the deployed app still shows the sample contract, but it can't save anything.

With Supabase, the setup page doesn't save new contracts unless `EARNEST_WEB_CONTRACTS=on`; it offers the file instead, to add with `pnpm earnest contract add`. The agent only pays contracts whose escrow was opened on its own machine with `pnpm earnest escrow open`, so a contract added from the site is recorded but never paid until then.

### Running the agent on GitHub Actions

[`.github/workflows/agent.yml`](../.github/workflows/agent.yml) runs `pnpm earnest run --for 330`: the same loop as `pnpm agent`, stopping after five and a half hours. Each run queues the next as it ends, which is what keeps the agent running. A cron schedule is configured as well, but GitHub fires it rarely (first seen 13 December, about 14 hours after it was added), so it isn't relied on. A run that stops within ten minutes queues nothing, so a broken secret doesn't loop. Public repositories get these minutes free.

1. Set the store up on Supabase first: a run has no disk that lasts.
2. Add these repository secrets: `COINGECKO_API_KEY`, `COINGECKO_PLAN`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `VAULT_KEY` (the contents of `keys/vault.json`) and optionally `SOLANA_RPC_URL`, `GROQ_API_KEY` (wording of notices) and the `EARNEST_NOTIFY_WEBHOOK` variables. With the GitHub CLI: `gh secret set VAULT_KEY < keys/vault.json`.
3. Stop any agent running elsewhere, then start the workflow from the Actions tab or with `gh workflow run agent.yml`.

Before each payment the agent reads the vault's history on chain and looks for that day's memo, counting only transactions the vault itself signed that moved USDC to the maker (a memo anyone can write doesn't count). If the payment is already there, from a run that stopped before recording it, the agent records that transaction and doesn't pay again. It also refuses to pay a contract whose vault address isn't the key it was given.

### Keys

| Variable | Used for |
|---|---|
| `COINGECKO_API_KEY`, `COINGECKO_PLAN` | Market and onchain reads. Built and run on an Analyst (Pro API) key: `pro`. A Demo key works with `demo` for the endpoints its plan includes; any it doesn't are named in the agent's log |
| `ELEVENLABS_API_KEY` | Creating the voice agents and signing call URLs. The key never reaches the browser |
| `ELEVENLABS_VOICE_ID` | Optional voice for both agents |
| `ELEVENLABS_MAKER_AGENT_ID`, `ELEVENLABS_FOUNDER_AGENT_ID` | Written by `voice setup` |
| `SOLANA_RPC_URL` | Optional devnet RPC |
| `EARNEST_DATA_DIR` | Optional data folder |
| `EARNEST_WEB_CONTRACTS` | Optional. `on` lets the setup page save contracts to Supabase |
| `EARNEST_LIVE_WRITES` | Optional. `on` lets this copy of the app take calls and decisions on live contracts. Leave it off on a public deployment |
| `GROQ_API_KEY` | Optional. A free [Groq](https://console.groq.com/keys) key lets the web app read a maker's explanation into the form and word each day's brief with an open model (`openai/gpt-oss-120b`, strict JSON); in the agent's environment it words the notices. Without it, both use Earnest's own keyword reader and wording. The model never decides pay, and a brief is only shown if every figure in it is one the day's statement holds |
| `EARNEST_NOTIFY_WEBHOOK` | Optional, agent. A Discord or Slack incoming webhook (or any https URL taking JSON) that gets every notice. Without it, notices still go to the Notices page and feeds |
| `EARNEST_NOTIFY_WEBHOOK_MAKER`, `EARNEST_NOTIFY_WEBHOOK_FOUNDER` | Optional, agent. The same, only for the notices addressed to that party |
| `EARNEST_SITE_URL` | Optional, agent. The site that notices link to; defaults to the Vercel one |
| `GROQ_MODEL` | Optional. Another Groq model that keeps to a strict JSON schema |
| `NEXT_PUBLIC_SITE_URL` | Optional. The site's address for link previews; defaults to the Vercel one |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Optional shared store. Server only; leave empty to use `data/` |

## Limits

- Everything that writes runs on Solana devnet with devnet USDC. Reads come from mainnet. No real money moves.
- A day is paid at the full daily fee times its score, and hours before a contract opens aren't scored. So a short opening day (EAR-0005 and EAR-0003 opened at 18:00 UTC on 12 December) is paid in full for its few hours, and each of those hours weighs more.
- Exchange depth is the whole order book, not only the maker's orders. No public source splits it by firm, so exchange terms measure the outcome the team pays for.
- Pool attribution needs pools where the sender of each liquidity event is known: PumpSwap and Meteora DAMM v2 today.
- Exchange outages and market-wide crashes are excused on their own. A crash in the token alone is not: it is shown on the statement, and the maker can raise it on the call as a market move, which excuses a breach hour only if the token fell at least half the crash limit in that hour and the reading was no further short than the fall. Until then, a pool term in USD can be missed when the token's price falls even if the maker's position is unchanged.
- The maker calls are started from the browser; Earnest doesn't place phone calls on its own yet.
- A maker's pool position is valued as full-range liquidity. Concentrated positions would need the position's price range, which the events don't carry.
- A pool whose CoinGecko event history starts after the pool was created can't be attributed: adds made before that history began are missing.
- EAR-0005 and EAR-0003 pay from one key held by the agent: their terms, with the vault address in them, were on chain before Squads custody existed, and a contract only moves to Squads before it opens. EAR-0006 is on Squads, but as a stand-in both of its members are derived from the agent key, so the agent holds every vote there; only a real team and maker with their own wallets make the 2 of 2 mean anything. A spending-limit day is a rolling 24 hours, not a UTC day.
- A CoinGecko ticker stale for more than two hours of a day is held for the founder, even when the exchange really was down, because Earnest can't tell a long outage from a pair nobody is quoting.
