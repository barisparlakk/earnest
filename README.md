# Earnest

Escrow for market-making retainers. A token team puts its market maker's monthly fee in escrow on Solana. Earnest reads the market from CoinGecko at random moments all day, judges every hour against the contract's terms, asks the maker when something is off, tells both sides what it found, and each day releases only the share that was earned, with a hash of the evidence on chain.

Built for the Long Tail hackathon, AI Agents with CoinGecko Data track. Everything here was written during the hackathon; the first commit is from 12 December 2026.

**Live app:** https://earnest-rust.vercel.app · **Full guide:** [docs/details.md](docs/details.md)

> [!TIP]
> **For the jury: 60 seconds.**
>
> 1. **A live day, paid.** On 12 December 2026, EAR-0005 (Metaplex on Coinbase Exchange and Bybit) was judged from real CoinGecko readings and paid on Solana devnet: 95% to the maker, $24.66 held because Bybit's ±2% depth read $7,351 against $15,000 at 23:00 UTC. [Statement](https://earnest-rust.vercel.app/app/contracts/EAR-0005/2026-12-12) · [payment transaction](https://explorer.solana.com/tx/3ddWorAJsBiqE4dAMHAB4Ltgd1UQXVEkwt8QW9iP5zBLrWW9KLzk8tGqFYjZH9ps88AKFArZdpYqwA5YEpZ1AGre?cluster=devnet).
> 2. **Check the hash on chain.** On that statement, press "Check the hash against the chain", or from a terminal with no keys: `pnpm install && pnpm earnest verify EAR-0005 2026-12-12 --remote`.
> 3. **Ask it from your own agent.** `claude mcp add --transport http earnest https://earnest-rust.vercel.app/api/mcp`, then ask "what did EAR-0005 earn on 12 December, and does the hash match the chain?".
> 4. **See who it told.** Each contract's Notices page lists what the agent sent the maker and the founder on its own, with feeds anyone can follow: [EAR-0005's notices](https://earnest-rust.vercel.app/app/contracts/EAR-0005/notices).

## Live contracts

No client's pool has arrived yet, so real Solana tokens stand in, labelled as stand-ins everywhere. Each is read from CoinGecko every 2 to 9 minutes, and each closed day is paid on Solana devnet with its evidence hash in the memo.

| Contract | Judged on | On chain (devnet) |
|---|---|---|
| [EAR-0005](https://earnest-rust.vercel.app/app/contracts/EAR-0005), Metaplex (MPLX) | Spread and ±2% depth on Coinbase Exchange and Bybit | [Terms hash](https://explorer.solana.com/tx/3M2Uz1YgrxteEzYZXqdmDCrfMwJfFLCP4FdSabnBFB5cDabYZ8WVabAQStGG96ENmyku5uVFbj1wejjJyA99ZFi6?cluster=devnet) · [12 Dec paid 95%](https://explorer.solana.com/tx/3ddWorAJsBiqE4dAMHAB4Ltgd1UQXVEkwt8QW9iP5zBLrWW9KLzk8tGqFYjZH9ps88AKFArZdpYqwA5YEpZ1AGre?cluster=devnet) · [payouts](https://earnest-rust.vercel.app/app/contracts/EAR-0005/payouts) |
| [EAR-0003](https://earnest-rust.vercel.app/app/contracts/EAR-0003), RINGS/SOL on Meteora DAMM v2 | The maker's own liquidity in the pool | [Terms hash](https://explorer.solana.com/tx/4ieRqfL5WSHCx9tJ1EQwsPF8Rtg3GLp6fr3xGxyvVLXYM9sJsFzL1AE87jXsDzDKASMUtNAM3sMQJqcTeaRTQhQw?cluster=devnet) · [12 Dec paid in full](https://explorer.solana.com/tx/4eFc3opZQwsBUNUSRbko29aBmKWCXs6t568UV9kiDMUskeEb28tC7PvM6t3psX9hPjBgiSZroV4Wz8wjWAYvHKef?cluster=devnet) · [payouts](https://earnest-rust.vercel.app/app/contracts/EAR-0003/payouts) |
| [EAR-0006](https://earnest-rust.vercel.app/app/contracts/EAR-0006), 1WIN on Meteora DAMM v2 | The maker's own liquidity, at least $17,000 | [Terms hash](https://explorer.solana.com/tx/4PZPcC8gwVEQHhGiNTLHXHVYL5ZB9mvAceNarYiYUDVGeGqGqpJYNsqNPorxvmJhRAD3HPuEe8w95GbEp8hhiY7a?cluster=devnet) · [Squads 2-of-2 multisig](https://explorer.solana.com/address/59sbJQ1JU3jaNcUC2LeuuQK4JjmUiTBP9iNM6Z3aCQn9?cluster=devnet) · [funded](https://explorer.solana.com/tx/48VgX35hMMmw4VDgZES57QZNjhucjwUbySQQqDq5tHKPteHV2XPbT1sfA2pgHhb2GasTrDxeoUVoUpAsiBpTT6FX?cluster=devnet) · [payouts](https://earnest-rust.vercel.app/app/contracts/EAR-0006/payouts) |

EAR-0005 and EAR-0003 pay from a one-key vault ([`3Likfp…Gq1j`](https://explorer.solana.com/address/3LikfpFnDUxvUt5buTTnA8JvnUd7UU3p8AbyAF7RGq1j?cluster=devnet)). EAR-0006 holds its fee in its own Squads vault, where the agent can only pay one day's fee a day, only to the maker; its first day, 13 December, is paid after it closes at 00:00 UTC on 14 December. As a stand-in, EAR-0006's two members are keys derived from the agent key, so in this demo the agent holds every vote. Devnet USDC is scaled by 0.001, so a $493.15 day is 0.49315 USDC on the explorer.

The [sample contract](https://earnest-rust.vercel.app/app/contracts/EAR-0001/2026-12-11) is generated data, labelled as such, built to show every rule at work: breaches, an excuse that didn't hold up, voice calls, the founder's signed ruling and the notices.

## How it judges

1. **Random readings.** Every 2 to 9 minutes, never on a schedule: spread and ±2% depth per exchange (CoinGecko tickers with depth), the maker's own pool liquidity rebuilt from every add and remove their wallets made (CoinGecko onchain liquidity events), the maker's trades, and SOL and BTC one-hour moves.
2. **Each hour on its own.** An hour is met when at least half of its readings met the term. Market-wide drops and short exchange outages are excused, with the reason recorded. Liquidity that only shows up near the top of the hour stops counting.
3. **Two missed hours are a breach.** The agent tells the maker and the founder, and the maker can explain on a voice call or in writing. The explanation is checked against the readings and can change the day's pay.
4. **The founder decides big holds.** Holding back more than the agreed share of a day waits for the founder's ruling, by voice or signed with a Solana wallet.
5. **Paid with evidence.** Each closed day, one transaction pays the earned USDC and carries `earnest:v1 <id> <day> pay=<bps> sha256=<evidence hash>`. Anyone can download the evidence, hash it and match the memo.

The judgment is code (`packages/core`), the same in the agent and the web app, so the same evidence always gives the same pay. Models only talk: an ElevenLabs voice agent asks the questions, and an open model on Groq reads written explanations into a form and words the daily brief and the notices. The brief and the notices use the model's wording only if every figure in it is one the statement holds, and the maker checks and signs the form. The model never decides pay.

## Running it

Needs Node 22 or later and pnpm.

```bash
pnpm install
cp .env.example .env     # CoinGecko and ElevenLabs keys; never commit .env
pnpm dev                 # http://localhost:3000, with the sample contract and no keys
pnpm test
pnpm earnest verify EAR-0005 2026-12-12 --remote   # check a paid live day from public sources
pnpm agent               # record, judge, settle and notify until stopped
```

The live agent runs on [GitHub Actions](.github/workflows/agent.yml) and queues its own next run; the web app runs on Vercel with a Supabase store. Setup, every command, keys and deployment are in the [full guide](docs/details.md#running-it).

## More

- [docs/details.md](docs/details.md): the full guide, including how CoinGecko and Solana are used, the MCP tools, screenshots and limits
- [docs/roadmap.md](docs/roadmap.md): what comes next
- [Squads proof run](docs/squads-proof.log): the spending limit paying one day and refusing everything else
- [Site docs](https://earnest-rust.vercel.app/docs): the rules in full
