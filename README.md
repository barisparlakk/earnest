# Earnest

Escrow for market-making retainers. A token team puts its market maker's monthly fee in escrow on Solana. Earnest reads the market from CoinGecko at random moments all day, judges every hour against the contract's terms, asks the maker when something is off, tells both sides what it found, and each day releases only the share that was earned, with a hash of the evidence on chain.

Built for the Long Tail hackathon, AI Agents with CoinGecko Data track. Everything here was written during the hackathon; the first commit is from 12 December 2026.

**Demo video (2:34):** https://youtu.be/QmQrVwaTyaY · **Live app:** https://earnest-rust.vercel.app · **Full guide:** [docs/details.md](docs/details.md) · **Roadmap:** [docs/roadmap.md](docs/roadmap.md) · **Demo script:** [docs/demo-script.md](docs/demo-script.md)

Market and on-chain data: [Powered by CoinGecko API](https://www.coingecko.com/en/api/?utm_source=earnest&utm_medium=referral). Every reading, price, spread, depth and pool figure in this README and in the app comes from it.

> [!TIP]
> **For the jury: 60 seconds.**
>
> 1. **A live day, paid.** On 12 December 2026, EAR-0005 (Metaplex on Coinbase Exchange and Bybit) was judged from real CoinGecko readings and paid on Solana devnet: 95% to the maker, $24.66 held because Bybit's ±2% depth read $7,351 against $15,000 at 23:00 UTC. [Statement](https://earnest-rust.vercel.app/app/contracts/EAR-0005/2026-12-12) · [payment transaction](https://explorer.solana.com/tx/3ddWorAJsBiqE4dAMHAB4Ltgd1UQXVEkwt8QW9iP5zBLrWW9KLzk8tGqFYjZH9ps88AKFArZdpYqwA5YEpZ1AGre?cluster=devnet).
> 2. **Check the hash on chain.** On that statement, press "Check the hash against the chain", or from a terminal with no keys: `pnpm install && pnpm earnest verify EAR-0005 2026-12-12 --remote`.
> 3. **Ask it from your own agent.** `claude mcp add --transport http earnest https://earnest-rust.vercel.app/api/mcp`, then ask "what did EAR-0005 earn on 12 December, and does the hash match the chain?".
> 4. **Money it can't misspend.** EAR-0006 keeps its fee in its own Squads vault, and the agent can pay only one day's fee a day, only to the maker. Its first day, 13 December, was paid at 00:09 UTC on 14 December through that spending limit: 0.49315 devnet USDC with the evidence memo. [Payment transaction](https://explorer.solana.com/tx/4CrxT3cTTZRF1fDw9Y9crpZX4NJQPMAzASDtxLCNk45PqxDmZm6TUesUbB4YGhFrMNAhChqt2oprW4DPaaLDb7Bw?cluster=devnet) · [payouts](https://earnest-rust.vercel.app/app/contracts/EAR-0006/payouts).
> 5. **See who it told.** Each contract's Notices page lists what the agent sent the maker and the founder on its own, with feeds anyone can follow. EAR-0005 has had breach, payment and founder notices since 13 December: [EAR-0005's notices](https://earnest-rust.vercel.app/app/contracts/EAR-0005/notices).

## Live contracts

No client's pool has arrived yet, so real Solana tokens stand in, labelled as stand-ins everywhere. Each is read from CoinGecko every 2 to 9 minutes, and each closed day is paid on Solana devnet with its evidence hash in the memo.

| Contract | Judged on | On chain (devnet) |
|---|---|---|
| [EAR-0005](https://earnest-rust.vercel.app/app/contracts/EAR-0005), Metaplex (MPLX) | Spread and ±2% depth on Coinbase Exchange and Bybit | [Terms hash](https://explorer.solana.com/tx/3M2Uz1YgrxteEzYZXqdmDCrfMwJfFLCP4FdSabnBFB5cDabYZ8WVabAQStGG96ENmyku5uVFbj1wejjJyA99ZFi6?cluster=devnet) · [12 Dec paid 95%](https://explorer.solana.com/tx/3ddWorAJsBiqE4dAMHAB4Ltgd1UQXVEkwt8QW9iP5zBLrWW9KLzk8tGqFYjZH9ps88AKFArZdpYqwA5YEpZ1AGre?cluster=devnet) · [13 Dec paid 99% on the founder's signed ruling](https://earnest-rust.vercel.app/app/contracts/EAR-0005/2026-12-13) · [payouts](https://earnest-rust.vercel.app/app/contracts/EAR-0005/payouts) |
| [EAR-0003](https://earnest-rust.vercel.app/app/contracts/EAR-0003), RINGS/SOL on Meteora DAMM v2 | The maker's own liquidity in the pool | [Terms hash](https://explorer.solana.com/tx/4ieRqfL5WSHCx9tJ1EQwsPF8Rtg3GLp6fr3xGxyvVLXYM9sJsFzL1AE87jXsDzDKASMUtNAM3sMQJqcTeaRTQhQw?cluster=devnet) · [12 Dec paid in full](https://explorer.solana.com/tx/4eFc3opZQwsBUNUSRbko29aBmKWCXs6t568UV9kiDMUskeEb28tC7PvM6t3psX9hPjBgiSZroV4Wz8wjWAYvHKef?cluster=devnet) · [payouts](https://earnest-rust.vercel.app/app/contracts/EAR-0003/payouts) |
| [EAR-0006](https://earnest-rust.vercel.app/app/contracts/EAR-0006), 1WIN on Meteora DAMM v2 | The maker's own liquidity, at least $17,000 | [Terms hash](https://explorer.solana.com/tx/4PZPcC8gwVEQHhGiNTLHXHVYL5ZB9mvAceNarYiYUDVGeGqGqpJYNsqNPorxvmJhRAD3HPuEe8w95GbEp8hhiY7a?cluster=devnet) · [Squads 2-of-2 multisig](https://explorer.solana.com/address/59sbJQ1JU3jaNcUC2LeuuQK4JjmUiTBP9iNM6Z3aCQn9?cluster=devnet) · [funded](https://explorer.solana.com/tx/48VgX35hMMmw4VDgZES57QZNjhucjwUbySQQqDq5tHKPteHV2XPbT1sfA2pgHhb2GasTrDxeoUVoUpAsiBpTT6FX?cluster=devnet) · [13 Dec paid in full through Squads](https://explorer.solana.com/tx/4CrxT3cTTZRF1fDw9Y9crpZX4NJQPMAzASDtxLCNk45PqxDmZm6TUesUbB4YGhFrMNAhChqt2oprW4DPaaLDb7Bw?cluster=devnet) · [payouts](https://earnest-rust.vercel.app/app/contracts/EAR-0006/payouts) |

EAR-0005's first spread limits, set from a few minutes of the books when it opened, turned out tighter than MPLX's books usually are, so most of 13 December missed (hourly median spreads up to 0.68% on Bybit and 0.78% on Coinbase, against 0.5% and 0.4%). From 14 December it runs under amended terms, version 2: spread under 0.8% on Bybit and 0.9% on Coinbase, Coinbase depth at least $6,000, set from the hourly medians of its first two days. The amendment has its own hash on chain, and 12 and 13 December keep the limits they were judged by; its [Terms page](https://earnest-rust.vercel.app/app/contracts/EAR-0005/terms) lists both versions. Under those first limits 13 December earned 41.25%, so $203.42 was due to the maker and holding back the other $289.73 was more than the agreed 10%: the [day](https://earnest-rust.vercel.app/app/contracts/EAR-0005/2026-12-13) waited, with nothing paid, until the founder ruled. The founder signed a release of 99% with the founder wallet on record at 07:38 UTC on 14 December, and the agent paid $488.22 at 07:47 UTC, holding $4.93.

EAR-0005 and EAR-0003 pay from a one-key vault ([`3Likfp…Gq1j`](https://explorer.solana.com/address/3LikfpFnDUxvUt5buTTnA8JvnUd7UU3p8AbyAF7RGq1j?cluster=devnet)). EAR-0006 holds its fee in its own Squads vault, where the agent can only pay one day's fee a day, only to the maker; its first day, 13 December, was [paid in full at 00:09 UTC on 14 December](https://explorer.solana.com/tx/4CrxT3cTTZRF1fDw9Y9crpZX4NJQPMAzASDtxLCNk45PqxDmZm6TUesUbB4YGhFrMNAhChqt2oprW4DPaaLDb7Bw?cluster=devnet) through that limit. As a stand-in, EAR-0006's two members are keys derived from the agent key, so in this demo the agent holds every vote. Devnet USDC is scaled by 0.001, so a $493.15 day is 0.49315 USDC on the explorer.

The [sample contract](https://earnest-rust.vercel.app/app/contracts/EAR-0001/2026-12-11) is generated data, labelled as such, built to show every rule at work: breaches, an excuse that didn't hold up, voice calls, the founder's signed ruling and the notices.

## Screenshots

| | |
|---|---|
| ![Landing page with the seal of EAR-0005's 12 December](docs/screenshots/landing.png) | ![EAR-0005's statement for 12 December, the first paid live day](docs/screenshots/live-statement.png) |
| **The landing page.** Each day's seal is drawn from that day's evidence hash; this one is EAR-0005's 12 December, 95% paid. | **A live day, paid.** EAR-0005 on 12 December: Bybit's depth missed at 23:00 UTC, so 95% was paid and the memo carries the evidence hash. |
| ![Notices the agent sent to the maker and the founder](docs/screenshots/notices.png) | ![EAR-0005's payouts with the memo and the Solana transaction](docs/screenshots/payouts.png) |
| **It tells people on its own.** Breach notices to both sides and a day waiting on the founder's decision, each with when it was sent (sample contract). | **Paid with evidence.** Each payout row carries its memo and links the Solana transaction. |

More, including the sample's breach day and the voice calls, in the [full guide](docs/details.md#screenshots).

## The problem

Small token teams pay market makers a fixed monthly fee and lend them tokens. What comes back is a report the maker writes. Depth can appear for the hourly screenshot and disappear in between, someone else's liquidity can be counted as the maker's, and loaned tokens can be sold into the book they were meant to support. The team pays either way.

Earnest turns that retainer into a contract that checks itself: the fee sits in escrow, a third party (CoinGecko) is read at moments nobody can predict, and each day only the hours that were really delivered are paid, with the proof on chain.

## How it fits together

```mermaid
flowchart LR
    CG[("CoinGecko API<br/>tickers with depth,<br/>pool liquidity events,<br/>wallet trades, markets")]
    subgraph Agent["Agent (GitHub Actions, every 2 to 9 min)"]
        R[Record readings] --> J["Judge each hour<br/>(packages/core)"]
        J --> N[Notices to maker<br/>and founder]
        J --> S[Settle the closed day]
    end
    CG --> R
    J -. two missed hours .-> V["Voice call or written<br/>explanation (ElevenLabs, Groq)"]
    V -. checked against readings .-> J
    J -. hold above the agreed share .-> F[Founder rules,<br/>signed with a wallet]
    F -.-> S
    S --> SOL[("Solana devnet<br/>USDC to the maker +<br/>memo with evidence sha256")]
    N --> W["Notices page, Atom/JSON feeds,<br/>optional webhooks"]
    DB[(Store: Supabase)] <--> Agent
    DB <--> Web["Web app (Vercel)<br/>statements, payouts, MCP"]
    SOL --> Web
```

The judgment is the same TypeScript in the agent and the web app, so a statement in the browser and the payment on chain come from the same evidence. Anyone can download a day's evidence, hash it and compare it with the memo.

## How it judges

1. **Random readings.** Every 2 to 9 minutes, never on a schedule: spread and ±2% depth per exchange (CoinGecko tickers with depth), the maker's own pool liquidity rebuilt from every add and remove their wallets made (CoinGecko onchain liquidity events), the maker's trades, and SOL and BTC one-hour moves.
2. **Each hour on its own.** An hour is met when at least half of its readings met the term. Market-wide drops and short exchange outages are excused, with the reason recorded. Liquidity that only shows up near the top of the hour stops counting.
3. **Two missed hours are a breach.** The agent tells the maker and the founder, and the maker can explain on a voice call or in writing. The explanation is checked against the readings and can change the day's pay.
4. **The founder decides big holds.** Holding back more than the agreed share of a day waits for the founder's ruling, by voice or signed with a Solana wallet.
5. **Paid with evidence.** Each closed day, one transaction pays the earned USDC and carries `earnest:v1 <id> <day> pay=<bps> sha256=<evidence hash>`. Anyone can download the evidence, hash it and match the memo.

The judgment is code (`packages/core`), the same in the agent and the web app, so the same evidence always gives the same pay. Models only talk: an ElevenLabs voice agent asks the questions, and an open model on Groq reads written explanations into a form and words the daily brief and the notices. The brief and the notices use the model's wording only if every amount, percentage, time and exchange or pool it names is one the statement holds, and the maker checks and signs the form. The model never decides pay.

## Where the AI is

Earnest runs on its own: nobody starts a reading, a judgment, a notice or a payment. The agent is a [GitHub Actions workflow](.github/workflows/agent.yml) that queues its own next run, so every run is public.

- **The judgment is code, not a model.** Whether an hour was met, whether a crash or an outage excuses it, and what the day pays are computed in `packages/core`. Same evidence, same pay, every time.
- **Voice.** On a breach, an ElevenLabs agent says it is an AI, gives the numbers and asks the maker what happened; a second agent asks the founder before a large hold. The answer is sorted into a category and checked against the readings hour by hour.
- **Reading and writing.** An open model on Groq (`openai/gpt-oss-120b`, strict JSON) reads a maker's written explanation into a form the maker signs, and words each day's brief and each notice. Its words are used only if they add nothing the statement doesn't hold; otherwise Earnest's own wording goes out, and every notice says which.
- **Your own agent can ask it.** The site is an MCP server (`/api/mcp`): contracts, statements, evidence, hash checks and notices, read-only.

## How CoinGecko API is used

Every number Earnest judges comes from CoinGecko's Pro API (`apps/agent/src/coingecko.ts`). The sha256 of each answer a reading used goes into the day's evidence hash.

| What Earnest needs | Endpoint |
|---|---|
| The maker's own pool liquidity: every add and remove, with the wallet that sent it | `/onchain/networks/solana/pools/{pool}/liquidity_events` |
| The pool's reserves and prices, to value that position | `/onchain/networks/solana/pools/{pool}` |
| Spread and the cost to move the price 2% each way, per exchange | `/coins/{id}/tickers?depth=true` |
| SOL and BTC one-hour moves, to tell a market crash from a maker failure | `/coins/{id}/market_chart/range`, `/coins/markets` |
| The maker wallets' trades, against the loan allowance | `/onchain/networks/solana/wallets/{wallet}/trades` |
| Finding a live stand-in pool or order book | `/onchain/pools/megafilter`, `/onchain/networks/solana/tokens/{mint}/pools`, `/coins/{id}` |

An exchange counts as down only when CoinGecko marks its ticker stale; up to two such hours a day are excused, and longer stretches go to the founder.

## How Solana is used

- **Escrow.** The month's fee sits in devnet USDC. New contracts use a Squads v4 multisig: team and maker 2 of 2, and the agent pays only through a spending limit of one day's fee a day, only to the maker ([proof run](docs/squads-proof.log)).
- **Terms on chain.** Opening a contract writes the sha256 of its terms in a memo, so neither side can change them quietly.
- **Daily settlement.** One transaction pays the earned USDC and carries `earnest:v1 <id> <day> pay=<bps> sha256=<evidence hash>`. The payment and its evidence can't be separated.
- **Funding as a Solana Action.** `/api/actions/fund/{id}` builds the deposit for any wallet or Blink client.
- **Signed rulings.** The founder can rule on a held day by signing with their Solana wallet; the server checks the Ed25519 signature against the wallet on record.

Built from audited programs (SPL Token, Memo, Squads v4) rather than a new one: judgment runs off chain where anyone can rerun it, and what has to be enforced on chain is who can move the money, how much a day and to whom.

## What's in the repo

```
packages/core   contract types, hourly judgment, evidence hashing, ledger, notices, store
apps/agent      recorder, CoinGecko client, escrow and Squads settlement, notices, voice setup, CLI
apps/web        Next.js site and app: statements, calls, notices, payouts, terms, MCP server
docs/           full guide, roadmap, Squads proof run, screenshots
```

## Running it

Needs Node 22 or later and pnpm.

```bash
pnpm install
cp .env.example .env     # CoinGecko, Groq and ElevenLabs keys; never commit .env
pnpm dev                 # http://localhost:3000, with the sample contract and no keys
pnpm test
pnpm earnest verify EAR-0005 2026-12-12 --remote   # check a paid live day from public sources
pnpm agent               # record, judge, settle and notify until stopped
```

The live agent runs on [GitHub Actions](.github/workflows/agent.yml) and queues its own next run; the web app runs on Vercel with a Supabase store. Setup, every command, keys and deployment are in the [full guide](docs/details.md#running-it).

## Limits

- Every write is on Solana devnet with devnet USDC; reads are from mainnet. No real money moves.
- Exchange depth is the whole book, not only the maker's orders: no public source splits it by firm.
- Pool attribution needs pools where each liquidity event names its sender: PumpSwap and Meteora DAMM v2 today.
- Maker calls start from the browser; Earnest doesn't place phone calls on its own yet.
- EAR-0005 and EAR-0003 pay from one agent-held key; EAR-0006's Squads members are derived from the agent key as a stand-in, so the 2 of 2 only means something with a real team and maker.

The full list is in [docs/details.md](docs/details.md#limits).

## Track checklist

What the Long Tail AI Agents track asks for, and where it is.

| The track asks for | Where |
|---|---|
| A working product, live | [earnest-rust.vercel.app](https://earnest-rust.vercel.app), with three live contracts read, judged and paid on devnet every day |
| A public GitHub repo, built during the hackathon | This repo; first commit 12 December 2026 |
| A demo video of up to 3 minutes | [youtu.be/QmQrVwaTyaY](https://youtu.be/QmQrVwaTyaY) (2:34); its script is [docs/demo-script.md](docs/demo-script.md) |
| Setup steps and an `.env.example` with no real keys | [Running it](#running-it) and [`.env.example`](.env.example); keys live only in Vercel and GitHub secrets |
| How CoinGecko API is used | [How CoinGecko API is used](#how-coingecko-api-is-used): CoinGecko is the only source the judge reads |
| How Solana is used | [How Solana is used](#how-solana-is-used): escrow, Squads spending limit, terms and evidence memos, signed rulings |
| 2 to 4 screenshots | [Screenshots](#screenshots) |
| CoinGecko attributed wherever its data is shown | Every page that shows CoinGecko data carries the logo, linked to the API; the sample contract says its numbers are generated |
| Reliable autonomous action, data-grounded answers | Nobody starts a reading, judgment, notice or payment; pay is computed by code from hashed CoinGecko readings, and model wording is used only when every figure in it is on the statement |

## More

- [docs/details.md](docs/details.md): the full guide, with setup, every command, keys and deployment
- [docs/roadmap.md](docs/roadmap.md): what comes next
- [Squads proof run](docs/squads-proof.log): the spending limit paying one day and refusing everything else
- [Site docs](https://earnest-rust.vercel.app/docs): the rules in full
