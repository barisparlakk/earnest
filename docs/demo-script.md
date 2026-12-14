# Earnest: the demo video

Under three minutes, ten screens, one narration part each. Everything on screen is the live site, Solana Explorer,
or the real output of a real command. The sample contract (EAR-0001) is generated data and is labelled as such on
screen; every other contract shown is a live stand-in on a real token, paid on Solana devnet.

## 01 · The problem
**Screen:** the landing page, the seal of EAR-0005's 12 December drawing in, then "A retainer is paid up front".

> Small token teams pay market makers a monthly retainer, and the only proof the liquidity was there is the maker's own report. Earnest holds that fee in escrow on Solana, and pays it out daily, only for liquidity that really showed up.

## 02 · The terms
**Screen:** [EAR-0005's terms](https://earnest-rust.vercel.app/app/contracts/EAR-0005/terms): limits per exchange, the terms hash written on chain, the version 2 amendment.

> The team and the maker sign terms: the widest spread and the thinnest two percent depth allowed on each exchange, or the maker's own liquidity in a pool. Their hash goes on Solana, and so does every amendment.

## 03 · It runs on its own
**Screen:** [EAR-0005's overview](https://earnest-rust.vercel.app/app/contracts/EAR-0005): the agent's runs and the CoinGecko endpoints it reads, today's hours filling in. Then [EAR-0003's terms](https://earnest-rust.vercel.app/app/contracts/EAR-0003/terms) (the Meteora pool and the maker's wallet) and [its 13 December](https://earnest-rust.vercel.app/app/contracts/EAR-0003/2026-12-13): an hour of the maker's own pool liquidity.

> Then the agent runs on its own. Every two to nine minutes, at random, it reads CoinGecko: order book depth from exchange tickers, and pool liquidity events that name the wallet behind each one, so only the maker's own liquidity counts.

## 04 · A live day, judged
**Screen:** [EAR-0005's 12 December](https://earnest-rust.vercel.app/app/contracts/EAR-0005/2026-12-12): the 23:00 Bybit depth hour, paid and held.

> Each hour is judged against the terms. On this live stand-in, Metaplex's real order books, Bybit's depth at eleven at night was seven thousand three hundred fifty one dollars, against fifteen thousand. One missed hour: ninety five percent paid, the rest held in escrow.

## 05 · Paid, with proof
**Screen:** the [payment on Solana Explorer](https://explorer.solana.com/tx/3ddWorAJsBiqE4dAMHAB4Ltgd1UQXVEkwt8QW9iP5zBLrWW9KLzk8tGqFYjZH9ps88AKFArZdpYqwA5YEpZ1AGre?cluster=devnet) (the USDC transfer and the memo), then "Check the hash against the chain" on the statement.

> Each closed day is one Solana transaction: USDC to the maker, plus a memo carrying the hash of all the evidence, down to every CoinGecko answer. Your browser rehashes the evidence, reads the memo from the chain, and they match.

## 06 · A breach, and the call
**Screen:** the [sample's 11 December](https://earnest-rust.vercel.app/app/contracts/EAR-0001/2026-12-11), then its [Calls page](https://earnest-rust.vercel.app/app/contracts/EAR-0001/calls): the button that starts the ElevenLabs call, and the sample's scripted transcript of a maker call.

> Two missed hours in a row is a breach, and the maker gets a voice call. On this sample contract, an ElevenLabs agent says it's an AI, gives the numbers, and asks what happened. The maker blamed a Gate outage, but CoinGecko had Gate's ticker fresh all afternoon, so the excuse fails, and the pay stands.

## 07 · The founder decides
**Screen:** [EAR-0005's notices](https://earnest-rust.vercel.app/app/contracts/EAR-0005/notices): 13 December waiting on the founder; [the day](https://earnest-rust.vercel.app/app/contracts/EAR-0005/2026-12-13) with the ruling signed by the founder's wallet; the newest breach notice, sent to both sides and worded on Groq.

> Holding back more than ten percent needs the founder. On the thirteenth, this live day waited until the founder signed a ruling with their Solana wallet. Both sides hear about every breach on their own, in notices an open model writes and Earnest checks, figure by figure, against the statement.

## 08 · Money it can't misspend
**Screen:** [EAR-0006's payouts](https://earnest-rust.vercel.app/app/contracts/EAR-0006/payouts): Squads custody, 2 of 2 (in this stand-in both member keys are the agent's, as the page and a caption say), the daily cap and spending limit, the first payment through it.

> Newer contracts keep the fee in a Squads multisig, where the team and the maker hold the votes. The agent can only spend one day's fee a day, only to the maker, through a spending limit Squads enforces on chain.

## 09 · Ask it, check it
**Screen:** a terminal: Claude Code asking Earnest over MCP, `pnpm earnest verify EAR-0005 2026-12-12 --remote`, and the funding Solana Action read with `curl`.

> Your own agent can ask Earnest over MCP. Anyone can check a paid day from a terminal with no keys, and anyone can fund an escrow through a Solana Action.

## 10 · Close
**Screen:** the landing page's live contracts, then the end card.

> Three live contracts, read from CoinGecko and paid on Solana every day, with no one pressing a button. Earnest. Market making, paid on proof.
