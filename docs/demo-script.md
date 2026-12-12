# Earnest: 3-minute demo

Screen recording with voice over. Times are cumulative. Have the app open on the contract overview, the statement for the breach day in a second tab, and the Solana explorer for the last payment in a third.

## 0:00 to 0:20. The problem

**Show:** landing page hero, the seal turning.

> Small token teams pay market makers a monthly retainer and lend them tokens. Whether the liquidity was actually there, nobody checks. The report comes from the maker. Earnest is an agent that holds that fee in escrow and pays it out every day, only for the hours the liquidity was really there.

## 0:20 to 0:50. What it reads

**Show:** scroll to "How it works", steps 1 to 3. Then the contract's Terms tab with the terms hash.

> The team and the maker agree on terms: spread, how much money it takes to move the price two percent, and how much of the maker's own liquidity sits in the pool. Those terms are hashed on chain. Then every two to nine minutes, at random, Earnest reads CoinGecko: exchange tickers with depth, and the pool's liquidity events. Because those events carry the wallet that sent them, it can rebuild the maker's own position, not just the pool's total.

## 0:50 to 1:25. A day, judged

**Show:** the daily statement for the breach day. Hover a few red hours in the ledger.

> This is one day. Every square is an hour, for one term on one venue. Gate depth fell under twenty-five thousand dollars from two to six in the afternoon. That's a breach. Earlier, SOL dropped more than five percent in an hour, so those hours are excused: no maker holds a book through a crash. And when depth only shows up near the top of the hour, the random readings catch it and those readings stop counting.

## 1:25 to 2:10. The call

**Show:** Calls tab. Start the maker call live. Speak as the maker: "Gate's API was rejecting our orders."

> When a breach happens, Earnest calls the maker, with ElevenLabs. It says it's an AI and gives the numbers.

*(let the agent check and answer)*

> It checked that against CoinGecko. Gate was trading normally the whole time, so the claim doesn't hold and the pay stays where it is. If it had held, the pay on this screen would have changed while we talked. Holding back more than ten percent needs the founder, so there's a second call to the founder, who approved the hold.

## 2:10 to 2:40. Paid, with proof

**Show:** Payouts tab, then the explorer tab with the memo. Back on the statement, press "Check the hash in your browser".

> Each closed day is one Solana transaction: the earned USDC to the maker, and a memo with the sha256 of everything behind the decision, every reading, every ruling, the call. Anyone can download the evidence and hash it. Here the browser does it and gets the same hash as the memo on chain.

## 2:40 to 3:00. Why it matters

**Show:** "For market makers" page, the row of seals. End on the landing page closing line.

> Covenant stops loaned tokens from being dumped. Tokenomist ranks makers. Earnest is the one that pays them, against the terms they signed, every day. Good makers get paid faster and get a record they can show the next team. That's Earnest.

## Before recording

- `pnpm agent` has been running long enough for at least one closed live day, or record on the sample contract and say so.
- `pnpm earnest voice setup` done, and both agent ids are in `.env`.
- Microphone allowed in the browser for the call.
- Everything on screen is devnet. Say it once if asked: no real money moves.
