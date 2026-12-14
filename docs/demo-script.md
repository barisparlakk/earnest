# Earnest: 3-minute demo

Screen recording with voice over. Times are cumulative. Tabs to have open:

1. The landing page.
2. The sample contract's statement for 11 December (`/app/contracts/EAR-0001/2026-12-11`).
3. The sample's statement for 9 December, for the excused hours.
4. A live contract's payouts page (`/app/contracts/EAR-0005/payouts`) with a paid day, and that day's statement.
5. EAR-0006's payouts page (`/app/contracts/EAR-0006/payouts`), the contract whose money sits in its own Squads vault. Its first day, 13 December, was paid at 00:09 UTC on 14 December.
6. EAR-0005's Notices tab (`/app/contracts/EAR-0005/notices`): live breach, payment and founder notices since 13 December.
7. A terminal with an MCP client connected to `https://earnest-rust.vercel.app/api/mcp`, or `pnpm earnest verify EAR-0005 2026-12-12 --remote` ready to run.

The sample contract is generated data and labelled as such; its payments are dry runs that never go on chain, and its notices are never sent anywhere. Real devnet payments are on the live stand-ins, from 13 December on (paying 12 December).

## 0:00 to 0:20. The problem

**Show:** landing page hero, the seal turning.

> Small token teams pay market makers a monthly retainer and lend them tokens. Whether the liquidity was actually there, nobody checks. The report comes from the maker. Earnest is an agent that holds that fee in escrow and pays it out every day, only for the hours the liquidity was really there.

## 0:20 to 0:50. What it reads

**Show:** scroll to "How it works", steps 1 to 3. Then EAR-0005's Terms tab with the terms hash and its transaction.

> The team and the maker agree on terms: spread, how much money it takes to move the price two percent, and how much of the maker's own liquidity sits in the pool. Those terms are hashed on chain. Then every two to nine minutes, at random, Earnest reads CoinGecko: exchange tickers with depth, and the pool's liquidity events. Because those events carry the wallet that sent them, it can rebuild the maker's own position, not just the pool's total.

## 0:50 to 1:20. A day, judged

**Show:** the sample's statement for 11 December. Hover the red hours in the ledger. Then, briefly, 9 December (excused hours).

> This is one day. Every square is an hour, for one term on one venue. Gate depth stayed under twenty-five thousand dollars from two to six in the afternoon, and the maker's own liquidity in the pool fell short from one to seven. Two breaches. Two days earlier SOL dropped more than five percent in an hour, so those hours were excused: no maker holds a book through a crash.

## 1:20 to 2:00. The call

**Show:** the Calls tab for 11 December. Start the maker call live. Speak as the maker: "Gate's API was rejecting our orders."

> When there's a breach, Earnest offers a call with the maker, through an ElevenLabs voice agent. It says it's an AI and gives the numbers.

*(let the agent check and answer)*

> It checked that against CoinGecko. Gate's ticker was fresh the whole time, so the claim doesn't hold and the pay stays where it is. If it had held, the pay on this screen would have changed while we talked. Holding back more than ten percent needs the founder, so there's a second call, to the founder, who approved the hold.

## 2:00 to 2:20. Paid, with proof

**Show:** EAR-0005's payouts page, then 12 December's statement (`/app/contracts/EAR-0005/2026-12-12`): the one red depth hour at 23:00 on Bybit. Then the transaction on the explorer with the memo. Back on the statement, press "Check the hash against the chain".

> This one is live. On 12 December, at eleven at night, Bybit's depth on MPLX read seven thousand three hundred dollars against a fifteen-thousand minimum. One hour out of twelve on depth, so the maker got ninety-five percent and twenty-four dollars stayed in escrow. Each closed day is one Solana transaction: the earned USDC to the maker, and a memo with the sha256 of all the evidence behind it. Here the browser reads that memo from Solana and gets the same hash.

## 2:20 to 2:35. Who holds the money

**Show:** EAR-0006's payouts page: the custody box with the Squads multisig, 2 of 2, and its daily spending limit. Then its first payment on the explorer.

> The newest contract keeps its money in its own Squads vault. The team and the maker are the two voting members. The agent can't vote; it can only pay one day's fee a day, only to the maker's wallet, with the evidence memo in the same transaction. Squads enforces that on chain. Anything more, like a refund, needs both members. In this stand-in both member keys are ours; a real team and maker each sign with their own wallet.

## 2:35 to 2:45. Nobody has to watch

**Show:** EAR-0005's Notices tab: a breach notice, the one telling the founder that 13 December waits on their decision, and the feed links.

> When a term is missed for two hours, or a closed day waits on the founder, Earnest tells the maker and the founder on its own, with the hours and the amounts. A model on Groq writes the notice, and Earnest checks that every figure, time and venue in it is one the statement holds before it goes out. Anyone can follow it in a feed reader.

## 2:45 to 2:52. Ask it, check it

**Show:** an MCP client asking "what did EAR-0005 earn on 12 December, and does the hash match the chain?" (tools `get_day` and `verify_day`), or the terminal running `pnpm earnest verify EAR-0005 2026-12-12 --remote`.

> Any agent can ask Earnest the same question over MCP, or check it with no keys at all.

## 2:52 to 3:00. Why it matters

**Show:** "For market makers" page, the row of seals. End on the landing page closing line.

> Covenant stops loaned tokens from being dumped. Tokenomist ranks makers. Earnest pays them, against the terms they signed, every day. That's Earnest.

## Before recording

- The agent workflow has run through at least one midnight, so a live contract has a paid day. Check its payouts page.
- EAR-0006's 13 December payment is on its payouts page (paid 00:09 UTC on 14 December). Open its transaction on the explorer before you start, so the memo is a click away.
- EAR-0005's 13 December waits on the founder's ruling. If you sign it before recording, its statement shows the signed decision; if not, it shows the day waiting, which the Notices part already covers.
- `pnpm earnest voice check` passes, and both agent ids are set on the deployment.
- Microphone allowed in the browser for the call.
- What you record on the sample contract stays with your browser. Use a fresh browser profile for a clean take.
- Everything on screen is devnet. Say it once if asked: no real money moves.
